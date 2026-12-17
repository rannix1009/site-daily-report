import AsyncStorage from '@react-native-async-storage/async-storage';

import { MEMO_JOURNAL_MAX_LENGTH, sortJournals, type MemoJournal } from './memoJournalText';

/** 整篇備忘錄存在手機裡（資料備份會一起帶走） */
export const MEMO_JOURNALS_STORAGE_KEY = '@memo_journals';
let writes: Promise<unknown> = Promise.resolve();

export function parseMemoJournals(raw: string | null): MemoJournal[] {
  if (!raw) return [];
  try {
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.flatMap(item => {
      if (!item || typeof item !== 'object') return [];
      const value = item as Partial<MemoJournal>;
      if (typeof value.id !== 'string' || typeof value.date !== 'string') return [];
      const createdAt = typeof value.createdAt === 'number' ? value.createdAt : Date.now();
      return [{
        id: value.id,
        title: typeof value.title === 'string' ? value.title : '',
        date: value.date,
        body: typeof value.body === 'string' ? value.body.slice(0, MEMO_JOURNAL_MAX_LENGTH) : '',
        createdAt,
        updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : createdAt,
      }];
    });
  } catch {
    return [];
  }
}

export async function loadMemoJournals() {
  return sortJournals(parseMemoJournals(await AsyncStorage.getItem(MEMO_JOURNALS_STORAGE_KEY)));
}

/** 一次只寫一個，避免兩個動作同時寫入時互相蓋掉 */
function update(change: (list: MemoJournal[]) => MemoJournal[]) {
  const job = writes.then(async () => {
    const list = change(parseMemoJournals(await AsyncStorage.getItem(MEMO_JOURNALS_STORAGE_KEY)));
    await AsyncStorage.setItem(MEMO_JOURNALS_STORAGE_KEY, JSON.stringify(list));
    return sortJournals(list);
  });
  writes = job.catch(() => undefined);
  return job;
}

export function saveMemoJournal(journal: MemoJournal) {
  return update(list => [journal, ...list.filter(item => item.id !== journal.id)]);
}

export function deleteMemoJournal(id: string) {
  return update(list => list.filter(item => item.id !== id));
}
