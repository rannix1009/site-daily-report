// 備忘錄的「發生時間」與「相關廠商」：格式、清單整理，以及從內容文字裡找出時間和廠商。

/** 還沒有自訂清單時先提供的常用廠商（工班），使用者可以自己新增或刪除。 */
export const MEMO_VENDOR_DEFAULTS = ['鋼筋', '模板', '水電', '泥作', '鷹架'];
export const MEMO_VENDOR_MAX_LENGTH = 12;

/** 'HH:mm'，例如 09:30、15:05。 */
export function isMemoTime(value: unknown): value is string {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function formatMemoTime(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function memoTimeFrom(hour: number, minute: number) {
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

/** 把時間戳記的時、分換成 time（'HH:mm'），日期不變。 */
export function replaceTimestampTime(timestamp: number, time: string) {
  if (!isMemoTime(time)) return timestamp;
  const [hour, minute] = time.split(':').map(Number);
  const result = new Date(timestamp);
  result.setHours(hour, minute, 0, 0);
  return result.getTime();
}

/** 整理廠商清單：只留文字、去掉前後空白、空白與重複的名稱。 */
export function normalizeVendorList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const names = value
    .filter((name): name is string => typeof name === 'string')
    .map((name) => name.trim())
    .filter((name) => name.length > 0 && name.length <= MEMO_VENDOR_MAX_LENGTH);
  return Array.from(new Set(names));
}

/** 檢查新廠商名稱，可以用就回傳 null，不行就回傳要顯示的原因。 */
export function checkVendorName(name: string) {
  const trimmed = name.trim();
  if (!trimmed) return '請輸入廠商名稱。';
  if (trimmed.length > MEMO_VENDOR_MAX_LENGTH) return `廠商名稱請控制在 ${MEMO_VENDOR_MAX_LENGTH} 個字以內。`;
  if (trimmed === '全部' || trimmed === '全部廠商') return '「全部」是篩選用的名稱，請改用其他名稱。';
  return null;
}

/** 內容裡有提到的廠商（依清單順序）。一個字的名稱太容易誤判，不自動帶入。 */
export function findVendorsInText(text: string, vendors: readonly string[]) {
  const source = String(text || '').toLowerCase();
  return vendors.filter((name) => name.length >= 2 && source.includes(name.toLowerCase()));
}

const CHINESE_DIGITS: Record<string, number> = {
  零: 0, 〇: 0, 一: 1, 二: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9,
};

function parseNumber(value: string): number | null {
  if (/^\d+$/.test(value)) return Number(value);
  if (value.length === 1 && value in CHINESE_DIGITS) return CHINESE_DIGITS[value];
  const tens = /^([一二兩三四五]?)十([一二三四五六七八九]?)$/.exec(value);
  if (tens) return (tens[1] ? CHINESE_DIGITS[tens[1]] : 1) * 10 + (tens[2] ? CHINESE_DIGITS[tens[2]] : 0);
  const padded = /^[零〇]([一二三四五六七八九])$/.exec(value);
  if (padded) return CHINESE_DIGITS[padded[1]];
  return null;
}

function applyPeriod(hour: number, period: string | undefined) {
  // 工地多在白天施工：沒說上午或下午的「1 點」到「5 點」當成下午。
  if (!period) return hour >= 1 && hour <= 5 ? hour + 12 : hour;
  if (period === '中午') return hour <= 2 ? hour + 12 : hour;
  if (period === '下午' || period === '傍晚' || period === '晚上') {
    if (hour === 12) return period === '晚上' ? 0 : 12;
    return hour < 12 ? hour + 12 : hour;
  }
  if (period === '凌晨' && hour === 12) return 0;
  return hour;
}

const PERIOD = '(凌晨|清晨|早上|上午|中午|下午|傍晚|晚上)?';
const NUMBER = '(\\d{1,2}|[零〇一二兩三四五六七八九十]{1,3})';
const COLON_TIME = new RegExp(`${PERIOD}\\s*(\\d{1,2})\\s*:\\s*(\\d{2})(?!\\d)`, 'g');
const SPOKEN_TIME = new RegExp(`${PERIOD}\\s*${NUMBER}\\s*[點点時时](?:\\s*(半|${NUMBER})\\s*分?)?`, 'g');
// 「N 點」後面接這些字時，多半是「幾項」而不是時間，例如「以下 3 點要注意」。
const NOT_TIME_AFTER = /^[要的是項项個个多、，,：:]/;

/**
 * 從備忘錄內容找出第一個提到的時間，回傳 'HH:mm'；找不到就回傳 null。
 * 例如「下午三點半」→ 15:30、「9點20分」→ 09:20、「14:05」→ 14:05。
 */
export function findTimeInText(text: string): string | null {
  const source = String(text || '')
    .replace(/[０-９]/g, (digit) => String.fromCharCode(digit.charCodeAt(0) - 0xfee0))
    .replace(/：/g, ':');
  const found: { index: number; time: string }[] = [];

  for (const match of source.matchAll(COLON_TIME)) {
    const hour = applyPeriod(Number(match[2]), match[1]);
    const minute = Number(match[3]);
    if (hour <= 23 && minute <= 59) found.push({ index: match.index ?? 0, time: memoTimeFrom(hour, minute) });
  }

  for (const match of source.matchAll(SPOKEN_TIME)) {
    const [whole, period, hourText, minuteText] = match;
    const index = match.index ?? 0;
    const rawHour = parseNumber(hourText);
    if (rawHour === null || rawHour > 24) continue;
    if (index > 0 && source[index - 1] === '第') continue;
    const minute = minuteText === '半' ? 30 : minuteText ? parseNumber(minuteText) : 0;
    if (minute === null || minute > 59) continue;
    // 只有「一點」「兩點」時，常常是「多一點」「差一點」的意思，要有上午／下午或分鐘才算時間。
    const plain = !period && !minuteText;
    if (plain && /^[一兩二]$/.test(hourText)) continue;
    if (plain && NOT_TIME_AFTER.test(source.slice(index + whole.length))) continue;
    const hour = applyPeriod(rawHour === 24 ? 0 : rawHour, period);
    if (hour > 23) continue;
    found.push({ index, time: memoTimeFrom(hour, minute) });
  }

  found.sort((a, b) => a.index - b.index);
  return found[0]?.time ?? null;
}
