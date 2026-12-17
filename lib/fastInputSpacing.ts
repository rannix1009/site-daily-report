/**
 * 「選項之間加空格」開關（待辦事項、快速輸入、相機回報各自記住自己的設定）：
 * - 開（預設）：C棟 3F 灌漿
 * - 關：C棟3F灌漿（連在一起）
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

/** 待辦事項（沿用原本的名稱，已存的設定不會不見） */
export const TODO_FAST_INPUT_SPACE_KEY = 'todoFastInputSpace_v1';
/** 「快速輸入」分頁 */
export const QUICK_INPUT_SPACE_KEY = 'quickInputSpace_v1';
/** 相機回報 */
export const CAMERA_REPORT_SPACE_KEY = 'cameraReportSpace_v1';

/** 把新點的選項接在目前文字後面 */
export function appendFastInputPiece(current: string, piece: string, spaced: boolean): string {
  if (!current) return piece;
  if (!piece) return current;
  // 開啟空格時，目前文字最後已經有空格或換行（或新的一段開頭就是），就不用再加
  if (spaced && !/\s$/.test(current) && !/^\s/.test(piece)) return `${current} ${piece}`;
  return current + piece;
}

/** 讀取設定；沒存過時預設「開」（和以前一樣有空格） */
export async function loadFastInputSpace(key: string): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(key)) !== 'off';
  } catch {
    return true;
  }
}

export async function saveFastInputSpace(key: string, spaced: boolean): Promise<void> {
  await AsyncStorage.setItem(key, spaced ? 'on' : 'off');
}
