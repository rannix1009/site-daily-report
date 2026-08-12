import {
  ALLOWED_TRANSCRIPTION_MODELS,
  checkProxyAuthorization,
  forwardOpenAiRequest,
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
  const authorizationError = checkProxyAuthorization(request);
  if (authorizationError) return authorizationError;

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

  const requestedModel = String(incoming.get('model') || 'whisper-1');
  if (!ALLOWED_TRANSCRIPTION_MODELS.has(requestedModel)) {
    return jsonError('The transcription model is not allowed.', 400, 'BAD_REQUEST');
  }

  const prompt = String(incoming.get('prompt') || '').trim().slice(0, 4000);
  const language = String(incoming.get('language') || '').trim();
  if (language && !/^[A-Za-z-]{2,12}$/.test(language)) {
    return jsonError('The language code is invalid.', 400, 'BAD_REQUEST');
  }

  const outgoing = new FormData();
  outgoing.append('file', file, file.name || 'audio.m4a');
  outgoing.append('model', requestedModel);
  if (prompt) outgoing.append('prompt', prompt);
  if (language) outgoing.append('language', language);

  return forwardOpenAiRequest(
    '/audio/transcriptions',
    {
      method: 'POST',
      body: outgoing,
    },
    request.signal,
    90_000,
  );
}
