/**
 * 水平儀的角度計算（純函式，方便測試）。
 *
 * 輸入是「往下的重力方向」在手機上的分量：
 * x 往手機右邊、y 往手機上方、z 從螢幕往外（朝向使用者）。
 */
export type Vector3 = { x: number; y: number; z: number };
export type LevelMode = 'flat' | 'standing';
export type LevelCalibration = { flatX: number; flatY: number; standing: number };

export type FlatReading = {
  mode: 'flat';
  /** 左右傾斜（右邊低為正） */
  x: number;
  /** 前後傾斜（手機上緣低為正） */
  y: number;
  /** 整體傾斜 */
  tilt: number;
  /** 氣泡位置，-1～1，往高的那一邊跑 */
  bubble: { x: number; y: number };
  level: boolean;
};

export type StandingReading = {
  mode: 'standing';
  /** 和最近的水平／垂直差幾度（順時針為正） */
  angle: number;
  /** 真正水平線在螢幕上要轉幾度 */
  horizon: number;
  /** 文字要轉幾度才會正著給人看 */
  upright: number;
  level: boolean;
};

export type LevelReading = FlatReading | StandingReading;

export const EMPTY_CALIBRATION: LevelCalibration = { flatX: 0, flatY: 0, standing: 0 };
/** 差這麼多度以內算水平 */
export const LEVEL_TOLERANCE = 0.5;
/** 氣泡跑到圓框邊緣代表傾斜幾度 */
export const BUBBLE_RANGE = 10;

const DEGREES = 180 / Math.PI;

/** iPhone 給的是往下的重力；Android 給的是往上的反作用力，統一成往下 */
export function downVector(raw: Vector3, platform: string): Vector3 {
  return platform === 'android' ? { x: -raw.x, y: -raw.y, z: -raw.z } : { x: raw.x, y: raw.y, z: raw.z };
}

/** 平放程度：1 = 螢幕朝上平放，0 = 立起來 */
export function flatness(down: Vector3) {
  const length = Math.hypot(down.x, down.y, down.z);
  return length > 0 ? -down.z / length : 0;
}

/** 自動判斷平放或立起；中間地帶維持原本的模式，避免一直跳來跳去 */
export function levelMode(down: Vector3, previous: LevelMode): LevelMode {
  const value = flatness(down);
  if (value > 0.82) return 'flat';
  if (value < 0.7) return 'standing';
  return previous;
}

export function rawAngles(down: Vector3) {
  const theta = Math.atan2(down.x, -down.y) * DEGREES;
  const turn = Math.round(theta / 90);
  return {
    flatX: Math.atan2(down.x, -down.z) * DEGREES,
    flatY: Math.atan2(down.y, -down.z) * DEGREES,
    turn,
    standing: theta - turn * 90,
  };
}

export function readLevel(down: Vector3, mode: LevelMode, calibration: LevelCalibration = EMPTY_CALIBRATION): LevelReading {
  const raw = rawAngles(down);
  if (mode === 'flat') {
    const x = raw.flatX - calibration.flatX;
    const y = raw.flatY - calibration.flatY;
    const span = Math.hypot(x, y) / BUBBLE_RANGE;
    const scale = span > 1 ? 1 / span : 1;
    return {
      mode, x, y, tilt: Math.hypot(x, y),
      bubble: { x: (-x / BUBBLE_RANGE) * scale, y: (y / BUBBLE_RANGE) * scale },
      level: Math.abs(x) < LEVEL_TOLERANCE && Math.abs(y) < LEVEL_TOLERANCE,
    };
  }
  const angle = raw.standing - calibration.standing;
  return {
    mode, angle,
    horizon: -(raw.turn * 90 + angle),
    upright: -raw.turn * 90,
    level: Math.abs(angle) < LEVEL_TOLERANCE,
  };
}

/** 以目前的擺放當作水平（歸零） */
export function zeroCalibration(down: Vector3, mode: LevelMode, current: LevelCalibration): LevelCalibration {
  const raw = rawAngles(down);
  return mode === 'flat'
    ? { ...current, flatX: raw.flatX, flatY: raw.flatY }
    : { ...current, standing: raw.standing };
}

export function isCalibrated(calibration: LevelCalibration) {
  return calibration.flatX !== 0 || calibration.flatY !== 0 || calibration.standing !== 0;
}

export function parseCalibration(value: unknown): LevelCalibration {
  if (!value || typeof value !== 'object') return EMPTY_CALIBRATION;
  const item = value as Record<string, unknown>;
  const angle = (key: string) => {
    const number = Number(item[key]);
    return Number.isFinite(number) && Math.abs(number) <= 45 ? number : 0;
  };
  return { flatX: angle('flatX'), flatY: angle('flatY'), standing: angle('standing') };
}

export function formatDegrees(value: number) {
  const size = Math.abs(value);
  return (size < 0.05 ? 0 : size).toFixed(1) + '°';
}

/** 坡度（%）與每公尺高差（mm） */
export function slopeOf(degrees: number) {
  const ratio = Math.tan(Math.min(89, Math.abs(degrees)) / DEGREES);
  return { percent: ratio * 100, perMetre: ratio * 1000 };
}

export function formatSlope(degrees: number) {
  const { percent, perMetre } = slopeOf(degrees);
  const mm = perMetre < 10 ? perMetre.toFixed(1) : Math.round(perMetre).toString();
  return `坡度 ${percent.toFixed(1)}%・每公尺差 ${mm} mm`;
}
