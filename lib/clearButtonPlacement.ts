/** 輸入框右邊的叉叉（清除按鈕）上下要放在哪裡 */

/** 樣式裡的數字（padding 這類），讀不到就用預設值 */
const numberOr = (fallback: number, ...values: unknown[]) => {
  for (const value of values) if (typeof value === 'number' && Number.isFinite(value)) return value;
  return fallback;
};

/**
 * - 單行輸入框、或只有一行字高的多行輸入框：放在正中間
 * - 比較高的多行輸入框（文字從上面開始排）：和第一行字對齊
 * height 是輸入框實際的高度（還沒量到時是 0）。
 */
export function clearButtonPlacement(style: Record<string, unknown>, height: number, multiline: boolean,
  center: boolean, buttonSize: number) {
  if (!multiline || center) return { centered: true, top: 0 };
  const fontSize = numberOr(14, style.fontSize);
  const lineHeight = numberOr(Math.round(fontSize * 1.2), style.lineHeight);
  const paddingTop = numberOr(8, style.paddingTop, style.paddingVertical, style.padding);
  const paddingBottom = numberOr(paddingTop, style.paddingBottom, style.paddingVertical, style.padding);
  // 只有一行字高（多留一點誤差）：看起來就是單行的輸入框
  if (height > 0 && height <= paddingTop + paddingBottom + lineHeight * 1.6) return { centered: true, top: 0 };
  return { centered: false, top: paddingTop + lineHeight / 2 - buttonSize / 2 };
}
