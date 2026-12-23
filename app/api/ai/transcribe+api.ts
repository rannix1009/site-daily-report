import { SPEECH_MODEL } from '@/constants/ai-model';
import { audioSecondsFromBytes } from '@/constants/pro-plan';
import { runWithAllowance } from '@/server/aiAllowance';
import { meteredResponse } from '@/server/aiMeter';
import {
  ALLOWED_TRANSCRIPTION_MODELS,
  forwardOpenAiRequest,
  guardProxyRequest,
  jsonError,
  MAX_AUDIO_FILE_BYTES,
  optionsResponse,
  parseContentLength,
} from '@/server/openaiProxy';

type ServerFormData = {
  get(name: string): string | (Blob & { name?: string }) | null;
};

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  const guardError = await guardProxyRequest(request);
  if (guardError) return guardError;

  const contentLength = parseContentLength(request);
  if (contentLength !== null && contentLength > MAX_AUDIO_FILE_BYTES + 1024 * 1024) {
    return jsonError('The audio request is too large.', 413, 'BODY_TOO_LARGE');
  }

  let incoming: ServerFormData;
  try {
    incoming = (await request.formData()) as unknown as ServerFormData;
  } catch {
    return jsonError('The audio request must be multipart form data.', 400, 'BAD_REQUEST');
  }

  const file = incoming.get('file');
  if (!file || typeof file === 'string') {
    return jsonError('An audio file is required.', 400, 'BAD_REQUEST');
  }
  if (file.size <= 0 || file.size > MAX_AUDIO_FILE_BYTES) {
    return jsonError('The audio file size is invalid.', 413, 'BODY_TOO_LARGE');
  }

  const requestedModel = String(incoming.get('model') || SPEECH_MODEL);
  if (!ALLOWED_TRANSCRIPTION_MODELS.has(requestedModel)) {
    return jsonError('The transcription model is not allowed.', 400, 'BAD_REQUEST');
  }

  // 舊 App 仍送 language。OpenAI 新版只接收 languages[]，兩種欄位不可並送。
  const language = String(incoming.get('languages[]') || incoming.get('language') || '').trim().toLowerCase();
  if (language && !/^[a-z]{2}(?:-[a-z]{2})?$/.test(language)) {
    return jsonError('The language code is invalid.', 400, 'BAD_REQUEST');
  }
  const model = SPEECH_MODEL;
  const outgoing = new FormData();
  outgoing.append('file', file, file.name || 'audio.m4a');
  outgoing.append('model', model);
  if (language) outgoing.append('languages[]', language.slice(0, 2));
  const hint = String(incoming.get('prompt') || '').trim().slice(0, 4000);
  // 詞庫只帶短詞，避免把原始工地資料結構當成逐字稿提示。
  const keywords = new Set(hint.split(/[,，、；;：:\r\n]+/u).map(w => w.trim())
    .filter(w => w.length > 0 && w.length <= 40 && !/[<>{}"\\]/u.test(w)));
  for (const word of [...keywords].slice(0, 32)) outgoing.append('keywords[]', word);
  if (language.startsWith('zh')) outgoing.append('prompt', '臺灣營造工地紀錄，使用繁體中文，保留樓層、時間及材料編號。');
  const ms = Number(incoming.get('durationMs'));
  const measuredMs = Number.isFinite(ms) && ms > 0 && ms <= 86400000 ? ms : 0;
  const estimate = audioSecondsFromBytes(file.size);
  const seconds = measuredMs ? Math.max(Math.ceil(measuredMs / 1000), Math.floor(estimate / 3)) : estimate;
  return runWithAllowance(request, { seconds }, async () => {
    const response = await forwardOpenAiRequest(
      '/audio/transcriptions',
      { method: 'POST', body: outgoing },
      request.signal,
      90_000,
    );
    return meteredResponse(response, { model, feature: incoming.get('feature'), audio: { measuredMs, bytes: file.size } });
  });
}
