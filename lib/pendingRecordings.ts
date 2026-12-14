import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';
import { currentMediaUri, persistMediaFile } from './persistentFiles';

/**
 * Recordings that could not be turned into text (no signal on site, server busy).
 * The audio is copied into Documents/pendingRecordings so it survives app restarts
 * and backups, and the voice memo screen offers to convert it again.
 */
export const PENDING_RECORDINGS_KEY = 'site-daily-report.pending-recordings.v1';
const MAX_PENDING = 50;

export type PendingRecordingSource = 'home' | 'voice_log';
export type PendingRecording = { id: string; uri: string; createdAt: number; source: PendingRecordingSource };

export const supportsPendingRecordings = Platform.OS !== 'web';

export function parsePendingRecordings(raw: string | null): PendingRecording[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is PendingRecording => !!item && typeof item === 'object'
      && typeof item.id === 'string' && typeof item.uri === 'string' && typeof item.createdAt === 'number'
      && (item.source === 'home' || item.source === 'voice_log'));
  } catch {
    return [];
  }
}

export async function loadPendingRecordings() {
  const items = parsePendingRecordings(await AsyncStorage.getItem(PENDING_RECORDINGS_KEY));
  return items.map(item => ({ ...item, uri: currentMediaUri(item.uri) }));
}

let writes: Promise<unknown> = Promise.resolve();
function update(change: (items: PendingRecording[]) => PendingRecording[]) {
  const task = writes.then(async () => {
    const next = change(parsePendingRecordings(await AsyncStorage.getItem(PENDING_RECORDINGS_KEY)));
    await AsyncStorage.setItem(PENDING_RECORDINGS_KEY, JSON.stringify(next));
    return next;
  });
  writes = task.catch(() => undefined);
  return task;
}

/** Keeps a recording whose transcription failed. Returns null where recordings cannot be kept (web). */
export async function keepPendingRecording(uri: string, source: PendingRecordingSource) {
  if (!supportsPendingRecordings) return null;
  const saved: PendingRecording = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    uri: await persistMediaFile(uri, 'pendingRecordings', 'rec'),
    createdAt: Date.now(),
    source,
  };
  await update(items => [saved, ...items].slice(0, MAX_PENDING));
  return saved;
}

/** Forgets a pending recording and deletes its audio file. */
export async function removePendingRecording(id: string) {
  let removed: PendingRecording | undefined;
  await update(items => items.filter(item => {
    if (item.id !== id) return true;
    removed = item;
    return false;
  }));
  if (!removed) return;
  try {
    const file = new File(currentMediaUri(removed.uri));
    if (file.exists) file.delete();
  } catch (error) {
    console.log('刪除待轉文字錄音失敗', error);
  }
}
