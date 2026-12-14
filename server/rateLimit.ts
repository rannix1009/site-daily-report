/**
 * Rate limits for the AI proxy.
 *
 * Counters live in Upstash Redis when UPSTASH_REDIS_REST_URL and
 * UPSTASH_REDIS_REST_TOKEN are set, so limits hold across every server
 * instance. Without them the counters are kept in memory, which only limits
 * traffic hitting the same instance: a best-effort guard, not a budget cap.
 * The hard spending cap must still be set in the OpenAI dashboard.
 *
 * Every limit can be changed with an environment variable; 0 turns it off.
 */

const MINUTE_SECONDS = 60;
const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;

type CounterRule = {
  key: string;
  limit: number;
  ttlSeconds: number;
  retryAfterSeconds: number;
  message: string;
};

export type RateLimitRejection = {
  retryAfterSeconds: number;
  message: string;
};

function readLimit(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : fallback;
}

export function getClientIp(request: Request): string | null {
  const headers = request.headers;
  const direct = headers.get('cf-connecting-ip') || headers.get('x-real-ip');
  if (direct?.trim()) return direct.trim().slice(0, 64);
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded ? forwarded.slice(0, 64) : null;
}

export function getDeviceId(request: Request): string | null {
  const raw = request.headers.get('x-device-id')?.trim() ?? '';
  return DEVICE_ID_PATTERN.test(raw) ? raw : null;
}

/** Day buckets reset at midnight Taiwan time. */
export function taipeiDayKey(nowMs: number): string {
  return new Date(nowMs + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

export function secondsUntilTaipeiMidnight(nowMs: number): number {
  const local = nowMs + TAIPEI_OFFSET_MS;
  const dayMs = 24 * 60 * 60 * 1000;
  const nextMidnight = Math.floor(local / dayMs) * dayMs + dayMs;
  return Math.max(1, Math.ceil((nextMidnight - local) / 1000));
}

export function buildCounterRules(
  request: Request,
  nowMs: number,
): CounterRule[] {
  const minuteBucket = Math.floor(nowMs / 1000 / MINUTE_SECONDS);
  const day = taipeiDayKey(nowMs);
  const untilMinuteEnds = MINUTE_SECONDS - (Math.floor(nowMs / 1000) % MINUTE_SECONDS);
  const untilDayEnds = secondsUntilTaipeiMidnight(nowMs);
  const deviceId = getDeviceId(request);
  const ip = getClientIp(request);

  const perMinuteMessage = 'AI 使用太頻繁，請稍候一分鐘再試。';
  const perDayMessage = '今天的 AI 使用次數已達上限，明天會自動恢復。';
  const rules: CounterRule[] = [];

  const add = (key: string, limit: number, perMinute: boolean) => {
    if (limit <= 0) return;
    rules.push({
      key,
      limit,
      ttlSeconds: perMinute ? MINUTE_SECONDS * 2 : untilDayEnds + 60,
      retryAfterSeconds: perMinute ? untilMinuteEnds : untilDayEnds,
      message: perMinute ? perMinuteMessage : perDayMessage,
    });
  };

  if (deviceId) {
    add(`ai:dev:${deviceId}:m:${minuteBucket}`, readLimit('AI_LIMIT_DEVICE_PER_MINUTE', 20), true);
    add(`ai:dev:${deviceId}:d:${day}`, readLimit('AI_LIMIT_DEVICE_PER_DAY', 300), false);
  }
  if (ip) {
    // Phones on mobile data often share one public IP, so these stay looser.
    add(`ai:ip:${ip}:m:${minuteBucket}`, readLimit('AI_LIMIT_IP_PER_MINUTE', 60), true);
    add(`ai:ip:${ip}:d:${day}`, readLimit('AI_LIMIT_IP_PER_DAY', 1500), false);
  }
  const globalPerDay = readLimit('AI_LIMIT_GLOBAL_PER_DAY', 0);
  if (globalPerDay > 0) {
    rules.push({
      key: `ai:all:d:${day}`,
      limit: globalPerDay,
      ttlSeconds: untilDayEnds + 60,
      retryAfterSeconds: untilDayEnds,
      message: '今天整體的 AI 使用量已達上限，明天會自動恢復。',
    });
  }
  return rules;
}

// In-memory fallback. Lives as long as this server instance does.
const memoryCounters = new Map<string, { count: number; expiresAt: number }>();
let lastPrune = 0;

function incrementInMemory(rules: CounterRule[], nowMs: number): number[] {
  if (nowMs - lastPrune > 60_000) {
    lastPrune = nowMs;
    for (const [key, entry] of memoryCounters) {
      if (entry.expiresAt <= nowMs) memoryCounters.delete(key);
    }
  }
  return rules.map((rule) => {
    const existing = memoryCounters.get(rule.key);
    if (!existing || existing.expiresAt <= nowMs) {
      memoryCounters.set(rule.key, { count: 1, expiresAt: nowMs + rule.ttlSeconds * 1000 });
      return 1;
    }
    existing.count += 1;
    return existing.count;
  });
}

async function incrementInUpstash(rules: CounterRule[]): Promise<number[] | null> {
  const url = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!url || !token) return null;

  const commands = rules.flatMap((rule) => [
    ['INCR', rule.key],
    ['EXPIRE', rule.key, String(rule.ttlSeconds)],
  ]);
  try {
    const response = await fetch(`${url}/pipeline`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3_000),
    });
    if (!response.ok) throw new Error(`Upstash responded ${response.status}`);
    const results = (await response.json()) as { result?: unknown; error?: string }[];
    const counts = rules.map((_, index) => Number(results[index * 2]?.result));
    if (counts.some((count) => !Number.isFinite(count))) throw new Error('Unexpected Upstash reply');
    return counts;
  } catch (error) {
    console.error('[ai-proxy] Rate limit store unavailable, using memory counters', error);
    return null;
  }
}

/** Counts this request and returns why it is refused, or null to let it through. */
export async function consumeRateLimit(
  request: Request,
  nowMs = Date.now(),
): Promise<RateLimitRejection | null> {
  const rules = buildCounterRules(request, nowMs);
  if (rules.length === 0) return null;

  const counts = (await incrementInUpstash(rules)) ?? incrementInMemory(rules, nowMs);
  let rejection: RateLimitRejection | null = null;
  for (let index = 0; index < rules.length; index += 1) {
    const rule = rules[index];
    if (counts[index] <= rule.limit) continue;
    if (!rejection || rule.retryAfterSeconds > rejection.retryAfterSeconds) {
      rejection = { retryAfterSeconds: rule.retryAfterSeconds, message: rule.message };
    }
  }
  return rejection;
}

/** For tests only. */
export function resetMemoryRateLimits() {
  memoryCounters.clear();
  lastPrune = 0;
}
