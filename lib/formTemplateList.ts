import AsyncStorage from '@react-native-async-storage/async-storage';
import { deletePdfTemplate, listPdfTemplates, renamePdfTemplate } from '@/lib/pdfTemplateStorage';

const key = 'formTemplateList_v1';

export const builtInForms = {
  dailyReport: { name: '工作日誌', subtitle: '填寫每日施工紀錄' },
  entryExit: { name: '材料/機具 進、出場申請單', subtitle: '材料或機具車輛進出場申請（三聯式）' },
  elevator: { name: '施工電梯使用申請單', subtitle: '電梯進料與清運申請' },
} as const;

export type BuiltInFormId = keyof typeof builtInForms;
export type FormTemplateRow =
  | { kind: 'builtIn'; id: BuiltInFormId; name: string; subtitle: string }
  | { kind: 'pdf'; id: string; name: string; subtitle: string };

type Preferences = {
  order: string[];
  hidden: BuiltInFormId[];
  names: Partial<Record<BuiltInFormId, string>>;
};

function isBuiltIn(id: string): id is BuiltInFormId {
  return Object.hasOwn(builtInForms, id);
}

async function readPreferences(): Promise<Preferences> {
  const raw = await AsyncStorage.getItem(key);
  const prefs: Partial<Preferences> | null = raw ? JSON.parse(raw) : null;
  const ids = Object.keys(builtInForms).filter(isBuiltIn);
  return {
    order: Array.isArray(prefs?.order) ? prefs.order.filter(id => typeof id === 'string') : [],
    hidden: Array.isArray(prefs?.hidden) ? prefs.hidden.filter(isBuiltIn) : [],
    names: Object.fromEntries(ids.flatMap(id => {
      const name = prefs?.names?.[id];
      return typeof name === 'string' && name.trim() ? [[id, name.trim()]] : [];
    })),
  };
}

export function formTemplateRowKey(row: FormTemplateRow) {
  return row.kind + ':' + row.id;
}

export async function loadFormTemplateRows() {
  const [prefs, templates] = await Promise.all([readPreferences(), listPdfTemplates()]);
  const rows: FormTemplateRow[] = [
    ...Object.keys(builtInForms).filter(isBuiltIn).filter(id => !prefs.hidden.includes(id)).map(id => ({
      kind: 'builtIn' as const, id, name: prefs.names[id] || builtInForms[id].name, subtitle: builtInForms[id].subtitle,
    })),
    // Imported IDs begin with a base-36 timestamp, including templates saved before this list was added.
    ...templates.sort((a, b) => a.id.localeCompare(b.id)).map(({ id, name, pages, fieldCount }) => ({
      kind: 'pdf' as const, id, name, subtitle: pages + ' 頁 · ' + fieldCount + ' 個欄位',
    })),
  ];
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
  if (row.kind === 'pdf') {
    await renamePdfTemplate(row.id, name);
    return;
  }
  const prefs = await readPreferences();
  await AsyncStorage.setItem(key, JSON.stringify({ ...prefs, names: { ...prefs.names, [row.id]: name } }));
}

export async function removeFormTemplate(row: FormTemplateRow) {
  if (row.kind === 'pdf') {
    await deletePdfTemplate(row.id);
    return;
  }
  const prefs = await readPreferences();
  await AsyncStorage.setItem(key, JSON.stringify({ ...prefs, hidden: [...new Set([...prefs.hidden, row.id])] }));
}
