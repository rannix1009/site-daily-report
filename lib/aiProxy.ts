import { Platform } from 'react-native';

const configuredBaseUrl = process.env.EXPO_PUBLIC_AI_PROXY_URL?.trim().replace(/\/+$/, '');
const configuredAccessToken = process.env.EXPO_PUBLIC_AI_PROXY_TOKEN?.trim();

type ProxyFetchOptions = {
  signal?: AbortSignal;
};

export const isAiConfigured = Boolean(configuredBaseUrl) || Platform.OS === 'web';

export function ensureAiConfigured() {
  if (!isAiConfigured) throw new Error('請先設定工地管理的 AI 服務網址。');
}

function buildProxyUrl(path: string) {
  return configuredBaseUrl ? `${configuredBaseUrl}${path}` : path;
}

function buildAuthorizationHeaders(): Record<string, string> {
  return configuredAccessToken
    ? { Authorization: `Bearer ${configuredAccessToken}` }
    : {};
}

async function proxyFetch(
  path: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
) {
  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromParent, { once: true });

  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(buildProxyUrl(path), {
      ...init,
      headers: {
        ...buildAuthorizationHeaders(),
        ...init.headers,
      },
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromParent);
  }
}

export function fetchAiChat(body: unknown, options: ProxyFetchOptions = {}) {
  return proxyFetch(
    '/api/ai/chat',
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
    options.signal,
    65_000,
  );
}

export function fetchAiTranscription(formData: FormData, options: ProxyFetchOptions = {}) {
  return proxyFetch(
    '/api/ai/transcribe',
    {
      method: 'POST',
      body: formData,
    },
    options.signal,
    95_000,
  );
}

