import { AI_CHAT_MODEL, alwaysEnhanced, ENHANCED_MODEL, enhancementEligible } from '@/constants/ai-model';
import { runWithAllowance } from '@/server/aiAllowance';
import { meteredResponse } from '@/server/aiMeter';
import {
  ALLOWED_CHAT_MODELS,
  forwardOpenAiRequest,
  getMaxCompletionTokens,
  guardProxyRequest,
  isAllowedChatMessage,
  jsonError,
  MAX_CHAT_BODY_BYTES,
  optionsResponse,
  parseContentLength,
} from '@/server/openaiProxy';

type ChatProxyBody = {
  feature?: unknown;
  enhanced?: unknown;
  translationLength?: unknown;
  model?: unknown;
  messages?: unknown;
  response_format?: unknown;
  temperature?: unknown;
};

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  const guardError = await guardProxyRequest(request);
  if (guardError) return guardError;

  const contentLength = parseContentLength(request);
  if (contentLength !== null && contentLength > MAX_CHAT_BODY_BYTES) {
    return jsonError('The AI request body is too large.', 413, 'BODY_TOO_LARGE');
  }

  let rawBody = '';
  let body: ChatProxyBody;
  try {
    rawBody = await request.text();
    if (new TextEncoder().encode(rawBody).byteLength > MAX_CHAT_BODY_BYTES) {
      return jsonError('The AI request body is too large.', 413, 'BODY_TOO_LARGE');
    }
    body = JSON.parse(rawBody) as ChatProxyBody;
  } catch {
    return jsonError('The request body must be valid JSON.', 400, 'BAD_REQUEST');
  }

  const model = typeof body?.model === 'string' ? body.model : '';
  if (!ALLOWED_CHAT_MODELS.has(model)) {
    return jsonError('The requested AI model is not allowed.', 400, 'BAD_REQUEST');
  }

  if (
    !Array.isArray(body.messages) ||
    body.messages.length === 0 ||
    body.messages.length > 32 ||
    !body.messages.every(isAllowedChatMessage)
  ) {
    return jsonError('The messages payload is invalid.', 400, 'BAD_REQUEST');
  }

  let length = 0, images = 0;
  for (const { content } of body.messages) {
    if (typeof content === 'string') length += content.length;
    else for (const part of content) {
      if (part.type === 'text') length += part.text.length;
      else images++;
    }
  }
  if (length > 110000 || images > 1) {
    return jsonError('請將較長的文字分段，圖片一次傳送一張。', 413, 'BODY_TOO_LARGE');
  }
  const translationLength = typeof body.translationLength === 'number' && body.translationLength <= length ? body.translationLength : 0;
  // 模板辨識、表單辨識固定用 Terra，不扣加強次數；其他功能照加強次數決定
  const forced = alwaysEnhanced(body.feature) && length <= 16000;
  const enhanced = !forced && body.enhanced === true && length <= 16000 && enhancementEligible(body.feature, translationLength);
  const upstreamBody: Record<string, unknown> = { messages: body.messages };

  if (body.temperature !== undefined) {
    if (
      typeof body.temperature !== 'number' ||
      !Number.isFinite(body.temperature) ||
      body.temperature < 0 ||
      body.temperature > 2
    ) {
      return jsonError('temperature must be between 0 and 2.', 400, 'BAD_REQUEST');
    }
    // 相容舊版參數，但不轉送給不支援自訂 temperature 的模型。
  }

  if (body.response_format !== undefined) {
    const responseFormat = body.response_format as { type?: unknown } | null;
    if (!responseFormat || responseFormat.type !== 'json_object') {
      return jsonError('Only json_object response format is allowed.', 400, 'BAD_REQUEST');
    }
    upstreamBody.response_format = { type: 'json_object' };
  }

  const send = async (granted: boolean) => {
    const selected = granted ? ENHANCED_MODEL : AI_CHAT_MODEL;
    const response = await forwardOpenAiRequest(
      '/chat/completions',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...upstreamBody, model: selected,
          max_completion_tokens: Math.min(getMaxCompletionTokens(), granted ? 8192 : 16384),
          ...(granted ? { reasoning_effort: 'low' } : {}),
        }),
      },
      request.signal,
      60_000,
    );
    return meteredResponse(response, { model: selected, feature: body.feature });
  };
  let triedTerra = false;
  const result = await runWithAllowance(request, { enhanced }, granted => {
    triedTerra = granted || forced;
    return send(triedTerra);
  });
  // 僅供應商明確回報模型無法存取才重送。逾時或服務忙碌可能已有費用，不自動重試。
  if (triedTerra && !request.signal.aborted && (result.status === 403 || result.status === 404)) {
    const failure = await result.clone().json().catch(() => null);
    if (failure?.error?.code === 'model_not_found') {
      return runWithAllowance(request, { enhanced: false }, () => send(false));
    }
  }
  return result;
}
