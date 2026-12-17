/**
 * 待辦事項「快速輸入」：點選項時，選項和選項之間要不要自動加空格。
 * - 開（預設）：C棟 3F 灌漿
 * - 關：C棟3F灌漿（連在一起）
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export const TODO_FAST_INPUT_SPACE_KEY = 'todoFastInputSpace_v1';

/** 把新點的選項接在目前文字後面 */
export function appendFastInputPiece(current: string, piece: string, spaced: boolean): string {
  if (!current) return piece;
  if (!piece) return current;
  // 開啟空格時，目前文字最後已經有空格或換行，就不用再加
  if (spaced && !/\s$/.test(current)) return `${current} ${piece}`;
  return current + piece;
}

/** 讀取設定；沒存過時預設「開」（和以前一樣有空格） */
export async function loadTodoFastInputSpace(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(TODO_FAST_INPUT_SPACE_KEY)) !== 'off';
  } catch {
    return true;
  }
}

export async function saveTodoFastInputSpace(spaced: boolean): Promise<void> {
  await AsyncStorage.setItem(TODO_FAST_INPUT_SPACE_KEY, spaced ? 'on' : 'off');
}
