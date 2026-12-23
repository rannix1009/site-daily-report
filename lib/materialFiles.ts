import AsyncStorage from '@/lib/projectStorage';

/**
 * 材料管控「檔案儲存」：每一層樓可以放照片和檔案（PDF、CAD、Excel、Word…）。
 * 檔案本身複製到手機的 Documents/materialFiles（備份會一起帶走），這裡只記清單。
 * 清單：材料 id → 樓層名稱 → 檔案。
 */
export const MATERIAL_FILES_KEY = 'materialFloorFilesV1';
export const MATERIAL_FILES_FOLDER = 'materialFiles';

export type MaterialFileKind = 'image' | 'pdf' | 'cad' | 'excel' | 'word' | 'other';
export type MaterialFile = {
  id: string;
  /** 顯示的檔名（可以改） */
  name: string;
  uri: string;
  kind: MaterialFileKind;
  mimeType?: string;
  size?: number;
  addedAt: number;
};
export type MaterialFilesStore = Record<string, Record<string, MaterialFile[]>>;

export const MATERIAL_FILE_KIND_LABEL: Record<MaterialFileKind, string> = {
  image: '照片', pdf: 'PDF', cad: 'CAD 圖', excel: 'Excel', word: 'Word', other: '檔案',
};

const EXTENSIONS: [MaterialFileKind, string[]][] = [
  ['image', ['jpg', 'jpeg', 'png', 'heic', 'heif', 'gif', 'webp', 'bmp', 'tif', 'tiff']],
  ['pdf', ['pdf']],
  ['cad', ['dwg', 'dxf', 'dwf', 'dwfx', 'dgn', 'rvt', 'rfa', 'skp', 'ifc', 'nwd', 'nwc', '3dm', 'step', 'stp']],
  ['excel', ['xls', 'xlsx', 'xlsm', 'xlsb', 'csv', 'numbers', 'ods']],
  ['word', ['doc', 'docx', 'rtf', 'pages', 'odt', 'txt']],
];

/** 「圖面 A.DWG」→ dwg；沒有副檔名就是空字串 */
export function fileExtension(name: string) {
  const match = /\.([a-z0-9]{1,8})$/i.exec(name.trim());
  return match ? match[1].toLowerCase() : '';
}

export function materialFileKind(name: string, mimeType?: string): MaterialFileKind {
  const extension = fileExtension(name);
  const byExtension = EXTENSIONS.find(([, list]) => list.includes(extension))?.[0];
  if (byExtension) return byExtension;
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.includes('spreadsheet') || mime.includes('excel') || mime === 'text/csv') return 'excel';
  if (mime.includes('word') || mime.includes('msword')) return 'word';
  if (mime.includes('dwg') || mime.includes('dxf') || mime.includes('autocad')) return 'cad';
  return 'other';
}

/** 1536 → 1.5 KB */
export function formatFileSize(bytes?: number) {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0) + ' KB';
  return (bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0) + ' MB';
}

/** 改檔名時保留原本的副檔名（使用者只改前面的名字） */
export function renamedFileName(current: string, typed: string) {
  const name = typed.normalize('NFKC').replace(/[\\/:*?"<>|\n\r\t]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!name) return '';
  const extension = fileExtension(current);
  return extension && fileExtension(name) !== extension ? name + '.' + extension : name;
}

function isFile(value: unknown): value is MaterialFile {
  const item = value as MaterialFile;
  return !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.name === 'string'
    && typeof item.uri === 'string' && !!item.uri && typeof item.addedAt === 'number';
}

/** 讀出來的資料不完整也不會出錯：壞掉的檔案紀錄略過 */
export function parseMaterialFiles(raw: string | null): MaterialFilesStore {
  let parsed: unknown;
  try { parsed = raw ? JSON.parse(raw) : {}; } catch { return {}; }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const store: MaterialFilesStore = {};
  for (const [categoryId, floors] of Object.entries(parsed as Record<string, unknown>)) {
    if (!floors || typeof floors !== 'object' || Array.isArray(floors)) continue;
    for (const [floor, files] of Object.entries(floors as Record<string, unknown>)) {
      if (!Array.isArray(files)) continue;
      const kept = files.filter(isFile).map(file => ({
        ...file,
        kind: typeof file.kind === 'string' && file.kind in MATERIAL_FILE_KIND_LABEL ? file.kind : materialFileKind(file.name, file.mimeType),
      }));
      if (kept.length) (store[categoryId] ??= {})[floor] = kept;
    }
  }
  return store;
}

export function floorFiles(store: MaterialFilesStore, categoryId: string, floor: string) {
  return store[categoryId]?.[floor] ?? [];
}

/** 換掉某一層的檔案清單（空的就整層拿掉） */
export function withFloorFiles(store: MaterialFilesStore, categoryId: string, floor: string, files: MaterialFile[]) {
  const floors = { ...(store[categoryId] ?? {}) };
  if (files.length) floors[floor] = files;
  else delete floors[floor];
  const next = { ...store };
  if (Object.keys(floors).length) next[categoryId] = floors;
  else delete next[categoryId];
  return next;
}

/** 樓層改名：檔案跟著搬過去（新名字已經有檔案就接在後面） */
export function renameFloorFiles(store: MaterialFilesStore, categoryId: string, from: string, to: string) {
  const moving = floorFiles(store, categoryId, from);
  if (!moving.length || from === to) return store;
  const merged = [...floorFiles(store, categoryId, to), ...moving];
  return withFloorFiles(withFloorFiles(store, categoryId, from, []), categoryId, to, merged);
}

/** 樓層刪除：回傳拿掉後的清單，和要從手機刪掉的檔案 */
export function removeFloorFiles(store: MaterialFilesStore, categoryId: string, floor: string) {
  return { store: withFloorFiles(store, categoryId, floor, []), removed: floorFiles(store, categoryId, floor) };
}

export async function loadMaterialFiles() {
  return parseMaterialFiles(await AsyncStorage.getItem(MATERIAL_FILES_KEY));
}

export async function saveMaterialFiles(store: MaterialFilesStore) {
  await AsyncStorage.setItem(MATERIAL_FILES_KEY, JSON.stringify(store));
}

/** 分享／用其他 App 打開時告訴 iPhone 這是什麼檔案 */
export function shareTypeOf(file: Pick<MaterialFile, 'name' | 'mimeType' | 'kind'>): { mimeType?: string; UTI?: string } {
  const extension = fileExtension(file.name);
  const known: Record<string, { mimeType: string; UTI: string }> = {
    pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' },
    jpg: { mimeType: 'image/jpeg', UTI: 'public.jpeg' },
    jpeg: { mimeType: 'image/jpeg', UTI: 'public.jpeg' },
    png: { mimeType: 'image/png', UTI: 'public.png' },
    heic: { mimeType: 'image/heic', UTI: 'public.heic' },
    xlsx: { mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', UTI: 'org.openxmlformats.spreadsheetml.sheet' },
    xls: { mimeType: 'application/vnd.ms-excel', UTI: 'com.microsoft.excel.xls' },
    csv: { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text' },
    docx: { mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', UTI: 'org.openxmlformats.wordprocessingml.document' },
    doc: { mimeType: 'application/msword', UTI: 'com.microsoft.word.doc' },
    txt: { mimeType: 'text/plain', UTI: 'public.plain-text' },
  };
  return known[extension] ?? (file.mimeType ? { mimeType: file.mimeType } : {});
}
