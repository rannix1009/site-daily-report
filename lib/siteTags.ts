import { AppTheme } from '@/constants/app-theme';
import { getFallbackTagColor, restoreTagColor } from '@/constants/tag-colors';

/**
 * 「AI 語音備忘錄」和「AI 待辦事項」共用的標籤清單與顏色。
 * 在任一頁新增、刪除或改顏色，另一頁也會一起改。
 * 沿用備忘錄原本的儲存位置，舊的備忘錄標籤設定不用搬家。
 */
export const SHARED_TAGS_KEY = '@voice_log_tags';
export const SHARED_TAG_COLORS_KEY = '@voice_log_tag_colors';

export const DEFAULT_SHARED_TAG_COLORS: Record<string, string> = {
  '缺失': AppTheme.tagPalette[0],
  '重要': AppTheme.tagPalette[1],
  '紀錄': AppTheme.tagPalette[6],
  '材料': AppTheme.tagPalette[3],
  '設計': AppTheme.tagPalette[8],
  '現場問題': AppTheme.tagPalette[2],
  '犯錯': AppTheme.tagPalette[9],
};
export const DEFAULT_SHARED_TAGS = ['缺失', '重要', '紀錄', '材料', '設計', '現場問題', '犯錯'];
/** 已經拿掉、不能再新增的標籤名稱 */
export const REMOVED_SHARED_TAGS = new Set(['備忘', '待辦']);
export const MAX_TAG_NAME_LENGTH = 10;

export const getSharedTagColor = (tag: string, colors: Record<string, string>) =>
  colors[tag] ?? DEFAULT_SHARED_TAG_COLORS[tag] ?? getFallbackTagColor(tag);

/** 讀取存起來的標籤和顏色；壞掉或空的就用預設 */
export function parseSharedTags(tagData: string | null, colorData: string | null) {
  let tags: string[] = [];
  try {
    const parsed = tagData ? JSON.parse(tagData) : DEFAULT_SHARED_TAGS;
    if (Array.isArray(parsed)) {
      tags = Array.from(new Set(parsed
        .filter((tag): tag is string => typeof tag === 'string')
        .map((tag) => tag.trim())
        .filter((tag) => tag.length > 0 && !REMOVED_SHARED_TAGS.has(tag))));
    }
  } catch {
    tags = [];
  }
  if (!tags.length) tags = DEFAULT_SHARED_TAGS;
  let saved: Record<string, unknown> = {};
  try {
    const parsed = colorData ? JSON.parse(colorData) : {};
    if (parsed && typeof parsed === 'object') saved = parsed;
  } catch {
    saved = {};
  }
  const colors = Object.fromEntries(tags.map((tag) => [
    tag, restoreTagColor(saved[tag], DEFAULT_SHARED_TAG_COLORS[tag] ?? getFallbackTagColor(tag)),
  ])) as Record<string, string>;
  return { tags, colors };
}

/** 新標籤名稱不能用的原因；可以用就回傳 null */
export function sharedTagNameProblem(name: string, existing: string[]) {
  const tag = name.trim();
  if (!tag) return '請輸入標籤名稱。';
  if (tag === '全部') return '「全部」是篩選用的名稱，請改用其他名稱。';
  if (REMOVED_SHARED_TAGS.has(tag)) return `「${tag}」已從標籤選項中移除，請改用其他名稱。`;
  if (existing.includes(tag)) return `「${tag}」已經在標籤選項中。`;
  if (tag.length > MAX_TAG_NAME_LENGTH) return `標籤名稱請控制在 ${MAX_TAG_NAME_LENGTH} 個字以內。`;
  return null;
}

/** 新增標籤時，預設挑一個還沒人用的顏色 */
export function nextUnusedTagColor(usedColors: Iterable<string>, count: number) {
  const used = new Set(usedColors);
  return AppTheme.tagPalette.find((color) => !used.has(color))
    ?? AppTheme.tagPalette[count % AppTheme.tagPalette.length];
}
