import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

import { ensureAiConsent } from './aiConsent';
import {
  assertAiAllowed, assertTranscribeAllowed, recordAiUse, recordTranscribe,
} from './usageQuota';

const configuredBaseUrl = process.env.EXPO_PUBLIC_AI_PROXY_URL?.trim().replace(/\/+$/, '');
const configuredAccessToken = process.env.EXPO_PUBLIC_AI_PROXY_TOKEN?.trim();

type ProxyFetchOptions = {
  signal?: AbortSignal;
};

/** 這次請求要算進哪一種用量：文字 AI 算一次，語音轉文字算秒數 */
type QuotaUse = { kind: 'chat' } | { kind: 'transcribe'; seconds: number };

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

/** 同一台伺服器的其他服務（例如錯誤回報）也用這個網址和通行碼，但不需要 AI 同意 */
export const proxyUrl = buildProxyUrl;
export const proxyAuthorizationHeaders = buildAuthorizationHeaders;

// A random ID kept on this device so the server can apply per-device usage
// limits. It identifies nothing about the person and is never shown.
const DEVICE_ID_KEY = 'site-daily-report.ai-device-id.v1';
const DEVICE_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
let deviceIdPromise: Promise<string | null> | null = null;

function createRandomId(): string {
  const bytes = new Uint8Array(16);
  const cryptoApi = (globalThis as { crypto?: { getRandomValues?: (array: Uint8Array) => Uint8Array } }).crypto;
  if (cryptoApi?.getRandomValues) cryptoApi.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function getDeviceId(): Promise<string | null> {
  if (!deviceIdPromise) {
    deviceIdPromise = (async () => {
      try {
        const existing = await AsyncStorage.getItem(DEVICE_ID_KEY);
        if (existing && DEVICE_ID_PATTERN.test(existing)) return existing;
        const created = createRandomId();
        await AsyncStorage.setItem(DEVICE_ID_KEY, created);
        return created;
      } catch {
        deviceIdPromise = null;
        return null;
      }
    })();
  }
  return deviceIdPromise;
}

async function proxyFetch(
  path: string,
  init: RequestInit,
  signal: AbortSignal | undefined,
  timeoutMs: number,
  quota: QuotaUse,
) {
  // 先看免費版／專業版的額度，用完了就不用再問同意
  if (quota.kind === 'chat') await assertAiAllowed();
  else await assertTranscribeAllowed(quota.seconds);
  // Nothing leaves the phone until the user has agreed to send it to OpenAI.
  await ensureAiConsent();
  if (signal?.aborted) {
    const aborted = new Error('Aborted');
    aborted.name = 'AbortError';
    throw aborted;
  }
  const deviceId = await getDeviceId();

  const controller = new AbortController();
  const abortFromParent = () => controller.abort();
  if (signal?.aborted) controller.abort();
  else signal?.addEventListener('abort', abortFromParent, { once: true });

  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(buildProxyUrl(path), {
      ...init,
      headers: {
        ...buildAuthorizationHeaders(),
        ...(deviceId ? { 'X-Device-Id': deviceId } : {}),
        ...init.headers,
      },
      signal: controller.signal,
    });
    // 成功才算用量，失敗重試不會被扣次數
    if (response.ok) void (quota.kind === 'chat' ? recordAiUse() : recordTranscribe(quota.seconds));
    return response;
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
    { kind: 'chat' },
  );
}

export function fetchAiTranscription(formData: FormData, options: ProxyFetchOptions & { audioSeconds: number }) {
  return proxyFetch(
    '/api/ai/transcribe',
    {
      method: 'POST',
      body: formData,
    },
    options.signal,
    95_000,
    { kind: 'transcribe', seconds: options.audioSeconds },
  );
}

