/**
 * 材料編號相關型別與工具：相機回報 / 快速輸入共用
 *
 * 注意：MATERIAL_CODE_META 在兩個頁面的 unit.max 不同，各自保留。
 */

/** 材料編號類型 */
export type MaterialCodeKind = 'embed' | 'secondary' | 'unit';

/** 方位代碼 */
export type UnitDir = 'N' | 'E' | 'S' | 'W';

export const UNIT_DIRS: UnitDir[] = ['N', 'E', 'S', 'W'];

export const UNIT_DIR_LABEL: Record<UnitDir, string> = {
  N: '北 N',
  E: '東 E',
  S: '南 S',
  W: '西 W',
};

/** 補零到 3 位：1 → '001' */
export const pad3 = (n: number) => String(n).padStart(3, '0');
/** 補零到 2 位：1 → '01' */
export const pad2 = (n: number) => String(n).padStart(2, '0');
/** 夾值 */
export const clampNum = (n: number, min: number, max: number) =>
  Math.min(max, Math.max(min, n));
