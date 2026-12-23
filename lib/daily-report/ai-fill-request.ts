import { AI_CHAT_MODEL } from '@/constants/ai-model';
import { ensureAiConfigured, fetchAiChat } from '@/lib/aiProxy';
import { applyAiFill, buildAiFillMessages } from './ai-fill';
import type { DailyReport } from './model';

/** Asks the AI to fill `report` from what the user said, then applies the checked answer. */
export async function fillReportWithAi(report: DailyReport, spoken: string, signal?: AbortSignal) {
  ensureAiConfigured();
  const response = await fetchAiChat({
    model: AI_CHAT_MODEL,
    response_format: { type: 'json_object' },
    messages: buildAiFillMessages(report, spoken),
  }, { signal, feature: 'daily' });
  if (response.status === 429) throw new Error('AI 使用量已達上限，請稍後再試。');
  if (response.status === 401 || response.status === 403) throw new Error('AI 服務授權失敗。');
  if (!response.ok) throw new Error('目前無法使用 AI 填寫。');
  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('AI 回傳格式不正確。');
  let answer: unknown;
  try {
    answer = JSON.parse(content);
  } catch {
    throw new Error('AI 回傳格式不正確。');
  }
  return applyAiFill(report, answer);
}
