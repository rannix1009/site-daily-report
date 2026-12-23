import AsyncStorage, { siteSuffix } from '@/lib/projectStorage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

type TemplateSummary = { id: string; name: string; pages: number; fieldCount: number };
type Template = TemplateSummary & { fields: unknown[] };
type SavedTemplate = { template: Template; source: string };
const key = 'customPdfTemplates_v1';
let nativeWrites = Promise.resolve();

function writeNative(action: () => Promise<void>) {
  const result = nativeWrites.then(action);
  nativeWrites = result.catch(() => {});
  return result;
}

function validateTemplate(value: unknown): asserts value is Template {
  const t = value as Partial<Template> | null;
  if (!t || typeof t.id !== 'string' || !/^[a-z0-9-]{1,70}$/.test(t.id) ||
      typeof t.name !== 'string' || !t.name.trim() ||
      !Number.isInteger(t.pages) || Number(t.pages) < 1 || !Array.isArray(t.fields) ||
      t.fieldCount !== t.fields.length) {
    throw new Error('範本資料格式不正確');
  }
}

function pdfFile(id: string) {
  if (!/^[a-z0-9-]{1,70}$/.test(id)) throw new Error('範本編號不正確');
  return new File(Paths.document, 'customPdfTemplates' + siteSuffix(), id + '.pdf');
}

async function readList(): Promise<Template[]> {
  const saved = await AsyncStorage.getItem(key);
  const list: unknown = saved ? JSON.parse(saved) : [];
  if (!Array.isArray(list)) throw new Error('無法讀取範本清單');
  for (const template of list) validateTemplate(template);
  return list;
}

function openDatabase(siteId?: string) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('site-custom-pdf-templates' + siteSuffix(siteId), 1);
    request.onupgradeneeded = () => request.result.createObjectStore('templates', { keyPath: 'template.id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('無法開啟瀏覽器的範本儲存空間'));
    request.onblocked = () => reject(new Error('請關閉其他正在編輯範本的分頁再重試'));
  });
}

async function databaseRequest<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>, siteId?: string) {
  const database = await openDatabase(siteId);
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = database.transaction('templates', mode);
      const request = action(tx.objectStore('templates'));
      tx.oncomplete = () => resolve(request.result);
      tx.onerror = tx.onabort = () => reject(new Error('瀏覽器無法讀取或儲存範本'));
    });
  } finally {
    database.close();
  }
}

async function writeWebTemplate(id: string, change: (previous?: SavedTemplate) => SavedTemplate) {
  let failure: unknown;
  try {
    await databaseRequest('readwrite', store => {
      const request: IDBRequest<SavedTemplate | undefined> = store.get(id);
      request.onsuccess = () => {
        try { store.put(change(request.result)); }
        catch (error) {
          failure = error;
          store.transaction.abort();
        }
      };
      return request;
    });
  } catch (error) {
    throw failure ?? error;
  }
}

/** 讀取指定工地的網頁範本名稱與欄位，搜尋結果不包含 PDF 原始檔。 */
export async function webTemplateIndex(siteId: string) {
  const records = await databaseRequest<SavedTemplate[]>('readonly', store => store.getAll(), siteId);
  return records.map(item => item.template);
}

export async function listPdfTemplates(): Promise<TemplateSummary[]> {
  const templates = Platform.OS === 'web'
    ? (await databaseRequest<SavedTemplate[]>('readonly', store => store.getAll())).map(item => item.template)
    : await readList();
  return templates.map(({ id, name, pages, fieldCount }) => ({ id, name, pages, fieldCount }));
}

export async function loadPdfTemplate(id: string): Promise<SavedTemplate> {
  if (Platform.OS === 'web') {
    const saved = await databaseRequest<SavedTemplate | undefined>('readonly', store => store.get(id));
    if (!saved) throw new Error('找不到這份範本');
    return saved;
  }
  const template = (await readList()).find(item => item.id === id);
  if (!template) throw new Error('找不到這份範本');
  return { template, source: await pdfFile(id).base64() };
}

export async function savePdfTemplate(value: unknown, source: unknown) {
  validateTemplate(value);
  if (source !== undefined && (typeof source !== 'string' || !source.startsWith('JVBERi'))) {
    throw new Error('找不到範本的原始 PDF');
  }
  const template = { ...value, name: value.name.trim() };
  if (Platform.OS === 'web') {
    await writeWebTemplate(template.id, previous => {
      const original = previous?.source ?? source;
      if (typeof original !== 'string') throw new Error('找不到範本的原始 PDF');
      return { template, source: original };
    });
    return;
  }
  await writeNative(async () => {
    const list = await readList();
    const target = pdfFile(template.id);
    if (!list.some(item => item.id === template.id) || !target.exists) {
      if (typeof source !== 'string') throw new Error('找不到範本的原始 PDF');
      new Directory(Paths.document, 'customPdfTemplates' + siteSuffix()).create({ idempotent: true, intermediates: true });
      target.write(source, { encoding: 'base64' });
    }
    await AsyncStorage.setItem(key, JSON.stringify([template, ...list.filter(item => item.id !== template.id)]));
  });
}

export async function renamePdfTemplate(id: string, name: string) {
  if (Platform.OS === 'web') {
    await writeWebTemplate(id, previous => {
      if (!previous) throw new Error('找不到這份範本');
      return { ...previous, template: { ...previous.template, name } };
    });
    return;
  }
  await writeNative(async () => {
    const list = await readList();
    if (!list.some(item => item.id === id)) throw new Error('找不到這份範本');
    await AsyncStorage.setItem(key, JSON.stringify(list.map(item => item.id === id ? { ...item, name } : item)));
  });
}

export async function deletePdfTemplate(id: string) {
  if (Platform.OS === 'web') {
    await databaseRequest('readwrite', store => store.delete(id));
    return;
  }
  await writeNative(async () => {
    const target = pdfFile(id);
    const list = await readList();
    await AsyncStorage.setItem(key, JSON.stringify(list.filter(item => item.id !== id)));
    // The list is the source of truth. A cleanup failure must not bring the template back.
    try { if (target.exists) target.delete(); }
    catch { console.warn('無法清理已刪除範本的 PDF'); }
  });
}
