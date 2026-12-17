/**
 * 材料管控「圖面打點」的點位樣式：外框形狀、外框線、寬度、高度、字體。
 * 每個材料各自記住一組；數值都是 840 寬畫布上的像素（畫面縮放時一起縮放）。
 */
export type MaterialPinShape = 'rounded' | 'square' | 'capsule';
export type MaterialPinBorder = 'none' | 'thin' | 'medium' | 'thick';
export type MaterialPinBorderColor = 'white' | 'black';
export type MaterialPinTextColor = 'auto' | 'white' | 'black';

export type MaterialPinStyle = {
  shape: MaterialPinShape;
  border: MaterialPinBorder;
  borderColor: MaterialPinBorderColor;
  width: number;
  height: number;
  fontSize: number;
  bold: boolean;
  textColor: MaterialPinTextColor;
};

export const MATERIAL_PIN_LIMITS = {
  width: { min: 12, max: 200 },
  height: { min: 3, max: 60 },
  fontSize: { min: 3, max: 40 },
} as const;

/** 與原本「點位大小 12」看起來一樣，舊使用者打開不會覺得點位變了。 */
export const DEFAULT_MATERIAL_PIN_STYLE: MaterialPinStyle = {
  shape: 'rounded',
  border: 'thin',
  borderColor: 'white',
  width: 62,
  height: 12,
  fontSize: 9,
  bold: true,
  textColor: 'auto',
};

/** 有缺失的點位：醒目的正紅色底、白字（白底圖面與深色畫面都看得清楚）。 */
export const MATERIAL_ISSUE_PIN_COLOR = '#E0202E';
export const MATERIAL_ISSUE_PIN_TEXT = '#FFFFFF';

export const MATERIAL_PIN_SHAPES: { id: MaterialPinShape; label: string }[] = [
  { id: 'rounded', label: '圓角' },
  { id: 'square', label: '直角' },
  { id: 'capsule', label: '膠囊' },
];
export const MATERIAL_PIN_BORDERS: { id: MaterialPinBorder; label: string }[] = [
  { id: 'none', label: '無' },
  { id: 'thin', label: '細' },
  { id: 'medium', label: '中' },
  { id: 'thick', label: '粗' },
];
export const MATERIAL_PIN_BORDER_COLORS: { id: MaterialPinBorderColor; label: string }[] = [
  { id: 'white', label: '白色' },
  { id: 'black', label: '黑色' },
];
export const MATERIAL_PIN_TEXT_COLORS: { id: MaterialPinTextColor; label: string }[] = [
  { id: 'auto', label: '自動' },
  { id: 'white', label: '白色' },
  { id: 'black', label: '黑色' },
];

const BORDER_WIDTH: Record<MaterialPinBorder, number> = { none: 0, thin: 1, medium: 2, thick: 3 };

const pick = <T extends string>(value: unknown, options: readonly { id: T }[], fallback: T): T =>
  options.some((option) => option.id === value) ? (value as T) : fallback;

const clampNumber = (value: unknown, limit: { min: number; max: number }, fallback: number) =>
  typeof value === 'number' && Number.isFinite(value)
    ? Math.min(limit.max, Math.max(limit.min, Math.round(value)))
    : fallback;

/** 讀取存檔時把任何不合法的值換回預設，避免舊資料或壞資料讓點位消失。 */
export function normalizeMaterialPinStyle(raw: unknown): MaterialPinStyle {
  const value = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const d = DEFAULT_MATERIAL_PIN_STYLE;
  return {
    shape: pick(value.shape, MATERIAL_PIN_SHAPES, d.shape),
    border: pick(value.border, MATERIAL_PIN_BORDERS, d.border),
    borderColor: pick(value.borderColor, MATERIAL_PIN_BORDER_COLORS, d.borderColor),
    width: clampNumber(value.width, MATERIAL_PIN_LIMITS.width, d.width),
    height: clampNumber(value.height, MATERIAL_PIN_LIMITS.height, d.height),
    fontSize: clampNumber(value.fontSize, MATERIAL_PIN_LIMITS.fontSize, d.fontSize),
    bold: typeof value.bold === 'boolean' ? value.bold : d.bold,
    textColor: pick(value.textColor, MATERIAL_PIN_TEXT_COLORS, d.textColor),
  };
}

/** 每個材料一組樣式；沒有設定過的材料用預設值。 */
export function readMaterialPinStyles(raw: unknown): Record<string, MaterialPinStyle> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).map(([id, style]) => [id, normalizeMaterialPinStyle(style)])
  );
}

export type MaterialPinBox = {
  /** 長邊（寬度） */
  long: number;
  /** 短邊（高度） */
  thickness: number;
  radius: number;
  border: number;
  borderColor: string;
  font: number;
  fontWeight: '400' | '700';
  pad: number;
};

/** 把樣式換算成畫點位用的尺寸。 */
export function materialPinBox(style: MaterialPinStyle): MaterialPinBox {
  const long = Math.max(style.width, style.height);
  const thickness = style.height;
  const radius = style.shape === 'square' ? 0
    : style.shape === 'capsule' ? thickness / 2
      : Math.max(1, Math.round(thickness * 0.3));
  const border = BORDER_WIDTH[style.border];
  // 字比點位內部還高會被切掉：最大只到內部高度的九成
  const fitFont = Math.max(2, Math.floor((thickness - border * 2) * 0.9));
  return {
    long,
    thickness,
    radius,
    border,
    borderColor: style.borderColor === 'black' ? '#000000' : '#FFFFFF',
    font: Math.min(style.fontSize, fitFont),
    fontWeight: style.bold ? '700' : '400',
    pad: thickness <= 6 ? 0 : thickness <= 10 ? 1 : 2,
  };
}

/** 點位字色：自動＝跟著進度標籤的字色；有缺失一律白字。 */
export function materialPinTextColor(style: MaterialPinStyle, statusText: string, issue: boolean) {
  if (issue) return MATERIAL_ISSUE_PIN_TEXT;
  if (style.textColor === 'white') return '#FFFFFF';
  if (style.textColor === 'black') return '#000000';
  return statusText;
}
