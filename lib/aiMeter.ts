/** 只記錄功能與用量。請求文字、工地名稱和裝置識別碼都不屬於統計資料。 */
export const AI_FEATURES = {
  home: '首頁總機', daily: '日報填寫', template: '模板辨識', memo: '備忘錄整理及摘要',
  journal: '整篇備忘錄整理', todo: '待辦整理', translate: '現場翻譯', form: '表單辨識',
  memoCorrect: '備忘錄校正', memoAppend: '備忘錄補充', todoCorrect: '待辦校正', todoAppend: '待辦補充',
  week: '週報', month: '月報',
  homeSpeech: '首頁語音', todoSpeech: '待辦語音', memoSpeech: '備忘錄語音',
  journalSpeech: '整篇備忘錄語音', translateSpeech: '翻譯語音', other: '未分類（舊版）',
} as const;
export type AiFeature = keyof typeof AI_FEATURES;
export type SpeechFeature = Extract<AiFeature, `${string}Speech`>;
export type ChatFeature = Exclude<AiFeature, SpeechFeature | 'other'>;
export function featureKey(input: unknown): AiFeature {
  return typeof input === 'string' && Object.hasOwn(AI_FEATURES, input) ? input as AiFeature : 'other';
}

export const METER_FIELDS = ['calls', 'input', 'cached', 'output', 'seconds', 'estimated', 'unpriced', 'nanoUsd'] as const;
export type AiTotals = Record<typeof METER_FIELDS[number], number>;
export function emptyTotals(): AiTotals {
  return { calls: 0, input: 0, cached: 0, output: 0, seconds: 0, estimated: 0, unpriced: 0, nanoUsd: 0 };
}
export function addTotals(before: AiTotals | undefined, value: AiTotals): AiTotals {
  const result = emptyTotals();
  for (const field of METER_FIELDS) result[field] = (before?.[field] ?? 0) + value[field];
  return result;
}
export function validTotals(value: unknown): value is AiTotals {
  return !!value && typeof value === 'object' && METER_FIELDS.every(field => {
    const n = (value as AiTotals)[field];
    return Number.isSafeInteger(n) && n >= 0;
  });
}
export type UsageInput = { model: string; feature: unknown; audio?: { measuredMs: number; bytes: number } };
type ApiUsage = {
  prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number };
  seconds?: number;
};
const count = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

// OpenAI Standard USD, 2026-12. 每 1M tokens 的美元數 × 1000 = 每 token 的十億分之一美元。
// 金額一律先用整數累加，避免每次微小用量被捨成零。
export function usageFor(request: UsageInput, result: { usage?: ApiUsage; duration?: number; service_tier?: string }): AiTotals {
  const row = emptyTotals();
  row.calls = 1;
  const usage = result?.usage;
  if (request.audio) {
    const actual = positive(usage?.seconds) ? usage.seconds : result?.duration;
    const { measuredMs, bytes } = request.audio;
    const seconds = positive(actual) ? actual : positive(measuredMs) ? measuredMs / 1000 : bytes / 16000;
    row.seconds = positive(seconds) ? Math.ceil(seconds) : 0;
    if (!positive(actual)) row.estimated = 1;
    if (request.model === 'gpt-transcribe' && row.seconds) row.nanoUsd = row.seconds * 75000;
    else row.unpriced = 1;
    return row;
  }
  const cached = usage?.prompt_tokens_details?.cached_tokens ?? 0;
  if (!count(usage?.prompt_tokens) || !count(usage?.completion_tokens) || !count(cached) || cached > usage.prompt_tokens) {
    row.unpriced = 1;
    return row;
  }
  row.input = usage.prompt_tokens;
  row.output = usage.completion_tokens;
  row.cached = cached;
  if (!['gpt-6-luna', 'gpt-6.1-terra'].includes(request.model) || (result.service_tier && !['default', 'standard', 'auto'].includes(result.service_tier))) {
    row.unpriced = 1;
    return row;
  }
  const long = row.input > 272000;
  const terra = request.model === 'gpt-6.1-terra';
  row.nanoUsd = ((row.input - cached) * (terra ? 1000 : 100) + cached * (terra ? 50 : 10)) * (long ? 2 : 1)
    + row.output * (long ? 750 : 500) * (terra ? 10 : 1);
  return row;
}
