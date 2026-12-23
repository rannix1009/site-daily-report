export const AI_CHAT_MODEL = 'gpt-6-luna';
export const AI_CHAT_MODEL_LABEL = 'GPT-6 Luna';

export const ENHANCED_MODEL = 'gpt-6.1-terra';
export const SPEECH_MODEL = 'gpt-transcribe';

/**
 * 一律用 GPT-6.1 Terra 的功能：「貼上日報，辨識卡片」（模板辨識）和表單範本編輯器的「AI 辨識這一頁」（表單辨識）。
 * 不分免費版或專業版，也不扣每週的加強次數；提示太長（超過 16,000 字）時仍改用 Luna。
 */
export function alwaysEnhanced(feature: unknown) {
  return feature === 'template' || feature === 'form';
}

/** 日報填寫等高精度工作才使用加強次數。長篇週月報固定以一般模型分批處理。 */
export function enhancementEligible(feature: unknown, translationLength = 0) {
  return feature === 'daily'
    || (feature === 'translate' && Number.isSafeInteger(translationLength) && translationLength >= 80);
}
