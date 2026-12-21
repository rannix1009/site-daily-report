import AsyncStorage from '@react-native-async-storage/async-storage';
import { deletePdfTemplate, listPdfTemplates, renamePdfTemplate } from '@/lib/pdfTemplateStorage';

/**
 * 「自訂表單」清單：使用者自己匯入的表單，加上使用者排好的順序。
 * 以前內建的三個表單（工作日誌、進出場申請單、施工電梯申請單）已經拿掉，
 * 舊的排序裡如果還有它們（"builtIn:…"），讀取時會自動略過。
 */
const key = 'formTemplateList_v1';

export type FormTemplateRow = { kind: 'pdf'; id: string; name: string; subtitle: string };

type Preferences = { order: string[] };

async function readPreferences(): Promise<Preferences> {
  const raw = await AsyncStorage.getItem(key);
  const prefs: { order?: unknown } | null = raw ? JSON.parse(raw) : null;
  return { order: Array.isArray(prefs?.order) ? prefs.order.filter((id): id is string => typeof id === 'string') : [] };
}

export function formTemplateRowKey(row: FormTemplateRow) {
  return row.kind + ':' + row.id;
}

export async function loadFormTemplateRows() {
  const [prefs, templates] = await Promise.all([readPreferences(), listPdfTemplates()]);
  // Imported IDs begin with a base-36 timestamp, including templates saved before this list was added.
  const rows: FormTemplateRow[] = templates.sort((a, b) => a.id.localeCompare(b.id)).map(({ id, name, pages, fieldCount }) => ({
    kind: 'pdf' as const, id, name, subtitle: pages + ' 頁 · ' + fieldCount + ' 個欄位',
  }));
  const rowsByKey = new Map(rows.map(row => [formTemplateRowKey(row), row]));
  const ordered = [...new Set(prefs.order)].flatMap(id => {
    const row = rowsByKey.get(id);
    if (!row) return [];
    rowsByKey.delete(id);
    return [row];
  });
  return [...ordered, ...rowsByKey.values()];
}

export async function saveFormTemplateOrder(rows: FormTemplateRow[]) {
  const prefs = await readPreferences();
  await AsyncStorage.setItem(key, JSON.stringify({ ...prefs, order: rows.map(formTemplateRowKey) }));
}

export async function renameFormTemplate(row: FormTemplateRow, value: string) {
  const name = value.trim();
  if (!name || name.length > 80) throw new Error('請輸入 1 到 80 個字的範本名稱。');
  await renamePdfTemplate(row.id, name);
}

export async function removeFormTemplate(row: FormTemplateRow) {
  await deletePdfTemplate(row.id);
}
