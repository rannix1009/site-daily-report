const OPENAI_API_BASE_URL = 'https://api.openai.com/v1';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

type ProxyErrorCode =
  | 'BAD_REQUEST'
  | 'BODY_TOO_LARGE'
  | 'PROXY_NOT_CONFIGURED'
  | 'PROXY_TIMEOUT'
  | 'UNAUTHORIZED'
  | 'UPSTREAM_ERROR';

export const ALLOWED_CHAT_MODELS = new Set([
  'gpt-5.6-luna',
  'gpt-4o',
  'gpt-4o-mini',
]);

export const ALLOWED_TRANSCRIPTION_MODELS = new Set([
  'whisper-1',
  'gpt-4o-transcribe',
  'gpt-4o-mini-transcribe',
]);

export const MAX_CHAT_BODY_BYTES = 20 * 1024 * 1024;
export const MAX_AUDIO_FILE_BYTES = 25 * 1024 * 1024;

export function optionsResponse() {
  return new Response(null, {
    status: 204,
    headers: CORS_HEADERS,
  });
}

export function jsonResponse(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: {
      ...CORS_HEADERS,
      'Cache-Control': 'no-store',
    },
  });
}

export function jsonError(message: string, status: number, code: ProxyErrorCode) {
  return jsonResponse({ error: { message, code } }, status);
}

export function checkProxyAuthorization(request: Request): Response | null {
  const expectedToken = process.env.AI_PROXY_ACCESS_TOKEN?.trim();
  if (!expectedToken) return null;

  const authorization = request.headers.get('authorization') || '';
  const actualToken = authorization.startsWith('Bearer ')
    ? authorization.slice('Bearer '.length).trim()
    : '';

  if (actualToken !== expectedToken) {
    return jsonError('AI proxy authorization failed.', 401, 'UNAUTHORIZED');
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
      ...CORS_HEADERS,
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
