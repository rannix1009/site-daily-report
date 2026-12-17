/**
 * 從「整篇備忘錄」帶內容到「工作日誌」：
 * 備忘錄先把內容放在這裡，再打開表單頁；表單頁一出現就拿走，打開工作日誌的 AI 填入。
 */
export type DailyReportHandoff = { text: string; date: string };

let pending: DailyReportHandoff | null = null;

export function handOffToDailyReport(value: DailyReportHandoff) {
  pending = value;
}

/** 拿一次就清掉，避免下次打開表單又跳出來 */
export function takeDailyReportHandoff() {
  const value = pending;
  pending = null;
  return value;
}
