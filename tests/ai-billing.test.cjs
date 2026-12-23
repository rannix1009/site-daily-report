const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');
const apple = require('@apple/app-store-server-library');

function load(file, mocks = {}) {
  const name = path.resolve(__dirname, '..', file + '.ts');
  const mod = new Module(name);
  mod.require = key => Object.hasOwn(mocks, key) ? mocks[key] : require(key);
  mod._compile(ts.transpileModule(fs.readFileSync(name, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, name);
  return mod.exports;
}
const plan = load('constants/pro-plan');
const meter = load('lib/aiMeter');
const shared = { '../constants/pro-plan': plan };
const req = (id = 'device-01', proof = '') => new Request('https://example.test/', { headers: {
  'X-Device-Id': id, ...(proof ? { 'X-Site-Transaction': proof } : {}),
} });
function env(t) {
  const previous = { ...process.env };
  t.after(() => { process.env = previous; });
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.APPLE_IAP_ALLOW_SANDBOX;
  delete process.env.AI_MONTHLY_BUDGET_USD;
  process.env.NODE_ENV = 'production';
  process.env.APPLE_IAP_PRIVATE_KEY = process.env.APPLE_IAP_KEY_ID = process.env.APPLE_IAP_ISSUER_ID = 'test';
}
const fakeProof = 'a.b.c';
test('real Apple library rejects malformed proof, no Apple or AI network call', async t => {
  env(t);
  const fetch = t.mock.method(global, 'fetch', () => { throw Error('unexpected network'); });
  const { appleEntitlement } = load('server/appleSubscription', shared);
  assert.equal(await appleEntitlement(req()), null);
  assert.equal(await appleEntitlement(req('device-01', fakeProof)), 'invalid');
  assert.equal(fetch.mock.callCount(), 0);
});

test('only a matching live Apple transaction grants the shared subscription identity', async t => {
  env(t);
  const config = require('../app.json').expo;
  const appAppleId = Number(require('../eas.json').submit.production.ios.ascAppId);
  const base = { bundleId: config.ios.bundleIdentifier, productId: plan.PRO_PRODUCT_IDS.monthly,
    environment: 'Production', originalTransactionId: '800000111111111', transactionId: '900000001',
    expiresDate: Date.now() + 600000 };
  let proof = { ...base }, current = { ...base }, grace = 0;
  let item = { status: 1, originalTransactionId: base.originalTransactionId, signedTransactionInfo: 'apple' };
  const response = { bundleId: base.bundleId, appAppleId, environment: base.environment, data: [{lastTransactions:[item]}] };
  class Verifier {
    constructor(roots, _, env) { this.env = env; assert.equal(roots[0].length, 583); }
    async verifyAndDecodeTransaction(value) {
      const tx = value === 'apple' ? current : proof;
      if (tx.environment !== this.env) throw new apple.VerificationException(apple.VerificationStatus.INVALID_ENVIRONMENT);
      return tx;
    }
    async verifyAndDecodeRenewalInfo() { return { originalTransactionId: base.originalTransactionId, gracePeriodExpiresDate: grace }; }
  }
  class Client {
    async getAllSubscriptionStatuses(id) { assert.equal(id, proof.transactionId); return response; }
  }
  const { appleEntitlement } = load('server/appleSubscription', { ...shared,
    '@apple/app-store-server-library': { ...apple, SignedDataVerifier: Verifier, AppStoreServerAPIClient: Client } });
  const run = id => appleEntitlement(req(id, fakeProof));
  const key = await run('device-01');
  assert.match(key, /^sub-[a-f0-9]{64}$/);
  assert.equal(await run('device-02'), key);
  for (const change of [{ revocationDate: 1 }, { expiresDate: 1 }, { productId: 'other' },
    { bundleId: 'other' }, { originalTransactionId: 'other' }, { transactionId: '888' }, { isUpgraded: true }]) {
    current = { ...base, ...change };
    assert.equal(await run(), 'invalid');
  }
  current = { ...base };
  for (const status of [2,3,5,undefined]) { item.status = status; assert.equal(await run(), 'invalid'); }
  item.status = 4;
  current.expiresDate = 1;
  item.signedRenewalInfo = 'signed';
  assert.equal(await run(), 'invalid');
  grace = Date.now() + 100000;
  assert.equal(await run(), key);
  item.status = 1;
  current = proof = { ...base, transactionId: '1234', productId: plan.PRO_PRODUCT_IDS.yearly };
  assert.equal(await run(), key);
  current = proof = { ...base, environment: 'Sandbox' };
  response.environment = 'Sandbox';
  assert.equal(await run(), 'invalid');
  process.env.APPLE_IAP_ALLOW_SANDBOX = 'true';
  assert.notEqual(await run(), key);
  assert.match(await run(), /^sub-/);
  delete process.env.APPLE_IAP_PRIVATE_KEY;
  await assert.rejects(run(), /unavailable/);
});

function counter(appleEntitlement, reserveBudget) {
  return load('server/aiAllowance', { ...shared, '../lib/aiMeter': meter, './rateLimit': load('server/rateLimit'),
    './openaiProxy': load('server/openaiProxy', { './rateLimit': {} }),
    './appleSubscription': { appleEntitlement }, './aiBudget': { reserveBudget },
  }).runWithAllowance;
}
test('unverified requests use free limits, rejected transactions and blocked budgets never reach AI', async t => {
  env(t);
  let paid = null, allowed = false, calls = 0, paidCalls = 0;
  const settled = [];
  const run = counter(async () => paid, async () => allowed ? async cost => settled.push(cost) : null);
  const go = (device, use = { enhanced: true }) => run(req(device), use, async enhanced => {
    calls++;
    if (paid) paidCalls++;
    assert.equal(enhanced, !!paid && paidCalls <= plan.PRO_LIMITS.enhancedPerWeek);
    return Response.json({}, { headers: { 'X-Site-Usage': JSON.stringify({ ...meter.emptyTotals(), nanoUsd: 50 }) } });
  });
  for (let i = 0; i < 4; i++) assert.equal((await go()).status, 503);
  paid = 'invalid';
  assert.equal((await go()).status, 403);
  assert.equal(calls, 0);
  paid = null;
  allowed = true;
  assert.equal((await go(undefined, { seconds: 601 })).status, 429);
  for (let i = 0; i < 3; i++) assert.equal((await go()).status, 200);
  assert.equal((await go()).status, 429);
  assert.deepEqual(settled, [50,50,50]);
  paid = 'sub-shared';
  for (let i = 0; i < 100; i++) assert.equal((await go(i % 2 ? 'device-01' : 'device-02')).status, 200);
  assert.equal((await go('device-03')).status, 429);
});

test('global budget requires shared storage, uses 30 USD by default, warns and stops', async t => {
  env(t);
  const { reserveBudget } = load('server/aiBudget', shared);
  await assert.rejects(reserveBudget(false), /storage/);
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'test';
  const events = [], commands = [];
  t.mock.method(console, 'warn', s => events.push(s));
  t.mock.method(global, 'fetch', async (_, init) => {
    commands.push(JSON.parse(init.body));
    return Response.json({ result: ['held','warn','held','done','blocked-first','blocked'][commands.length - 1] });
  });
  const settle = await reserveBudget(false);
  await settle(123);
  await (await reserveBudget(true))(undefined);
  assert.equal(await reserveBudget(true), null);
  assert.equal(await reserveBudget(false), null);
  assert.equal(commands[0][4], '30000000000');
  assert.equal(commands[0][3], commands[2][3]);
  assert.equal(commands[1].at(-1), '123');
  assert.equal(commands[3].at(-1), commands[2][5]);
  assert.deepEqual(events, ['SDR_AI_BUDGET_80_PERCENT', 'SDR_AI_BUDGET_BLOCKED']);
  process.env.AI_MONTHLY_BUDGET_USD = '0';
  assert.equal(await reserveBudget(true), null);
  process.env.AI_MONTHLY_BUDGET_USD = 'bad';
  await assert.rejects(reserveBudget(false));
});
