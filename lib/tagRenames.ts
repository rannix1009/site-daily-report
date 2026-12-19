import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 標籤改名紀錄（舊名稱 → 新名稱）。
 * App 自動加上的標籤（材料缺失加「缺失」、相機回報加「紀錄」）改名後，會改用新名稱。
 */
export const SHARED_TAG_RENAMES_KEY = '@shared_tag_renames';

export type TagRenames = Record<string, string>;

export function parseTagRenames(data: string | null): TagRenames {
  try {
    const parsed: unknown = data ? JSON.parse(data) : {};
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return Object.fromEntries(Object.entries(parsed)
      .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && !!entry[1] && entry[0] !== entry[1]));
  } catch {
    return {};
  }
}

/** 這個標籤現在叫什麼名字（改過好幾次也找得到） */
export function resolveSharedTag(tag: string, renames: TagRenames) {
  let current = tag;
  for (let step = 0; step < 20 && Object.hasOwn(renames, current); step++) current = renames[current];
  return current;
}

/** 記下一次改名：以前改成舊名稱的也一起指到新名稱 */
export function withTagRename(renames: TagRenames, from: string, to: string): TagRenames {
  const next: TagRenames = {};
  for (const [old, now] of Object.entries(renames)) {
    const target = now === from ? to : now;
    // 新名稱本來是別的標籤的舊名稱：現在它是一個真正的標籤，不再轉過去
    if (old !== target && old !== to) next[old] = target;
  }
  if (from !== to) next[from] = to;
  return next;
}

export async function readTagRenames() {
  try {
    return parseTagRenames(await AsyncStorage.getItem(SHARED_TAG_RENAMES_KEY));
  } catch {
    return {};
  }
}

/** 標籤清單裡的舊名稱換成新名稱（不會重複） */
export function renameTagIn(tags: readonly string[], from: string, to: string) {
  return Array.from(new Set(tags.map((tag) => tag === from ? to : tag)));
}

/** 顏色跟著新名稱走 */
export function moveTagColor<T extends Record<string, string>>(colors: T, from: string, to: string): T {
  if (!Object.hasOwn(colors, from)) return colors;
  const next: Record<string, string> = { ...colors, [to]: colors[from] };
  delete next[from];
  return next as T;
}
