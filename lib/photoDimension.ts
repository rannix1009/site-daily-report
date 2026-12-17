/** 照片／PDF 上「尺寸標註」用的換算（純函式，方便測試） */
export type DimensionUnit = 'mm' | 'cm' | 'm';
export const DIMENSION_UNITS: DimensionUnit[] = ['mm', 'cm', 'm'];

type Point = { x: number; y: number };
const MILLIMETRES: Record<DimensionUnit, number> = { mm: 1, cm: 10, m: 1000 };

export function isDimensionUnit(value: unknown): value is DimensionUnit {
  return value === 'mm' || value === 'cm' || value === 'm';
}

/** 讀使用者輸入的數字（可以有千分位逗號）；不是正數就回傳 null */
export function parseDimensionValue(text: string | undefined) {
  const cleaned = String(text ?? '').replace(/[,，\s]/g, '').replace(/[．。]/g, '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const value = Number(cleaned);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** 數字依單位取適當的小數位數 */
export function formatDimensionNumber(value: number, unit: DimensionUnit) {
  const digits = unit === 'mm' ? 0 : unit === 'cm' ? (value >= 100 ? 0 : 1) : 2;
  return Number(value.toFixed(digits)).toString();
}

export function dimensionLabel(value: string | undefined, unit: DimensionUnit) {
  const text = String(value ?? '').trim();
  return text ? `${text} ${unit}` : '';
}

/** 線在圖片上的實際長度（用圖片像素算，避免長寬比例不同造成誤差） */
export function dimensionPixels(a: Point, b: Point, width: number, height: number) {
  return Math.hypot((b.x - a.x) * width, (b.y - a.y) * height);
}

/**
 * 依「比例基準線」估算另一條線的長度。
 * 只有兩條線在同一個平面、而且照片沒有斜拍時才會準。
 */
export function estimateDimension(reference: { value: string | undefined; unit: DimensionUnit; pixels: number },
  pixels: number, unit: DimensionUnit) {
  const value = parseDimensionValue(reference.value);
  if (value === null || !(reference.pixels > 0) || !(pixels > 0)) return null;
  const millimetres = value * MILLIMETRES[reference.unit] * pixels / reference.pixels;
  return formatDimensionNumber(millimetres / MILLIMETRES[unit], unit);
}

/** 標籤的旋轉角度：沿著線，但文字不會倒過來 */
export function uprightAngle(a: Point, b: Point, width: number, height: number) {
  const angle = Math.atan2((b.y - a.y) * height, (b.x - a.x) * width) * 180 / Math.PI;
  if (angle > 90) return angle - 180;
  if (angle <= -90) return angle + 180;
  return angle;
}
