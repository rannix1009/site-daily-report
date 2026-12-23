// 免費版／專業版的上限計算（constants/pro-plan.ts）和上限提示文字（lib/proUpsell.ts）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function compile(relative, resolve) {
  const filename = path.join(root, relative);
  const module = new Module(filename);
  module.require = resolve;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return module.exports;
}

const plan = compile('constants/pro-plan.ts', (name) => { throw new Error('unexpected import ' + name); });
const pushed = [];
const alerts = [];
const upsell = compile('lib/proUpsell.ts', (name) => {
  if (name === '@/constants/pro-plan') return plan;
  if (name === 'expo-router') return { router: { push: (href) => pushed.push(href) } };
  if (name === 'react-native') return { Alert: { alert: (...args) => alerts.push(args) }, Platform: { OS: 'ios' } };
  throw new Error('unexpected import ' + name);
});

// 2026-12-20 10:00 台灣時間
const NOW = Date.UTC(2026, 11, 20, 2, 0, 0);
const DAY = 24 * 60 * 60 * 1000;

test('product ids match the ones set up in App Store Connect', () => {
  assert.equal(plan.PRO_PRODUCT_IDS.monthly, 'com.curtainwall.sitedailyreport2026.pro.monthly');
  assert.equal(plan.PRO_PRODUCT_IDS.yearly, 'com.curtainwall.sitedailyreport2026.pro.yearly');
  assert.deepEqual(plan.PRO_PRODUCT_LIST, [plan.PRO_PRODUCT_IDS.yearly, plan.PRO_PRODUCT_IDS.monthly]);
});

test('days and months follow Taiwan time', () => {
  // 台灣 2026-12-21 00:30 = UTC 12-20 16:30
  assert.equal(plan.taipeiDayKey(Date.UTC(2026, 11, 20, 16, 30)), '2026-12-21');
  assert.equal(plan.taipeiDayKey(Date.UTC(2026, 11, 20, 15, 59)), '2026-12-20');
  assert.equal(plan.taipeiMonthKey(Date.UTC(2026, 11, 31, 16, 0)), '2027-01');
});

test('usage counters reset on a new day or month and ignore bad values', () => {
  const saved = { day: '2026-12-20', ai: 2, month: '2026-12', transcribeSeconds: 120, pdfMonth: '2026-12', pdf: 1 };
  assert.deepEqual(plan.currentUsage(saved, NOW), { ...plan.emptyUsage(NOW), ...saved, weeklyAi: 2 });
  const tomorrow = plan.currentUsage(saved, NOW + DAY);
  assert.equal(tomorrow.ai, 0);
  assert.equal(tomorrow.transcribeSeconds, 120);
  assert.equal(tomorrow.pdf, 1);
  const nextMonth = plan.currentUsage(saved, Date.UTC(2027, 0, 1, 2));
  assert.deepEqual([nextMonth.ai, nextMonth.transcribeSeconds, nextMonth.pdf], [0, 0, 0]);
  assert.deepEqual(plan.currentUsage({ day: '2026-12-20', ai: -3, month: '2026-12', transcribeSeconds: 'x' }, NOW),
    plan.emptyUsage(NOW));
  assert.deepEqual(plan.currentUsage(null, NOW), plan.emptyUsage(NOW));
});

test('AI, voice and PDF allowances for free and Pro', () => {
  const usage = { ...plan.emptyUsage(NOW), ai: 3, transcribeSeconds: 9 * 60, pdf: 3 };
  assert.deepEqual(plan.aiQuota(usage, false), { used: 3, limit: 3, left: 0 });
  assert.deepEqual(plan.aiQuota(usage, true), { used: 3, limit: 100, left: 97 });
  assert.equal(plan.transcribeQuota(usage, false).left, 60);
  assert.equal(plan.transcribeQuota(usage, true).limit, 120 * 60);
  assert.equal(plan.pdfQuota(usage, false).left, 0);
  assert.equal(plan.pdfQuota(usage, true).left, Infinity);
});

test('photos, templates and history limits', () => {
  assert.equal(plan.photosLeft(150, false), 50);
  assert.equal(plan.photosLeft(250, false), 0);
  assert.equal(plan.photosLeft(250, true), Infinity);
  assert.equal(plan.canAddTemplate(0, false), true);
  assert.equal(plan.canAddTemplate(1, false), false);
  assert.equal(plan.canAddTemplate(5, true), true);
  assert.equal(plan.isReportLockedByHistory('2026-11-20', false, NOW), false, 'exactly 30 days ago is still open');
  assert.equal(plan.isReportLockedByHistory('2026-11-19', false, NOW), true);
  assert.equal(plan.isReportLockedByHistory('2026-11-19', true, NOW), false);
  assert.equal(plan.isReportLockedByHistory('', false, NOW), false, 'a report with no date stays open');
});

test('recording length is estimated from file size at 128 kbps', () => {
  assert.equal(plan.audioSecondsFromBytes(16000 * 60), 60);
  assert.equal(plan.audioSecondsFromBytes(10), 1);
  assert.equal(plan.audioSecondsFromBytes(0), 1);
  assert.equal(plan.minutesText(0), '0 分鐘');
  assert.equal(plan.minutesText(30), '不到 1 分鐘');
  assert.equal(plan.minutesText(30 * 60 + 59), '30 分鐘');
});

test('Pro stays on until it expires, with 3 days of grace while offline', () => {
  assert.equal(plan.isProActive(null, NOW), false);
  assert.equal(plan.isProActive({ status: 'unknown' }, NOW), false);
  assert.equal(plan.isProActive({ status: 'free' }, NOW), false);
  assert.equal(plan.isProActive({ status: 'pro', expiresAt: null }, NOW), true);
  assert.equal(plan.isProActive({ status: 'pro', expiresAt: NOW - 2 * DAY }, NOW), true);
  assert.equal(plan.isProActive({ status: 'pro', expiresAt: NOW - 4 * DAY }, NOW), false);
});

test('a limit error is quiet for screens and recognisable for the upsell', () => {
  const error = new upsell.ProLimitError('ai', '今天的 AI 次數用完了。');
  assert.equal(error.name, 'AbortError', 'screens treat it like a cancel and show no error of their own');
  assert.equal(upsell.isProLimitError(error), true);
  assert.equal(upsell.isProLimitError(new Error('x')), false);
  assert.equal(upsell.isProLimitError(null), false);
});

test('upsell text names the limit, and Pro users are not asked to upgrade', () => {
  for (const reason of ['ai', 'aiMonth', 'aiWeek', 'transcribe', 'pdf', 'photos', 'templates', 'history', 'report_stats', 'material', 'forms']) {
    const text = upsell.proUpsellText(reason, false);
    assert.ok(text.title && text.message, reason);
  }
  assert.match(upsell.proUpsellText('ai', false).message, /3 次/);
  assert.match(upsell.proUpsellText('photos', false).title, /200 張/);
  assert.match(upsell.proUpsellText('forms', false).title, /自訂表單/);

  alerts.length = 0;
  upsell.showProUpsell('ai', true);
  assert.equal(alerts[0][2].length, 1, 'Pro users only get an OK button');
  upsell.showProUpsell('pdf', false);
  const buttons = alerts[1][2];
  assert.deepEqual(buttons.map((button) => button.text), ['之後再說', '了解專業版']);
  buttons[1].onPress();
  assert.deepEqual(pushed, ['/pro']);
});

test('settings 方案 row shows how many AI uses are left today', () => {
  assert.equal(plan.planSubtitle(false, 2), '免費版 · 今天 AI 還剩 2 次');
  assert.equal(plan.planSubtitle(false, 0), '免費版 · 今天的 AI 次數用完了');
  assert.equal(plan.planSubtitle(true, 98), '專業版使用中 · 今天 AI 還剩 98 次');
  assert.equal(plan.planSubtitle(false, null), '免費版 · 看看專業版有什麼');
  const settings = fs.readFileSync(path.join(__dirname, '..', 'app/modal.tsx'), 'utf8');
  assert.ok(settings.includes('const aiLeft = usageLoaded() ? aiQuota(usage, pro).left : null;'));
});

test('usage rolls over at Monday and month boundaries independently in Taipei time', () => {
  const sunday = Date.parse('2026-12-20T15:59:59Z');
  const first = { ...plan.emptyUsage(sunday), ai: 2, weeklyAi: 149, enhanced: 12, chatNanoUsd: 50_000_000 };
  assert.equal(first.week, '2026-12-14');
  assert.equal(plan.aiAllowances(first, true).available, 1);
  assert.equal(plan.aiAllowances(first, false).blocked, 'aiMonth');
  const monday = plan.currentUsage(first, sunday + 1000);
  assert.deepEqual([monday.week, monday.weeklyAi, monday.enhanced, monday.chatNanoUsd], ['2026-12-21', 0, 0, 50_000_000]);
  const december = { ...first, week: '2026-12-28', day: '2026-12-31', weeklyAi: 150, transcribeSeconds: 350 };
  const january = plan.currentUsage(december, Date.parse('2026-12-31T16:00:00Z'));
  assert.deepEqual([january.week, january.weeklyAi, january.enhanced, january.chatNanoUsd, january.transcribeSeconds],
    ['2026-12-28', 150, 12, 0, 0]);
  assert.equal(plan.aiAllowances(january, true).blocked, 'aiWeek');
  assert.equal(plan.aiAllowances({ ...january, weeklyAi: 15 }, false).available, 0);
  assert.equal(plan.aiAllowances({ ...january, weeklyAi: 15 }, true).available, 100);
  assert.equal(plan.aiAllowances({ ...january, weeklyAi: 16, chatNanoUsd: 1e9 }, true).blocked, 'aiMonth');
});
