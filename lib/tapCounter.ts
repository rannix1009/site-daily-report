import { getLocalDateString } from './dateUtils';

/**
 * 點擊計數器：工地現場數車次、吊裝片數、進場人數…
 * 每點一下加一，可以設定一次加幾、目標數量，每天的數量分開記，方便回報。
 */
export const TAP_COUNTER_KEY = 'site-daily-report.tap-counter.v1';
/** 每個計數器保留最近幾筆點擊（複製「每一次的時間」會用到） */
export const MAX_COUNTER_LOG = 1000;
export const MAX_COUNTERS = 20;
export const COUNTER_UNITS = ['次', '吊', '台', '車', '片', '支', '人', '組'] as const;
export const COUNTER_STEPS = [1, 2, 5, 10] as const;
/** 數字前面／後面的字最多幾個字 */
export const MAX_FORMAT_TEXT = 20;

export type CounterEntry = { at: number; delta: number; total: number; kind: 'tap' | 'reset' };
/** 每一次紀錄的文字：數字夾在 before 和 after 中間，例如「單元吊裝第」3「吊」 */
export type CounterFormat = { before: string; after: string };
export type TapCounter = {
  id: string;
  name: string;
  unit: string;
  count: number;
  step: number;
  target: number | null;
  /** 自己改過數字的位置才有；沒有就用「名稱第幾單位」，改名稱、單位會跟著變 */
  format?: CounterFormat;
  /** 最近的點擊紀錄（新的在後面） */
  log: CounterEntry[];
  /** 每天加了多少（歸零不算），key 是 YYYY-MM-DD */
  days: Record<string, number>;
  createdAt: number;
};
/** 複製到 LINE：目前結果，或每一次按下的時間 */
export type CounterCopyMode = 'result' | 'times';
/** 每一次的時間：只複製今天，或全部紀錄 */
export type CounterCopyRange = 'today' | 'all';
/** 複製哪些項目：今天用過的全部項目，或只有一個項目 */
export type CounterCopyScope = 'all' | 'one';
export type CounterStore = {
  version: 1; selectedId: string; counters: TapCounter[];
  /** 上次選的複製方式，下次打開沿用 */
  copyMode?: CounterCopyMode; copyRange?: CounterCopyRange; copyScope?: CounterCopyScope;
};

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
      format: parseFormat(counter.format),
      log: counter.log.filter(entry => entry && typeof entry.at === 'number' && typeof entry.delta === 'number'),
    })) : [];
    if (counters.length) {
      const selectedId = counters.some(counter => counter.id === data?.selectedId) ? data!.selectedId! : counters[0].id;
      return {
        version: 1, selectedId, counters,
        copyMode: data?.copyMode === 'times' ? 'times' : 'result',
        copyRange: data?.copyRange === 'all' ? 'all' : 'today',
        copyScope: data?.copyScope === 'all' ? 'all' : 'one',
      };
    }
  } catch {
    // 讀不到就重新開始
  }
  return createCounterStore(now);
}

function parseFormat(value: unknown): CounterFormat | undefined {
  const item = value as CounterFormat | undefined;
  if (!item || typeof item !== 'object' || typeof item.before !== 'string' || typeof item.after !== 'string') return undefined;
  return { before: item.before.slice(0, MAX_FORMAT_TEXT), after: item.after.slice(0, MAX_FORMAT_TEXT) };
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

const pad = (value: number) => String(value).padStart(2, '0');
/** 2026/12/19 */
export const counterDay = (at: number) => getLocalDateString(new Date(at)).replace(/-/g, '/');
const slashDate = counterDay;
const clock = (at: number) => { const date = new Date(at); return pad(date.getHours()) + ':' + pad(date.getMinutes()); };

type FormatSource = Pick<TapCounter, 'name' | 'unit' | 'format'>;

/** 預設：名稱第幾單位（單元吊裝第3吊） */
export function defaultCounterFormat(counter: Pick<TapCounter, 'name' | 'unit'>): CounterFormat {
  return { before: counter.name + '第', after: counter.unit };
}

/** 數字前面和後面的字 */
export function counterFormat(counter: FormatSource): CounterFormat {
  return counter.format ?? defaultCounterFormat(counter);
}

/** 常用的幾種放法（設定畫面點一下就套用） */
export function counterFormatPresets(counter: Pick<TapCounter, 'name' | 'unit'>): CounterFormat[] {
  return [
    defaultCounterFormat(counter),
    { before: '第', after: counter.unit + ' ' + counter.name },
    { before: counter.name + ' ', after: counter.unit },
    { before: counter.name + ' No.', after: '' },
  ];
}

/** 名稱加數字：「單元吊裝第3吊」 */
export function counterLabel(counter: FormatSource, total: number) {
  const { before, after } = counterFormat(counter);
  return before + total + after;
}

/** 一次按下的那一行：「2026/12/19 單元吊裝第3吊 10:20」 */
export function counterTapLine(counter: FormatSource, total: number, at: number) {
  return `${slashDate(at)} ${counterLabel(counter, total)} ${clock(at)}`;
}

export type CounterTimelineItem =
  | { kind: 'tap'; total: number; at: number }
  /** 歸零：from 是歸零前的數字 */
  | { kind: 'reset'; from: number; at: number };

/**
 * 每一次按下的紀錄和歸零（舊的在前面），和複製「每一次的時間」用的是同一份：
 * 按「-」修正時會拿掉多出來的那幾次；歸零後從第 1 重新數，歸零前的紀錄照樣保留。
 */
export function counterTimeline(counter: TapCounter): CounterTimelineItem[] {
  const items: CounterTimelineItem[] = [];
  let segmentStart = 0;
  for (const entry of counter.log) {
    if (entry.kind === 'reset') {
      items.push({ kind: 'reset', from: -entry.delta, at: entry.at });
      segmentStart = items.length;
      continue;
    }
    if (entry.delta > 0) { items.push({ kind: 'tap', total: entry.total, at: entry.at }); continue; }
    while (items.length > segmentStart) {
      const lastItem = items[items.length - 1];
      if (lastItem.kind !== 'tap' || lastItem.total <= entry.total) break;
      items.pop();
    }
  }
  return items;
}

/** 每一次按下的紀錄（舊的在前面），只算點擊、不含歸零 */
export function counterTaps(counter: TapCounter, range: CounterCopyRange = 'all', now = Date.now()) {
  const today = getLocalDateString(new Date(now));
  return counterTimeline(counter).flatMap(item => item.kind === 'tap'
    && (range === 'all' || getLocalDateString(new Date(item.at)) === today) ? [{ total: item.total, at: item.at }] : []);
}

/** 複製「每一次的時間」的文字，一次一行 */
export function counterTapsText(counter: TapCounter, range: CounterCopyRange = 'today', now = Date.now()) {
  return counterTaps(counter, range, now).map(tap => counterTapLine(counter, tap.total, tap.at)).join('\n');
}

/** 複製到 LINE 的文字（目前結果） */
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

/** 今天用過的項目（今天按過、修正或歸零），照計數器的順序 */
export function countersUsedToday(counters: TapCounter[], now = Date.now()) {
  const today = getLocalDateString(new Date(now));
  return counters.filter(counter => counter.days[today] !== undefined
    || counter.log.some(entry => getLocalDateString(new Date(entry.at)) === today));
}

/** 複製今天全部項目的結果：一個項目一行 */
export function allCountersSummaryText(counters: TapCounter[], now = Date.now()) {
  const used = countersUsedToday(counters, now);
  if (!used.length) return '';
  return [`${counterDay(now)} 今天的計數`, ...used.map(counter => {
    const extras: string[] = [];
    const today = todayCount(counter, now);
    if (today !== counter.count) extras.push(`今天 ${today > 0 ? '+' : ''}${today} ${counter.unit}`);
    if (counter.target) extras.push(`目標 ${counter.target} ${counter.unit}，完成 ${Math.floor(counter.count / counter.target * 100)}%`);
    return `${counter.name}：${counter.count} ${counter.unit}${extras.length ? `（${extras.join('，')}）` : ''}`;
  })].join('\n');
}

/** 複製今天全部項目每一次的時間：每個項目一段，上面是【項目名稱】 */
export function allCountersTapsText(counters: TapCounter[], now = Date.now()) {
  return countersUsedToday(counters, now).flatMap(counter => {
    const text = counterTapsText(counter, 'today', now);
    return text ? [`【${counter.name}】\n${text}`] : [];
  }).join('\n\n');
}
