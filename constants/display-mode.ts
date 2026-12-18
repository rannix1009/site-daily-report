import { StyleSheet } from 'react-native';

import { readSyncJson, writeSyncJson } from '@/lib/syncStore';

/**
 * 戶外模式：大太陽底下也看得清楚。
 * 字更白更大、底色更黑、按鈕更大。切換後要重新開啟 App 才會套用，
 * 因為顏色和字的大小在 App 一打開時就決定好了。
 */
const FILE = 'display-mode.json';
/** 戶外模式的字放大倍數 */
export const OUTDOOR_TEXT_SCALE = 1.12;

export function readOutdoorMode(): boolean {
  const data = readSyncJson(FILE) as { outdoor?: unknown } | null;
  return data?.outdoor === true;
}

export function saveOutdoorMode(outdoor: boolean) {
  return writeSyncJson(FILE, { outdoor });
}

type StyleMap = Record<string, unknown>;

/** 把一組樣式裡的字放大（行高一起放大，字才不會被切到） */
export function scaleStyleFonts<T>(styles: T, scale: number): T {
  if (!styles || typeof styles !== 'object') return styles;
  const result: StyleMap = {};
  for (const [name, style] of Object.entries(styles as StyleMap)) {
    if (style && typeof style === 'object' && !Array.isArray(style) && typeof (style as StyleMap).fontSize === 'number') {
      const next = { ...(style as StyleMap) };
      next.fontSize = Math.round((next.fontSize as number) * scale * 2) / 2;
      if (typeof next.lineHeight === 'number') next.lineHeight = Math.round(next.lineHeight * scale);
      result[name] = next;
    } else {
      result[name] = style;
    }
  }
  return result as T;
}

let textScaled = false;
/** 戶外模式開著時，讓 App 之後建立的所有樣式字都放大 */
export function enableOutdoorText(scale = OUTDOOR_TEXT_SCALE) {
  if (textScaled) return;
  textScaled = true;
  const sheet = StyleSheet as { create: typeof StyleSheet.create };
  const create = sheet.create;
  sheet.create = (styles => create(scaleStyleFonts(styles, scale))) as typeof StyleSheet.create;
}
