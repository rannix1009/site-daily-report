/**
 * 樓層卡片：可以複選樓層（3F、5F、12F），也可以選一段區間（5F~7F），兩種可以混在一起。
 * 資料只存「3,5-7,12」（由低到高、不重疊），輸出時再套用樣式，和時間卡片的做法一樣。
 */
export const FLOOR_RANGE_JOINS = ['~', '～', '-', ' 至 '] as const;
export const FLOOR_LIST_JOINS = ['、', '，', ' ', '/'] as const;
export const FLOOR_SUFFIXES = ['F', '樓'] as const;
/** 樓層表最多到幾樓 */
export const FLOOR_LIMIT = 120;
export type FloorFormat = {
  /** 樓層表顯示到幾樓（1F 起） */
  max: number;
  /** 區間中間的符號：5F~7F */
  join: typeof FLOOR_RANGE_JOINS[number];
  /** 好幾個樓層之間的符號：3F、5F */
  list: typeof FLOOR_LIST_JOINS[number];
  suffix: typeof FLOOR_SUFFIXES[number];
};
export const FLOOR_DEFAULT: FloorFormat = { max: 50, join: '~', list: '、', suffix: 'F' };
export type FloorSegment = { from: number; to: number };

export function floorSettings(input?: Partial<FloorFormat> | null): FloorFormat {
  const max = Math.round(Number(input?.max));
  return {
    max: Number.isFinite(max) && max >= 1 ? Math.min(max, FLOOR_LIMIT) : FLOOR_DEFAULT.max,
    join: input?.join && FLOOR_RANGE_JOINS.includes(input.join) ? input.join : FLOOR_DEFAULT.join,
    list: input?.list && FLOOR_LIST_JOINS.includes(input.list) ? input.list : FLOOR_DEFAULT.list,
    suffix: input?.suffix && FLOOR_SUFFIXES.includes(input.suffix) ? input.suffix : FLOOR_DEFAULT.suffix,
  };
}

const validFloor = (floor: number) => Number.isInteger(floor) && floor >= 1 && floor <= FLOOR_LIMIT;

/** 由低到高排好；重疊的區間合成一段（相鄰的單層不合併，3F、4F 還是兩層） */
export function normalizeFloors(segments: readonly FloorSegment[]): FloorSegment[] {
  const sorted = segments.filter(segment => validFloor(segment.from) && validFloor(segment.to))
    .map(segment => ({ from: Math.min(segment.from, segment.to), to: Math.max(segment.from, segment.to) }))
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const result: FloorSegment[] = [];
  for (const segment of sorted) {
    const last = result.at(-1);
    if (last && segment.from <= last.to) last.to = Math.max(last.to, segment.to);
    else result.push({ ...segment });
  }
  return result;
}

/** 「3,5-7,12」→ 樓層段；空字串是空陣列，看不懂就回傳 null */
export function parseFloors(value: unknown): FloorSegment[] | null {
  if (typeof value !== 'string') return null;
  if (!value.trim()) return [];
  const segments: FloorSegment[] = [];
  for (const part of value.split(',')) {
    const match = /^\s*(\d{1,3})\s*(?:-\s*(\d{1,3})\s*)?$/.exec(part);
    if (!match) return null;
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (!validFloor(from) || !validFloor(to)) return null;
    segments.push({ from: Math.min(from, to), to: Math.max(from, to) });
  }
  return normalizeFloors(segments);
}

export function serializeFloors(segments: readonly FloorSegment[]) {
  return normalizeFloors(segments).map(({ from, to }) => from === to ? String(from) : from + '-' + to).join(',');
}

export function floorSelected(segments: readonly FloorSegment[], floor: number) {
  return segments.some(segment => floor >= segment.from && floor <= segment.to);
}

/** 複選：點一下加入；已選的再點一下拿掉（點在區間中間會把區間拆開） */
export function toggleFloor(value: string, floor: number) {
  const segments = parseFloors(value) ?? [];
  if (!floorSelected(segments, floor)) return serializeFloors([...segments, { from: floor, to: floor }]);
  return serializeFloors(segments.flatMap(segment => floor < segment.from || floor > segment.to ? [segment] : [
    ...(segment.from < floor ? [{ from: segment.from, to: floor - 1 }] : []),
    ...(floor < segment.to ? [{ from: floor + 1, to: segment.to }] : []),
  ]));
}

/** 區間：起點到終點整段加入；碰到已選的樓層會合成一段 */
export function addFloorRange(value: string, start: number, end: number) {
  const from = Math.min(start, end);
  const to = Math.max(start, end);
  const kept: FloorSegment[] = [];
  let merged = { from, to };
  for (const segment of parseFloors(value) ?? []) {
    if (segment.to < from || segment.from > to) kept.push(segment);
    else merged = { from: Math.min(merged.from, segment.from), to: Math.max(merged.to, segment.to) };
  }
  return serializeFloors([...kept, merged]);
}

export function removeFloorSegment(value: string, index: number) {
  return serializeFloors((parseFloors(value) ?? []).filter((_, position) => position !== index));
}

export function formatFloor(floor: number, format: FloorFormat) {
  return floor + format.suffix;
}

export function formatFloorSegment({ from, to }: FloorSegment, options?: Partial<FloorFormat>) {
  const format = floorSettings(options);
  return from === to ? formatFloor(from, format) : formatFloor(from, format) + format.join + formatFloor(to, format);
}

/** 日報上的文字：3F、5F~7F、12F；看不懂的資料輸出空字串 */
export function formatFloors(value: unknown, options?: Partial<FloorFormat>) {
  const format = floorSettings(options);
  return (parseFloors(value) ?? []).map(segment => formatFloorSegment(segment, format)).join(format.list);
}

/** AI 或貼上的文字：「3F、5F~7F、12樓」→「3,5-7,12」；看不懂回傳 undefined */
export function parseFloorText(text: string) {
  const clean = text.normalize('NFKC').replace(/\s+/g, ' ').trim();
  if (!clean) return undefined;
  const segments: FloorSegment[] = [];
  for (const part of clean.split(/\s*(?:[、,;/]|和|及|與)\s*/u).filter(Boolean)) {
    const match = /^(\d{1,3})\s*(?:F|樓|层|層)?\s*(?:(?:~|-|–|—|至|到)\s*(\d{1,3})\s*(?:F|樓|层|層)?)?$/iu.exec(part);
    if (!match) return undefined;
    const from = Number(match[1]);
    const to = match[2] === undefined ? from : Number(match[2]);
    if (!validFloor(from) || !validFloor(to)) return undefined;
    segments.push({ from, to });
  }
  return segments.length ? serializeFloors(segments) : undefined;
}
