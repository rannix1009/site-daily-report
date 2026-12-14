const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relativePath, resolveDependency = () => { throw new Error('unexpected import'); }) {
  const filename = path.resolve(__dirname, '..', relativePath);
  const module = new Module(filename);
  module.require = resolveDependency;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return module.exports;
}

const rateLimit = load('server/rateLimit.ts');
const proxy = load('server/openaiProxy.ts', (dependency) => {
  assert.equal(dependency, './rateLimit');
  return rateLimit;
});

const LIMIT_ENV = [
  'AI_LIMIT_DEVICE_PER_MINUTE', 'AI_LIMIT_DEVICE_PER_DAY', 'AI_LIMIT_IP_PER_MINUTE',
  'AI_LIMIT_IP_PER_DAY', 'AI_LIMIT_GLOBAL_PER_DAY', 'UPSTASH_REDIS_REST_URL',
  'UPSTASH_REDIS_REST_TOKEN', 'AI_PROXY_ACCESS_TOKEN', 'AI_PROXY_ALLOWED_ORIGIN',
];

beforeEach(() => {
  for (const name of LIMIT_ENV) delete process.env[name];
  rateLimit.resetMemoryRateLimits();
});

const request = (headers = {}) => new Request('https://example.test/api/ai/chat', { method: 'POST', headers });
const NOW = Date.UTC(2026, 11, 15, 3, 0, 10);

test('a device is refused after its per-minute limit, with Retry-After', async () => {
  process.env.AI_LIMIT_DEVICE_PER_MINUTE = '2';
  const headers = { 'x-device-id': 'device-abc-123', 'cf-connecting-ip': '203.0.113.9' };
  assert.equal(await rateLimit.consumeRateLimit(request(headers), NOW), null);
  assert.equal(await rateLimit.consumeRateLimit(request(headers), NOW), null);
  const rejection = await rateLimit.consumeRateLimit(request(headers), NOW);
  assert.ok(rejection);
  assert.equal(rejection.retryAfterSeconds, 50);
  assert.match(rejection.message, /一分鐘/);

  // Another device on the same IP is not blocked by the first one's limit.
  const other = { 'x-device-id': 'device-xyz-789', 'cf-connecting-ip': '203.0.113.9' };
  assert.equal(await rateLimit.consumeRateLimit(request(other), NOW), null);
  // The next minute starts a fresh window.
  assert.equal(await rateLimit.consumeRateLimit(request(headers), NOW + 60_000), null);
});

test('the daily limit resets at midnight Taiwan time', async () => {
  process.env.AI_LIMIT_DEVICE_PER_DAY = '1';
  const headers = { 'x-device-id': 'device-abc-123' };
  const lateEvening = Date.UTC(2026, 11, 15, 15, 30); // 23:30 in Taiwan
  assert.equal(await rateLimit.consumeRateLimit(request(headers), lateEvening), null);
  const rejection = await rateLimit.consumeRateLimit(request(headers), lateEvening);
  assert.equal(rejection.retryAfterSeconds, 30 * 60);
  assert.equal(await rateLimit.consumeRateLimit(request(headers), lateEvening + 31 * 60_000), null);
});

test('invalid device IDs are ignored and the IP limit still applies', async () => {
  process.env.AI_LIMIT_IP_PER_MINUTE = '1';
  const headers = { 'x-device-id': 'bad id!', 'x-forwarded-for': '198.51.100.4, 10.0.0.1' };
  assert.equal(rateLimit.getDeviceId(request(headers)), null);
  assert.equal(rateLimit.getClientIp(request(headers)), '198.51.100.4');
  assert.equal(await rateLimit.consumeRateLimit(request(headers), NOW), null);
  assert.ok(await rateLimit.consumeRateLimit(request(headers), NOW));
});

test('a limit of 0 turns that limit off', async () => {
  process.env.AI_LIMIT_DEVICE_PER_MINUTE = '0';
  process.env.AI_LIMIT_DEVICE_PER_DAY = '0';
  const headers = { 'x-device-id': 'device-abc-123' };
  for (let i = 0; i < 50; i += 1) {
    assert.equal(await rateLimit.consumeRateLimit(request(headers), NOW), null);
  }
});

test('the proxy guard answers 429 in Chinese and checks the access token first', async () => {
  process.env.AI_LIMIT_DEVICE_PER_MINUTE = '1';
  const headers = { 'x-device-id': 'device-abc-123' };
  assert.equal(await proxy.guardProxyRequest(request(headers)), null);
  const limited = await proxy.guardProxyRequest(request(headers));
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  const body = await limited.json();
  assert.equal(body.error.code, 'RATE_LIMITED');

  process.env.AI_PROXY_ACCESS_TOKEN = 'secret-token';
  const unauthorized = await proxy.guardProxyRequest(request({ authorization: 'Bearer wrong' }));
  assert.equal(unauthorized.status, 401);
});

test('no CORS headers unless an allowed origin is configured', () => {
  assert.equal(proxy.jsonResponse({ ok: true }).headers.get('access-control-allow-origin'), null);
  process.env.AI_PROXY_ALLOWED_ORIGIN = 'https://site.example';
  assert.equal(proxy.jsonResponse({ ok: true }).headers.get('access-control-allow-origin'), 'https://site.example');
});
