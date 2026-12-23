const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(file, mocks = {}) {
  const filename = path.resolve(__dirname, '..', file);
  const mod = new Module(filename);
  mod.require = key => {
    if (Object.hasOwn(mocks, key)) return mocks[key];
    throw new Error('Unexpected dependency ' + key);
  };
  mod._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return mod.exports;
}

const meter = load('lib/aiMeter.ts');
const plan = load('constants/pro-plan.ts');
const server = load('server/aiMeter.ts', { '../lib/aiMeter': meter, '../constants/pro-plan': plan });
const models = load('constants/ai-model.ts');
const apiMocks = {
  '@/constants/ai-model': models, '@/constants/pro-plan': plan,
  '@/server/aiAllowance': { runWithAllowance: (_request, _use, work) => work(false) },
};
const shortcuts = load('lib/aiShortcuts.ts');
const proxy = load('server/openaiProxy.ts', { './rateLimit': {} });
const chat = { feature: 'todo', model: 'gpt-6-luna' };
const usage = { prompt_tokens: 1000, completion_tokens: 600, prompt_tokens_details: { cached_tokens: 200 } };

test('Luna uses actual input, cached portion, output and long-context cutover', () => {
  assert.deepEqual(meter.usageFor(chat, { usage }), {
    calls: 1, input: 1000, output: 600, cached: 200, seconds: 0, unpriced: 0, estimated: 0, nanoUsd: 382000,
  });
  for (const n of [272000, 272001]) {
    const row = meter.usageFor(chat, { usage: { ...usage, prompt_tokens: n } });
    assert.equal(row.nanoUsd, n === 272000 ? (n - 200) * 100 + 2000 + 300000 : (n - 200) * 200 + 4000 + 450000);
  }
  assert.equal(meter.usageFor(chat, {}).unpriced, 1);
  assert.equal(meter.usageFor(chat, { usage, service_tier: 'priority' }).unpriced, 1);
  assert.equal(meter.usageFor({ ...chat, model: 'other' }, { usage }).unpriced, 1);
  assert.equal(meter.usageFor(chat, { usage: { ...usage, prompt_tokens: 2 } }).unpriced, 1);
  assert.equal(meter.featureKey('__proto__'), 'other');
  assert.equal(meter.featureKey('constructor'), 'other');
});

test('audio counts returned seconds before duration, device or file-size estimates', () => {
  const voice = { model: 'gpt-transcribe', feature: 'memoSpeech', audio: { measuredMs: 5100, bytes: 16000 } };
  assert.equal(meter.usageFor(voice, { usage: { seconds: 60 }, duration: 90 }).nanoUsd, 4500000);
  assert.equal(meter.usageFor(voice, { duration: 12.3 }).seconds, 13);
  assert.equal(meter.usageFor(voice, {}).seconds, 6);
  assert.equal(meter.usageFor(voice, {}).estimated, 1);
  voice.audio.measuredMs = 0;
  assert.equal(meter.usageFor(voice, {}).seconds, 1);
  assert.equal(meter.usageFor(voice, { usage: { seconds: 10 } }).estimated, 0);
});

test('shortcuts open only exact menu commands and never swallow dictated work', () => {
  const menu = [{ title: 'AI 語音備忘錄', route: '/voice_log' }, { title: '材料管控', route: '/material' }];
  assert.equal(shortcuts.localMenuRoute('請幫我打開材料管控。', menu), '/material');
  assert.equal(shortcuts.localMenuRoute('開啟 AI 語音備忘錄分頁', menu), '/voice_log');
  assert.equal(shortcuts.localMenuRoute('進入備忘錄', menu), '/voice_log');
  assert.equal(shortcuts.localMenuRoute('打開備忘錄 記錄 B1 到料', menu), undefined);
  assert.equal(shortcuts.localMenuRoute('幫我記錄材料管控', menu), undefined);
  assert.equal(shortcuts.materialVocabulary(JSON.stringify({ B1: [{ code: 'TC1-4', issueNote: '不要上傳' }, { num: '17' }] })), 'TC1-4、17');
  assert.equal(shortcuts.materialVocabulary('{oops'), '');
});

test('a single JSON memo response supplies correction and summary, broken responses cannot replace the text', () => {
  const req = shortcuts.memoRequest(chat.model, '原文', 'TC1');
  assert.equal(req.response_format.type, 'json_object');
  assert.equal(JSON.parse(req.messages[1].content).紀錄, '原文');
  assert.deepEqual(shortcuts.parseMemoResponse('{"text":"校正","summary":"進度  正常"}'), { text: '校正', summary: '進度 正常' });
  assert.equal(shortcuts.parseMemoResponse('{"text":"原文"}').summary, '原文');
  assert.throws(() => shortcuts.parseMemoResponse('{"summary":"不完整"}'), /未收到/);
  assert.throws(() => shortcuts.parseMemoResponse('oops'), /未收到/);
});

test('old and new app multipart requests reach GPT-Transcribe with safe hints and no legacy fields', async () => {
  for (const [model, key] of [['whisper-1', 'language'], ['gpt-transcribe', 'languages[]']]) {
    let outgoing;
    const handler = load('app/api/ai/transcribe+api.ts', { ...apiMocks,
      '@/server/openaiProxy': { ...proxy, guardProxyRequest: async () => null,
        forwardOpenAiRequest: async (url, req) => {
          assert.equal(url, '/audio/transcriptions');
          outgoing = req.body;
          return Response.json({ text: '轉寫', usage: { seconds: 12 } });
        },
      },
      '@/server/aiMeter': { meteredResponse: (res, meta) => {
        assert.equal(meta.model, 'gpt-transcribe');
        assert.equal(meta.audio.measuredMs, 2200);
        assert.equal(meta.feature, 'homeSpeech');
        return res;
      } },
    });
    const form = new FormData();
    form.append('file', new Blob(['audio']), 'a.m4a');
    form.append('model', model);
    form.append(key, 'zh');
    form.append('feature', 'homeSpeech');
    form.append('durationMs', '2200');
    form.append('prompt', '預埋件、TC1、TC1、<非法>、\n 試水');
    const response = await handler.POST(new Request('https://example.test/audio', { method: 'POST', body: form }));
    assert.equal(response.status, 200);
    assert.equal(outgoing.get('model'), 'gpt-transcribe');
    assert.deepEqual(outgoing.getAll('languages[]'), ['zh']);
    assert.deepEqual(outgoing.getAll('keywords[]'), ['預埋件', 'TC1', '試水']);
    for (const forbidden of ['language', 'feature', 'durationMs']) assert.equal(outgoing.has(forbidden), false);
  }
});

test('proxy meters actual responses, without forwarding local fields or storing content', async t => {
  const commands = [];
  const logs = [];
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.test/';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'fake';
  t.mock.method(console, 'info', line => logs.push(line));
  t.mock.method(global, 'fetch', async (url, req) => {
    assert.equal(url, 'https://example.test/multi-exec');
    commands.push(...JSON.parse(req.body));
    return Response.json(commands.map(() => ({ result: 1 })));
  });
  const handler = load('app/api/ai/chat+api.ts', { ...apiMocks,
    '@/server/aiMeter': server,
    '@/server/openaiProxy': { ...proxy, guardProxyRequest: async () => null,
      forwardOpenAiRequest: async (url, req) => {
        assert.equal(url, '/chat/completions');
        assert.equal(Object.hasOwn(JSON.parse(req.body), 'feature'), false);
        return Response.json({ usage, choices: [{ message: { content: 'private reply' } }] });
      },
    },
  });
  const response = await handler.POST(new Request('https://example.test/chat', {
    method: 'POST', body: JSON.stringify({ ...chat, messages: [{ role: 'user', content: 'private input' }] }),
  }));
  assert.equal((await response.json()).choices[0].message.content, 'private reply');
  assert.equal(JSON.parse(response.headers.get('X-Site-Usage')).nanoUsd, 382000);
  assert.match(response.headers.get('access-control-expose-headers'), /X-Site-Usage/);
  assert.ok(commands.some(cmd => cmd[2] === 'todo:nanoUsd' && cmd[3] === '382000'));
  assert.equal(commands.at(-1)[0], 'EXPIRE');
  assert.equal(commands.at(-1)[2], String(400 * 86400));
  assert.match(logs[0], /"stored":true/);
  assert.doesNotMatch(JSON.stringify([commands, logs]), /private|fake/);
  const error = new Response('unavailable', { status: 503 });
  assert.equal(await server.meteredResponse(error, chat), error);
  assert.equal(logs.length, 1);
});

test('a missing cost store does not break chat responses', async t => {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'fake';
  t.mock.method(global, 'fetch', async () => { throw new Error('network'); });
  const logs = [];
  t.mock.method(console, 'info', line => logs.push(line));
  const response = await server.meteredResponse(Response.json({ text: 'original' }), { ...chat, feature: 'arbitrary name' });
  assert.equal((await response.json()).text, 'original');
  assert.equal(JSON.parse(response.headers.get('X-Site-Usage')).unpriced, 1);
  assert.match(logs[0], /"stored":false/);
  assert.doesNotMatch(logs[0], /arbitrary name|original/);
});

test('device totals serialize simultaneous calls, stay separate by feature, roll over at Taipei midnight and survive reopening', async t => {
  let date = Date.parse('2026-12-31T15:59:59Z');
  t.mock.method(Date, 'now', () => date);
  let raw = null;
  const open = () => load('lib/deviceAiUsage.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async () => raw, setItem: async (key, value) => { raw = value; },
    }, '@/constants/pro-plan': plan, './aiMeter': meter,
  });
  const store = open();
  const header = JSON.stringify(meter.usageFor(chat, { usage }));
  await Promise.all([store.recordDeviceUsage('todo', header), store.recordDeviceUsage('todo', header), store.recordDeviceUsage('memo', null)]);
  const current = await open().readDeviceUsage();
  assert.equal(current.today.todo.nanoUsd, 764000);
  assert.equal(current.month.memo.unpriced, 1);
  date += 2000;
  await store.recordDeviceUsage('month', header);
  const next = await open().readDeviceUsage();
  assert.equal(next.day, '2027-01-01');
  assert.equal(next.last.todo.calls, 2);
  assert.equal(next.today.month.calls, 1);
  assert.equal(next.month.todo, undefined);
});

function localCounter(t) {
  const old = { ...process.env };
  t.after(() => { process.env = old; });
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  delete process.env.UPSTASH_REDIS_REST_URL;
  return load('server/aiAllowance.ts', {
    './appleSubscription': { appleEntitlement: async () => 'sub-test' },
    './aiBudget': { reserveBudget: async () => async () => {} },
    '../lib/aiMeter': meter, '../constants/pro-plan': plan, './openaiProxy': proxy, './rateLimit': load('server/rateLimit.ts'),
  });
}
const quotaRequest = () => new Request('https://example.test/chat', { headers: { 'X-Device-Id': 'test-device' } });
const counted = (nanoUsd, seconds = 0) => Response.json({}, { headers: {
  'X-Site-Usage': JSON.stringify({ ...meter.emptyTotals(), seconds, nanoUsd, calls: 1 }),
} });

test('Terra bills cached, standard and long context correctly and the automatic route has narrow eligibility', () => {
  assert.equal(meter.usageFor({ ...chat, model: models.ENHANCED_MODEL }, { usage }).nanoUsd, 3810000);
  assert.equal(meter.usageFor({ ...chat, model: models.ENHANCED_MODEL }, {
    usage: { ...usage, prompt_tokens: 272001 },
  }).nanoUsd, (272001 - 200) * 2000 + 200 * 100 + 600 * 7500);
  assert.ok(models.enhancementEligible('daily'));
  for (const name of ['template', 'form', 'memo', 'todo', 'home', 'journal', 'month', 'week', 'other']) assert.ok(!models.enhancementEligible(name));
  // 模板辨識和表單辨識（AI 辨識這一頁）一律用 Terra
  for (const name of ['template', 'form']) assert.ok(models.alwaysEnhanced(name));
  for (const name of ['daily', 'translate', 'home', 'other']) assert.ok(!models.alwaysEnhanced(name));
  assert.equal(models.enhancementEligible('translate', 79), false);
  assert.equal(models.enhancementEligible('translate', 80), true);
});

test('proxy chooses the model, 13th enhanced request uses Luna, and unsupported direct models never reach the provider', async t => {
  const counter = localCounter(t);
  t.mock.method(console, 'info', () => {});
  const sent = [];
  const handler = load('app/api/ai/chat+api.ts', {
    ...apiMocks, '@/server/aiMeter': server, '@/server/aiAllowance': counter,
    '@/server/openaiProxy': { ...proxy, guardProxyRequest: async () => null,
      forwardOpenAiRequest: async (_url, init) => {
        sent.push(JSON.parse(init.body));
        return Response.json({ usage, choices: [{ message: { content: 'ok' } }] });
      },
    },
  });
  const send = (extra, size = 100) => handler.POST(new Request('https://example.test/chat', {
    method: 'POST', headers: quotaRequest().headers, body: JSON.stringify({ ...chat, feature: 'daily', enhanced: true,
      messages: [{ role: 'user', content: 'a'.repeat(size) }], ...extra }),
  }));
  for (const model of ['gpt-6.2-sol', 'gpt-6.3-astra', models.ENHANCED_MODEL]) assert.equal((await send({ model })).status, 400);
  assert.equal((await send({ messages: Array(2).fill({ role: 'user', content: 'x'.repeat(60000) }) })).status, 413);
  assert.equal(sent.length, 0);
  for (const options of [{ feature: 'month' }, { feature: 'home' }, { enhanced: false }, { feature: 'translate', translationLength: 79 }]) {
    assert.equal((await send(options)).headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
  }
  assert.equal((await send({}, 16001)).headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
  const results = await Promise.all(Array.from({ length: 13 }, () => send({ feature: 'translate', translationLength: 80 })));
  assert.equal(results.filter(r => r.headers.get('X-Site-Model') === models.ENHANCED_MODEL).length, 12);
  assert.equal(results.filter(r => r.headers.get('X-Site-Model') === models.AI_CHAT_MODEL).length, 1);
  for (const req of sent) {
    for (const key of ['enhanced', 'feature', 'translationLength']) assert.equal(key in req, false);
    if (req.model === models.ENHANCED_MODEL) assert.ok(req.max_completion_tokens <= 8192);
  }
});

test('server reserves before forwarding, refunds failures, and separates daily, weekly and monthly windows', async t => {
  let now = Date.parse('2026-12-21T10:00:00+08:00');
  t.mock.method(Date, 'now', () => now);
  const { runWithAllowance } = localCounter(t);
  const go = (work = () => counted(100)) => runWithAllowance(quotaRequest(), { enhanced: true }, work);
  await assert.rejects(go(() => { throw new Error('cancelled'); }), /cancelled/);
  assert.equal((await go(() => new Response(null, { status: 500 }))).status, 500);
  let enhancedCount = 0;
  const responses = await Promise.all(Array.from({ length: 102 }, () => go(grant => {
    enhancedCount += Number(grant);
    return counted(100);
  })));
  assert.equal(enhancedCount, 12);
  assert.equal(responses.filter(r => r.status === 200).length, 100);
  assert.equal(responses.filter(r => r.headers.get('X-Site-Limit') === 'ai').length, 2);
  now += 86400000;
  for (let i = 0; i < 50; i++) assert.ok((await go()).ok);
  assert.equal((await go()).headers.get('X-Site-Limit'), 'aiWeek');
  now += 6 * 86400000;
  assert.ok((await go(granted => { assert.ok(granted); return counted(1e9); })).ok);
  assert.equal((await go()).headers.get('X-Site-Limit'), 'aiMonth');
  const audio = (seconds, work = () => counted(0, seconds)) => runWithAllowance(quotaRequest(), { seconds }, work);
  assert.ok((await audio(120, () => counted(0, 60))).ok);
  await audio(110, () => new Response(null, { status: 400 }));
  assert.ok((await audio(7140)).ok);
  assert.equal((await audio(1)).headers.get('X-Site-Limit'), 'transcribe');
  now = Date.parse('2027-01-01T00:00:00+08:00');
  assert.ok((await audio(60)).ok);
  assert.ok((await go()).ok);
});

test('shared quota reservation uses the original keys when settling and fails closed on unavailable storage', async t => {
  const { runWithAllowance } = localCounter(t);
  process.env.UPSTASH_REDIS_REST_URL = 'https://example.test/';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'fake';
  const calls = [];
  t.mock.method(global, 'fetch', async (url, init) => {
    assert.equal(url, 'https://example.test');
    calls.push(JSON.parse(init.body));
    return Response.json({ result: ['enhanced', 'done', 'aiWeek', null][calls.length - 1] });
  });
  const go = () => runWithAllowance(quotaRequest(), { enhanced: true }, grant => { assert.ok(grant); return counted(123); });
  assert.ok((await go()).ok);
  assert.equal(calls[0][0], 'EVAL');
  assert.deepEqual(calls[0].slice(2, 9), calls[1].slice(2, 9));
  assert.equal(calls[0][12], 'reserve');
  assert.deepEqual(calls[1].slice(11, 13), ['123', 'settle']);
  assert.equal((await go()).headers.get('X-Site-Limit'), 'aiWeek');
  assert.equal((await go()).status, 503);
});

test('device usage prevents duplicate reservations, only charges successful work, and keeps charges after reopening', async t => {
  let now = Date.parse('2026-12-20T14:00:00Z');
  t.mock.method(Date, 'now', () => now);
  let pro = false;
  let raw = null;
  class Limit extends Error { constructor(reason) { super(reason); } }
  const open = () => load('lib/usageQuota.ts', {
    '@react-native-async-storage/async-storage': {
      getItem: async () => raw, setItem: async (_key, value) => { raw = value; },
    }, react: {}, '@/constants/pro-plan': plan, './aiMeter': meter, './subscription': { isPro: () => pro },
    './proUpsell': { ProLimitError: Limit, showProUpsell() {} },
  });
  const first = open();
  assert.equal(await first.availableAiRequests(), 3);
  const free = first.reserveAiUse(null, true);
  assert.equal(free.enhanced, false);
  free.release();
  assert.equal(await first.availableAiRequests(), 3);
  const reservations = [1, 2, 3].map(() => first.reserveAiUse(null, true));
  assert.throws(() => first.reserveAiUse(null, true), /進行中/);
  const debit = reservations.map(r => r.commit(null, false));
  assert.throws(() => first.reserveAiUse(null, true), /ai/);
  await Promise.all(debit);
  await reservations[0].commit(null, false);
  pro = true;
  const second = open();
  assert.equal(await second.availableAiRequests(), 97);
  const speech = second.reserveAiUse(7200, false);
  assert.throws(() => second.reserveAiUse(1, false), /處理中/);
  await speech.commit(counted(4500000, 60).headers.get('X-Site-Usage'), false);
  assert.equal(second.readUsage().transcribeSeconds, 60);
  assert.equal(second.readUsage().chatNanoUsd, 0);
  const extras = Array.from({ length: 13 }, () => second.reserveAiUse(null, true));
  assert.equal(extras.filter(r => r.enhanced).length, 12);
  await Promise.all(extras.map((r, i) => r.commit(counted(100).headers.get('X-Site-Usage'), i < 11)));
  assert.equal(second.readUsage().enhanced, 11);
  assert.equal(second.readUsage().weeklyAi, 16);
  assert.equal(second.readUsage().chatNanoUsd, 1300);
  const last = second.reserveAiUse(null, true);
  now += 3 * 3600000;
  await last.commit(counted(1e9).headers.get('X-Site-Usage'), true);
  const third = open();
  assert.equal(await third.availableAiRequests(), 0);
  assert.equal(third.readUsage().weeklyAi, 0);
  assert.equal(third.readUsage().enhanced, 0);
  assert.equal(third.readUsage().chatNanoUsd, 1e9 + 1300);
  assert.throws(() => third.reserveAiUse(null, true), /aiMonth/);
  assert.doesNotThrow(() => third.reserveAiUse(10, false));
});

test('a denied Terra model falls back once, without consuming enhanced quota or retrying unrelated errors', async t => {
  const counter = localCounter(t);
  t.mock.method(console, 'info', () => {});
  const sent = [];
  const handler = load('app/api/ai/chat+api.ts', {
    ...apiMocks, '@/server/aiMeter': server, '@/server/aiAllowance': counter,
    '@/server/openaiProxy': { ...proxy, guardProxyRequest: async () => null, forwardOpenAiRequest: async (_url, req) => {
      sent.push(JSON.parse(req.body).model);
      if (sent.length === 1) return Response.json({ error: { code: 'model_not_found' } }, { status: 404 });
      if (sent.length === 3) return Response.json({ error: { code: 'server_error' } }, { status: 503 });
      return Response.json({ usage });
    } },
  });
  const send = () => handler.POST(new Request('https://example.test/chat', {
    method: 'POST', headers: quotaRequest().headers, body: JSON.stringify({ ...chat, feature: 'daily', enhanced: true,
      messages: [{ role: 'user', content: '日報' }] }),
  }));
  const first = await send();
  assert.equal(first.headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
  assert.equal((await send()).status, 503);
  assert.deepEqual(sent, [models.ENHANCED_MODEL, models.AI_CHAT_MODEL, models.ENHANCED_MODEL]);
  for (let i = 0; i < 12; i++) assert.equal((await send()).headers.get('X-Site-Model'), models.ENHANCED_MODEL);
  assert.equal((await send()).headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
});

test('貼上日報，辨識卡片 always uses Terra, without spending the weekly enhanced uses', async t => {
  const counter = localCounter(t);
  t.mock.method(console, 'info', () => {});
  const sent = [];
  let denyFirst = true;
  const handler = load('app/api/ai/chat+api.ts', {
    ...apiMocks, '@/server/aiMeter': server, '@/server/aiAllowance': counter,
    '@/server/openaiProxy': { ...proxy, guardProxyRequest: async () => null, forwardOpenAiRequest: async (_url, init) => {
      const model = JSON.parse(init.body).model;
      sent.push(model);
      if (denyFirst) { denyFirst = false; return Response.json({ error: { code: 'model_not_found' } }, { status: 404 }); }
      return Response.json({ usage, choices: [{ message: { content: 'ok' } }] });
    } },
  });
  const send = (feature, enhanced, size = 100) => handler.POST(new Request('https://example.test/chat', {
    method: 'POST', headers: quotaRequest().headers, body: JSON.stringify({ ...chat, feature, enhanced,
      messages: [{ role: 'user', content: 'a'.repeat(size) }] }),
  }));
  // 供應商說沒有這個模型時，只改用 Luna 一次
  assert.equal((await send('template', false)).headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
  assert.deepEqual(sent, [models.ENHANCED_MODEL, models.AI_CHAT_MODEL]);
  for (let i = 0; i < 13; i++) assert.equal((await send('template', i % 2 === 0)).headers.get('X-Site-Model'), models.ENHANCED_MODEL);
  assert.equal((await send('template', false, 16001)).headers.get('X-Site-Model'), models.AI_CHAT_MODEL);
  // 表單範本編輯器的「AI 辨識這一頁」也一律用 Terra，舊版 App 送 enhanced: true 也不扣加強次數
  for (let i = 0; i < 13; i++) assert.equal((await send('form', i % 2 === 0)).headers.get('X-Site-Model'), models.ENHANCED_MODEL);
  // 模板辨識、表單辨識沒有用掉每週 12 次加強：日報填寫仍然拿得到 Terra
  assert.equal((await send('daily', true)).headers.get('X-Site-Model'), models.ENHANCED_MODEL);
  const app = fs.readFileSync(path.resolve(__dirname, '..', 'lib/aiProxy.ts'), 'utf8');
  assert.match(app, /reservation\.enhanced && response\.headers\.get\('x-site-model'\) === ENHANCED_MODEL/);
});
