import { getLocalDateString } from './dateUtils';

/**
 * 點擊計數器：工地現場數車次、吊裝片數、進場人數…
 * 每點一下加一，可以設定一次加幾、目標數量，每天的數量分開記，方便回報。
 */
export const TAP_COUNTER_KEY = 'site-daily-report.tap-counter.v1';
export const MAX_COUNTER_LOG = 300;
export const MAX_COUNTERS = 20;
export const COUNTER_UNITS = ['次', '台', '車', '片', '支', '人', '組'] as const;
export const COUNTER_STEPS = [1, 2, 5, 10] as const;

export type CounterEntry = { at: number; delta: number; total: number; kind: 'tap' | 'reset' };
export type TapCounter = {
  id: string;
  name: string;
  unit: string;
  count: number;
  step: number;
  target: number | null;
  /** 最近的點擊紀錄（新的在後面） */
  log: CounterEntry[];
  /** 每天加了多少（歸零不算），key 是 YYYY-MM-DD */
  days: Record<string, number>;
  createdAt: number;
};
export type CounterStore = { version: 1; selectedId: string; counters: TapCounter[] };

const newId = (now: number) => 'c' + now.toString(36) + Math.random().toString(36).slice(2, 6);

export function createCounter(name: string, now = Date.now()): TapCounter {
  return { id: newId(now), name: name.trim() || '計數器', unit: '次', count: 0, step: 1, target: null, log: [], days: {}, createdAt: now };
}

export function createCounterStore(now = Date.now()): CounterStore {
  const first = createCounter('計數器 1', now);
  return { version: 1, selectedId: first.id, counters: [first] };
}

const wholeNumber = (value: unknown, min: number, max: number) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

function validCounter(value: unknown): value is TapCounter {
  const item = value as TapCounter;
  return !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string'
    && wholeNumber(item.count, 0, 1e9) && wholeNumber(item.step, 1, 1000)
    && (item.target === null || wholeNumber(item.target, 1, 1e9)) && Array.isArray(item.log)
    && !!item.days && typeof item.days === 'object';
}

export function parseCounterStore(raw: string | null, now = Date.now()): CounterStore {
  try {
    const data = raw ? JSON.parse(raw) as Partial<CounterStore> : null;
    const counters = Array.isArray(data?.counters) ? data.counters.filter(validCounter).map(counter => ({
      ...counter,
      unit: typeof counter.unit === 'string' ? counter.unit : '次',
      log: counter.log.filter(entry => entry && typeof entry.at === 'number' && typeof entry.delta === 'number'),
    })) : [];
    if (counters.length) {
      const selectedId = counters.some(counter => counter.id === data?.selectedId) ? data!.selectedId! : counters[0].id;
      return { version: 1, selectedId, counters };
    }
  } catch {
    // 讀不到就重新開始
  }
  return createCounterStore(now);
}

function withLog(counter: TapCounter, entry: CounterEntry): CounterEntry[] {
  return [...counter.log, entry].slice(-MAX_COUNTER_LOG);
}

function addDay(days: Record<string, number>, day: string, delta: number) {
  const value = (days[day] ?? 0) + delta;
  const next = { ...days };
  if (value) next[day] = value;
  else delete next[day];
  return next;
}

/** 加或減（不會小於 0） */
export function changeCount(counter: TapCounter, delta: number, now = Date.now()): TapCounter {
  const count = Math.max(0, counter.count + delta);
  const actual = count - counter.count;
  if (!actual) return counter;
  return {
    ...counter, count,
    log: withLog(counter, { at: now, delta: actual, total: count, kind: 'tap' }),
    days: addDay(counter.days, getLocalDateString(new Date(now)), actual),
  };
}

/** 歸零：今天加過的數量照樣保留在每日紀錄裡 */
export function resetCount(counter: TapCounter, now = Date.now()): TapCounter {
  if (!counter.count) return counter;
  return { ...counter, count: 0, log: withLog(counter, { at: now, delta: -counter.count, total: 0, kind: 'reset' }) };
}

/** 復原上一步（點擊或歸零都可以復原） */
export function undoLast(counter: TapCounter): TapCounter {
  const last = counter.log[counter.log.length - 1];
  if (!last) return counter;
  const count = Math.max(0, counter.count - last.delta);
  return {
    ...counter, count, log: counter.log.slice(0, -1),
    days: last.kind === 'tap' ? addDay(counter.days, getLocalDateString(new Date(last.at)), -last.delta) : counter.days,
  };
}

export function todayCount(counter: TapCounter, now = Date.now()) {
  return counter.days[getLocalDateString(new Date(now))] ?? 0;
}

/** 最近幾天的每日數量，新的在前面 */
export function recentDays(counter: TapCounter, limit = 14) {
  return Object.entries(counter.days).sort(([a], [b]) => b.localeCompare(a)).slice(0, limit);
}

/** 剛好達到目標（這一下從未達到變成達到） */
export function reachedTarget(before: TapCounter, after: TapCounter) {
  return !!after.target && before.count < after.target && after.count >= after.target;
}

/** 複製到 LINE 的文字 */
export function counterSummaryText(counter: TapCounter, now = Date.now()) {
  const date = getLocalDateString(new Date(now)).replace(/-/g, '/');
  const lines = [`${date} ${counter.name}：${counter.count} ${counter.unit}`];
  if (counter.target) {
    const percent = Math.floor(counter.count / counter.target * 100);
    lines.push(`目標 ${counter.target} ${counter.unit}（完成 ${percent}%）`);
  }
  const today = todayCount(counter, now);
  if (today && today !== counter.count) lines.push(`今天 ${today > 0 ? '+' : ''}${today} ${counter.unit}`);
  return lines.join('\n');
}
