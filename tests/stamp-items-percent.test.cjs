const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

function load(name, dependencies) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    throw new Error('Unexpected dependency ' + id);
  };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

const plain = value => JSON.parse(JSON.stringify(value));

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  const api = {
    getItem: async key => data.get(key) ?? null,
    setItem: async (key, value) => { data.set(key, value); },
  };
  return { data, module: { ...api, default: api, __esModule: true } };
}

function loadPresets(storage) {
  const items = load('sitePresetItem', {});
  const theme = load('../constants/app-theme', {
    '@/constants/display-mode': { readOutdoorMode: () => false, enableOutdoorText: () => {} },
  });
  const tagColors = load('../constants/tag-colors', { '@/constants/app-theme': theme });
  return load('sitePresets', {
    './sitePresetItem': items,
    '@/constants/tag-colors': tagColors,
    '@/lib/projectStorage': storage.module,
  });
}

test('percent options accept 0–100 with or without %, and are kept in number order', () => {
  const presets = loadPresets(memoryStorage());
  assert.equal(presets.normalizePercentItem('30'), '30');
  assert.equal(presets.normalizePercentItem(' 30 % '), '30');
  assert.equal(presets.normalizePercentItem('12.5％'), '12.5');
  assert.equal(presets.normalizePercentItem('05'), '5');
  assert.equal(presets.normalizePercentItem('101'), null);
  assert.equal(presets.normalizePercentItem('abc'), null);
  assert.equal(presets.normalizePercentItem(''), null);
  assert.deepEqual(plain(presets.sortPercentItems(['100', '30', '10', '30%', 'x', '5'])), ['5', '10', '30', '100']);
});

test('old saved presets lose MJ / PMJ and gain a 百分比 item with the common percentages', async () => {
  const storage = memoryStorage();
  const presets = loadPresets(storage);
  assert.equal(presets.createDefaultCategories().some(c => c.id === 'mjType' || c.id === 'pmjType'), false);
  const old = [
    ...presets.createDefaultCategories(),
    { id: 'mjType', title: 'MJ- 埋件編號', items: ['01'], order: 20, visible: true, system: true, kind: 'preset', role: 'mjType' },
    { id: 'pmjType', title: 'PMJ- 埋件編號', items: ['02'], order: 21, visible: true, system: true, kind: 'preset', role: 'pmjType' },
  ];
  storage.data.set(presets.SITE_PRESETS_KEY, JSON.stringify({ version: 1, categories: old, updatedAt: 1 }));
  const loaded = await presets.loadSitePresets();
  assert.equal(loaded.some(c => c.id === 'mjType' || c.id === 'pmjType'), false);
  const percent = loaded.find(c => c.kind === 'percent');
  assert.equal(percent.title, '百分比');
  assert.deepEqual(plain(percent.items), ['10', '20', '25', '50', '75', '90', '100']);
  assert.equal(presets.isRequiredCategory(percent), true);
  // 讀取時有寫回，下次讀就不會再有 MJ／PMJ
  const stored = JSON.parse(storage.data.get(presets.SITE_PRESETS_KEY)).categories;
  assert.equal(stored.some(c => c.id === 'mjType'), false);
  assert.equal(stored.some(c => c.id === 'percent'), true);
  // 存檔時 %數 會依大小排好
  await presets.saveSitePresets(loaded.map(c => c.kind === 'percent' ? { ...c, items: [...c.items, '30', '5'] } : c));
  const again = (await presets.loadSitePresets()).find(c => c.kind === 'percent');
  assert.deepEqual(plain(again.items), ['5', '10', '20', '25', '30', '50', '75', '90', '100']);
});

function loadStamps() {
  return load('photoStampPrefs', { '@/lib/projectStorage': memoryStorage().module });
}

const categories = [
  { id: 'floor', kind: 'floor', items: [], order: 2 },
  { id: 'time', kind: 'time', items: [], order: 3 },
  { id: 'progress', kind: 'progress', items: [], order: 4 },
  { id: 'percent', kind: 'percent', items: ['10', '50'], order: 5 },
  { id: 'area', kind: 'preset', items: ['裙樓A區', '裙樓B區', '塔樓T1'], order: 6 },
  { id: 'materialCode', kind: 'materialCode', items: [], order: 7 },
];

test('item cards pull their own text out of the caption', () => {
  const stamps = loadStamps();
  const base = { position: 'bottom-left', order: ['date', 'project', 'building', 'caption'] };
  // 沒加卡片：什麼都不拿
  assert.deepEqual(plain(stamps.splitStampItemFields('12F 安裝 50%', base, categories)), { rest: '12F 安裝 50%', values: {} });

  const layout = ['floor', 'percent', 'area', 'time'].reduce(
    (value, id) => stamps.addStampItemField(value, stamps.stampItemField(id)), base);
  const split = stamps.splitStampItemFields('12F 裙樓A區 安裝 50% 14:30', layout, categories);
  assert.equal(split.rest, '安裝');
  assert.deepEqual(plain(split.values), { 'item:floor': '12F', 'item:area': '裙樓A區', 'item:percent': '50%', 'item:time': '14:30' });

  // 不加空格的寫法也找得到
  assert.deepEqual(plain(stamps.splitStampItemFields('12F~14F裙樓B區安裝75%', layout, categories)),
    { rest: '安裝', values: { 'item:floor': '12F~14F', 'item:area': '裙樓B區', 'item:percent': '75%' } });

  // 完成進度裡的 % 不會被百分比拿走（沒有完成進度卡片時留在工項說明）
  assert.deepEqual(plain(stamps.splitStampItemFields('安裝 3/10完成30% 20%', layout, categories)),
    { rest: '安裝 3/10完成30%', values: { 'item:percent': '20%' } });
  const withProgress = stamps.addStampItemField(layout, 'item:progress');
  assert.deepEqual(plain(stamps.splitStampItemFields('安裝 4/8 完成 50%', withProgress, categories).values),
    { 'item:progress': '4/8 完成 50%' });

  // 編號裡的 F 不是樓層
  assert.equal(stamps.splitStampItemFields('預埋件 PJ-A-007F', layout, categories).rest, '預埋件 PJ-A-007F');
  const withCode = stamps.addStampItemField(layout, 'item:materialCode');
  assert.deepEqual(plain(stamps.splitStampItemFields('M001~M005 TC1-N13-05 安裝', withCode, categories)),
    { rest: '安裝', values: { 'item:materialCode': 'M001~M005 TC1-N13-05' } });
});

test('item cards can be added, printed in their own place, hidden, removed and pruned', async () => {
  const storage = memoryStorage();
  const stamps = load('photoStampPrefs', { '@/lib/projectStorage': storage.module });
  const base = { position: 'bottom-left', order: ['date', 'project', 'building', 'caption'], lineBreaks: [false, true, false] };
  const added = stamps.addStampItemField(stamps.addStampItemField(base, 'item:floor'), 'item:percent');
  assert.deepEqual(plain(stamps.getStampLines(added)), [['date', 'project'], ['building', 'caption'], ['item:floor'], ['item:percent']]);
  // 加過的不會重複加
  assert.equal(stamps.addStampItemField(added, 'item:floor'), added);

  const fields = { date: '115.12.17', project: '雙星', building: 'C1', caption: '安裝', 'item:floor': '12F', 'item:percent': '50%' };
  assert.equal(stamps.buildStampText(added, fields), '115.12.17　雙星\nC1　安裝\n12F\n50%');
  // 拖到同一行
  const moved = stamps.stampLayoutFromLines(added,
    stamps.moveStampField(stamps.getStampLines(added), 'item:floor', { line: 1, index: 1 }));
  assert.equal(stamps.buildStampText(moved, fields), '115.12.17　雙星\nC1　12F　安裝\n50%');
  // 沒有值的卡片不印
  assert.equal(stamps.buildStampText(moved, { ...fields, 'item:percent': '' }), '115.12.17　雙星\nC1　12F　安裝');

  // 存檔再讀回來，項目卡片和換行都還在
  await stamps.saveStampLayout(stamps.toggleStampField(moved, 'item:percent'));
  const saved = await stamps.loadStampLayout();
  assert.deepEqual(plain(saved.order), ['date', 'project', 'building', 'item:floor', 'caption', 'item:percent']);
  assert.deepEqual(plain(saved.hidden), ['item:percent']);
  assert.equal(stamps.buildStampText(saved, fields), '115.12.17　雙星\nC1　12F　安裝');

  // 拿掉卡片：連隱藏設定一起拿掉
  const removed = stamps.removeStampItemField(saved, 'item:percent');
  assert.deepEqual(plain(removed.order), ['date', 'project', 'building', 'item:floor', 'caption']);
  assert.equal(removed.hidden, undefined);
  // 項目被刪除時，卡片也跟著拿掉
  const pruned = stamps.pruneStampLayout(saved, id => id !== 'floor');
  assert.deepEqual(plain(stamps.getStampLines(pruned)), [['date', 'project'], ['building', 'caption'], ['item:percent']]);

  // 讀到亂掉的資料：不認得的欄位丟掉，基本四張一定在
  storage.data.set('cameraReportWatermarkLayout', JSON.stringify({ position: 'top-left', order: ['caption', 'bogus', 'item:area', 'item:'] }));
  const repaired = await stamps.loadStampLayout();
  assert.deepEqual(plain(repaired.order), ['caption', 'item:area', 'date', 'project', 'building']);
  assert.equal(repaired.lineBreaks.length, 4);
});

test('時間浮水印保留整個區間、連接符號與外框，避開材料編號、日期和數量', () => {
  const stamps = loadStamps();
  const layout = { order: ['item:time', 'caption'] };
  const split = (text, compact = true) => plain(stamps.splitStampItemFields(text, layout, categories, undefined, compact));
  for (const t of ['17:00', '1700', '17:00 - 19:00', '【1700 - 1900】', '1700 ~ 1900', '[1700－1900]', '（23:00 至 01:00）', '1700～1900']) {
    assert.deepEqual(split('吊裝' + t), { rest: '吊裝', values: { 'item:time': t } });
  }
  assert.deepEqual(split('C1【1700 - 1900】', false), { rest: 'C1', values: { 'item:time': '【1700 - 1900】' } });
  const note = 'M1700 TC1-E23-1700 2026/12/02 2026年 1700件';
  assert.deepEqual(split(note), { rest: note, values: {} });
  assert.deepEqual(split('1700', false), { rest: '1700', values: {} });
});
