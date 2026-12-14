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

  const model = typeof body.model === 'string' ? body.model : '';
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

  const upstreamBody: Record<string, unknown> = {
    model,
    messages: body.messages,
    max_completion_tokens: getMaxCompletionTokens(),
  };

  if (body.temperature !== undefined) {
    if (
      typeof body.temperature !== 'number' ||
      !Number.isFinite(body.temperature) ||
      body.temperature < 0 ||
      body.temperature > 2
    ) {
      return jsonError('temperature must be between 0 and 2.', 400, 'BAD_REQUEST');
    }
    upstreamBody.temperature = body.temperature;
  }

  if (body.response_format !== undefined) {
    const responseFormat = body.response_format as { type?: unknown } | null;
    if (!responseFormat || responseFormat.type !== 'json_object') {
      return jsonError('Only json_object response format is allowed.', 400, 'BAD_REQUEST');
    }
    upstreamBody.response_format = { type: 'json_object' };
  }

  return forwardOpenAiRequest(
    '/chat/completions',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(upstreamBody),
    },
    request.signal,
    60_000,
  );
}
