import { taipeiMonthKey } from '../constants/pro-plan';

// One atomic hold per request across ALL users, including Sandbox and speech.
// Lost responses keep their hold until rollover, avoiding accidental double-spend.
const script = `
local key = KEYS[1]
local cap, hold = tonumber(ARGV[1]), tonumber(ARGV[2])
local spent = tonumber(redis.call('HGET',key,'spent') or 0)
local pending = tonumber(redis.call('HGET',key,'pending') or 0)
if ARGV[4] == 'hold' then
  if spent + pending + hold > cap then
    if redis.call('HSETNX',key,'blocked',1) == 1 then
      redis.call('EXPIREAT',key,ARGV[3])
      return 'blocked-first'
    end
    return 'blocked'
  end
  redis.call('HINCRBY',key,'pending',hold)
  redis.call('EXPIREAT',key,ARGV[3])
  return 'held'
end
if pending < hold then return 'missing' end
spent = redis.call('HINCRBY',key,'spent',ARGV[4])
redis.call('HINCRBY',key,'pending',-hold)
if spent * 5 >= cap * 4 and redis.call('HSETNX',key,'warned',1) == 1 then return 'warn' end
return 'done'
`;

type Settlement = (nanoUsd: number | undefined) => Promise<void>;

export async function reserveBudget(audio: boolean): Promise<Settlement | null> {
  const base = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  const cap = Math.floor(Number(process.env.AI_MONTHLY_BUDGET_USD?.trim() || '30') * 1e9);
  if (!Number.isSafeInteger(cap) || cap < 0) throw new Error('Invalid AI budget');
  if (!cap) return null;
  if (!base && !token && process.env.NODE_ENV === 'development') return async () => {};
  if (!base?.startsWith('https://') || !token) throw new Error('Shared storage required');
  const month = taipeiMonthKey(Date.now());
  const [year, m] = month.split('-').map(Number);
  const expires = Date.UTC(year, m, 1, -8) / 1000 + 300;
  // Conservative estimates at the rates in lib/aiMeter. Not a provider billing guarantee.
  const hold = audio ? 540_000_000 : 200_000_000;
  async function change(amount: 'hold' | number) {
    const response = await fetch(base!, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(['EVAL', script, '1', 'sdr:budget:v1:' + month, ...[cap, hold, expires, amount].map(String)]),
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) throw new Error('Budget storage unavailable');
    return ((await response.json()) as { result?: string }).result;
  }
  const result = await change('hold');
  if (result === 'blocked-first') console.warn('SDR_AI_BUDGET_BLOCKED', month);
  if (result === 'blocked' || result === 'blocked-first') return null;
  if (result !== 'held') throw new Error('Budget reservation failed');
  return async cost => {
    const outcome = await change(cost ?? hold);
    if (outcome === 'warn') console.warn('SDR_AI_BUDGET_80_PERCENT', month);
    else if (outcome !== 'done') throw new Error('Budget settlement failed');
  };
}
