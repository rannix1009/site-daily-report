import {
  checkProxyAuthorization,
  getOpenAiApiKey,
  jsonResponse,
  optionsResponse,
} from '@/server/openaiProxy';

export function OPTIONS() {
  return optionsResponse();
}

export function GET(request: Request) {
  const authorizationError = checkProxyAuthorization(request);
  if (authorizationError) return authorizationError;

  return jsonResponse({
    ok: true,
    configured: Boolean(getOpenAiApiKey()),
  });
}
