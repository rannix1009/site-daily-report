import { FREE_LIMITS, PRO_LIMITS, taipeiDayKey, taipeiWeekKey } from '../constants/pro-plan';
import { appleEntitlement } from './appleSubscription';
import { reserveBudget } from './aiBudget';
import { validTotals } from '../lib/aiMeter';
import { jsonError } from './openaiProxy';
import { getDeviceId } from './rateLimit';

// 免費版依裝置計數，專業版依 Apple 驗證的原始交易共用額度。
type RequestUse = { enhanced: boolean } | { seconds: number };
type Reservation = 'aiMonth' | 'aiWeek' | 'ai' | 'transcribe' | 'enhanced' | 'normal';
const memory = new Map<string, { until: number; values: Record<string, number> }>();
let nextSweep = 0;

// 一次保留今日、本週和本月的用量。三個 key 用相同的 Redis hash tag。
// 成功後按實際用量結算，失敗則退還。保留與結算必須沿用同一組日期及儲存方式。
const script = `
local function read(i, k) return tonumber(redis.call('HGET', KEYS[i], k) or 0) end
local function add(i, k, n)
  if n ~= 0 then
    redis.call('HINCRBY', KEYS[i], k, n)
    redis.call('EXPIREAT', KEYS[i], ARGV[i])
  end
end
local audio, enhanced, amount = tonumber(ARGV[4]), tonumber(ARGV[5]), tonumber(ARGV[6])
if ARGV[7] == 'reserve' then
  if audio > 0 then
    if read(3, 'voice') + audio > tonumber(ARGV[8]) then return 'transcribe' end
    add(3, 'voice', audio)
    return 'normal'
  end
  if read(3, 'cost') >= tonumber(ARGV[9]) then return 'aiMonth' end
  if read(2, 'calls') >= tonumber(ARGV[10]) then return 'aiWeek' end
  if read(1, 'calls') >= tonumber(ARGV[11]) then return 'ai' end
  if read(2, 'enhanced') >= tonumber(ARGV[12]) then enhanced = 0 end
  add(1, 'calls', 1)
  add(2, 'calls', 1)
  add(2, 'enhanced', enhanced)
  return enhanced == 1 and 'enhanced' or 'normal'
end
if audio > 0 then
  add(3, 'voice', amount - audio)
elseif amount < 0 then
  add(1, 'calls', -1)
  add(2, 'calls', -1)
  add(2, 'enhanced', -enhanced)
else
  add(3, 'cost', amount)
end
return 'done'
`;

function makeCounter(device: string, use: RequestUse, limits: typeof PRO_LIMITS | typeof FREE_LIMITS) {
  const now = Date.now();
  const day = taipeiDayKey(now);
  const week = taipeiWeekKey(now);
  const month = day.slice(0, 7);
  const start = (key: string) => Date.parse(key + 'T00:00:00+08:00') / 1000;
  const [year, monthNumber] = month.split('-').map(Number);
  const nextMonth = Date.UTC(year, monthNumber, 1, -8) / 1000;
  // 給跨午夜的請求留 5 分鐘結算，過期的 key 不會用於新一期。
  const until = [start(day) + 86400, start(week) + 604800, nextMonth].map(n => n + 300);
  const keys = ['d:' + day, 'w:' + week, 'm:' + month].map(k => 'sdr:allowance:{' + device + '}:' + k);
  const audio = 'seconds' in use ? use.seconds : 0;
  const base = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  return async (enhanced: boolean, amount?: number): Promise<Reservation | 'done'> => {
    if (base || token) {
      if (!base || !token) throw new Error('Incomplete quota configuration');
      const args = [...until, audio, Number(enhanced), amount ?? 0, amount === undefined ? 'reserve' : 'settle',
        limits.transcribeMinutesPerMonth * 60, limits.chatNanoUsdPerMonth, limits.aiPerWeek, limits.aiPerDay, limits.enhancedPerWeek];
      const res = await fetch(base, {
        method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify(['EVAL', script, '3', ...keys, ...args.map(String)]), signal: AbortSignal.timeout(2500),
      });
      const data = await res.json() as { result?: Reservation | 'done' };
      if (!res.ok || !data.result || !(amount === undefined
        ? ['aiMonth', 'aiWeek', 'ai', 'transcribe', 'enhanced', 'normal'].includes(data.result)
        : data.result === 'done')) throw new Error('Quota storage unavailable');
      return data.result;
    }
    if (now >= nextSweep) {
      for (const [key, entry] of memory) if (entry.until <= now / 1000) memory.delete(key);
      nextSweep = now + 60000;
    }
    const [d, w, m] = keys.map((key, i) => {
      if (!memory.has(key)) memory.set(key, { until: until[i], values: { calls: 0, enhanced: 0, cost: 0, voice: 0 } });
      return memory.get(key)!.values;
    });
    if (amount !== undefined) {
      if (audio) m.voice += amount - audio;
      else if (amount < 0) {
        d.calls--;
        w.calls--;
        if (enhanced) w.enhanced--;
      } else m.cost += amount;
      return 'done';
    }
    if (audio) {
      if (m.voice + audio > limits.transcribeMinutesPerMonth * 60) return 'transcribe';
      m.voice += audio;
      return 'normal';
    }
    if (m.cost >= limits.chatNanoUsdPerMonth) return 'aiMonth';
    if (w.calls >= limits.aiPerWeek) return 'aiWeek';
    if (d.calls >= limits.aiPerDay) return 'ai';
    d.calls++;
    w.calls++;
    if (!enhanced || w.enhanced >= limits.enhancedPerWeek) return 'normal';
    w.enhanced++;
    return 'enhanced';
  };
}

export async function runWithAllowance(request: Request, use: RequestUse, work: (enhanced: boolean) => Promise<Response>) {
  const device = getDeviceId(request);
  const subscription = await appleEntitlement(request).catch(() => undefined);
  if (subscription === undefined) {
    console.warn('SDR_APPLE_VERIFICATION_UNAVAILABLE');
    return jsonError('暫時無法向 Apple 確認訂閱，請稍後再試。', 503, 'UPSTREAM_ERROR');
  }
  if (subscription === 'invalid') return jsonError('訂閱已變動，請至專業版恢復購買。', 403, 'SUBSCRIPTION_INVALID');
  const counter = makeCounter(subscription ?? (device ? 'id-' + device : 'anonymous'), use,
    subscription ? PRO_LIMITS : FREE_LIMITS);
  const grant = await counter(!!subscription && 'enhanced' in use && use.enhanced).catch(() => null);
  if (!grant || grant === 'done') return jsonError('暫時無法確認 AI 用量，請稍後再試。', 503, 'UPSTREAM_ERROR');
  if (grant !== 'normal' && grant !== 'enhanced') {
    const reason = { ai: '今天 AI 次數已用完。', aiWeek: '本週 AI 次數已用完。', aiMonth: '本月文字與圖片用量已滿。', transcribe: '本月語音餘額不足。' };
    return jsonError(reason[grant], 429, 'RATE_LIMITED', {
      'X-Site-Limit': grant, 'Access-Control-Expose-Headers': 'X-Site-Limit',
    });
  }
  const enhanced = grant === 'enhanced';
  let amount = 'seconds' in use ? 0 : -1;
  let cost: number | undefined;
  let settle: Awaited<ReturnType<typeof reserveBudget>> | undefined;
  try {
    settle = await reserveBudget('seconds' in use).catch(() => undefined);
    if (!settle) {
      if (settle === undefined) console.warn('SDR_AI_BUDGET_UNAVAILABLE');
      return jsonError('AI 服務暫停中，請稍後再試。', 503, 'BUDGET_UNAVAILABLE');
    }
    const result = await work(enhanced);
    if (result.ok) {
      let row: unknown;
      try { row = JSON.parse(result.headers.get('X-Site-Usage') ?? 'null'); } catch { /* 計價不明時保留預估費用 */ }
      if (validTotals(row) && !row.unpriced) cost = row.nanoUsd;
      amount = 'seconds' in use ? (validTotals(row) && row.seconds) || use.seconds : cost ?? 200_000_000;
    } else if (result.status < 500) cost = 0;
    return result;
  } finally {
    await Promise.all([
      counter(enhanced, amount).catch(() => console.warn('SDR_AI_ALLOWANCE_SETTLEMENT_FAILED')),
      settle?.(cost).catch(() => console.warn('SDR_AI_BUDGET_SETTLEMENT_FAILED')),
    ]);
  }
}
