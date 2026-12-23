/**
 * 開發者工具（只有 App 擁有者自己用）：在「設定」最下方的版本文字連點 7 下開啟或關閉。
 * 開啟後設定頁才會出現「AI 用量與成本」（API 費用明細），一般使用者只看到「AI 剩餘次數」。
 * 存在這台手機（不分工地），重新安裝 App 後要再點一次。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

const KEY = '@site_developer_tools_v1';
/** 連點幾下才切換 */
export const DEVELOPER_TAPS = 7;
/** 兩下之間超過這麼久就重新數 */
export const DEVELOPER_TAP_GAP_MS = 1500;

let enabled = false;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(listener => listener());
}

function ensureLoaded() {
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then(value => { enabled = value === '1'; })
      .catch(() => {})
      .then(emit);
  }
  return loading;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  void ensureLoaded();
  return () => { listeners.delete(listener); };
}

const read = () => enabled;

export function useDeveloperTools(): boolean {
  return useSyncExternalStore(subscribe, read, read);
}

export async function setDeveloperTools(on: boolean) {
  await ensureLoaded();
  enabled = on;
  emit();
  await AsyncStorage.setItem(KEY, on ? '1' : '0');
}

/**
 * 數連點：傳回這一下之後的新計數。到 DEVELOPER_TAPS 時傳回 0，並回報要切換。
 * 純函式，方便測試。
 */
export function countDeveloperTap(previous: { count: number; at: number }, now: number) {
  const count = now - previous.at <= DEVELOPER_TAP_GAP_MS ? previous.count + 1 : 1;
  return count >= DEVELOPER_TAPS ? { count: 0, at: now, toggle: true } : { count, at: now, toggle: false };
}
