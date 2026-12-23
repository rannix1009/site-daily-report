/** 資料只存 HH:mm 或 HH:mm-HH:mm，輸出時再套用樣式。好幾段時間用逗號隔開：08:00-12:00,13:00-17:00 */
export const TIME_JOINS = ['-', ' - ', ' ~ ', '～', ' 至 ', '－'] as const;
/** 好幾段時間之間的符號 */
export const TIME_LISTS = ['、', '，', ' ', ' / '] as const;
export const TIME_BRACKETS = { none: ['', ''], box: ['【', '】'], round: ['（', '）'], square: ['[', ']'] } as const;
export type TimeFormat = {
  range: boolean;
  colon: boolean;
  join: typeof TIME_JOINS[number];
  bracket: keyof typeof TIME_BRACKETS;
  /** 好幾段時間之間的符號（施工日報的時間卡片可以填好幾段） */
  list?: typeof TIME_LISTS[number];
};
// list 沒設定時用「、」（timeSettings 會補上）
export const CLOCK_DEFAULT: TimeFormat = { range: false, colon: true, join: ' - ', bracket: 'none' };
export function timeSettings(input?: Partial<TimeFormat> | null): TimeFormat {
  return {
    range: input?.range === true,
    colon: input?.colon !== false,
    join: input?.join && TIME_JOINS.includes(input.join) ? input.join : CLOCK_DEFAULT.join,
    bracket: input?.bracket && Object.hasOwn(TIME_BRACKETS, input.bracket) ? input.bracket : 'none',
    list: input?.list && TIME_LISTS.includes(input.list) ? input.list : '、',
  };
}

export function clockNow(date = new Date()) {
  return String(date.getHours()).padStart(2, '0') + ':' + String(date.getMinutes()).padStart(2, '0');
}
export function laterTime(start: string) {
  const hour = Number(start.slice(0, 2));
  return String((hour + 2) % 24).padStart(2, '0') + start.slice(2);
}
export function validClock(value: string) {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}
/** 每一段時間（還沒選好的段落也留著，例如「08:00-」） */
export function clockSegments(value: string) {
  return value.split(',');
}
/** 文字裡的一段或好幾段時間，例如「08:00-12:00、13:00-17:00」 */
export function parseClockText(value: string, range: boolean) {
  const parts = withoutBrackets(value).split(/\s*(?:[、,;]|和|及)\s*/u).filter(part => part.trim());
  const times = parts.map(part => parseOneClock(part, range));
  return times.length && times.every(Boolean) ? times.join(',') : undefined;
}
function withoutBrackets(value: string) {
  const clean = value.normalize('NFKC').trim();
  for (const [left, right] of Object.values(TIME_BRACKETS)) {
    if (left && clean.startsWith(left.normalize('NFKC')) && clean.endsWith(right.normalize('NFKC'))) return clean.slice(1, -1).trim();
  }
  return clean;
}
function parseOneClock(value: string, range: boolean) {
  const clean = withoutBrackets(value);
  const times = clean.split(/\s*[-~至–—]\s*/u)
    .map(v => v.replace(/^(\d\d)(\d\d)$/, '$1:$2').replace(/^(\d):/, '0$1:'));
  return times.length === (range ? 2 : 1) && times.every(validClock) ? times.join('-') : undefined;
}
export function formatClock(value: unknown, options?: TimeFormat) {
  if (typeof value !== 'string' || !value) return '';
  const fmt = timeSettings(options);
  const segments = clockSegments(value).map(segment => {
    const times = segment.split('-');
    return times.length === (fmt.range ? 2 : 1) && times.every(validClock)
      ? times.map(t => fmt.colon ? t : t.replace(':', '')).join(fmt.join) : '';
  });
  if (!segments.every(Boolean)) return '';
  const [left, right] = TIME_BRACKETS[fmt.bracket];
  return left + segments.join(fmt.list) + right;
}
export function formatSample(fmt: TimeFormat) {
  return formatClock(fmt.range ? '17:00-19:00' : '17:00', fmt);
}
export function changeTimeMode(value: string, range: boolean) {
  return clockSegments(value).map(segment => {
    const [from, to] = segment.split('-');
    if (!from) return '';
    return range ? from + '-' + (to || laterTime(from)) : from;
  }).filter(Boolean).join(',');
}
