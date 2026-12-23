import AsyncStorage from '@/lib/projectStorage';

/**
 * 很大的資料（例如材料管控的全部編號）：以前每按一下就把整份資料轉成文字存檔，
 * 轉完才輪到畫面更新，資料一多按鈕就會慢半拍，用刷子連續蓋章時更明顯。
 * 改成：畫面先更新，等一下下（wait 毫秒）再存；這段時間內又改了，就只存最後一次。
 * 同一個 key 的每一次寫入都要用這裡，先後順序才不會亂（舊的不會蓋掉新的）。
 */
type Waiter = { resolve: () => void; reject: (error: unknown) => void };
type Entry = { failed?: boolean; value: unknown; timer: ReturnType<typeof setTimeout> | null; waiters: Waiter[]; writing: Promise<void> };

const entries = new Map<string, Entry>();

export function saveJsonSoon(key: string, value: unknown, wait = 150): Promise<void> {
  let entry = entries.get(key);
  if (!entry) {
    entry = { value, timer: null, waiters: [], writing: Promise.resolve() };
    entries.set(key, entry);
  }
  entry.value = value;
  const target = entry;
  const done = new Promise<void>((resolve, reject) => target.waiters.push({ resolve, reject }));
  if (target.timer) clearTimeout(target.timer);
  target.timer = setTimeout(() => { void writeNow(key); }, wait);
  return done;
}

function writeNow(key: string): Promise<void> {
  const entry = entries.get(key);
  if (!entry) return Promise.resolve();
  if (entry.timer) {
    clearTimeout(entry.timer);
    entry.timer = null;
  }
  const waiters = entry.waiters.splice(0);
  if (!waiters.length) return entry.writing;
  const value = entry.value;
  // 一次只寫一份，照順序；寫失敗會告訴等這次存檔的人，但不影響下一次
  entry.writing = entry.writing
    .then(() => AsyncStorage.setItem(key, JSON.stringify(value)))
    .then(() => {
      entry.failed = false;
      waiters.forEach(waiter => waiter.resolve());
    }, error => {
      entry.failed = true;
      waiters.forEach(waiter => waiter.reject(error));
    });
  return entry.writing;
}

/** 馬上把還在等的存檔寫進去（例如 App 要切到背景、要重新讀資料之前） */
export function flushJsonSoon(key?: string): Promise<void> {
  const keys = key ? [key] : [...entries.keys()];
  return Promise.all(keys.map(writeNow)).then(() => undefined);
}

// 切換工地及備份必須等資料寫入成功，否則保留原畫面、允許重試。
export async function flushBeforeTransfer() {
  for (const [key, entry] of entries) {
    if (entry.failed && !entry.timer) await saveJsonSoon(key, entry.value, 0);
  }
  await flushJsonSoon();
  if ([...entries.values()].some(entry => entry.failed || entry.timer)) throw new Error('材料還沒存好，請稍後再試。');
}
