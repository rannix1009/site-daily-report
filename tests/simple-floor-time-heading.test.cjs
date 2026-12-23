/* global __dirname */
// 簡易模板編輯：
// 1. 新的「樓層」卡片：可以複選樓層（3F、5F），也可以選區間（5F~7F），兩種混著用；資料存「3,5-7」。
// 2. 「時間」卡片可以填一段或好幾段（08:00-12:00、13:00-17:00）。
// 3. 卡片模組裡的〔標題〕自成一套編號：每個模組從 1 開始，預設比日報標題低一層。
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = relative => fs.readFileSync(path.join(root, relative), 'utf8');
const loaded = new Map();
function load(relative) {
  const name = path.resolve(root, relative);
  if (!loaded.has(name)) {
    const exports = {};
    const javascript = ts.transpileModule(fs.readFileSync(name + '.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    runInNewContext(javascript, { exports, require: module => module.startsWith('.')
      ? load(path.relative(root, path.resolve(path.dirname(name), module))) : {} }, { filename: name + '.ts' });
    loaded.set(name, exports);
  }
  return loaded.get(name);
}

const floor = load('lib/floorFormat');
const clock = load('lib/timeFormat');
const { createSimpleField, createSimpleTemplate, insertSimpleModule, isSimpleFloorField, simpleHeadingOrdinals } =
  load('lib/daily-report/simple-template');
const { createReport } = load('lib/daily-report/model');
const { generateDailyReport: render, validateDailyReport, formatSimpleHeading } = load('lib/daily-report/output');
const { convertAiValue, describeReportForAi } = load('lib/daily-report/ai-fill');
const { createDailyReportStorage } = load('lib/daily-report/storage');
const DATE = '2026-12-02';

function memory() {
  const values = new Map();
  return {
    getItem: async key => values.get(key) ?? null,
    getAllKeys: async () => [...values.keys()],
    multiGet: async keys => keys.map(key => [key, values.get(key) ?? null]),
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async key => { values.delete(key); },
  };
}

test('樓層：複選、區間可以混著用，由低到高排好，重疊的區間合成一段', () => {
  let value = '';
  value = floor.toggleFloor(value, 12);
  value = floor.toggleFloor(value, 3);
  assert.equal(value, '3,12');
  value = floor.addFloorRange(value, 7, 5);
  assert.equal(value, '3,5-7,12', '區間倒著點也可以');
  assert.equal(floor.formatFloors(value), '3F、5F~7F、12F');
  assert.equal(floor.formatFloors(value, { suffix: '樓', join: ' 至 ', list: '，' }), '3樓，5樓 至 7樓，12樓');
  // 區間碰到已選的樓層：合成一段
  assert.equal(floor.addFloorRange('3,5-7,12', 6, 10), '3,5-10,12');
  assert.equal(floor.addFloorRange('3,5-7,12', 1, 20), '1-20');
  // 點區間中間的樓層：拿掉那一層，區間拆成兩段
  assert.equal(floor.toggleFloor('5-9', 7), '5-6,8-9');
  assert.equal(floor.toggleFloor('5-6', 5), '6');
  assert.equal(floor.toggleFloor('6', 6), '');
  // 相鄰的單層不會自動合併
  assert.equal(floor.toggleFloor('3', 4), '3,4');
  assert.equal(floor.formatFloors('3,4'), '3F、4F');
  assert.equal(floor.removeFloorSegment('3,5-7,12', 1), '3,12');
  // 看不懂的資料不輸出
  for (const bad of ['0', '121', 'a', '3-', '3,,4', '5F']) {
    assert.equal(floor.parseFloors(bad), null, bad);
    assert.equal(floor.formatFloors(bad), '');
  }
  assert.deepEqual(JSON.parse(JSON.stringify(floor.parseFloors(''))), []);
  // 樓層表範圍：1F 起，最多 120F
  assert.equal(floor.floorSettings({ max: 500 }).max, 120);
  assert.equal(floor.floorSettings({ max: 0 }).max, 50);
  assert.equal(floor.floorSettings({ join: '?' }).join, '~');
});

test('樓層：AI 或貼上的文字也看得懂（3F、5F~7F、12樓）', () => {
  assert.equal(floor.parseFloorText('3F、5F~7F、12樓'), '3,5-7,12');
  assert.equal(floor.parseFloorText('5～7樓和12F'), '5-7,12');
  assert.equal(floor.parseFloorText('12F-24F'), '12-24');
  assert.equal(floor.parseFloorText('23'), '23');
  assert.equal(floor.parseFloorText('C1-23F'), undefined, '工程編號不是樓層');
  assert.equal(floor.parseFloorText(''), undefined);
  assert.equal(floor.parseFloorText('130F'), undefined);
});

test('時間：可以填好幾段，用設定的符號連起來；舊的單段資料照舊', () => {
  const range = { ...clock.CLOCK_DEFAULT, range: true };
  assert.equal(clock.formatClock('08:00-12:00,13:00-17:00', range), '08:00 - 12:00、13:00 - 17:00');
  assert.equal(clock.formatClock('08:00-12:00,13:00-17:00', { ...range, list: ' / ', join: ' ~ ', bracket: 'box' }),
    '【08:00 ~ 12:00 / 13:00 ~ 17:00】');
  assert.equal(clock.formatClock('08:00,13:30'), '08:00、13:30');
  assert.equal(clock.formatClock('08:00-12:00,13:00-', range), '', '有一段沒選好就不輸出');
  assert.equal(clock.formatClock('17:00-19:00', range), '17:00 - 19:00');
  assert.equal(clock.timeSettings({}).list, '、');
  assert.equal(clock.timeSettings({ list: 'x' }).list, '、');
  // 文字（AI 填寫）也能分成好幾段
  assert.equal(clock.parseClockText('08:00-12:00、13:00-17:00', true), '08:00-12:00,13:00-17:00');
  assert.equal(clock.parseClockText('【0800 - 1200，1300 - 1700】', true), '08:00-12:00,13:00-17:00');
  assert.equal(clock.parseClockText('8:00和13:30', false), '08:00,13:30');
  assert.equal(clock.parseClockText('08:00-12:00、13:00', true), undefined);
  // 改成單獨時間／時間區間：每一段都跟著改
  assert.equal(clock.changeTimeMode('08:00-12:00,13:00-17:00', false), '08:00,13:00');
  assert.equal(clock.changeTimeMode('08:00,13:00', true), '08:00-10:00,13:00-15:00');
});

test('時間卡片填好幾段：日報輸出、檢查和 AI 填寫', () => {
  const template = createSimpleTemplate();
  template.simple.text = '施工時間：〔時間〕';
  const field = { ...createSimpleField('time'), timeFormat: { ...clock.CLOCK_DEFAULT, range: true, join: ' ~ ', bracket: 'none' } };
  template.sections[0].fields = [field];
  const report = createReport(template, DATE);
  const values = report.entries[template.sections[0].id].rows[0].values;
  values[field.id] = '08:00-12:00,13:00-17:00';
  assert.equal(render(report), '施工時間：08:00 ~ 12:00、13:00 ~ 17:00');
  values[field.id] = '08:00-12:00,13:00-';
  assert.match(validateDailyReport(report).map(issue => issue.message).join(), /每一段的開始和結束/u);
  const [section] = describeReportForAi(report);
  assert.match(section.fields[0].type, /好幾段用逗號隔開/u);
  assert.equal(convertAiValue(field, '08:00-12:00、13:00-17:00'), '08:00-12:00,13:00-17:00');
});

test('樓層卡片：簡易模板加入後輸出、檢查、AI 填寫、儲存後重新開啟都正常', async () => {
  const field = createSimpleField('floor');
  assert.equal(field.kind, 'text', '用文字欄位存，舊版 App 打開也不會壞');
  assert.equal(field.label, '樓層');
  assert.equal(field.simpleToken, '樓層');
  assert.ok(isSimpleFloorField(field));
  assert.ok(!isSimpleFloorField(createSimpleField('text')));
  assert.deepEqual(JSON.parse(JSON.stringify(field.floorFormat)), { max: 50, join: '~', list: '、', suffix: 'F' });

  const template = createSimpleTemplate();
  template.simple.text = 'C1棟 〔樓層〕 預埋件安裝';
  template.sections[0].fields = [{ ...field, required: true }];
  const report = createReport(template, DATE);
  const values = report.entries[template.sections[0].id].rows[0].values;
  values[field.id] = '3,5-7,12';
  assert.equal(render(report), 'C1棟 3F、5F~7F、12F 預埋件安裝');
  values[field.id] = '';
  assert.match(validateDailyReport(report).map(issue => issue.message).join(), /樓層 必填/u);
  values[field.id] = '亂打';
  assert.match(validateDailyReport(report).map(issue => issue.message).join(), /請選擇有效的樓層/u);

  const [section] = describeReportForAi(report);
  assert.match(section.fields[0].type, /樓層，例如 3F、5F~7F/u);
  assert.equal(convertAiValue(field, '5F~7F、12F'), '5-7,12');
  assert.equal(convertAiValue(field, '不知道'), undefined);

  const store = createDailyReportStorage(memory());
  const saved = await store.saveTemplate({ ...template, output: { ...template.output, simpleBlockHeadingFormat: 'decimal' } });
  const reopened = (await store.loadTemplates()).find(item => item.id === saved.id);
  assert.deepEqual(JSON.parse(JSON.stringify(reopened.sections[0].fields[0].floorFormat)), JSON.parse(JSON.stringify(field.floorFormat)));
  assert.equal(reopened.output.simpleBlockHeadingFormat, 'decimal');
  await assert.rejects(store.saveTemplate({ ...template, output: { ...template.output, simpleBlockHeadingFormat: 'x' } }));
});

test('卡片模組裡的標題：每個模組從 1 開始，預設比日報標題低一層；可改格式或接續日報的編號', () => {
  const module = createSimpleTemplate();
  module.name = 'C棟';
  module.simple.text = '〔標題〕出工：〔人數〕\n〔標題〕工項';
  module.sections[0].fields = [{ ...createSimpleField('people'), label: '出工' }];
  const base = createSimpleTemplate();
  base.simple.text = '〔標題〕日期\n';
  let template = insertSimpleModule(base, module, marker => base.simple.text + marker);
  template = insertSimpleModule(template, module, marker => template.simple.text + '\n〔標題〕下一段\n' + marker);
  assert.equal(template.simple.text, '〔標題〕日期\n〔C棟〕\n〔標題〕下一段\n〔C棟 2〕');
  const report = createReport(template, DATE);
  const [first, second] = template.sections[0].fields;
  report.entries[template.sections[0].id].rows[0].values[first.id] = '3';
  report.entries[template.sections[0].id].rows[0].values[second.id] = '4';
  const output = settings => render({ ...report, template: { ...template, output: { ...template.output, ...settings } } });

  assert.equal(output({}), '（一）日期\n1. 出工：3人\n2. 工項\n（二）下一段\n1. 出工：4人\n2. 工項');
  assert.equal(output({ simpleHeadingFormat: 'chinese' }), '一、日期\n（一）出工：3人\n（二）工項\n二、下一段\n（一）出工：4人\n（二）工項');
  assert.equal(output({ simpleBlockHeadingFormat: 'digitFull' }), '（一）日期\n（1）出工：3人\n（2）工項\n（二）下一段\n（1）出工：4人\n（2）工項');
  assert.equal(output({ simpleBlockHeadingFormat: 'none' }), '（一）日期\n出工：3人\n工項\n（二）下一段\n出工：4人\n工項');
  assert.equal(output({ simpleBlockHeadingFormat: 'continue' }),
    '（一）日期\n（二）出工：3人\n（三）工項\n（四）下一段\n（五）出工：4人\n（六）工項');
  assert.equal(formatSimpleHeading(1, { ...template.output, simpleHeadingFormat: 'decimal' }, true), '（1）');

  // 編輯畫面卡片上的編號和輸出一樣
  const ordinals = (settings, block) => {
    const result = simpleHeadingOrdinals(template.simple, { ...template.output, ...settings }, block);
    return [...result.ordinals.values()].join() + ' / ' + result.total;
  };
  assert.equal(ordinals({}), '1,2 / 2', '日報文字裡的標題');
  assert.equal(ordinals({}, 'C棟 2'), '1,2 / 2', '第二個模組也從 1 開始');
  assert.equal(ordinals({ simpleBlockHeadingFormat: 'continue' }), '1,4 / 6');
  assert.equal(ordinals({ simpleBlockHeadingFormat: 'continue' }, 'C棟 2'), '5,6 / 6');
});

test('畫面：樓層卡片和多段時間接到簡易模板編輯、填寫日報；標題編號設定有「卡片模組裡的標題」', () => {
  const editor = read('components/daily-report/simple-template-editor.tsx');
  assert.match(editor, /fieldChip\('floor', \{ color: '#D9B38C', icon: 'reorder-four-outline' \}\)/);
  assert.match(editor, /<ClockFormatSettings multiple /);
  assert.match(editor, /function FloorFormatSettings/);
  assert.match(editor, /function BlockHeadingSettings/);
  assert.match(editor, /headings: simpleHeadingOrdinals\(current, template\.output, token\)/);
  const fill = read('components/daily-report/fill.tsx');
  assert.match(fill, /<TimeFields label=\{label \+ \(field\.required \? ' ＊' : ''\)\} value=\{text\} multiple/);
  assert.match(fill, /if \(isSimpleFloorField\(field\)\) return <FloorPicker /);
  const picker = read('components/daily-report/floor-picker.tsx');
  assert.match(picker, /'複選樓層'/);
  assert.match(picker, /'選擇區間'/);
  const time = read('components/site/TimeOptions.tsx');
  assert.match(time, /新增\{unit\}/);
  const page = read('app/(tabs)/daily_report.tsx');
  assert.match(page, /inBlock=\{page\.inBlock\} hasBlocks=\{!!simpleValue\.simple\?\.blocks\?\.length\}/);
});
