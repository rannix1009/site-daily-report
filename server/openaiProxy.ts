import { consumeRateLimit } from './rateLimit';

const OPENAI_API_BASE_URL = 'https://api.openai.com/v1';

/**
 * The native app and the web app served from this same origin need no CORS
 * headers. Other websites get them only when AI_PROXY_ALLOWED_ORIGIN names
 * their origin, so random pages cannot call the proxy from a browser.
 */
function corsHeaders(): Record<string, string> {
  const allowedOrigin = process.env.AI_PROXY_ALLOWED_ORIGIN?.trim();
  if (!allowedOrigin) return {};
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Device-Id',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

type ProxyErrorCode =
  | 'BAD_REQUEST'
  | 'BODY_TOO_LARGE'
  | 'PROXY_NOT_CONFIGURED'
  | 'PROXY_TIMEOUT'
  | 'RATE_LIMITED'
  | 'SUBSCRIPTION_INVALID'
  | 'BUDGET_UNAVAILABLE'
  | 'UNAUTHORIZED'
  | 'UPSTREAM_ERROR';

export const ALLOWED_CHAT_MODELS = new Set([
  'gpt-6-luna',
  // 舊版 App（還沒更新到 GPT-6 Luna 的手機）仍會送這個，保留讓它們繼續能用
  'gpt-5.6-luna',
  'gpt-4o',
  'gpt-4o-mini',
]);

export const ALLOWED_TRANSCRIPTION_MODELS = new Set([
  'gpt-transcribe',
  // 舊版本傳來的名稱由語音端點轉換，不會再送到已淘汰的模型。
  'whisper-1',
  'gpt-4o-transcribe',
  'gpt-4o-mini-transcribe',
]);

export const MAX_CHAT_BODY_BYTES = 20 * 1024 * 1024;
export const MAX_AUDIO_FILE_BYTES = 25 * 1024 * 1024;

/** Upper bound on generated tokens per chat request, so one call cannot run up a large bill. */
export function getMaxCompletionTokens(): number {
  const parsed = Number(process.env.AI_MAX_COMPLETION_TOKENS?.trim());
  return Number.isFinite(parsed) && parsed > 0 ? Math.floor(parsed) : 16_384;
}

export function optionsResponse() {
  return new Response(null, {
    status: 204,
    headers: corsHeaders(),
  });
}

export function jsonResponse(value: unknown, status = 200, extraHeaders: Record<string, string> = {}) {
  return Response.json(value, {
    status,
    headers: {
      ...corsHeaders(),
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

export function jsonError(
  message: string,
  status: number,
  code: ProxyErrorCode,
  extraHeaders: Record<string, string> = {},
) {
  return jsonResponse({ error: { message, code } }, status, extraHeaders);
}

function constantTimeEqual(a: string, b: string): boolean {
  let difference = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    difference |= (a.charCodeAt(index) || 0) ^ (b.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export function checkProxyAuthorization(request: Request): Response | null {
  const expectedToken = process.env.AI_PROXY_ACCESS_TOKEN?.trim();
  if (!expectedToken) return null;

  const authorization = request.headers.get('authorization') || '';
  const actualToken = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : '';

  if (!constantTimeEqual(actualToken, expectedToken)) {
    return jsonError('AI proxy authorization failed.', 401, 'UNAUTHORIZED');
  }
  return null;
}

/** Runs the access-token check and the rate limits; returns an error response or null. */
export async function guardProxyRequest(request: Request): Promise<Response | null> {
  const authorizationError = checkProxyAuthorization(request);
  if (authorizationError) return authorizationError;

  const rejection = await consumeRateLimit(request);
  if (rejection) {
    return jsonError(rejection.message, 429, 'RATE_LIMITED', {
      'Retry-After': String(rejection.retryAfterSeconds),
    });
  }
  return null;
}

export function getOpenAiApiKey(): string | null {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  return apiKey || null;
}

export function parseContentLength(request: Request): number | null {
  const raw = request.headers.get('content-length');
  if (!raw) return null;
  const parsed = Number(raw);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
}

export async function forwardOpenAiRequest(
  path: string,
  init: RequestInit,
  parentSignal?: AbortSignal,
  timeoutMs = 60_000,
) {
  const apiKey = getOpenAiApiKey();
  if (!apiKey) {
    return jsonError(
      'AI proxy is missing the server-side OPENAI_API_KEY.',
      503,
      'PROXY_NOT_CONFIGURED',
    );
  }

  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (parentSignal?.aborted) controller.abort();
  else parentSignal?.addEventListener('abort', abortFromParent, { once: true });

  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${apiKey}`);

    const upstream = await fetch(`${OPENAI_API_BASE_URL}${path}`, {
      ...init,
      headers,
      signal: controller.signal,
    });

    const responseBody = await upstream.text();
    const requestId = upstream.headers.get('x-request-id');
    const responseHeaders: Record<string, string> = {
      ...corsHeaders(),
      'Cache-Control': 'no-store',
      'Content-Type': upstream.headers.get('content-type') || 'application/json',
    };
    if (requestId) responseHeaders['X-OpenAI-Request-Id'] = requestId;

    return new Response(responseBody, {
      status: upstream.status,
      headers: responseHeaders,
    });
  } catch (error) {
    const aborted = controller.signal.aborted || (error as Error)?.name === 'AbortError';
    if (aborted) {
      return jsonError('The AI request timed out.', 504, 'PROXY_TIMEOUT');
    }
    console.error('[ai-proxy] OpenAI request failed', error);
    return jsonError('The AI service is temporarily unavailable.', 502, 'UPSTREAM_ERROR');
  } finally {
    clearTimeout(timeout);
    parentSignal?.removeEventListener('abort', abortFromParent);
  }
}

export function isAllowedChatMessage(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const message = value as { role?: unknown; content?: unknown };
  if (!['developer', 'system', 'user', 'assistant'].includes(String(message.role))) {
    return false;
  }
  if (typeof message.content === 'string') return message.content.length <= 100_000;
  if (!Array.isArray(message.content) || message.content.length > 32) return false;

  return message.content.every((part) => {
    if (!part || typeof part !== 'object') return false;
    const item = part as {
      type?: unknown;
      text?: unknown;
      image_url?: { url?: unknown };
    };
    if (item.type === 'text') {
      return typeof item.text === 'string' && item.text.length <= 100_000;
    }
    if (item.type === 'image_url') {
      return (
        typeof item.image_url?.url === 'string' &&
        item.image_url.url.length <= MAX_CHAT_BODY_BYTES
      );
    }
    return false;
  });
}
