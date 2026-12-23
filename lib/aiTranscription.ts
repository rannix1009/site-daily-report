import { File } from 'expo-file-system';
import { Platform } from 'react-native';

import { SPEECH_MODEL } from '@/constants/ai-model';
import type { SpeechFeature } from './aiMeter';
import { audioSecondsFromBytes } from '@/constants/pro-plan';
import { ensureAiConfigured, fetchAiTranscription } from './aiProxy';

/** 用檔案大小估計錄音長度（算每月語音分鐘數用）；讀不到大小就當 1 分鐘 */
function nativeAudioSeconds(uri: string): number {
  try {
    const size = new File(uri).size;
    return size ? audioSecondsFromBytes(size) : 60;
  } catch {
    return 60;
  }
}

/** 立即錄音以錄音器實際時間為準，舊的待轉錄音才用檔案大小估計。 */
export function recordingMs(recorder: { getStatus(): { durationMillis: number } }) {
  try { return recorder.getStatus().durationMillis; } catch { return undefined; }
}

type AudioInput = { feature: SpeechFeature; durationMs?: number; uri: string; uploadName?: string; language?: string; prompt?: string; signal?: AbortSignal };

export async function transcribeAiAudioFile({ feature, durationMs, uri, uploadName = 'recording.m4a', language, prompt, signal }: AudioInput): Promise<string> {
  ensureAiConfigured();
  const form = new FormData();
  let audioSeconds: number;
  if (Platform.OS === 'web') {
    const response = await fetch(uri, { signal });
    const blob = await response.blob();
    audioSeconds = audioSecondsFromBytes(blob.size);
    form.append('file', blob, blob.type.includes('webm') ? 'recording.webm' : uploadName);
  } else {
    audioSeconds = nativeAudioSeconds(uri);
    form.append('file', { uri, name: uploadName, type: 'audio/mp4' } as unknown as Blob);
  }
  if (durationMs && Number.isFinite(durationMs) && durationMs > 0) {
    form.append('durationMs', String(Math.ceil(durationMs)));
    audioSeconds = Math.ceil(durationMs / 1000);
  }
  form.append('model', SPEECH_MODEL);
  if (language) form.append('languages[]', language);
  if (prompt) form.append('prompt', prompt);
  const response = await fetchAiTranscription(form, { signal, audioSeconds, feature });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || '語音辨識失敗');
  if (typeof data.text !== 'string' || !data.text.trim()) throw new Error('沒有辨識到文字，請重新錄音。');
  return data.text.trim();
}
