/**
 * 整篇備忘錄：不用存檔也能用的小工具（標題、日期、預覽、搜尋、插入文字、AI 回覆）。
 * 這個檔案不碰手機的儲存空間，方便測試。
 */
export type MemoJournal = {
  id: string;
  /** 使用者自己取的名稱；空白時顯示預設名稱「12月17日 備忘錄」 */
  title: string;
  /** 這篇是哪一天的事，YYYY-MM-DD */
  date: string;
  body: string;
  createdAt: number;
  updatedAt: number;
};

/** 一篇最多幾個字（太長手機打字會變慢，AI 也一次處理不完） */
export const MEMO_JOURNAL_MAX_LENGTH = 20000;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function dateParts(date: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) return null;
  const [, year, month, day] = match.map(Number);
  const value = new Date(year, month - 1, day);
  return { year, month, day, weekday: WEEKDAYS[value.getDay()] };
}

export function defaultJournalTitle(date: string) {
  const parts = dateParts(date);
  return parts ? `${parts.month}月${parts.day}日 備忘錄` : '備忘錄';
}

export function journalTitle(journal: Pick<MemoJournal, 'title' | 'date'>) {
  return journal.title.trim() || defaultJournalTitle(journal.date);
}

/** 2026/12/17（四） */
export function formatJournalDate(date: string) {
  const parts = dateParts(date);
  return parts ? `${parts.year}/${parts.month}/${parts.day}（${parts.weekday}）` : date;
}

/** 算字數：空白和換行不算 */
export function countJournalChars(body: string) {
  return body.replace(/\s/g, '').length;
}

/** 清單上的預覽：把換行接起來，只取前面一段 */
export function journalPreview(body: string, length = 80) {
  const text = body.replace(/\s+/g, ' ').trim();
  return text.length > length ? text.slice(0, length) + '…' : text;
}

/** 新的在前面：先比日期，同一天再比最後修改時間 */
export function sortJournals(list: MemoJournal[]) {
  return [...list].sort((a, b) => b.date.localeCompare(a.date) || b.updatedAt - a.updatedAt);
}

/** 搜尋名稱、內容和日期；空格分開的每個字都要找得到 */
export function searchJournals(list: MemoJournal[], query: string) {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return list;
  return list.filter(journal => {
    const haystack = [journalTitle(journal), journal.body, journal.date, formatJournalDate(journal.date)].join('\n').toLowerCase();
    return words.every(word => haystack.includes(word));
  });
}

/**
 * 把語音轉好的文字放進內文：放在游標的位置（沒有游標就放最後面），
 * 前後自動補換行，回傳新的內文和游標位置。
 */
export function insertJournalText(body: string, text: string, at?: number | null) {
  const piece = text.trim();
  if (!piece) return { body, cursor: at ?? body.length };
  const position = at == null || at < 0 || at > body.length ? body.length : at;
  const before = body.slice(0, position);
  const after = body.slice(position);
  const lead = before && !before.endsWith('\n') ? '\n' : '';
  const tail = after && !after.startsWith('\n') ? '\n' : '';
  const next = before + lead + piece + tail + after;
  return { body: next, cursor: before.length + lead.length + piece.length };
}

/** AI 整理的回覆：{"title":"…","text":"…"}，也接受沒有包好的純文字 */
export function parseOrganizedJournal(content: string): { title: string; text: string } {
  const fence = String.fromCharCode(96).repeat(3);
  const cleaned = content.replace(new RegExp(fence + '(json)?', 'gi'), '').trim();
  try {
    const data = JSON.parse(cleaned) as { title?: unknown; text?: unknown };
    const text = typeof data.text === 'string' ? data.text.trim() : '';
    if (text) return { title: typeof data.title === 'string' ? data.title.trim().slice(0, 30) : '', text };
  } catch {
    // 不是 JSON：整段當成內文
  }
  return { title: '', text: cleaned.replace(/\*\*/g, '').replace(/^#+\s*/gm, '') };
}

/* ---------- 沒網路時先存起來的錄音 ---------- */

/**
 * 文字裡標出「這裡有一段錄音還沒轉成文字」的記號，例如「〔錄音 14:05 待轉文字〕」。
 * 同一分鐘錄了好幾段時加上（2）（3），不會和內文或其他記號重複。
 */
export function journalRecordingMarker(at: Date, taken: readonly string[]) {
  const time = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  for (let n = 1; ; n += 1) {
    const marker = `〔錄音 ${time}${n > 1 ? `（${n}）` : ''} 待轉文字〕`;
    if (!taken.some(text => text.includes(marker))) return marker;
  }
}

/** 拿掉記號（放棄這段錄音時），連同它自己占的那一行 */
export function removeJournalMarker(body: string, marker: string) {
  const at = body.indexOf(marker);
  if (at < 0) return body;
  let start = at;
  let end = at + marker.length;
  const ownLine = (start === 0 || body[start - 1] === '\n') && (end === body.length || body[end] === '\n');
  if (ownLine) {
    if (end < body.length) end += 1;
    else if (start > 0) start -= 1;
  }
  return body.slice(0, start) + body.slice(end);
}

/** 轉好的文字放回記號的位置；記號被刪掉了就加在最後面；沒有文字就把記號拿掉 */
export function fillJournalRecording(body: string, marker: string, text: string) {
  const piece = text.trim();
  if (!piece) return removeJournalMarker(body, marker);
  const at = body.indexOf(marker);
  if (at < 0) return insertJournalText(body, piece, null).body;
  return body.slice(0, at) + piece + body.slice(at + marker.length);
}

/** 清單卡片上、標題前面的日期：今年的寫「12/18（五）」，別年的加上年份「2025/12/18（四）」 */
export function formatJournalShortDate(date: string, today: string) {
  const parts = dateParts(date);
  if (!parts) return date;
  const year = today.slice(0, 4) === String(parts.year) ? '' : `${parts.year}/`;
  return `${year}${parts.month}/${parts.day}（${parts.weekday}）`;
}
