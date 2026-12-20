/**
 * 免費版、專業版的用量計數：今天用了幾次 AI、這個月語音轉了幾分鐘、建立了幾份 PDF。
 * 存在手機裡；換日、換月自動歸零（台灣時間）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';

import {
  aiQuota, currentUsage, pdfQuota, transcribeQuota, type UsageCounters,
} from '@/constants/pro-plan';
import { ProLimitError, showProUpsell } from './proUpsell';
import { isPro } from './subscription';

const KEY = '@site_usage_quota_v1';

let saved: UsageCounters | null = null;
let loading: Promise<void> | null = null;
let loaded = false;
const listeners = new Set<() => void>();
let snapshot: UsageCounters = currentUsage(null, Date.now());

function refreshSnapshot() {
  snapshot = currentUsage(saved, Date.now());
  listeners.forEach(listener => listener());
}

function ensureLoaded(): Promise<void> {
  if (!loading) {
    loading = AsyncStorage.getItem(KEY)
      .then(raw => { saved = raw ? currentUsage(JSON.parse(raw), Date.now()) : null; })
      .catch(() => { saved = null; })
      .then(() => { loaded = true; })
      .then(refreshSnapshot);
  }
  return loading;
}

async function update(change: (usage: UsageCounters) => UsageCounters) {
  await ensureLoaded();
  saved = change(currentUsage(saved, Date.now()));
  refreshSnapshot();
  await AsyncStorage.setItem(KEY, JSON.stringify(saved)).catch(() => {});
}

export function readUsage(): UsageCounters {
  const now = currentUsage(saved, Date.now());
  if (now.day !== snapshot.day || now.month !== snapshot.month) snapshot = now;
  return snapshot;
}

export function subscribeUsage(listener: () => void) {
  listeners.add(listener);
  void ensureLoaded();
  return () => { listeners.delete(listener); };
}

/** 手機裡的使用次數讀完了沒：還沒讀完時先不要顯示「還剩幾次」，免得數字跳來跳去 */
export function usageLoaded() {
  return loaded;
}

export function useUsage(): UsageCounters {
  return useSyncExternalStore(subscribeUsage, readUsage, readUsage);
}

function limitReached(reason: 'ai' | 'transcribe' | 'pdf', message: string): never {
  const pro = isPro();
  showProUpsell(reason, pro);
  throw new ProLimitError(reason, message);
}

/** 用 AI 之前檢查今天的次數；用完了會顯示提示並丟出 ProLimitError */
export async function assertAiAllowed() {
  await ensureLoaded();
  if (aiQuota(readUsage(), isPro()).left <= 0) limitReached('ai', '今天的 AI 次數用完了。');
}

export function recordAiUse() {
  return update(usage => ({ ...usage, ai: usage.ai + 1 }));
}

/** 語音轉文字之前檢查這個月剩下的分鐘數；這段錄音放不下就顯示提示 */
export async function assertTranscribeAllowed(seconds: number) {
  await ensureLoaded();
  const quota = transcribeQuota(readUsage(), isPro());
  if (quota.left <= 0 || seconds > quota.left) limitReached('transcribe', '這個月的語音轉文字用完了。');
}

export function recordTranscribe(seconds: number) {
  return update(usage => ({ ...usage, transcribeSeconds: usage.transcribeSeconds + Math.max(1, Math.ceil(seconds)) }));
}

/** 建立 PDF 之前檢查；免費版用完了會顯示提示並回傳 false */
export async function pdfAllowed(): Promise<boolean> {
  await ensureLoaded();
  const pro = isPro();
  if (pdfQuota(readUsage(), pro).left > 0) return true;
  showProUpsell('pdf', pro);
  return false;
}

export function recordPdf() {
  return update(usage => ({ ...usage, pdf: usage.pdf + 1 }));
}
