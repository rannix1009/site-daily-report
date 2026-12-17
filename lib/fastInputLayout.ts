/**
 * 快速輸入的排列與格式設定（只用在「快速輸入」頁）：
 * - 日期的連接符號：115.12.17／115/12/17／115-12-17／115 12 17
 * - 固定位置：指定的項目每次輸入都會排在最前面（第 1、第 2、第 3 個…），其他項目照點選的順序接在後面
 * - 上方日期是否收起
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const FAST_INPUT_SETTINGS_KEY = 'fastInputSettings_v1';

/** 上方日期列在排列設定裡的代號（不是工地詞庫的分類） */
export const DATE_SOURCE = 'date';

export const DATE_SEPARATORS = [
  { value: '.', label: '點 .' },
  { value: '/', label: '斜線 /' },
  { value: '-', label: '橫線 -' },
  { value: ' ', label: '空格' },
] as const;
export type DateSeparator = (typeof DATE_SEPARATORS)[number]['value'];

export type FastInputSettings = {
  dateSeparator: DateSeparator;
  /** 固定排在最前面的項目（分類 id 或 'date'），依輸出順序 */
  pinned: string[];
  /** 上方日期列是否收起 */
  dateCollapsed: boolean;
};

export const DEFAULT_FAST_INPUT_SETTINGS: FastInputSettings = { dateSeparator: '.', pinned: [], dateCollapsed: false };

export function normalizeFastInputSettings(raw: unknown): FastInputSettings {
  const value = raw && typeof raw === 'object' ? raw as Partial<FastInputSettings> : {};
  const dateSeparator = DATE_SEPARATORS.some((option) => option.value === value.dateSeparator)
    ? value.dateSeparator as DateSeparator : '.';
  const pinned = Array.isArray(value.pinned)
    ? [...new Set(value.pinned.filter((id): id is string => typeof id === 'string' && id.length > 0 && id.length <= 80))].slice(0, 30)
    : [];
  return { dateSeparator, pinned, dateCollapsed: value.dateCollapsed === true };
}

export async function loadFastInputSettings(): Promise<FastInputSettings> {
  try {
    const raw = await AsyncStorage.getItem(FAST_INPUT_SETTINGS_KEY);
    return raw ? normalizeFastInputSettings(JSON.parse(raw)) : { ...DEFAULT_FAST_INPUT_SETTINGS };
  } catch {
    return { ...DEFAULT_FAST_INPUT_SETTINGS };
  }
}

export async function saveFastInputSettings(settings: FastInputSettings): Promise<void> {
  await AsyncStorage.setItem(FAST_INPUT_SETTINGS_KEY, JSON.stringify(normalizeFastInputSettings(settings)));
}

/** 民國日期：iso 2026-12-17 → 115.12.17（依連接符號）；short 時省略年份 → 12.17 */
export function formatFastInputDate(iso: string, separator: string, short = false): string {
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  const parts = [String(year - 1911), String(month), String(day)];
  return (short ? parts.slice(1) : parts).join(separator);
}

/** 一段由固定位置項目組成的開頭文字：每段記住它來自哪個項目 */
export type PinnedPart = { source: string; text: string };

/**
 * 把一段文字放進輸入內容。
 * - 來源不在固定清單：接在最後面（和以前一樣）。
 * - 來源是固定項目：放進開頭，依固定清單的順序（同一個項目輸入多次會排在一起）。
 * 開頭若被手動改過（不再是記住的那些文字），就把整段內容當成後面的文字，重新從頭排。
 * spaced：選項之間要不要加空格（關掉時連在一起：C棟3F灌漿）。
 */
export function placeText(text: string, parts: PinnedPart[], phrase: string, source: string | undefined, pinned: string[],
  spaced = true): { text: string; parts: PinnedPart[] } {
  const value = phrase.trim();
  if (!value) return { text, parts };
  const sep = spaced ? ' ' : '';
  // 接在一起；已經有空格或換行的地方不再多加空格
  const join = (a: string, b: string) => (!a ? b : !b ? a : spaced && !/\s$/.test(a) && !/^\s/.test(b) ? a + ' ' + b : a + b);
  const position = source ? pinned.indexOf(source) : -1;
  if (position < 0) return { text: join(text, value), parts };
  const prefix = parts.map((part) => part.text).join(sep);
  const intact = parts.length > 0 && (text === prefix || text.startsWith(prefix + sep) || text.startsWith(prefix + '\n'));
  const kept = intact ? parts : [];
  const rest = intact ? text.slice(prefix.length).replace(/^ +/, '') : text;
  // 插在「位置在它之前或相同」的最後一段後面
  let at = 0;
  kept.forEach((part, index) => { if (pinned.indexOf(part.source) <= position) at = index + 1; });
  const next = [...kept.slice(0, at), { source, text: value } as PinnedPart, ...kept.slice(at)];
  const head = next.map((part) => part.text).join(sep);
  return { text: join(head, rest), parts: next };
}
