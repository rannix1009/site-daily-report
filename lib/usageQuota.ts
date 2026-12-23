/**
 * 免費版及專業版共用同一份用量，升降級時保留當期已使用的額度。
 * 存在手機裡；換日、換週、換月自動歸零（台灣時間）。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useSyncExternalStore } from 'react';

import {
  aiAllowances, currentUsage, pdfQuota, transcribeQuota, type UsageCounters,
} from '@/constants/pro-plan';
import { ProLimitError, showProUpsell } from './proUpsell';
import { validTotals, type AiTotals } from './aiMeter';
import { isPro } from './subscription';

const KEY = '@site_usage_quota_v1';

let saved: UsageCounters | null = null;
let loading: Promise<void> | null = null;
let loaded = false;
let writes: Promise<void> = Promise.resolve();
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
  if (!loaded) await ensureLoaded();
  saved = change(currentUsage(saved, Date.now()));
  refreshSnapshot();
  const value = JSON.stringify(saved);
  writes = writes.then(() => AsyncStorage.setItem(KEY, value)).catch(() => {});
  await writes;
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
  useEffect(() => {
    const timer = setInterval(() => {
      if (currentUsage(saved, Date.now()).day !== snapshot.day) refreshSnapshot();
    }, 30000);
    return () => clearInterval(timer);
  }, []);
  return useSyncExternalStore(subscribeUsage, readUsage, readUsage);
}

type AiBlock = 'ai' | 'aiWeek' | 'aiMonth' | 'transcribe';
export function limitReached(reason: AiBlock): never {
  const pro = isPro();
  showProUpsell(reason, pro);
  throw new ProLimitError(reason, ({
    ai: '今天的 AI 次數已用完，明天恢復。', aiWeek: '本週 AI 次數已用完，週一恢復。',
    aiMonth: '本月文字與圖片用量已滿，下月 1 日恢復。', transcribe: '本月語音餘額不足，下月 1 日恢復。',
  })[reason]);
}

let pendingText = 0, pendingEnhanced = 0, pendingSeconds = 0;

export async function availableAiRequests() {
  await ensureLoaded();
  return Math.max(0, aiAllowances(readUsage(), isPro()).available - pendingText);
}

function checkChat() {
  const info = aiAllowances(readUsage(), isPro());
  if (info.blocked) limitReached(info.blocked);
  if (info.available <= pendingText) throw new Error('其他 AI 工作仍在進行中，請稍候。');
  return info;
}

export async function assertAiAllowed() {
  await ensureLoaded();
  checkChat();
}

function checkAudio(seconds: number) {
  const quota = transcribeQuota(readUsage(), isPro());
  if (!Number.isSafeInteger(seconds) || seconds <= 0) throw new Error('無法判斷錄音長度。');
  if (seconds > quota.left) limitReached('transcribe');
  if (seconds + pendingSeconds > quota.left) throw new Error('其他語音仍在處理中，請稍候。');
}

export async function assertTranscribeAllowed(seconds: number) {
  await ensureLoaded();
  checkAudio(seconds);
}

/** 同步保留最後一個名額，以免兩次連點都通過。成功後依伺服器實際採用的模型計數。 */
export function reserveAiUse(seconds: number | null, wantsEnhancement: boolean) {
  const before = readUsage();
  let enhanced = false;
  if (seconds === null) {
    const info = checkChat();
    enhanced = wantsEnhancement && info.enhanced.left > pendingEnhanced;
    pendingText++;
    if (enhanced) pendingEnhanced++;
  } else {
    checkAudio(seconds);
    pendingSeconds += seconds;
  }
  let settled = false;
  function release() {
    if (settled) return false;
    settled = true;
    if (seconds === null) pendingText--;
    else pendingSeconds -= seconds;
    if (enhanced) pendingEnhanced--;
    return true;
  }
  return { enhanced, release, async commit(header: string | null, usedEnhanced: boolean) {
    if (!release()) return;
    let row: AiTotals | undefined;
    try {
      const value = header ? JSON.parse(header) : null;
      if (validTotals(value)) row = value;
    } catch { /* 舊端點沒有用量，仍計次 */ }
    await update(usage => {
      if (seconds !== null) {
        if (before.month === usage.month) usage.transcribeSeconds += row?.seconds || seconds;
      } else {
        if (before.day === usage.day) usage.ai++;
        if (before.week === usage.week) {
          usage.weeklyAi++;
          if (usedEnhanced) usage.enhanced++;
        }
        if (before.month === usage.month) usage.chatNanoUsd += row?.nanoUsd ?? 0;
      }
      return usage;
    });
  } };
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
