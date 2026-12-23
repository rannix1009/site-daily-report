import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Platform } from 'react-native';

import { AI_CONSENT_SUMMARY } from '@/constants/privacy-policy';

/**
 * Consent to send data to OpenAI before any AI feature runs (App Store
 * Guideline 5.1.2: disclose sharing with third-party AI and get permission).
 * lib/aiProxy.ts calls ensureAiConsent() before every request.
 *
 * Raise AI_CONSENT_VERSION whenever what is sent, or to whom, changes: every
 * user is then asked again.
 */
export const AI_CONSENT_VERSION = 4;
const STORAGE_KEY = 'site-daily-report.ai-consent';

type StoredConsent = { version: number; grantedAt: string };

export class AiConsentDeclinedError extends Error {
  constructor() {
    super('你尚未同意將資料傳送給 OpenAI，這次沒有送出任何內容。可到「設定」開啟 AI 功能。');
    this.name = 'AiConsentDeclinedError';
  }
}

export function isAiConsentDeclinedError(error: unknown): error is AiConsentDeclinedError {
  return (error as Error | undefined)?.name === 'AiConsentDeclinedError';
}

let cachedConsent: boolean | null = null;
const listeners = new Set<(granted: boolean) => void>();
let pendingRequest: Promise<boolean> | null = null;

export function buildAiConsentMessage(): string {
  const { intro, sentItems, notes } = AI_CONSENT_SUMMARY;
  return [
    intro,
    sentItems.map((item) => `• ${item}`).join('\n'),
    notes.map((note) => `• ${note}`).join('\n'),
    '完整內容請見「設定 › 隱私權政策」。',
  ].join('\n\n');
}

/**
 * A native alert, not a custom modal: it shows on top of any open sheet or
 * modal, so the AI request never waits on a dialog the user cannot see.
 */
function askWithAlert(): Promise<boolean> {
  const { title, acceptLabel, declineLabel } = AI_CONSENT_SUMMARY;
  const message = buildAiConsentMessage();
  if (Platform.OS === 'web') {
    const confirmFn = (globalThis as { confirm?: (text: string) => boolean }).confirm;
    return Promise.resolve(Boolean(confirmFn?.(`${title}\n\n${message}`)));
  }
  return new Promise((resolve) => {
    Alert.alert(
      title,
      message,
      [
        { text: declineLabel, style: 'cancel', onPress: () => resolve(false) },
        { text: acceptLabel, onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

export async function hasAiConsent(): Promise<boolean> {
  if (cachedConsent !== null) return cachedConsent;
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    const stored = raw ? (JSON.parse(raw) as StoredConsent) : null;
    cachedConsent = stored?.version === AI_CONSENT_VERSION;
  } catch {
    cachedConsent = false;
  }
  return cachedConsent;
}

export async function setAiConsent(granted: boolean): Promise<void> {
  if (granted) {
    const stored: StoredConsent = { version: AI_CONSENT_VERSION, grantedAt: new Date().toISOString() };
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(stored));
  } else {
    await AsyncStorage.removeItem(STORAGE_KEY);
  }
  cachedConsent = granted;
  listeners.forEach((listener) => listener(granted));
}

export function subscribeAiConsent(listener: (granted: boolean) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Resolves once the user has agreed; asks first if they have not.
 * Throws AiConsentDeclinedError when the user says no, so nothing is sent.
 */
export async function ensureAiConsent(): Promise<void> {
  if (await hasAiConsent()) return;
  // Several AI calls at once share one question.
  if (!pendingRequest) {
    pendingRequest = askWithAlert().finally(() => {
      pendingRequest = null;
    });
  }
  const granted = await pendingRequest;
  if (!granted) throw new AiConsentDeclinedError();
  if (!(await hasAiConsent())) await setAiConsent(true);
}

/**
 * For voice input that is always sent to AI transcription: ask before the
 * recording starts, so nobody records only to be asked afterwards.
 * Returns false when the user declines; the caller should then not record.
 */
export async function askAiConsent(): Promise<boolean> {
  try {
    await ensureAiConsent();
    return true;
  } catch (error) {
    if (isAiConsentDeclinedError(error)) return false;
    throw error;
  }
}
