/**
 * 首頁「常用功能」的排列：由左到右、由上到下。手機 2 欄、iPad（寬 700 以上）4 欄。
 * 「自訂常用功能」的拖曳畫面用同樣的排法，使用者看到的順序就是首頁的順序。
 * 這些函式也會在拖曳時（UI 執行緒）用到，所以標成 worklet。
 */
export const FAVORITE_GAP = 12;

export function favoriteColumns(width: number) {
  return width >= 700 ? 4 : 2;
}

/** 第 index 個方塊的左上角位置 */
export function gridSlot(index: number, columns: number, tileWidth: number, tileHeight: number, gap = FAVORITE_GAP) {
  'worklet';
  return { x: (index % columns) * (tileWidth + gap), y: Math.floor(index / columns) * (tileHeight + gap) };
}

/** 方塊左上角拖到 (x, y) 時，它落在第幾格；拖出範圍就停在最前或最後一格 */
export function slotAt(x: number, y: number, count: number, columns: number, tileWidth: number, tileHeight: number,
  gap = FAVORITE_GAP) {
  'worklet';
  if (count <= 0) return 0;
  const column = Math.min(columns - 1, Math.max(0, Math.round(x / (tileWidth + gap))));
  const rows = Math.ceil(count / columns);
  const row = Math.min(rows - 1, Math.max(0, Math.round(y / (tileHeight + gap))));
  return Math.min(count - 1, row * columns + column);
}

/** 把 id 移到第 to 格，其他的依序往前或往後挪一格 */
export function moveId(order: string[], id: string, to: number) {
  'worklet';
  const from = order.indexOf(id);
  if (from < 0 || from === to) return order;
  const next = order.slice();
  next.splice(from, 1);
  next.splice(Math.max(0, Math.min(to, next.length)), 0, id);
  return next;
}

/** 整個方塊區的高度 */
export function gridHeight(count: number, columns: number, tileHeight: number, gap = FAVORITE_GAP) {
  const rows = Math.ceil(count / columns);
  return rows > 0 ? rows * tileHeight + (rows - 1) * gap : 0;
}
