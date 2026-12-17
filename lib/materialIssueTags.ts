/**
 * 材料缺失的「問題類型」：每個材料各自一份清單，可新增、改名、刪除。
 */
export const DEFAULT_MATERIAL_ISSUE_TAGS = ['玻璃破損', '鋁擠形變形', '漏水', '表面刮傷', '尺寸不符', '其他'];
export const MATERIAL_ISSUE_TAG_MAX_LENGTH = 20;

export function cleanIssueTagName(name: string) {
  return String(name || '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, MATERIAL_ISSUE_TAG_MAX_LENGTH);
}

const sameTag = (a: string, b: string) => a.toLocaleLowerCase() === b.toLocaleLowerCase();

function uniqueTags(values: unknown[]) {
  const result: string[] = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const tag = cleanIssueTagName(value);
    if (tag && !result.some((existing) => sameTag(existing, tag))) result.push(tag);
  }
  return result;
}

/** 讀取存檔：每個材料一份清單；壞資料略過，沒設定過的材料用預設清單。 */
export function readIssueTagOptions(raw: unknown): Record<string, string[]> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>)
      .filter(([, list]) => Array.isArray(list))
      .map(([id, list]) => [id, uniqueTags(list as unknown[])])
  );
}

export function issueTagsFor(options: Record<string, string[]>, categoryId: string) {
  return options[categoryId] ?? DEFAULT_MATERIAL_ISSUE_TAGS;
}

type TagResult = { list: string[]; error?: string };

export function addIssueTag(list: string[], name: string): TagResult {
  const tag = cleanIssueTagName(name);
  if (!tag) return { list, error: '請輸入類型名稱。' };
  if (list.some((existing) => sameTag(existing, tag))) return { list, error: `「${tag}」已經在清單裡。` };
  return { list: [...list, tag] };
}

export function renameIssueTag(list: string[], from: string, to: string): TagResult {
  const tag = cleanIssueTagName(to);
  if (!tag) return { list, error: '請輸入類型名稱。' };
  if (list.some((existing) => existing !== from && sameTag(existing, tag))) {
    return { list, error: `「${tag}」已經在清單裡。` };
  }
  return { list: list.map((existing) => existing === from ? tag : existing) };
}

export function removeIssueTag(list: string[], name: string) {
  return list.filter((existing) => existing !== name);
}

/** 改名後，已選這個類型的缺失也跟著換成新名字（不重複）。 */
export function renameTagInSelection(selected: readonly string[] | undefined, from: string, to: string) {
  if (!selected?.includes(from)) return selected ? [...selected] : [];
  return uniqueTags(selected.map((tag) => tag === from ? to : tag));
}

/** 畫面上可點的類型：清單裡的類型，加上已選但已從清單刪掉的舊類型（才能取消選取）。 */
export function issueTagChoices(options: readonly string[], selected: readonly string[]) {
  return [...options, ...selected.filter((tag) => !options.includes(tag))];
}
