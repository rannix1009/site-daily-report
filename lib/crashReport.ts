import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import { Platform } from 'react-native';

import { proxyAuthorizationHeaders, proxyUrl } from './aiProxy';
import { readSyncJson, writeSyncJson } from './syncStore';

/**
 * 錯誤回報：App 出錯或當掉時，把「哪個畫面、哪裡出錯」記在手機上，
 * 有網路時再傳給開發者的伺服器，讓開發者知道要修哪裡。
 * 不會包含日報、待辦、照片、錄音等內容。
 */
export type CrashSource = 'crash' | 'screen' | 'promise';
export type CrashReport = {
  id: string;
  at: number;
  message: string;
  stack: string;
  fatal: boolean;
  source: CrashSource;
  screen: string;
  app: string;
  platform: string;
  /** 同樣的錯誤短時間內又發生幾次 */
  count: number;
  sent: boolean;
};
type CrashStore = { send: boolean; reports: CrashReport[] };

const FILE = 'crash-reports.json';
export const MAX_CRASH_REPORTS = 20;
const MAX_MESSAGE = 300;
const MAX_STACK_LINES = 25;
const MAX_STACK = 3000;
const SAME_ERROR_WINDOW = 10 * 60 * 1000;

let currentScreen = '';
/** 記下目前在哪個畫面，出錯時一起寫進紀錄 */
export function setCrashScreen(screen: string) {
  currentScreen = screen.slice(0, 80);
}

function errorParts(error: unknown) {
  if (error instanceof Error) return { message: error.name + ': ' + error.message, stack: error.stack ?? '' };
  if (typeof error === 'string') return { message: error, stack: '' };
  try {
    return { message: JSON.stringify(error) ?? String(error), stack: '' };
  } catch {
    return { message: String(error), stack: '' };
  }
}

export function buildCrashReport(error: unknown, info: { fatal: boolean; source: CrashSource; screen?: string; app?: string; platform?: string },
  now = Date.now()): CrashReport {
  const { message, stack } = errorParts(error);
  return {
    id: now.toString(36) + Math.random().toString(36).slice(2, 7),
    at: now,
    message: message.replace(/\s+/g, ' ').trim().slice(0, MAX_MESSAGE) || '未知錯誤',
    stack: stack.split('\n').slice(0, MAX_STACK_LINES).join('\n').slice(0, MAX_STACK),
    fatal: info.fatal,
    source: info.source,
    screen: info.screen ?? '',
    app: info.app ?? '',
    platform: info.platform ?? '',
    count: 1,
    sent: false,
  };
}

/** 加進紀錄：同樣的錯誤 10 分鐘內重複出現只算次數；最多留 20 筆 */
export function addCrashReport(reports: readonly CrashReport[], report: CrashReport): CrashReport[] {
  const firstLine = (value: CrashReport) => value.message + '|' + value.stack.split('\n')[1];
  const same = reports.find(item => firstLine(item) === firstLine(report) && report.at - item.at < SAME_ERROR_WINDOW);
  if (same) {
    return reports.map(item => item === same
      ? { ...item, count: item.count + 1, fatal: item.fatal || report.fatal, at: report.at, sent: false }
      : item);
  }
  return [report, ...reports].slice(0, MAX_CRASH_REPORTS);
}

function validReport(value: unknown): value is CrashReport {
  const item = value as CrashReport;
  return !!item && typeof item === 'object' && typeof item.id === 'string' && typeof item.at === 'number'
    && typeof item.message === 'string' && typeof item.stack === 'string';
}

function readStore(): CrashStore {
  const data = readSyncJson(FILE) as Partial<CrashStore> | null;
  return {
    send: data?.send !== false,
    reports: Array.isArray(data?.reports) ? data.reports.filter(validReport) : [],
  };
}

const listeners = new Set<() => void>();
function writeStore(store: CrashStore) {
  writeSyncJson(FILE, store);
  listeners.forEach(listener => listener());
}

export function subscribeCrashReports(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function readCrashReports() {
  return readStore();
}

export function setCrashReportSending(send: boolean) {
  writeStore({ ...readStore(), send });
  if (send) void flushCrashReports();
}

export function clearCrashReports() {
  writeStore({ ...readStore(), reports: [] });
}

function appVersion() {
  const version = Constants.expoConfig?.version ?? '';
  const update = Updates.updateId ? ' / ' + Updates.updateId.slice(0, 8) : '';
  return version + update;
}

/** 出錯時呼叫：馬上存在手機上（就算 App 接著關掉也不會遺失），之後再傳送 */
export function recordCrash(error: unknown, info: { fatal: boolean; source: CrashSource }) {
  try {
    const report = buildCrashReport(error, {
      ...info, screen: currentScreen, app: appVersion(), platform: Platform.OS + ' ' + String(Platform.Version ?? ''),
    });
    const store = readStore();
    writeStore({ ...store, reports: addCrashReport(store.reports, report) });
    if (!info.fatal) setTimeout(() => void flushCrashReports(), 1000);
  } catch {
    // 記錄錯誤本身絕對不能再讓 App 出錯
  }
}

let flushing = false;
/** 把還沒傳出去的錯誤紀錄傳給開發者（一次最多 5 筆）；伺服器還沒準備好就先留著下次再傳 */
export async function flushCrashReports() {
  if (flushing) return;
  const store = readStore();
  if (!store.send) return;
  const pending = store.reports.filter(item => !item.sent).slice(0, 5);
  if (!pending.length) return;
  flushing = true;
  const sent = new Set<string>();
  try {
    for (const report of pending) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 10000);
      try {
        const { sent: _sent, ...body } = report;
        const response = await fetch(proxyUrl('/api/crash-report'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...proxyAuthorizationHeaders() },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        if (!response.ok) break;
        sent.add(report.id);
      } catch {
        break;
      } finally {
        clearTimeout(timer);
      }
    }
  } finally {
    flushing = false;
    if (sent.size) {
      const latest = readStore();
      writeStore({ ...latest, reports: latest.reports.map(item => sent.has(item.id) ? { ...item, sent: true } : item) });
    }
  }
}

/** 複製給開發者看的文字 */
export function crashReportsText(reports: readonly CrashReport[]) {
  return reports.map(item => [
    new Date(item.at).toLocaleString('zh-TW', { hourCycle: 'h23' }) + (item.count > 1 ? `（${item.count} 次）` : '')
      + (item.fatal ? '［App 關閉］' : ''),
    '畫面：' + (item.screen || '—') + '　版本：' + item.app + '　' + item.platform,
    item.message,
    item.stack,
  ].filter(Boolean).join('\n')).join('\n\n----\n\n');
}

let installed = false;
type GlobalErrorUtils = {
  getGlobalHandler?: () => ((error: unknown, isFatal?: boolean) => void) | undefined;
  setGlobalHandler?: (handler: (error: unknown, isFatal?: boolean) => void) => void;
};

/** App 一打開就裝好：抓沒有被處理到的錯誤 */
export function installCrashReporting() {
  if (installed) return;
  installed = true;
  const errorUtils = (globalThis as { ErrorUtils?: GlobalErrorUtils }).ErrorUtils;
  if (errorUtils?.setGlobalHandler) {
    const previous = errorUtils.getGlobalHandler?.();
    errorUtils.setGlobalHandler((error, isFatal) => {
      recordCrash(error, { fatal: !!isFatal, source: 'crash' });
      previous?.(error, isFatal);
    });
  }
  const web = Platform.OS === 'web' ? (globalThis as { addEventListener?: Window['addEventListener'] }) : null;
  web?.addEventListener?.('error', event => recordCrash((event as ErrorEvent).error ?? (event as ErrorEvent).message,
    { fatal: false, source: 'crash' }));
  web?.addEventListener?.('unhandledrejection', event => recordCrash((event as PromiseRejectionEvent).reason,
    { fatal: false, source: 'promise' }));
  // 上次當掉時還沒傳出去的紀錄，等 App 開好之後再傳
  setTimeout(() => void flushCrashReports(), 5000);
}
