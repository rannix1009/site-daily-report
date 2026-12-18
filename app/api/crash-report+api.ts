import { checkProxyAuthorization, jsonError, jsonResponse, optionsResponse, parseContentLength } from '@/server/openaiProxy';

/**
 * App 的錯誤回報：收到後寫進伺服器紀錄（EAS 後台 → Hosting → Logs 搜尋 [crash-report] 就看得到）。
 * 只收「哪個畫面、哪裡出錯」這類技術資訊，不收使用者的日報、照片或錄音。
 */
const MAX_BODY_BYTES = 16 * 1024;
const text = (value: unknown, max: number) => typeof value === 'string' ? value.slice(0, max) : '';

export function OPTIONS() {
  return optionsResponse();
}

export async function POST(request: Request) {
  const authorizationError = checkProxyAuthorization(request);
  if (authorizationError) return authorizationError;
  const contentLength = parseContentLength(request);
  if (contentLength !== null && contentLength > MAX_BODY_BYTES) return jsonError('Report too large.', 413, 'BODY_TOO_LARGE');
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY_BYTES) return jsonError('Report too large.', 413, 'BODY_TOO_LARGE');
    body = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return jsonError('The request body must be valid JSON.', 400, 'BAD_REQUEST');
  }
  const message = text(body.message, 300);
  if (!message) return jsonError('Missing message.', 400, 'BAD_REQUEST');
  console.error('[crash-report]', JSON.stringify({
    at: typeof body.at === 'number' ? new Date(body.at).toISOString() : '',
    message,
    stack: text(body.stack, 3000),
    fatal: body.fatal === true,
    source: text(body.source, 20),
    screen: text(body.screen, 80),
    app: text(body.app, 60),
    platform: text(body.platform, 40),
    count: typeof body.count === 'number' ? Math.min(999, Math.max(1, Math.round(body.count))) : 1,
  }));
  return jsonResponse({ ok: true });
}
