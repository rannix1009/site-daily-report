/**
 * 專業版（訂閱）的方案內容與免費版上限。
 *
 * 這個檔案不能 import React Native：測試（tests/pro-plan.test.cjs）直接讀它。
 * 改上限時，記得一起更新 docs/app-store-listing.md 的方案說明與審核備註。
 */

/** App Store Connect 裡建立的訂閱產品代碼（建立後不能改） */
export const PRO_PRODUCT_IDS = {
  monthly: 'com.curtainwall.sitedailyreport2026.pro.monthly',
  yearly: 'com.curtainwall.sitedailyreport2026.pro.yearly',
} as const;

export type ProProductId = typeof PRO_PRODUCT_IDS[keyof typeof PRO_PRODUCT_IDS];

/** 購買頁的排列順序：年訂在前（比較划算） */
export const PRO_PRODUCT_LIST: ProProductId[] = [PRO_PRODUCT_IDS.yearly, PRO_PRODUCT_IDS.monthly];

/** Apple 的標準使用條款（EULA），訂閱 App 必須在購買頁和上架說明放這個連結 */
export const TERMS_OF_USE_URL = 'https://www.apple.com/legal/internet-services/itunes/dev/stdeula/';

/** iPhone 的「訂閱」管理頁 */
export const MANAGE_SUBSCRIPTIONS_URL = 'https://apps.apple.com/account/subscriptions';

export const FREE_LIMITS = {
  /** 施工日報模板數 */
  templates: 1,
  /** 可重新編輯最近幾天的正式日報；不限制查看與分享 */
  historyDays: 30,
  /** 工地影像資料庫照片張數 */
  photos: 200,
  /** 工地影像資料庫每月建立 PDF 份數 */
  pdfPerMonth: 3,
  /** 每天 AI 次數（文字 AI 每次請求算一次） */
  aiPerDay: 3,
  aiPerWeek: 15,
  enhancedPerWeek: 0,
  chatNanoUsdPerMonth: 50_000_000,
  /** 每月語音轉文字分鐘數 */
  transcribeMinutesPerMonth: 10,
} as const;

export const PRO_LIMITS = {
  aiPerDay: 100,
  aiPerWeek: 150,
  enhancedPerWeek: 12,
  chatNanoUsdPerMonth: 1_000_000_000,
  transcribeMinutesPerMonth: 120,
} as const;

/** 文字與圖片按供應商標準費率折算，達門檻後暫停，不會額外收費。 */
export const CHAT_ALLOWANCE_TEXT = `每月文字與圖片按處理量折算，免費版等值 US$${FREE_LIMITS.chatNanoUsdPerMonth / 1e9}，專業版等值 US$${PRO_LIMITS.chatNanoUsdPerMonth / 1e9}。長文和圖片用量較高，次數或用量先達上限就暫停，不另收費。同一訂閱跨裝置共用 AI 額度，手機顯示本機估算。`;

/** 只有專業版能用的功能 */
export type ProFeatureId = 'report_stats' | 'material' | 'forms';

export const PRO_ONLY_FEATURES: Record<ProFeatureId, { title: string; description: string }> = {
  report_stats: {
    title: '出工與進度',
    description: '從日報自動統計每月出工人日、完成數量與估驗，月底不用再自己算。',
  },
  material: {
    title: '材料管控',
    description: '在圖面上打點，追蹤預埋件等材料的進度與缺失。',
  },
  forms: {
    title: '自訂表單',
    description: '匯入自己的表單（PDF、Word 或拍紙本），填好直接輸出 PDF 或列印。',
  },
};

/** 購買頁列出的專業版內容 */
export const PRO_BENEFITS: { icon: string; title: string; detail: string }[] = [
  { icon: 'sparkles-outline', title: `每週最多 ${PRO_LIMITS.aiPerWeek} 次 AI`, detail: `含 ${PRO_LIMITS.enhancedPerWeek} 次自動加強，之後改用一般處理。每天最多 ${PRO_LIMITS.aiPerDay} 次，另有每月用量上限。` },
  { icon: 'mic-outline', title: `語音轉文字每月 ${PRO_LIMITS.transcribeMinutesPerMonth} 分鐘`, detail: `免費版每天 ${FREE_LIMITS.aiPerDay} 次 AI、每週最多 ${FREE_LIMITS.aiPerWeek} 次，語音每月 ${FREE_LIMITS.transcribeMinutesPerMonth} 分鐘。` },
  { icon: 'document-text-outline', title: '施工日報模板不限數量', detail: `可編輯全部歷史日報（免費版 ${FREE_LIMITS.templates} 個模板、最近 ${FREE_LIMITS.historyDays} 天）` },
  { icon: 'images-outline', title: '工地影像資料庫不限張數', detail: `建立 PDF 不限份數（免費版 ${FREE_LIMITS.photos} 張、每月 ${FREE_LIMITS.pdfPerMonth} 份）` },
  { icon: 'people-outline', title: '出工與進度統計', detail: PRO_ONLY_FEATURES.report_stats.description },
  { icon: 'cube-outline', title: '材料管控', detail: PRO_ONLY_FEATURES.material.description },
  { icon: 'file-tray-full-outline', title: '自訂表單', detail: PRO_ONLY_FEATURES.forms.description },
];

const TAIPEI_OFFSET_MS = 8 * 60 * 60 * 1000;

/** 台灣時間的日期，例如 2026-12-20（每天的 AI 次數在台灣時間半夜 12 點重算） */
export function taipeiDayKey(nowMs: number): string {
  return new Date(nowMs + TAIPEI_OFFSET_MS).toISOString().slice(0, 10);
}

/** 台灣時間的月份，例如 2026-12 */
export function taipeiMonthKey(nowMs: number): string {
  return taipeiDayKey(nowMs).slice(0, 7);
}

/** 用台灣當週星期一的日期當作週別，跨年或跨月都不會重算。 */
export function taipeiWeekKey(nowMs: number) {
  const local = new Date(nowMs + TAIPEI_OFFSET_MS);
  local.setUTCDate(local.getUTCDate() - (local.getUTCDay() + 6) % 7);
  return local.toISOString().slice(0, 10);
}

/** 錄音檔大小換算成秒數（App 錄音都是 128 kbps），至少算 1 秒 */
export function audioSecondsFromBytes(bytes: number, bitRate = 128_000): number {
  if (!Number.isFinite(bytes) || bytes <= 0) return 1;
  return Math.max(1, Math.ceil((bytes * 8) / bitRate));
}

export type UsageCounters = {
  day: string;
  ai: number;
  week: string;
  weeklyAi: number;
  enhanced: number;
  chatNanoUsd: number;
  month: string;
  transcribeSeconds: number;
  pdfMonth: string;
  pdf: number;
};

export function emptyUsage(nowMs: number): UsageCounters {
  const day = taipeiDayKey(nowMs);
  const month = day.slice(0, 7);
  return { day, ai: 0, week: taipeiWeekKey(nowMs), weeklyAi: 0, enhanced: 0, chatNanoUsd: 0, month, transcribeSeconds: 0, pdfMonth: month, pdf: 0 };
}

/** 讀出的計數換到今天、這個月：日期不同的就歸零 */
export function currentUsage(saved: Partial<UsageCounters> | null | undefined, nowMs: number): UsageCounters {
  const fresh = emptyUsage(nowMs);
  if (!saved || typeof saved !== 'object') return fresh;
  const count = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0);
  // 舊版只記一天的次數，首度更新保留本週已知的用量。
  const sameWeek = saved.week === fresh.week;
  const previousDay = typeof saved.day === 'string' && saved.day >= fresh.week && saved.day <= fresh.day;
  return {
    day: fresh.day,
    week: fresh.week,
    weeklyAi: sameWeek ? count(saved.weeklyAi) : !saved.week && previousDay ? count(saved.ai) : 0,
    enhanced: sameWeek ? count(saved.enhanced) : 0,
    chatNanoUsd: saved.month === fresh.month ? count(saved.chatNanoUsd) : 0,
    ai: saved.day === fresh.day ? count(saved.ai) : 0,
    month: fresh.month,
    transcribeSeconds: saved.month === fresh.month ? count(saved.transcribeSeconds) : 0,
    pdfMonth: fresh.month,
    pdf: saved.pdfMonth === fresh.month ? count(saved.pdf) : 0,
  };
}

export type Quota = { used: number; limit: number; left: number };

function quota(used: number, limit: number): Quota {
  return { used, limit, left: Math.max(0, limit - used) };
}

export function aiQuota(usage: UsageCounters, pro: boolean): Quota {
  return quota(usage.ai, pro ? PRO_LIMITS.aiPerDay : FREE_LIMITS.aiPerDay);
}

export function aiAllowances(usage: UsageCounters, pro: boolean) {
  const limits = pro ? PRO_LIMITS : FREE_LIMITS;
  const daily = aiQuota(usage, pro);
  const weekly = quota(usage.weeklyAi, limits.aiPerWeek);
  const enhanced = quota(usage.enhanced, limits.enhancedPerWeek);
  const budget = quota(usage.chatNanoUsd, limits.chatNanoUsdPerMonth);
  const blocked = !budget.left ? 'aiMonth' as const : !weekly.left ? 'aiWeek' as const : !daily.left ? 'ai' as const : null;
  return { daily, weekly, enhanced, budget, blocked, available: blocked ? 0 : Math.min(daily.left, weekly.left) };
}

/** 語音轉文字的額度，單位是秒 */
export function transcribeQuota(usage: UsageCounters, pro: boolean): Quota {
  const minutes = pro ? PRO_LIMITS.transcribeMinutesPerMonth : FREE_LIMITS.transcribeMinutesPerMonth;
  return quota(usage.transcribeSeconds, minutes * 60);
}

/** 免費版每月 PDF 份數；專業版不限（limit 是 Infinity） */
export function pdfQuota(usage: UsageCounters, pro: boolean): Quota {
  return quota(usage.pdf, pro ? Infinity : FREE_LIMITS.pdfPerMonth);
}

/** 免費版還能再加入幾張照片；專業版不限 */
export function photosLeft(currentCount: number, pro: boolean): number {
  return pro ? Infinity : Math.max(0, FREE_LIMITS.photos - currentCount);
}

export function canAddTemplate(templateCount: number, pro: boolean): boolean {
  return pro || templateCount < FREE_LIMITS.templates;
}

/** 免費版可重新編輯最近 30 天的歷史日報（日期是 YYYY-MM-DD，看不懂的日期不鎖） */
export function isReportLockedByHistory(reportDate: string, pro: boolean, nowMs: number): boolean {
  if (pro) return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(reportDate);
  if (!match) return false;
  const reportDay = Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const today = Date.parse(taipeiDayKey(nowMs) + 'T00:00:00Z');
  return today - reportDay > FREE_LIMITS.historyDays * 24 * 60 * 60 * 1000;
}

/** 剩下的秒數換成給人看的分鐘，例如「12 分鐘」；不到 1 分鐘顯示「不到 1 分鐘」 */
export function minutesText(seconds: number): string {
  if (seconds <= 0) return '0 分鐘';
  if (seconds < 60) return '不到 1 分鐘';
  return `${Math.floor(seconds / 60)} 分鐘`;
}

export type ProSubscription = {
  /** 'unknown'：還沒確認過（剛安裝、網頁版） */
  status: 'unknown' | 'free' | 'pro';
  productId?: string | null;
  /** 到期時間（毫秒）；沒有資料就是 null */
  expiresAt?: number | null;
  checkedAt?: number;
};

/** 離線時，已確認的專業版在到期後再多給 3 天，避免剛續訂還沒同步就被鎖 */
export const OFFLINE_GRACE_MS = 3 * 24 * 60 * 60 * 1000;

export function isProActive(subscription: ProSubscription | null | undefined, nowMs: number): boolean {
  if (!subscription || subscription.status !== 'pro') return false;
  if (!subscription.expiresAt) return true;
  return subscription.expiresAt + OFFLINE_GRACE_MS > nowMs;
}

/** 「方案」那一列：直接看到今天 AI 還剩幾次，用完時不會覺得突然 */
export function planSubtitle(pro: boolean, aiLeft: number | null, usage?: UsageCounters) {
  const plan = pro ? '專業版使用中' : '免費版';
  if (aiLeft === null) return pro ? '專業版使用中 · 管理訂閱' : '免費版 · 看看專業版有什麼';
  if (usage) {
    const info = aiAllowances(usage, pro);
    if (info.blocked === 'aiMonth') return plan + ' · 本月文字與圖片用量已滿';
    if (info.blocked === 'aiWeek') return plan + ' · 本週 AI 次數已用完';
    if (info.available) return plan + ' · 本週 AI 剩 ' + info.weekly.left + ' 次';
  }
  return aiLeft > 0 ? `${plan} · 今天 AI 還剩 ${aiLeft} 次` : `${plan} · 今天的 AI 次數用完了`;
}
