/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const memory = new Map();
const stubs = {
  '@react-native-async-storage/async-storage': {
    getItem: async key => memory.has(key) ? memory.get(key) : null,
    setItem: async (key, value) => { memory.set(key, value); },
    getAllKeys: async () => [...memory.keys()],
    removeItem: async key => { memory.delete(key); },
    multiGet: async keys => keys.map(k => [k, memory.get(k) ?? null]),
    multiSet: async pairs => { for (const [k,v] of pairs) memory.set(k,v); },
  },
  'react-native': { Platform: { OS: 'ios', Version: '18.2' }, StyleSheet: { create: styles => styles } },
  'expo-file-system': { File: class {}, Directory: class {}, Paths: {} },
  'expo-constants': { expoConfig: { version: '1.0.16' } },
  'expo-updates': { updateId: null },
  './localNotifications': { supportsSystemReminder: false, loadNotifications: async () => ({}), ensureAlertPermission: async () => false },
  './aiProxy': { proxyUrl: value => value, proxyAuthorizationHeaders: () => ({}) },
  './syncStore': { readSyncJson: () => null, writeSyncJson: () => true },
  '@/lib/syncStore': { readSyncJson: () => null, writeSyncJson: () => true },
};
stubs['@react-native-async-storage/async-storage'].default = stubs['@react-native-async-storage/async-storage'];
const cache = new Map();

function resolve(from, request) {
  const base = request.startsWith('@/') ? path.join(root, request.slice(2)) : path.resolve(path.dirname(from), request);
  for (const candidate of [base + '.ts', base + '.tsx', path.join(base, 'index.ts')]) if (fs.existsSync(candidate)) return candidate;
  throw new Error('Cannot resolve ' + request + ' from ' + from);
}

function load(file) {
  if (cache.has(file)) return cache.get(file).exports;
  const module = new Module(file);
  cache.set(file, module);
  module.require = request => {
    if (Object.hasOwn(stubs, request)) return stubs[request];
    if (!request.startsWith('.') && !request.startsWith('@/')) throw new Error('Unexpected import ' + request);
    return load(resolve(file, request));
  };
  module._compile(ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    fileName: file,
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, file);
  return module.exports;
}
const lib = name => load(path.join(root, 'lib', name + '.ts'));
const DAY = 24 * 60 * 60 * 1000;

test('備份提醒：剛開始用 3 天內不提醒、從沒備份過第 3 天提醒、備份後 7 天才再提醒、稍後提醒會延 3 天', () => {
  const { backupReminderState, backupAgeText, parseBackupReminder } = lib('backup/backupReminder');
  const start = Date.UTC(2026, 11, 1);
  assert.deepEqual(backupReminderState({ firstSeenAt: start }, start + 2 * DAY), { show: false, days: null });
  assert.deepEqual(backupReminderState({ firstSeenAt: start }, start + 3 * DAY), { show: true, days: null });
  assert.equal(backupReminderState({ firstSeenAt: start, lastBackupAt: start }, start + 6 * DAY).show, false);
  assert.deepEqual(backupReminderState({ firstSeenAt: start, lastBackupAt: start }, start + 7 * DAY), { show: true, days: 7 });
  assert.equal(backupReminderState({ firstSeenAt: start, lastBackupAt: start, snoozedUntil: start + 9 * DAY }, start + 8 * DAY).show, false);
  assert.equal(backupAgeText(null), '還沒有備份過');
  assert.equal(backupAgeText(0), '今天');
  assert.equal(backupAgeText(12), '12 天前');
  assert.deepEqual(parseBackupReminder('壞掉的資料', 5), { firstSeenAt: 5 });
});

test('錯誤回報：只留錯誤訊息和程式位置，同樣的錯誤 10 分鐘內只算次數，最多留 20 筆', () => {
  const { buildCrashReport, addCrashReport, crashReportsText, MAX_CRASH_REPORTS } = lib('crashReport');
  const error = new TypeError('Cannot read property x');
  const first = buildCrashReport(error, { fatal: false, source: 'crash', screen: '/todo', app: '1.0.16' }, 1000);
  assert.equal(first.message, 'TypeError: Cannot read property x');
  assert.equal(first.screen, '/todo');
  assert.ok(first.stack.split('\n').length <= 25);
  let list = addCrashReport([], first);
  list = addCrashReport(list, { ...buildCrashReport(error, { fatal: true, source: 'crash' }, 2000), stack: first.stack });
  assert.equal(list.length, 1);
  assert.equal(list[0].count, 2);
  assert.equal(list[0].fatal, true);
  for (let index = 0; index < 30; index += 1) list = addCrashReport(list, buildCrashReport('錯誤 ' + index, { fatal: false, source: 'promise' }, 3000 + index));
  assert.equal(list.length, MAX_CRASH_REPORTS);
  assert.match(crashReportsText(list.slice(0, 1)), /錯誤 29/);
  assert.equal(buildCrashReport('x'.repeat(1000), { fatal: false, source: 'crash' }).message.length, 300);
});

test('新手引導：把範例的專案名稱、棟別和帷幕工項換成使用者自己的，使用者改過的分類不動', () => {
  const { applyOnboardingToPresets, splitBuildings, hasExistingData, TRADES } = lib('onboarding');
  const { createDefaultCategories } = lib('sitePresets');
  assert.deepEqual(splitBuildings('A棟 B棟,C棟、A棟'), ['A棟', 'B棟', 'C棟']);
  const categories = createDefaultCategories();
  const result = applyOnboardingToPresets(categories, { trade: 'general', projectName: '信義住宅案', buildings: ['A棟', 'B棟'] });
  const byRole = role => result.find(category => category.role === role).items;
  assert.deepEqual(byRole('project'), ['信義住宅案']);
  assert.deepEqual(byRole('building'), ['A棟', 'B棟']);
  assert.deepEqual(byRole('area'), []);
  assert.deepEqual(byRole('workType'), TRADES.general.workTypes);
  assert.deepEqual(byRole('material'), TRADES.general.materials);
  const custom = categories.map(category => category.role === 'workType' ? { ...category, items: ['我的工項'] } : category);
  const kept = applyOnboardingToPresets(custom, { trade: 'mep', projectName: '', buildings: [] });
  assert.deepEqual(kept.find(category => category.role === 'workType').items, ['我的工項']);
  assert.deepEqual(kept.find(category => category.role === 'project').items, categories.find(category => category.role === 'project').items);
  assert.equal(hasExistingData(['homeWeather_met_v1', 'site-daily-report.ai-device-id.v1']), false);
  assert.equal(hasExistingData(['constructionTodos']), true);
  assert.equal(hasExistingData(['@site_daily_report/report/v1/abc']), true);
});

test('點擊計數器：加減不會小於 0、每天分開記、歸零和點擊都能復原、達到目標會知道', () => {
  const { createCounter, changeCount, resetCount, undoLast, todayCount, reachedTarget, counterSummaryText, parseCounterStore } = lib('tapCounter');
  const now = new Date(2026, 11, 18, 10, 0).getTime();
  let counter = { ...createCounter('進場車次', now), unit: '車', target: 3 };
  counter = changeCount(counter, 1, now);
  counter = changeCount(counter, 1, now + 1000);
  const before = counter;
  counter = changeCount(counter, 1, now + 2000);
  assert.equal(counter.count, 3);
  assert.equal(reachedTarget(before, counter), true);
  assert.equal(todayCount(counter, now), 3);
  assert.equal(changeCount(createCounter('x', now), -1, now).count, 0);
  counter = resetCount(counter, now + 3000);
  assert.equal(counter.count, 0);
  assert.equal(todayCount(counter, now), 3, '歸零不影響今天的數量');
  counter = undoLast(counter);
  assert.equal(counter.count, 3);
  counter = undoLast(counter);
  assert.equal(counter.count, 2);
  assert.equal(todayCount(counter, now), 2);
  const tomorrow = now + DAY;
  counter = changeCount(counter, 1, tomorrow);
  assert.equal(todayCount(counter, tomorrow), 1);
  assert.equal(counterSummaryText(counter, tomorrow), '2026/12/19 進場車次：3 車\n目標 3 車（完成 100%）\n今天 +1 車');
  const store = parseCounterStore(JSON.stringify({ version: 1, selectedId: counter.id, counters: [counter] }));
  assert.equal(store.counters[0].count, 3);
  assert.equal(parseCounterStore('亂碼').counters.length, 1);
});

test('點擊計數器：複製每一次的時間，一次一行「日期 名稱第幾單位 時間」，-1 會拿掉多算的、歸零後從第 1 重數', () => {
  const { createCounter, changeCount, resetCount, undoLast, counterTaps, counterTapsText, parseCounterStore } = lib('tapCounter');
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  let counter = { ...createCounter('單元吊裝', at(18, 9, 0)), unit: '吊' };
  counter = changeCount(counter, 1, at(18, 16, 30));
  counter = changeCount(counter, 1, at(19, 10, 10));
  counter = changeCount(counter, 1, at(19, 10, 20));
  counter = changeCount(counter, 1, at(19, 10, 25));
  counter = changeCount(counter, -1, at(19, 10, 26)); // 多按了一下，修正
  counter = changeCount(counter, 1, at(19, 10, 40));
  counter = changeCount(counter, 1, at(19, 10, 41));
  counter = undoLast(counter); // 按了「復原」
  const today = at(19, 18, 0);
  assert.equal(counterTapsText(counter, 'today', today),
    '2026/12/19 單元吊裝第2吊 10:10\n2026/12/19 單元吊裝第3吊 10:20\n2026/12/19 單元吊裝第4吊 10:40');
  assert.equal(counterTaps(counter, 'all', today).length, 4);
  assert.equal(counterTapsText(counter, 'all', today).split('\n')[0], '2026/12/18 單元吊裝第1吊 16:30');
  counter = resetCount(counter, at(19, 12, 0));
  counter = changeCount(counter, 1, at(19, 13, 5));
  counter = changeCount(counter, -1, at(19, 13, 6));
  counter = changeCount(counter, 1, at(19, 13, 7));
  assert.deepEqual(counterTapsText(counter, 'today', today).split('\n').slice(-2),
    ['2026/12/19 單元吊裝第4吊 10:40', '2026/12/19 單元吊裝第1吊 13:07'], '歸零前的紀錄保留，歸零後從第 1 開始');
  assert.equal(counterTapsText(counter, 'today', at(20, 8, 0)), '', '隔天還沒按就是空的');
  const store = parseCounterStore(JSON.stringify({ version: 1, selectedId: counter.id, counters: [counter], copyMode: 'times', copyRange: 'all' }));
  assert.equal(store.copyMode, 'times');
  assert.equal(store.copyRange, 'all');
  assert.equal(parseCounterStore(JSON.stringify({ version: 1, selectedId: counter.id, counters: [counter] })).copyMode, 'result');
});

test('點擊計數器：可以複製今天全部項目，也可以只複製一個項目；今天沒用過的項目不列出來', () => {
  const { createCounter, changeCount, countersUsedToday, allCountersSummaryText, allCountersTapsText, parseCounterStore } = lib('tapCounter');
  const at = (day, hour, minute) => new Date(2026, 11, day, hour, minute).getTime();
  let lift = { ...createCounter('單元吊裝', at(18, 9, 0)), unit: '吊', target: 10 };
  lift = changeCount(lift, 1, at(18, 15, 0)); // 昨天
  lift = changeCount(lift, 1, at(19, 8, 10));
  lift = changeCount(lift, 1, at(19, 8, 20));
  let trucks = { ...createCounter('進場車次', at(19, 7, 0)), unit: '車' };
  trucks = changeCount(trucks, 1, at(19, 9, 0));
  const idle = changeCount({ ...createCounter('沒用的', at(18, 9, 0)) }, 1, at(18, 10, 0));
  const now = at(19, 18, 0);
  const counters = [lift, idle, trucks];
  assert.deepEqual(countersUsedToday(counters, now).map(counter => counter.name), ['單元吊裝', '進場車次']);
  assert.equal(allCountersSummaryText(counters, now),
    '2026/12/19 今天的計數\n單元吊裝：3 吊（今天 +2 吊，目標 10 吊，完成 30%）\n進場車次：1 車');
  assert.equal(allCountersTapsText(counters, now),
    '【單元吊裝】\n2026/12/19 單元吊裝第2吊 08:10\n2026/12/19 單元吊裝第3吊 08:20\n\n【進場車次】\n2026/12/19 進場車次第1車 09:00');
  assert.equal(allCountersSummaryText(counters, at(20, 8, 0)), '', '隔天還沒用就是空的');
  const store = parseCounterStore(JSON.stringify({ version: 1, selectedId: lift.id, counters, copyScope: 'all' }));
  assert.equal(store.copyScope, 'all');
  assert.equal(parseCounterStore(JSON.stringify({ version: 1, selectedId: lift.id, counters })).copyScope, 'one');
});

test('點擊計數器：數字可以放在文字的任何位置；紀錄列表和複製的每一行一樣，歸零會另外標出來', () => {
  const { createCounter, changeCount, resetCount, counterTapLine, counterLabel, counterFormatPresets, counterTimeline, counterTapsText, parseCounterStore } = lib('tapCounter');
  const at = (hour, minute) => new Date(2026, 11, 19, hour, minute).getTime();
  let counter = { ...createCounter('單元吊裝', at(9, 0)), unit: '吊' };
  assert.equal(counterLabel(counter, 3), '單元吊裝第3吊', '沒改過就是名稱第幾單位');
  assert.equal(counterLabel({ ...counter, name: '鋼梁吊裝' }, 3), '鋼梁吊裝第3吊', '沒改過會跟著名稱變');
  assert.deepEqual(counterFormatPresets(counter).map(format => format.before + 3 + format.after),
    ['單元吊裝第3吊', '第3吊 單元吊裝', '單元吊裝 3吊', '單元吊裝 No.3']);
  counter = { ...counter, format: { before: '單元', after: '吊裝' } };
  assert.equal(counterTapLine(counter, 12, at(10, 10)), '2026/12/19 單元12吊裝 10:10');
  counter = changeCount(counter, 1, at(10, 10));
  counter = changeCount(counter, 1, at(10, 20));
  counter = changeCount(counter, 1, at(10, 25));
  counter = changeCount(counter, -1, at(10, 26));
  counter = resetCount(counter, at(11, 0));
  counter = changeCount(counter, 1, at(11, 5));
  assert.deepEqual(counterTimeline(counter), [
    { kind: 'tap', total: 1, at: at(10, 10) },
    { kind: 'tap', total: 2, at: at(10, 20) },
    { kind: 'reset', from: 2, at: at(11, 0) },
    { kind: 'tap', total: 1, at: at(11, 5) },
  ]);
  assert.equal(counterTapsText(counter, 'today', at(18, 0)),
    '2026/12/19 單元1吊裝 10:10\n2026/12/19 單元2吊裝 10:20\n2026/12/19 單元1吊裝 11:05');
  const saved = parseCounterStore(JSON.stringify({ version: 1, selectedId: counter.id, counters: [counter] }));
  assert.deepEqual(saved.counters[0].format, { before: '單元', after: '吊裝' });
  const broken = parseCounterStore(JSON.stringify({ version: 1, selectedId: counter.id, counters: [{ ...counter, format: { before: 3 } }] }));
  assert.equal(broken.counters[0].format, undefined, '壞掉的設定用預設');
  assert.equal(counterLabel(broken.counters[0], 5), '單元吊裝第5吊');
});

test('共用標籤：備忘錄和待辦讀同一組；壞掉或空的用預設，舊顏色換成新色票，名稱有問題會說原因', () => {
  const { parseSharedTags, DEFAULT_SHARED_TAGS, sharedTagNameProblem, getSharedTagColor } = lib('siteTags');
  const defaults = parseSharedTags(null, null);
  assert.deepEqual(defaults.tags, DEFAULT_SHARED_TAGS);
  assert.deepEqual(parseSharedTags('亂碼', '亂碼').tags, DEFAULT_SHARED_TAGS);
  assert.deepEqual(parseSharedTags('[]', null).tags, DEFAULT_SHARED_TAGS);
  const custom = parseSharedTags(JSON.stringify([' 缺失 ', '備忘', '缺失', '鋼構', 3]), JSON.stringify({ 鋼構: '#123456' }));
  assert.deepEqual(custom.tags, ['缺失', '鋼構'], '去掉空白、重複、已移除的名稱');
  assert.equal(custom.colors.鋼構, '#123456');
  assert.equal(custom.colors.缺失, defaults.colors.缺失);
  assert.equal(getSharedTagColor('沒看過', {}), getSharedTagColor('沒看過', {}), '沒設定顏色的標籤每次都一樣');
  assert.equal(sharedTagNameProblem('鋼構', ['鋼構']), '「鋼構」已經在標籤選項中。');
  assert.match(sharedTagNameProblem('全部', []), /篩選/);
  assert.match(sharedTagNameProblem('一二三四五六七八九十一', []), /10 個字/);
  assert.equal(sharedTagNameProblem('鋼構', ['缺失']), null);
});

test('共用標籤改名：清單、顏色、備忘錄、待辦和待辦預設值一起換成新名稱，App 自動加的標籤也用新名稱', async () => {
  await lib('projectStorage').initializeProjects();
  const { renameSharedTag, onSharedTagRenamed } = lib('sharedTagRename');
  const { resolveSharedTag, withTagRename, parseTagRenames, renameTagIn, moveTagColor } = lib('tagRenames');
  const memos = lib('voiceLogStorage');
  memory.set('@voice_log_tags', JSON.stringify(['缺失', '紀錄', '鋼構']));
  memory.set('@voice_log_tag_colors', JSON.stringify({ 缺失: '#111111', 紀錄: '#222222', 鋼構: '#333333' }));
  memory.set('@voice_logs_history', JSON.stringify([{ id: 'm1', tags: ['缺失', '鋼構'] }, { id: 'm2', tags: ['紀錄'] }]));
  memory.set('constructionTodos', JSON.stringify([{ id: 't1', tags: ['缺失'] }, { id: 't2', tags: ['重要'] }]));
  memory.set('todoDefaultSettings', JSON.stringify({ priority: 'high', tags: ['缺失'] }));
  const heard = [];
  const stop = onSharedTagRenamed((from, to) => heard.push(from + '→' + to));
  await renameSharedTag('缺失', '施工缺失');
  stop();
  assert.deepEqual(heard, ['缺失→施工缺失'], '開著的頁面會收到通知');
  assert.equal(memory.get('@voice_log_tags'), JSON.stringify(['施工缺失', '紀錄', '鋼構']), '順序不變');
  const colors = JSON.parse(memory.get('@voice_log_tag_colors'));
  assert.equal(colors.施工缺失, '#111111', '顏色跟著新名稱');
  assert.equal(colors.缺失, undefined);
  assert.equal(memory.get('@voice_logs_history'), JSON.stringify([{ id: 'm1', tags: ['施工缺失', '鋼構'] }, { id: 'm2', tags: ['紀錄'] }]));
  assert.equal(memory.get('constructionTodos'), JSON.stringify([{ id: 't1', tags: ['施工缺失'] }, { id: 't2', tags: ['重要'] }]));
  assert.deepEqual(JSON.parse(memory.get('todoDefaultSettings')), { priority: 'high', tags: ['施工缺失'] });

  const [issue] = await memos.syncMaterialFloorIssuesToVoiceLogs({ categoryId: 'c', categoryLabel: '帷幕', floorKey: '3F', issues: [{ itemId: 'i', materialCode: 'A-1' }] });
  assert.deepEqual([...issue.tags], ['施工缺失'], '材料缺失自動加的標籤用新名稱');
  assert.equal(memory.get('@voice_log_tags'), JSON.stringify(['施工缺失', '紀錄', '鋼構']), '不會再把舊名稱「缺失」加回來');
  await renameSharedTag('紀錄', '日常紀錄');
  const camera = await memos.addCameraReportToVoiceLogs({ reportDate: '2026-12-19', photoItems: [] });
  assert.deepEqual([...camera.tags], ['日常紀錄'], '相機回報自動加的標籤用新名稱');

  assert.equal(resolveSharedTag('缺失', withTagRename(withTagRename({}, '缺失', '施工缺失'), '施工缺失', '缺失')), '缺失', '改回原名');
  assert.equal(resolveSharedTag('缺失', withTagRename({ 缺失: 'A' }, 'A', 'B')), 'B', '改過兩次也找得到');
  assert.deepEqual({ ...withTagRename({ A: 'B' }, 'C', 'A') }, { C: 'A' }, '新名稱用了以前的舊名稱，就不再轉過去');
  assert.deepEqual({ ...parseTagRenames('亂碼') }, {});
  assert.deepEqual([...renameTagIn(['甲', '乙', '丙'], '甲', '乙')], ['乙', '丙']);
  assert.deepEqual({ ...moveTagColor({ 甲: '#1' }, '乙', '丙') }, { 甲: '#1' });
});

test('天氣預警：強風、雷雨、降雨機率和高溫依門檻提醒，明天有狀況時排好傍晚和早上的通知', () => {
  const { dayAlerts, planWeatherNotices, DEFAULT_WEATHER_ALERT_SETTINGS: settings, shortAlertText, parseWeatherAlertSettings } = lib('weatherAlerts');
  const calm = { date: '2026-12-19', high: 25, low: 18, symbol: 'fair_day', rain: '10%', wind: 4, gust: 7, rainChance: 10, thunder: false };
  assert.deepEqual(dayAlerts(calm, settings), []);
  const storm = { ...calm, wind: 12, gust: 18, rainChance: 80, thunder: true, high: 34 };
  const alerts = dayAlerts(storm, settings);
  assert.deepEqual(alerts.map(alert => alert.kind), ['wind', 'thunder', 'rain', 'heat']);
  assert.equal(alerts[0].title, '強風：風速 12 m/s、陣風 18 m/s');
  assert.equal(shortAlertText(alerts), '強風、雷雨、降雨機率 80%、高溫 34°C');
  assert.deepEqual(dayAlerts({ ...calm, gust: 15 }, settings).map(alert => alert.kind), ['wind']);
  assert.deepEqual(dayAlerts(storm, { ...settings, enabled: false }), []);
  const weather = { days: [storm] };
  const now = new Date(2026, 11, 18, 9, 0);
  assert.deepEqual(planWeatherNotices(weather, settings, now), [], '沒打開通知就不排');
  const plans = planWeatherNotices(weather, { ...settings, notify: true }, now);
  assert.deepEqual(plans.map(plan => new Date(plan.at).getHours()), [18, 6]);
  assert.equal(planWeatherNotices(weather, { ...settings, notify: true }, new Date(2026, 11, 18, 19, 0)).length, 1);
  assert.equal(parseWeatherAlertSettings(JSON.stringify({ wind: 99, rain: 70 })).wind, 10);
  assert.equal(parseWeatherAlertSettings(JSON.stringify({ wind: 99, rain: 70 })).rain, 70);
});

test('天氣預報：每天記下施工時段的最大風速、陣風、降雨機率和雷雨', () => {
  const { summarizeWeather } = lib('homeWeather');
  const hours = Array.from({ length: 48 }, (_, i) => ({
    time: new Date(2026, 11, 18, i).toISOString(),
    data: {
      instant: { details: { air_temperature: 20, wind_speed: i === 3 ? 30 : i === 30 ? 13 : 5, wind_speed_of_gust: i === 31 ? 19 : 8 } },
      next_1_hours: { summary: { symbol_code: i === 35 ? 'heavyrainandthunder' : 'cloudy' }, details: { probability_of_precipitation: i === 34 ? 70 : 10 } },
    },
  }));
  const weather = summarizeWeather({ properties: { timeseries: hours } }, '工地', new Date(2026, 11, 18, 8, 0));
  const today = weather.days[0];
  const tomorrow = weather.days[1];
  assert.equal(today.wind, 5, '半夜 3 點的強風不算施工時段');
  assert.equal(tomorrow.wind, 13);
  assert.equal(tomorrow.gust, 19);
  assert.equal(tomorrow.rainChance, 70);
  assert.equal(tomorrow.thunder, true);
  assert.equal(today.thunder, false);
});

const field = (id, kind, label, extra = {}) => ({ id, kind, label, unit: '', placeholder: '', required: false, output: true,
  hideEmpty: true, hideZero: false, ...extra });

function report(id, date, values, savedAt = 1) {
  const template = {
    id: 'tpl', version: 1, name: '日報', output: {},
    sections: [
      { id: 'crew', title: '出工', mode: 'fixed', visible: true, fields: [], crew: { defaults: [], showTotals: true } },
      { id: 'basic', title: '基本', mode: 'fixed', visible: true, fields: [field('m', 'number', '管理人員', { unit: '人' })] },
      { id: 'done', title: '已完成工作', mode: 'repeat', visible: true,
        fields: [field('w', 'text', '施作工項'), field('q', 'ratio', '完成數量', { unit: '片' })] },
    ],
  };
  return { id, snapshot: { revision: 1, savedAt, text: '', report: { id, date, template, entries: {
    crew: { rows: [], crew: [
      { id: 'a', label: '帷幕組', count: String(values.crew), unit: '人', note: '', children: [] },
      { id: 'b', label: '水電', count: '', unit: '人', note: '', children: [
        { id: 'b1', label: '甲', count: '1' }, { id: 'b2', label: '乙', count: String(values.power) }] },
    ] },
    basic: { rows: [{ id: 'r', values: { m: String(values.manager) } }], crew: [] },
    done: { rows: values.done.map(([work, done, total], index) => ({ id: 'd' + index, values: { w: work, q: { done: String(done), total: String(total) } } })), crew: [] },
  } } } };
}

test('出工人數統計：同一天同一個模板只算最後一份，依工種加總人日、出工天數，並匯出 Excel 可開的 CSV', () => {
  const { latestFormalReports, peopleStats, peopleCsv } = lib('daily-report/stats');
  const saved = [
    report('1', '2026-12-01', { crew: 5, power: 2, manager: 1, done: [] }, 1),
    report('2', '2026-12-01', { crew: 6, power: 2, manager: 1, done: [] }, 2),
    report('3', '2026-12-02', { crew: 4, power: 0, manager: 1, done: [] }),
    report('4', '2026-11-30', { crew: 9, power: 9, manager: 9, done: [] }),
    { id: 'draft-only' },
  ];
  const reports = latestFormalReports(saved);
  assert.equal(reports.length, 3);
  const stats = peopleStats(reports, '2026-12');
  assert.deepEqual(stats.dates, ['2026-12-01', '2026-12-02']);
  assert.deepEqual(stats.rows.map(row => [row.label, row.total, row.days]), [['帷幕組', 10, 2], ['水電', 4, 2], ['管理人員', 2, 2]]);
  assert.equal(stats.total, 16);
  const csv = peopleCsv(stats);
  assert.ok(csv.startsWith('﻿日期,帷幕組,水電,管理人員,合計\r\n2026/12/01,6,3,1,10'));
  assert.match(csv, /合計（人日）,10,4,2,16/);
});

test('進度與估驗：完成數量是累計，本期完成＝月底累計－上月底累計，乘上單價算估驗金額', () => {
  const { latestFormalReports, quantityStats, quantityCsv, monthRange, shiftMonth } = lib('daily-report/stats');
  const reports = latestFormalReports([
    report('1', '2026-11-28', { crew: 1, power: 0, manager: 0, done: [['單元板安裝', 40, 144]] }),
    report('2', '2026-12-05', { crew: 1, power: 0, manager: 0, done: [['單元板安裝', 70, 144], ['打膠', 10, 50]] }),
    report('3', '2026-12-20', { crew: 1, power: 0, manager: 0, done: [['單元板安裝', 135, 144]] }),
    report('4', '2027-01-03', { crew: 1, power: 0, manager: 0, done: [['單元板安裝', 144, 144]] }),
  ]);
  const rows = quantityStats(reports, '2026-12');
  assert.deepEqual(rows.map(row => [row.label, row.before, row.done, row.period, Math.floor(row.percent)]),
    [['打膠', 0, 10, 10, 20], ['單元板安裝', 40, 135, 95, 93]]);
  const csv = quantityCsv(rows, { 單元板安裝: 1200.5 }, '2026-12');
  assert.match(csv, /單元板安裝,片,144,40,95,135,93\.7,1200\.5,114048,162068,2026\/12\/20/);
  assert.match(csv, /合計,,,,,,,,114048,162068,/);
  assert.match(csv, /^﻿2026 年 12 月 進度與估驗數量表/);
  assert.deepEqual(monthRange('2026-02'), { start: '2026-02-01', end: '2026-02-28', days: 28 });
  assert.equal(shiftMonth('2026-01', -1), '2025-12');
  assert.equal(shiftMonth('2026-12', 1), '2027-01');
});

test('CSV：有逗號、引號或換行的格子會加上引號', () => {
  const { buildCsv } = lib('daily-report/stats');
  assert.equal(buildCsv([['a,b', 'say "hi"', '兩\n行', 3]]), '﻿"a,b","say ""hi""","兩\n行",3\r\n');
});

test('戶外模式：字和行高一起放大，沒有字的樣式不動', () => {
  const { scaleStyleFonts } = load(path.join(root, 'constants', 'display-mode.ts'));
  const styles = scaleStyleFonts({ title: { fontSize: 20, lineHeight: 25, color: 'red' }, box: { padding: 4 }, small: { fontSize: 13 } }, 1.12);
  assert.deepEqual(styles.title, { fontSize: 22.5, lineHeight: 28, color: 'red' });
  assert.deepEqual(styles.box, { padding: 4 });
  assert.equal(styles.small.fontSize, 14.5);
});

test('時間樣式：單獨、區間、跨日、各符號與外框可往返，無效或缺一端不輸出', () => {
  const clock = lib('timeFormat');
  const single = { ...clock.CLOCK_DEFAULT, colon: false };
  const range = { ...single, range: true };
  assert.equal(clock.formatSample(single), '1700');
  assert.equal(clock.formatSample(clock.CLOCK_DEFAULT), '17:00');
  assert.equal(clock.formatSample({ ...range, join: ' ~ ' }), '1700 ~ 1900');
  assert.equal(clock.formatSample({ ...range, bracket: 'box' }), '【1700 - 1900】');
  assert.equal(clock.changeTimeMode('23:15', true), '23:15-01:15');
  assert.equal(clock.changeTimeMode('23:15-01:15', false), '23:15');
  for (const colon of [true,false]) for (const bracket of Object.keys(clock.TIME_BRACKETS)) {
    for (const join of clock.TIME_JOINS) {
      const raw = '23:15-01:15';
      assert.equal(clock.parseClockText(clock.formatClock(raw, { ...range, colon, bracket, join }), true), raw);
    }
  }
  for (const invalid of ['12:60-01:30', '24:00-09:00', '-11:00', '09:00-', '09:00']) {
    assert.equal(clock.formatClock(invalid, range), '');
    assert.equal(clock.parseClockText(invalid, true), undefined);
  }
  assert.equal(clock.parseClockText('【1700 - 1900', true), undefined);
  assert.equal(clock.formatClock('17:00'), '17:00');
  const { placeText } = lib('fastInputLayout');
  assert.equal(placeText('吊裝', [], clock.formatSample({ ...range, bracket: 'box' }), 'time', ['time'], false).text, '【1700 - 1900】吊裝');
});

test('時間卡片：同張日報與每筆工項可用不同格式，儲存及重新開啟仍相同', async () => {
  const { createSimpleTemplate, createSimpleList, createSimpleField } = lib('daily-report/simple-template');
  const { createDailyReportStorage } = lib('daily-report/storage');
  const { createReport, createRow } = lib('daily-report/model');
  const { templateIssue, validateDailyReport, generateDailyReport } = lib('daily-report/output');
  const project = lib('projectStorage').storageFor('clock-test');
  const store = createDailyReportStorage(project);
  const template = createSimpleTemplate();
  template.simple.text = '集合〔時間〕\n〔工項清單〕';
  const field = { ...createSimpleField('time'), defaultValue: '17:00' };
  template.sections[0].fields = [field];
  const list = createSimpleList('work');
  const period = { ...createSimpleField('time','時段'), required: true,
    timeFormat: { range: true, colon: false, bracket: 'box', join: ' - ' }, defaultValue: '17:00-' };
  list.fields.push(period);
  list.simpleList.pattern += '〔時段〕';
  template.sections.push(list);
  assert.match(templateIssue(template), /開始和結束/);
  period.defaultValue = '17:00-19:00';
  assert.equal(templateIssue(template), null);
  const saved = await store.saveTemplate(template);
  const report = createReport(saved, '2026-12-02');
  const item = createRow(list.fields, report.date);
  item.values[list.fields[0].id] = '吊裝';
  report.entries[list.id].rows.push(item);
  assert.deepEqual(validateDailyReport(report), []);
  const body = generateDailyReport(report);
  assert.match(body, /集合17:00/);
  assert.match(body, /【1700 - 1900】/);
  await store.saveDraft(report, 0);
  await store.publish(report, 0);
  assert.equal((await createDailyReportStorage(project).loadReports())[0].snapshot.text, body);
  item.values[period.id] = '17:00-';
  assert.ok(validateDailyReport(report).length);
});

test('工地：升級保留舊 key，工地切換前後同名資料互不覆蓋，封存可復原', async () => {
  const { readProjects, reviseProjects, favoriteIds, PROJECTS_KEY } = lib('projects');
  const { storageFor, initializeProjects, changeProject, projects } = lib('projectStorage');
  await initializeProjects();
  assert.equal(readProjects(null, '原工地').sites[0].name, '原工地');
  const first = storageFor('original');
  const next = storageFor('test-north');
  const key = 'constructionTodos';
  await first.setItem(key,'舊資料');
  await changeProject({ type: 'add', id: 'test-north', name: '北區' });
  assert.equal(await next.getItem('cameraReportProjectName'), '北區');
  assert.equal(await next.getItem('projectPresets'), '["北區"]');
  await next.multiSet([[key, '北區資料'], ['site-clock-v1/fast','17:00'], ['site-clock-v1/camera','1700']]);
  assert.deepEqual(await next.multiGet([key,'site-clock-v1/fast','site-clock-v1/camera']), [[key,'北區資料'], ['site-clock-v1/fast','17:00'], ['site-clock-v1/camera','1700']]);
  assert.equal(memory.get(key), '舊資料');
  assert.ok(!(await first.getAllKeys()).some(k => k.startsWith('@sdr/')));
  assert.throws(() => reviseProjects(projects(), { type:'archive',id:'original' }));
  assert.throws(() => reviseProjects(projects(), { type:'add',id:'dup',name:'北區' }));
  await changeProject({ type:'archive',id:'test-north' });
  assert.throws(() => reviseProjects(projects(), { type:'switch',id:'test-north' }));
  await changeProject({ type:'restore',id:'test-north' });
  await changeProject({ type:'switch',id:'test-north' });
  assert.equal(readProjects(memory.get(PROJECTS_KEY)).active, 'test-north');
  await lib('projectStorage').default.setItem(key,'舊頁延遲存檔');
  assert.equal(await next.getItem(key),'北區資料');
  assert.deepEqual(favoriteIds('["b","b","lost","a"]',['a','b'],[]), ['b','a']);
  const { templatesForSite } = lib('daily-report/templates');
  for (const t of templatesForSite('北區')) {
    assert.equal(lib('daily-report/output').templateIssue(t),null);
    assert.equal(t.sections[0].fields[0].defaultValue,'北區');
    assert.doesNotMatch(JSON.stringify(t),/雙星|玄修|漾漾/);
  }
});

test('統計：管理 2 + 實到 16，另計工項分配 16，同名工項依樓層拆分，按工計價不併入人日', () => {
  const { createReport,createRow } = lib('daily-report/model');
  const { BUILTIN_TEMPLATES } = lib('daily-report/templates');
  const stats = lib('daily-report/stats');
  const date = '2026-12-04', sample = createReport(BUILTIN_TEMPLATES[0], date);
  const [head,work,done] = sample.template.sections;
  const h = sample.entries[head.id].rows[0].values;
  h[head.fields[1].id] = [head.fields[1].options[0].id];
  h[head.fields[2].id] = '2';
  h[head.fields[3].id] = '16';
  function add(section,a,b) {
    const row = createRow(section.fields,date);
    row.values[section.fields[0].id] = a;
    row.values[section.fields[1].id] = b;
    sample.entries[section.id].rows.push(row);
  }
  for(const [key,n] of [['C1-33F環梁連接片安裝','2'],['C1-31F單元垂直運輸','10'],['C1-29F單元打膠','2'],['C1-36-37F一次鋁繫件安裝','2']]) add(work,key,n);
  add(done,'單元吊裝',{done:'6',total:'10',location:'29F'});
  add(done,'單元吊裝',{done:'4',total:'10',location:'30F'});
  assert.deepEqual(lib('daily-report/output').validateDailyReport(sample),[]);
  const a = stats.peopleStats([sample,sample], '2026-12');
  assert.deepEqual([a.total,a.workers,a.managers,a.assignments,a.overlaps],[18,16,2,16,[date]]);
  assert.equal(stats.quantityStats([sample], '2026-12').length,2);
  const allocation = { ...sample, entries: { [work.id]: sample.entries[work.id] } };
  const attendance = { ...sample, entries: { [head.id]: sample.entries[head.id] } };
  for (const days of [[allocation, attendance], [attendance, allocation]]) {
    const combined = stats.peopleStats(days, '2026-12');
    assert.deepEqual([combined.total, combined.assignments, combined.overlaps], [18, 16, []]);
  }
  head.fields[3].unit = '工';
  const b = stats.peopleStats([sample], '2026-12');
  assert.deepEqual([b.total,b.labor],[2,16]);
});

test('全 App 搜尋：跨工地、不同格式的樓層與日期、標籤、相簿名、類型與原始定位', () => {
  const { indexSite,matchRecords } = lib('siteSearch');
  const site = {id:'a', name:'西區', archived:false};
  const hits = indexSite(site,new Map([
    ['constructionTodos',[{id:'1', text:'檢查', floor:'Ｃ１-２９Ｆ', tags:['查驗'],dueDate:'2026-12-02'}]],
    ['@voice_logs_history',[{id:'2',originalText:'西側打膠',tags:['查驗']}]],
    ['@site_image_library_v1',{albums:[{id:'al',name:'帷幕'}],photos:[{id:'3',name:'接頭',albumId:'al'}]}],
    ['curtainWallMaterials',{'29F':[{id:'4',code:'TC1-E23-01',issueNote:'查驗'}]}],
    ['@site_daily_report/simple-modules/v1',{data:[{id:'c1',name:'查驗組合',simple:{text:'查驗位置〔樓層〕'}}]}],
    ['secret',['不可搜尋的內容']],
  ]),[{id:'5',snapshot:{report:{template:{name:'工具箱'},date:'2026-12-02'},text:'打膠'}}]);
  assert.equal(matchRecords(hits,'西區 C129F 查驗 2026/12')[0].params.todoId,'1');
  assert.equal(matchRecords(hits,'查驗','voice_log')[0].params.memoId,'2');
  assert.equal(matchRecords(hits,'帷幕')[0].params.photoId,'3');
  assert.deepEqual(matchRecords(hits,'tc1e2301')[0].params,{category:'embed',floor:'29F'});
  assert.equal(matchRecords(hits,'工具箱 打膠')[0].params.reportId,'5');
  assert.equal(matchRecords(hits,'查驗位置 樓層')[0].title,'卡片模組 · 查驗組合');
  assert.equal(matchRecords(hits,'不可搜尋').length,0);
});
