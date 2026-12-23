import { featureKey, METER_FIELDS, usageFor, type AiFeature, type AiTotals, type UsageInput } from '../lib/aiMeter';
import { taipeiMonthKey } from '../constants/pro-plan';

// 伺服器直接從供應商回應計算。月報表只留彙總，不建立可由 App 下載全站帳務的端點。
async function recordUsage(month: string, feature: AiFeature, row: AiTotals) {
  const base = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!base || !token) return false;
  const key = 'sdr:ai-usage:v1:' + month;
  const commands = METER_FIELDS.filter(field => row[field] > 0)
    .map(field => ['HINCRBY', key, feature + ':' + field, String(row[field])]);
  commands.push(['EXPIRE', key, String(400 * 86400)]);
  const response = await fetch(base + '/multi-exec', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands), signal: AbortSignal.timeout(1800),
  });
  if (!response.ok) return false;
  const values = await response.json() as { result?: number; error?: string }[];
  return Array.isArray(values) && values.length === commands.length && values.every(v => !v.error && typeof v.result === 'number');
}

export async function meteredResponse(response: Response, request: UsageInput) {
  if (!response.ok) return response;
  const raw = await response.text();
  let data;
  try { data = JSON.parse(raw); } catch { data = null; }
  const feature = featureKey(request.feature);
  const month = taipeiMonthKey(Date.now());
  const row = usageFor(request, data);
  const stored = await recordUsage(month, feature, row).catch(() => false);
  // 無 Redis 時也能將伺服器紀錄匯出後彙整。不要把請求或回覆內容放進 log。
  console.info('SDR_AI_USAGE ' + JSON.stringify({ month, feature, model: request.model, stored, ...row }));
  const headers = new Headers(response.headers);
  headers.set('X-Site-Model', request.model);
  headers.set('X-Site-Usage', JSON.stringify(row));
  headers.set('Access-Control-Expose-Headers', 'X-Site-Usage, X-Site-Model, X-OpenAI-Request-Id');
  return new Response(raw, { status: response.status, headers });
}
