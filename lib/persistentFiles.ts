import { Directory, File, Paths } from 'expo-file-system';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { readOriginalRecordsForCleanup } from './originalDataSnapshot';

const folders = [
  'reportPhotos', 'dailyReportPhotos', 'materialPlans', 'materialIssuePhotos', 'todoPhotos', 'voiceLogPhotos', 'pendingRecordings',
  'materialFiles',
] as const;
type MediaFolder = typeof folders[number];

// An iOS update can change the absolute sandbox path. Keep the document-relative part.
export function currentMediaUri(uri: string): string {
  const match = /^file:\/\/.*\/Documents\/([^/]+)\/([^/?#]+)$/.exec(uri);
  if (!match || !folders.some(folder => folder === match[1])) return uri;
  const name = decodeURIComponent(match[2]);
  if (!name || name === '.' || name === '..' || /[/\\\0]/.test(name)) return uri;
  return new File(Paths.document, match[1], name).uri;
}

export function isManagedMediaUri(uri: string, folder: MediaFolder) {
  if (!uri?.startsWith('file://')) return false;
  const file = new File(currentMediaUri(uri));
  return file.parentDirectory.uri.replace(/\/$/, '') === new Directory(Paths.document, folder).uri.replace(/\/$/, '');
}

export async function persistMediaFile(uri: string, folder: MediaFolder, prefix: string) {
  const source = new File(currentMediaUri(uri));
  if (isManagedMediaUri(source.uri, folder) && source.exists) return source.uri;
  const directory = new Directory(Paths.document, folder);
  directory.create({ idempotent: true, intermediates: true });
  const extension = source.extension.match(/^\.[a-z0-9]{1,8}$/i)?.[0] ?? '.jpg';
  const name = prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2) + extension;
  const destination = new File(directory, name);
  source.copy(destination);
  return destination.uri;
}

export async function cleanupUnreferencedManagedMediaFiles(uris: readonly string[]) {
  const candidates = [...new Set(uris.filter(uri => uri && folders.some(folder => isManagedMediaUri(uri, folder))))];
  if (!candidates.length) return;
  const keys = await AsyncStorage.getAllKeys();
  const records = await AsyncStorage.multiGet(keys);
  const original = await readOriginalRecordsForCleanup();
  for (const uri of candidates) {
    const file = new File(currentMediaUri(uri));
    if (original.includes(file.name) || original.includes(encodeURIComponent(file.name))) continue;
    if (records.some(([, raw]) => raw?.includes(file.name) || raw?.includes(encodeURIComponent(file.name)))) continue;
    if (file.exists) file.delete();
  }
}
