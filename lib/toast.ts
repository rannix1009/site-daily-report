/**
 * 畫面下方的小提示（例如「已複製」）：出現一下就自己消失，不用按「好」。
 * 由 app/_layout.tsx 裡的 AppToastHost 負責顯示。
 */
export type ToastKind = 'success' | 'error';
export type ToastMessage = { id: number; message: string; kind: ToastKind };
type Listener = (toast: ToastMessage) => void;

const listeners = new Set<Listener>();
let seq = 0;

export function showToast(message: string, kind: ToastKind = 'success') {
  const text = message.trim();
  if (!text) return;
  seq += 1;
  const toast = { id: seq, message: text, kind };
  listeners.forEach(listener => listener(toast));
}

export function subscribeToast(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** 字越多停留越久（約 1.8～4.5 秒） */
export function toastDuration(message: string) {
  return Math.min(4500, 1800 + message.length * 60);
}
