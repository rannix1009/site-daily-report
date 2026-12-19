/**
 * 指北針的方位計算（純函式，方便測試）。
 * 角度一律是「手機上方朝向」，從北方順時針算：0＝北、90＝東、180＝南、270＝西。
 */
export type NorthReference = 'true' | 'magnetic';
export type HeadingSample = { trueHeading: number; magHeading: number; accuracy?: number };
export type Heading = { degrees: number; reference: NorthReference; accuracy: number | null };

const NAMES = ['北', '東北', '東', '東南', '南', '西南', '西', '西北'];

/** 轉成 0～359.x 度 */
export function normalizeDegrees(value: number) {
  const result = value % 360;
  return result < 0 ? result + 360 : result;
}

/** 8 個方位的名字（北、東北、東…） */
export function directionName(degrees: number) {
  return NAMES[Math.round(normalizeDegrees(degrees) / 45) % 8];
}

/** 工地常用的寫法：正北、北偏東 15°、南偏西 30° */
export function quadrantText(degrees: number) {
  const value = Math.round(normalizeDegrees(degrees)) % 360;
  if (value === 0) return '正北';
  if (value === 90) return '正東';
  if (value === 180) return '正南';
  if (value === 270) return '正西';
  if (value < 90) return `北偏東 ${value}°`;
  if (value < 180) return `南偏東 ${180 - value}°`;
  if (value < 270) return `南偏西 ${value - 180}°`;
  return `北偏西 ${360 - value}°`;
}

/** 從 from 轉到 to 最短要轉幾度（-180～180），指針才不會從 359° 繞一大圈到 1° */
export function turnDelta(from: number, to: number) {
  const delta = normalizeDegrees(to - from);
  return delta > 180 ? delta - 360 : delta;
}

/**
 * 依選擇的基準挑真北或磁北。真北要有定位才算得出來（沒有時手機回傳 -1），
 * 這時退回磁北並標示出來。
 */
export function pickHeading(sample: HeadingSample, prefer: NorthReference): Heading | null {
  const accuracy = typeof sample.accuracy === 'number' && Number.isFinite(sample.accuracy) ? sample.accuracy : null;
  const usable = (value: number) => Number.isFinite(value) && value >= 0;
  if (prefer === 'true' && usable(sample.trueHeading)) {
    return { degrees: normalizeDegrees(sample.trueHeading), reference: 'true', accuracy };
  }
  if (usable(sample.magHeading)) return { degrees: normalizeDegrees(sample.magHeading), reference: 'magnetic', accuracy };
  if (usable(sample.trueHeading)) return { degrees: normalizeDegrees(sample.trueHeading), reference: 'true', accuracy };
  return null;
}

/** 手機回報的準確度：3 好、2 普通、1 差、0 不可靠 */
export function accuracyNote(accuracy: number | null) {
  if (accuracy === null || accuracy >= 3) return null;
  if (accuracy === 2) return '方向可能偏差 20～35°';
  return '方向不準';
}

/** 正對北、東、南、西（差 2° 以內）時回傳那個方位，用來輕震一下 */
export function cardinalHit(degrees: number) {
  const value = normalizeDegrees(degrees);
  for (const [name, at] of [['北', 0], ['東', 90], ['南', 180], ['西', 270], ['北', 360]] as const) {
    if (Math.abs(value - at) <= 2) return name;
  }
  return null;
}

const two = (value: number) => String(value).padStart(2, '0');

/** 複製到 LINE 的文字：2026/12/19 10:10 手機朝向 東北 45°（北偏東 45°，真北） */
export function headingCopyText(heading: Heading, now = new Date()) {
  const degrees = Math.round(heading.degrees) % 360;
  const stamp = `${now.getFullYear()}/${two(now.getMonth() + 1)}/${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}`;
  return `${stamp} 手機朝向 ${directionName(degrees)} ${degrees}°（${quadrantText(degrees)}，${heading.reference === 'true' ? '真北' : '磁北'}）`;
}
