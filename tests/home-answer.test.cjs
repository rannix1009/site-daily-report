// 首頁 AI 總機的直接回答（lib/homeAnswer.ts）、開發者工具連點（lib/developerTools.ts），
// 以及切換工地過場、自訂常用功能拖移、AI 用量只給開發者看、AI 常用詞編輯按鈕的畫面規則。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function compile(relative, resolve) {
  const filename = path.join(root, relative);
  const module = new Module(filename);
  module.require = resolve;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return module.exports;
}

const dates = compile('lib/dateUtils.ts', (name) => { throw new Error('unexpected import ' + name); });
const answer = compile('lib/homeAnswer.ts', (name) => {
  if (name === './dateUtils') return dates;
  throw new Error('unexpected import ' + name);
});
const label = (symbol) => (symbol.includes('rain') ? '有雨' : '晴朗');

// 2026-12-22（星期二）上午 9 點
const now = new Date(2026, 11, 22, 9, 0);
const weather = {
  place: '台北市', fetched: new Date(2026, 11, 22, 8, 30).getTime(), temperature: 18, feels: 16, symbol: 'clearsky_day',
  rain: '10%', humidity: 70, wind: 3,
  days: [
    { date: '2026-12-22', high: 21, low: 15, symbol: 'clearsky_day', rain: '0%', wind: 3, gust: 6, rainChance: 10, thunder: false },
    { date: '2026-12-23', high: 19, low: 14, symbol: 'rain', rain: '80%', wind: 9, gust: 16, rainChance: 80, thunder: true },
  ],
};

test('only plain weather questions are answered on the phone; anything to record goes to the AI', () => {
  assert.deepEqual(answer.weatherQuestion('明天天氣如何'), { day: 1, now: false });
  assert.deepEqual(answer.weatherQuestion('明天會下雨嗎？'), { day: 1, now: false });
  assert.deepEqual(answer.weatherQuestion('後天天氣好不好'), { day: 2, now: false });
  assert.deepEqual(answer.weatherQuestion('今天天氣'), { day: 0, now: false });
  assert.deepEqual(answer.weatherQuestion('現在幾度'), { day: 0, now: true });
  assert.equal(answer.weatherQuestion('明天下雨要記得蓋帆布'), null);
  assert.equal(answer.weatherQuestion('提醒我明天下雨收材料'), null);
  assert.equal(answer.weatherQuestion('週六會下雨嗎'), null);
  assert.equal(answer.weatherQuestion('大後天天氣如何'), null);
  assert.equal(answer.weatherQuestion('C1-18F 預埋件安裝完成'), null);
  assert.equal(answer.weatherQuestion('明天天氣如何，如果下雨的話灌漿要不要改到後天比較好'), null);
});

test('weather answers use the home weather card forecast with site safety tips', () => {
  const text = answer.weatherAnswer({ day: 1, now: false }, weather, now, label, (day) => (day.thunder ? ['可能有雷雨。停止高處作業。'] : []));
  assert.match(text, /^明天（12\/23 星期三） 台北市/);
  assert.match(text, /有雨，氣溫 14～19°C/);
  assert.match(text, /降雨機率最高 80%/);
  assert.match(text, /風速 9 m\/s，陣風 16 m\/s/);
  assert.match(text, /施工提醒：\n・可能有雷雨。停止高處作業。/);
  assert.match(text, /預報更新於 8:30/);
  const current = answer.weatherAnswer({ day: 0, now: true }, weather, now, label);
  assert.match(current, /^現在 台北市：晴朗，18°C（體感 16°C）/);
  assert.match(answer.weatherAnswer({ day: 2, now: false }, weather, now, label), /沒有後天（12\/24 星期四）的預報/);
  assert.match(answer.weatherAnswer({ day: 1, now: false }, null, now, label), /允許「定位」/);
  const old = { ...weather, fetched: now.getTime() - 8 * 3600000 };
  assert.match(answer.weatherAnswer({ day: 0, now: false }, old, now, label), /8 小時前更新/);
});

test('the AI gets today and the three-day forecast so it does not make weather up', () => {
  const context = answer.answerContext(weather, now, label);
  assert.match(context, /今天是 2026\/12\/22 星期二，現在 9:00/);
  assert.match(context, /只有今天到後天/);
  assert.match(context, /明天（12\/23 星期三）：有雨，氣溫 14～19°C/);
  assert.match(answer.answerContext(null, now, label), /還沒有天氣預報/);
  assert.equal(answer.parseCachedWeather('{bad'), null);
  assert.equal(answer.parseCachedWeather(JSON.stringify({ temperature: 1 })), null);
  assert.equal(answer.parseCachedWeather(JSON.stringify(weather)).place, '台北市');
});

test('home AI can answer questions on the AI 回覆 page', () => {
  const home = read('app/(tabs)/index.tsx');
  assert.match(home, /16\. answer（直接回答）/);
  assert.match(home, /【背景資料】\n\$\{answerContext\(weather, new Date\(\), label\)\}/);
  assert.match(home, /const asked = weatherQuestion\(inputToUse\);/);
  assert.match(home, /route === 'guide' \|\| route === 'answer' \|\| MENU_ITEMS/);
  assert.match(home, /DeviceStorage\.getItem\(HOME_WEATHER_CACHE_KEY\)/);
});

test('developer tools turn on after 7 quick taps on the version text', () => {
  const tools = compile('lib/developerTools.ts', (name) => {
    if (name === '@react-native-async-storage/async-storage') return { getItem: async () => null, setItem: async () => {} };
    if (name === 'react') return { useSyncExternalStore: () => false };
    throw new Error('unexpected import ' + name);
  });
  let state = { count: 0, at: 0 };
  let toggled = 0;
  for (let i = 0; i < 7; i++) {
    state = tools.countDeveloperTap(state, 10_000 + i * 300);
    if (state.toggle) toggled++;
  }
  assert.equal(toggled, 1);
  assert.equal(state.count, 0);
  // 停太久就重新數
  state = tools.countDeveloperTap({ count: 6, at: 0 }, 5000);
  assert.deepEqual([state.count, state.toggle], [1, false]);
});

test('settings: everyone sees AI 剩餘次數, only developer tools show AI 用量與成本', () => {
  const settings = read('app/modal.tsx');
  assert.match(settings, /\{ id: 'usage', title: 'AI 剩餘次數'/);
  assert.doesNotMatch(settings, /\{ id: 'usage', title: 'AI 用量與成本'/);
  assert.match(settings, /const groups = developer \? \[\.\.\.SECTION_GROUPS, DEVELOPER_GROUP\] : SECTION_GROUPS;/);
  assert.match(settings, /\{section === 'cost' && <AiUsageSettings \/>\}/);
  assert.match(settings, /params\.section !== 'cost'/);
  assert.match(settings, /onPress=\{tapVersion\}/);
  const quota = read('components/ai-quota-settings.tsx');
  assert.doesNotMatch(quota, /US\$|nanoUsd|aiMeter/);
});

test('AI 常用詞 rows edit with an 編輯 button instead of typing straight into each row', () => {
  const settings = read('app/modal.tsx');
  assert.match(settings, /<AppButton title="編輯"/);
  assert.match(settings, /<AppButton title="刪除"[^>]*variant="destructive"/);
  assert.match(settings, /<AppEmptyState title="還沒有專有名詞"/);
  assert.doesNotMatch(settings, /onChangeText=\{\(text\) => updateVocabulary/);
  assert.doesNotMatch(settings, /vocabularyCardInput|addVocabularyButton/);
});

test('switching sites fades to a dark cover instead of a white flash; favourites reorder by dragging', () => {
  const reload = read('lib/appReload.ts');
  assert.match(reload, /reloadAsync\(\{ reloadScreenOptions: RELOAD_SCREEN_OPTIONS \}\)/);
  assert.match(reload, /backgroundColor: AppThemeHex\.bg/);
  const workspace = read('components/home/workspace.tsx');
  assert.match(workspace, /<SwitchingCover name=\{switchingTo\} \/>/);
  // 常用功能排成和首頁一樣的方塊，長按拖曳排序（components/home/favorite-grid.tsx）
  assert.match(workspace, /<FavoriteGrid items=\{chosen\}/);
  assert.match(workspace, /<GestureHandlerRootView style=\{s\.flex\}>/);
  assert.doesNotMatch(workspace, /arrow-up|arrow-down/);
});
