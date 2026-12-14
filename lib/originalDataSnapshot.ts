import AsyncStorage from '@react-native-async-storage/async-storage';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

const backupFile = () => new File(Paths.document, 'recovery', 'before-tabs-recovery-v1.json');

export async function readOriginalRecordsForCleanup() {
  if (Platform.OS !== 'ios') return '';
  // If the snapshot cannot be read, let cleanup fail without deleting any files.
  return backupFile().text();
}

// Runs before screens mount, including before any draft or photo-reference migrations.
export async function preserveOriginalRecords() {
  if (Platform.OS !== 'ios') return;
  const directory = new Directory(Paths.document, 'recovery');
  directory.create({ intermediates: true, idempotent: true });
  const backup = backupFile();
  if (backup.exists) return;
  const keys = await AsyncStorage.getAllKeys();
  const entries = await AsyncStorage.multiGet(keys);
  const raw = JSON.stringify({ version: 1, createdAt: new Date().toISOString(), entries });
  const pending = new File(directory, 'pending-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.json');
  try {
    pending.create();
    pending.write(raw);
    if (await pending.text() !== raw) throw new Error('資料快照未完整寫入');
    if (!backup.exists) pending.move(backup);
  } finally {
    // File.move changes the source object's URI to the destination.
    if (pending.uri !== backup.uri && pending.exists) pending.delete();
  }
}
