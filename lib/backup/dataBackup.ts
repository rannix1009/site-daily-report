import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants from 'expo-constants';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

import { flushBeforeTransfer } from '../coalescedStorage';
import { PROJECTS_KEY, readProjects, SITE_PREFIX, ORIGINAL } from '../projects';
import { reloadApp } from '../appReload';

import {
  BACKUP_FORMAT,
  BACKUP_HEADER_BYTES,
  BACKUP_VERSION,
  type BackupFileEntry,
  BackupFormatError,
  type BackupManifest,
  backupFileName,
  decodeBackupHeader,
  encodeBackupHeader,
  expectedBackupLength,
  parseBackupManifest,
  rewriteDocumentRoot,
  totalFileBytes,
} from './format';

/**
 * Export and restore everything the app keeps: all AsyncStorage records and
 * every file under the app's Documents folder (report photos, material plans,
 * PDF templates, the image library, …).
 *
 * Photos that only live in the iPhone photo library are not part of a backup.
 */

const CHUNK_BYTES = 1024 * 1024;
const STAGING_FOLDER = '.restore-staging';
const PREVIOUS_FOLDER = '.restore-previous';
const STORAGE_BATCH = 50;

export type BackupProgress = { message: string; done: number; total: number };
type ProgressCallback = (progress: BackupProgress) => void;

export const isBackupSupported = Platform.OS === 'ios' || Platform.OS === 'android';

const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

type LocalFile = { file: File; path: string };

/** Every file under Documents, skipping hidden entries such as restore work folders. */
function listDocumentFiles(directory = Paths.document, prefix = ''): LocalFile[] {
  const result: LocalFile[] = [];
  for (const entry of directory.list()) {
    if (entry.name.startsWith('.')) continue;
    if (entry instanceof Directory) {
      result.push(...listDocumentFiles(entry, `${prefix}${entry.name}/`));
    } else {
      result.push({ file: entry, path: `${prefix}${entry.name}` });
    }
  }
  return result;
}

/** Copies exactly `length` bytes from one open handle to another. */
async function copyBytes(
  read: (length: number) => Uint8Array,
  write: (bytes: Uint8Array) => void,
  length: number,
  label: string,
) {
  let remaining = length;
  let sinceYield = 0;
  while (remaining > 0) {
    const chunk = read(Math.min(CHUNK_BYTES, remaining));
    if (chunk.length === 0) throw new Error(`檔案讀取中斷：${label}`);
    write(chunk);
    remaining -= chunk.length;
    sinceYield += chunk.length;
    if (sinceYield >= 8 * CHUNK_BYTES) {
      sinceYield = 0;
      await yieldToUi();
    }
  }
}

/**
 * 只屬於這支手機的紀錄：專業版訂閱狀態（每支手機各自跟 Apple 確認）和免費版用量計數。
 * 不放進備份檔，還原時也保留這支手機原本的值。
 */
const DEVICE_ONLY_KEYS = new Set(['@site_pro_subscription_v1', '@site_usage_quota_v1', '@site_ai_costs_v1']);

/** 讀出所有紀錄；放進備份檔時不含只屬於這支手機的紀錄 */
async function readAllStorage(includeDeviceOnly = false): Promise<[string, string][]> {
  const keys = (await AsyncStorage.getAllKeys()).filter(key => includeDeviceOnly || !DEVICE_ONLY_KEYS.has(key));
  const pairs = await AsyncStorage.multiGet(keys);
  return pairs.filter((pair): pair is [string, string] => typeof pair[1] === 'string');
}

async function writeAllStorage(pairs: [string, string][]) {
  await AsyncStorage.clear();
  for (let index = 0; index < pairs.length; index += STORAGE_BATCH) {
    await AsyncStorage.multiSet(pairs.slice(index, index + STORAGE_BATCH));
  }
}

export function backupCounts(storage: BackupManifest['storage']) {
  const pairs = new Map(storage);
  let registry;
  try { registry = readProjects(pairs.get(PROJECTS_KEY) ?? null); }
  catch { throw new BackupFormatError('工地清單不完整，請重新匯出。'); }
  const ids = new Set(registry.sites.map(s => s.id));
  let reports = 0, drafts = 0, unreadable = 0;
  for (const [fullKey, value] of storage) {
    let key = fullKey;
    if (key.startsWith(SITE_PREFIX)) {
      const [id, ...rest] = key.slice(SITE_PREFIX.length).split('/');
      key = rest.join('/');
      if (!ids.has(id) || id === ORIGINAL || !key || key === PROJECTS_KEY || key.startsWith(SITE_PREFIX))
        throw new BackupFormatError('有資料找不到所屬工地，請檢查工地清單。');
    }
    if (key.startsWith('@site_daily_report/report/v1/')) {
      let data;
      try { data = JSON.parse(value)?.data; } catch { /* 保留讀不到的原始記錄以便救援 */ }
      if ((!data?.snapshot && !data?.draft) || key !== '@site_daily_report/report/v1/' + data.id) {
        unreadable++;
        continue;
      }
      if (data?.snapshot) reports++;
      if (data?.draft) drafts++;
    }
  }
  return { sites: ids.size, reports, drafts, unreadable };
}

export type CreatedBackup = { file: File; fileCount: number; bytes: number };

/** Writes a backup file to the cache folder. */
export async function createBackup(onProgress: ProgressCallback): Promise<CreatedBackup> {
  onProgress({ message: '正在整理資料…', done: 0, total: 0 });
  await flushBeforeTransfer();
  const storage = await readAllStorage();
  backupCounts(storage);
  const localFiles = listDocumentFiles();
  const entries: BackupFileEntry[] = localFiles.map(({ file, path }) => ({ path, size: file.size }));
  const manifest: BackupManifest = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt: new Date().toISOString(),
    app: { version: Constants.expoConfig?.version ?? null, platform: Platform.OS },
    documentRoot: Paths.document.uri,
    storage,
    files: entries,
  };
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const expectedLength = expectedBackupLength(manifestBytes.length, entries);
  if (Paths.availableDiskSpace < expectedLength + 50 * 1024 * 1024) {
    throw new Error('手機剩餘空間不足，無法建立備份檔。請先清出空間再試。');
  }

  const folder = new Directory(Paths.cache, 'backups');
  if (folder.exists) folder.delete();
  folder.create({ intermediates: true });
  const output = new File(folder, backupFileName(new Date()));
  output.create();

  const handle = output.open();
  try {
    handle.writeBytes(encodeBackupHeader(manifestBytes.length));
    handle.writeBytes(manifestBytes);
    for (let index = 0; index < localFiles.length; index += 1) {
      const { file, path } = localFiles[index];
      const size = entries[index].size;
      onProgress({ message: `正在打包檔案 ${index + 1}/${localFiles.length}`, done: index, total: localFiles.length });
      const source = file.open();
      try {
        await copyBytes((length) => source.readBytes(length), (bytes) => handle.writeBytes(bytes), size, path);
      } finally {
        source.close();
      }
      await yieldToUi();
    }
  } catch (error) {
    handle.close();
    if (output.exists) output.delete();
    throw error;
  }
  handle.close();

  if (output.size !== expectedLength) {
    output.delete();
    throw new Error('備份檔寫入不完整，請再試一次。');
  }
  onProgress({ message: '備份檔已建立', done: localFiles.length, total: localFiles.length });
  return { file: output, fileCount: localFiles.length, bytes: expectedLength };
}

export async function shareBackup(file: File) {
  if (!(await Sharing.isAvailableAsync())) throw new Error('這支手機無法開啟分享選單。');
  await Sharing.shareAsync(file.uri, {
    mimeType: 'application/octet-stream',
    UTI: 'public.data',
    dialogTitle: '儲存工地管理備份檔',
  });
}

export type OpenedBackup = {
  file: File;
  manifest: BackupManifest;
  dataOffset: number;
  fileBytes: number;
};

/** Lets the user pick a backup file and checks it before anything is changed. */
export async function pickBackup(): Promise<OpenedBackup | null> {
  const result = await DocumentPicker.getDocumentAsync({ type: '*/*', copyToCacheDirectory: true, multiple: false });
  if (result.canceled || !result.assets?.[0]?.uri) return null;
  const file = new File(result.assets[0].uri);
  try {
    return readBackup(file);
  } catch (error) {
    if (file.exists) file.delete();
    throw error;
  }
}

function readBackup(file: File): OpenedBackup {
  const handle = file.open();
  try {
    const manifestLength = decodeBackupHeader(handle.readBytes(BACKUP_HEADER_BYTES));
    const manifestBytes = handle.readBytes(manifestLength);
    if (manifestBytes.length !== manifestLength) throw new BackupFormatError('備份檔內容不完整。');
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(manifestBytes));
    } catch {
      throw new BackupFormatError('備份檔內容已損毀。');
    }
    const manifest = parseBackupManifest(raw);
    backupCounts(manifest.storage);
    if (file.size !== expectedBackupLength(manifestLength, manifest.files)) {
      throw new BackupFormatError('備份檔不完整，可能在傳送時被截斷。請重新匯出一次。');
    }
    return {
      file,
      manifest,
      dataOffset: BACKUP_HEADER_BYTES + manifestLength,
      fileBytes: totalFileBytes(manifest.files),
    };
  } finally {
    handle.close();
  }
}

export function discardPickedBackup(backup: OpenedBackup) {
  if (backup.file.exists) backup.file.delete();
}

function topLevelEntries(): (File | Directory)[] {
  return Paths.document.list().filter((entry) => !entry.name.startsWith('.'));
}

/**
 * Replaces all app data with the backup's.
 *
 * Steps, so a failure part-way leaves the current data in place:
 * 1. Copy every file out of the backup into a hidden staging folder.
 * 2. Move the current Documents entries aside, and the staged ones in.
 * 3. Replace AsyncStorage.
 * If step 2 or 3 fails, everything is moved and written back.
 */
export async function restoreBackup(backup: OpenedBackup, onProgress: ProgressCallback): Promise<void> {
  const { manifest } = backup;
  if (Paths.availableDiskSpace < backup.fileBytes + 50 * 1024 * 1024) {
    throw new Error('手機剩餘空間不足，無法還原這個備份。請先清出空間再試。');
  }

  const root = Paths.document;
  const staging = new Directory(root, STAGING_FOLDER);
  const previous = new Directory(root, PREVIOUS_FOLDER);
  if (previous.exists && previous.list().length) throw new Error('上一次還原未完成，已保留舊檔案。請勿移除 App，先聯絡支援。');
  backupCounts(manifest.storage);
  if (staging.exists) staging.delete();
  if (previous.exists) previous.delete();
  staging.create();

  // 1. Extract into staging.
  try {
    const handle = backup.file.open();
    try {
      handle.offset = backup.dataOffset;
      for (let index = 0; index < manifest.files.length; index += 1) {
        const entry = manifest.files[index];
        onProgress({ message: `正在還原檔案 ${index + 1}/${manifest.files.length}`, done: index, total: manifest.files.length });
        const segments = entry.path.split('/');
        const name = segments.pop() as string;
        const parent = segments.length ? new Directory(staging, ...segments) : staging;
        if (!parent.exists) parent.create({ intermediates: true });
        const target = new File(parent, name);
        target.create();
        const output = target.open();
        try {
          await copyBytes((length) => handle.readBytes(length), (bytes) => output.writeBytes(bytes), entry.size, entry.path);
        } finally {
          output.close();
        }
        await yieldToUi();
      }
    } finally {
      handle.close();
    }
  } catch (error) {
    if (staging.exists) staging.delete();
    throw error;
  }

  // 2. Prepare records before moving any live files.
  await flushBeforeTransfer();
  const currentStorage = await readAllStorage(true);
  const restoredStorage = [
    ...manifest.storage
      .filter(([key]) => !DEVICE_ONLY_KEYS.has(key))
      .map(([key, value]) => [key, rewriteDocumentRoot(value, manifest.documentRoot, root.uri)] as [string, string]),
    ...currentStorage.filter(([key]) => DEVICE_ONLY_KEYS.has(key)),
  ];
  let evacuated = false;
  onProgress({ message: '正在套用備份…', done: manifest.files.length, total: manifest.files.length });
  const moveBack = () => {
    // A failed move of the originals can leave some of them in place.
    if (evacuated) for (const entry of topLevelEntries()) entry.delete();
    if (previous.exists) for (const entry of previous.list()) entry.move(root);
  };
  previous.create();
  try {
    for (const entry of topLevelEntries()) entry.move(previous);
    evacuated = true;
    for (const entry of staging.list()) entry.move(root);
  } catch (error) {
    moveBack();
    if (staging.exists) staging.delete();
    if (previous.exists) previous.delete();
    throw error;
  }

  // 3. Replace records only after the files are in place.
  try {
    await writeAllStorage(restoredStorage);
  } catch (error) {
    const recovered = await writeAllStorage(currentStorage).then(() => true, () => false);
    moveBack();
    if (staging.exists) staging.delete();
    if (previous.exists) previous.delete();
    if (!recovered) throw new Error('還原中斷，原始紀錄可能不完整。請保留備份檔並聯絡支援。');
    throw error;
  }

  if (staging.exists) staging.delete();
  if (previous.exists) previous.delete();
  discardPickedBackup(backup);
  onProgress({ message: '還原完成', done: manifest.files.length, total: manifest.files.length });
}

/** Restarts the app so every screen reloads the restored data. */
export { reloadApp };
