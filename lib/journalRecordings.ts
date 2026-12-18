import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { currentMediaUri, persistMediaFile } from './persistentFiles';

/**
 * 整篇備忘錄裡還沒轉成文字的錄音（高樓層沒網路、伺服器太慢）。
 * 錄音檔複製到 Documents/pendingRecordings，關掉 App 也不會不見，資料備份也會一起帶走。
 * 內文裡用記號（例如「〔錄音 14:05 待轉文字〕」）標出轉好的文字要放的位置。
 */
export const JOURNAL_RECORDINGS_KEY = 'site-daily-report.journal-recordings.v1';

export type JournalRecording = { id: string; journalId: string; uri: string; marker: string; createdAt: number };

export function parseJournalRecordings(raw: string | null): JournalRecording[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is JournalRecording => !!item && typeof item === 'object'
      && typeof item.id === 'string' && typeof item.journalId === 'string' && typeof item.uri === 'string'
      && typeof item.marker === 'string' && typeof item.createdAt === 'number');
  } catch {
    return [];
  }
}

/** 全部的，或某一篇的（照錄音的先後排好） */
export async function loadJournalRecordings(journalId?: string) {
  return parseJournalRecordings(await AsyncStorage.getItem(JOURNAL_RECORDINGS_KEY))
    .filter(item => !journalId || item.journalId === journalId)
    .sort((a, b) => a.createdAt - b.createdAt)
    .map(item => ({ ...item, uri: currentMediaUri(item.uri) }));
}

let writes: Promise<unknown> = Promise.resolve();
function update(change: (items: JournalRecording[]) => JournalRecording[]) {
  const task = writes.then(async () => {
    const next = change(parseJournalRecordings(await AsyncStorage.getItem(JOURNAL_RECORDINGS_KEY)));
    await AsyncStorage.setItem(JOURNAL_RECORDINGS_KEY, JSON.stringify(next));
    return next;
  });
  writes = task.catch(() => undefined);
  return task;
}

/** 把錄音檔存進手機，等有網路再轉成文字 */
export async function keepJournalRecording(uri: string, journalId: string, marker: string) {
  const saved: JournalRecording = {
    id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8),
    journalId,
    marker,
    createdAt: Date.now(),
    // 網頁版只能在這次開著的時候使用
    uri: Platform.OS === 'web' ? uri : await persistMediaFile(uri, 'pendingRecordings', 'journal'),
  };
  await update(items => [...items, saved]);
  return saved;
}

/** 轉好或放棄的錄音：從清單拿掉，並刪除錄音檔 */
export async function removeJournalRecordings(ids: readonly string[]) {
  const removed: JournalRecording[] = [];
  await update(items => items.filter(item => {
    if (!ids.includes(item.id)) return true;
    removed.push(item);
    return false;
  }));
  if (Platform.OS === 'web') return;
  for (const item of removed) {
    try {
      const file = new File(currentMediaUri(item.uri));
      if (file.exists) file.delete();
    } catch (error) {
      console.log('刪除待轉文字錄音失敗', error);
    }
  }
}

/** 刪除整篇備忘錄時，一起刪掉它還沒轉的錄音 */
export async function removeJournalRecordingsOf(journalId: string) {
  const items = await loadJournalRecordings(journalId);
  if (items.length) await removeJournalRecordings(items.map(item => item.id));
}
