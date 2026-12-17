/** region：裁剪後留下的範圍，以一開始那張圖為準（0～1）；沒裁剪時沒有 */
export type PhotoSnapshot<T> = {
  uri: string; width: number; height: number; annotations: T[];
  region?: { x: number; y: number; w: number; h: number };
};
type PhotoHistory<T> = { current: PhotoSnapshot<T>; past: PhotoSnapshot<T>[]; future: PhotoSnapshot<T>[] };

export function openPhotoHistory<T>(current: PhotoSnapshot<T>): PhotoHistory<T> {
  return { current, past: [], future: [] };
}

export function recordPhotoEdit<T>(history: PhotoHistory<T>, current: PhotoSnapshot<T>, recordUndo = true): PhotoHistory<T> {
  if (!recordUndo) return { ...history, current };
  return { current, past: [...history.past.slice(-40), history.current], future: [] };
}

export function stepPhotoHistory<T>(history: PhotoHistory<T>, direction: 'undo' | 'redo'): PhotoHistory<T> {
  if (direction === 'undo') {
    const current = history.past.at(-1);
    return current ? { current, past: history.past.slice(0, -1), future: [history.current, ...history.future] } : history;
  }
  const [current, ...future] = history.future;
  return current ? { current, past: [...history.past, history.current], future } : history;
}
