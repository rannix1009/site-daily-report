/**
 * 碰到免費版上限時的提示：「今天的免費 AI 次數用完了」＋「了解專業版」按鈕。
 */
import { router } from 'expo-router';
import { Alert, Platform } from 'react-native';

import { FREE_LIMITS, PRO_LIMITS, PRO_ONLY_FEATURES, type ProFeatureId } from '@/constants/pro-plan';

export type ProLimitReason = 'ai' | 'aiWeek' | 'aiMonth' | 'transcribe' | 'pdf' | 'photos' | 'templates' | 'history' | ProFeatureId;

/**
 * 碰到上限時丟出的錯誤。name 用 AbortError：各功能本來就把 AbortError 當成「使用者取消」，
 * 不會再跳出「AI 失敗」的錯誤訊息，提示交給 showProUpsell 統一顯示。
 */
export class ProLimitError extends Error {
  readonly proLimit = true;
  constructor(readonly reason: ProLimitReason, message: string) {
    super(message);
    this.name = 'AbortError';
  }
}

export function isProLimitError(error: unknown): error is ProLimitError {
  return !!error && typeof error === 'object' && (error as { proLimit?: unknown }).proLimit === true;
}

type UpsellText = { title: string; message: string };

export function proUpsellText(reason: ProLimitReason, pro: boolean): UpsellText {
  switch (reason) {
    case 'ai':
      return pro
        ? { title: '今天的 AI 次數用完了', message: `專業版每天最多 ${PRO_LIMITS.aiPerDay} 次，台灣時間半夜 12 點會自動恢復。` }
        : { title: '今天的免費 AI 次數用完了', message: `免費版每天可以用 ${FREE_LIMITS.aiPerDay} 次 AI，台灣時間半夜 12 點重新計算。專業版每週最多 ${PRO_LIMITS.aiPerWeek} 次。` };
    case 'aiWeek':
      return { title: '本週 AI 次數已用完', message: `每週最多 ${(pro ? PRO_LIMITS : FREE_LIMITS).aiPerWeek} 次，台灣時間週一凌晨 0 點恢復。仍可手動填報或使用語音轉文字。` };
    case 'aiMonth':
      return { title: '本月文字與圖片用量已滿', message: '長篇內容與圖片消耗較多用量。台灣時間下月 1 日恢復，手動填報和語音轉文字仍可使用。' };
    case 'transcribe':
      return pro
        ? { title: '這個月的語音轉文字餘額不足', message: `專業版每月最多 ${PRO_LIMITS.transcribeMinutesPerMonth} 分鐘，下個月 1 日會自動恢復。` }
        : { title: '這個月的免費語音轉文字餘額不足', message: `免費版每月 ${FREE_LIMITS.transcribeMinutesPerMonth} 分鐘，下個月 1 日重新計算。升級專業版，每月可以用 ${PRO_LIMITS.transcribeMinutesPerMonth} 分鐘。` };
    case 'pdf':
      return { title: '這個月的免費 PDF 用完了', message: `免費版每月可以建立 ${FREE_LIMITS.pdfPerMonth} 份 PDF，下個月 1 日重新計算。升級專業版不限份數。` };
    case 'photos':
      return { title: `免費版最多 ${FREE_LIMITS.photos} 張照片`, message: '可以先刪除不需要的照片，或升級專業版，不限張數。' };
    case 'templates':
      return { title: `免費版只能有 ${FREE_LIMITS.templates} 個施工日報模板`, message: '已經建立的模板都可以繼續用。升級專業版，模板不限數量。' };
    case 'history':
      return { title: `免費版可編輯最近 ${FREE_LIMITS.historyDays} 天的日報`, message: '所有正式日報都能查看、複製與分享。升級專業版可重新編輯較早的日報。' };
    default: {
      const feature = PRO_ONLY_FEATURES[reason];
      return { title: `「${feature.title}」是專業版功能`, message: feature.description };
    }
  }
}

/** 顯示上限提示。專業版碰到每日、每月上限時只說明什麼時候恢復，不顯示升級按鈕。 */
export function showProUpsell(reason: ProLimitReason, pro = false) {
  const { title, message } = proUpsellText(reason, pro);
  const upgrade = !pro;
  // 網頁版的 Alert 不會顯示，改用瀏覽器的確認視窗
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    if (!upgrade) window.alert(title + '\n' + message);
    else if (window.confirm(title + '\n' + message + '\n\n要看看專業版嗎？')) router.push('/pro');
    return;
  }
  if (!upgrade) {
    Alert.alert(title, message, [{ text: '好' }]);
    return;
  }
  Alert.alert(title, message, [
    { text: '之後再說', style: 'cancel' },
    { text: '了解專業版', onPress: () => router.push('/pro') },
  ]);
}
