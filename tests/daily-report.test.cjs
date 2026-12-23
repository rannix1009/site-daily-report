/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const loaded = new Map();
function load(relative) {
  const name = path.resolve(__dirname, '../lib/daily-report', relative);
  if (!loaded.has(name)) {
    const exports = {};
    const javascript = ts.transpileModule(fs.readFileSync(name + '.ts', 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText;
    runInNewContext(javascript, { exports, require: module => module.startsWith('.')
      ? load(path.resolve(path.dirname(name), module)) : {} }, { filename: name + '.ts' });
    loaded.set(name, exports);
  }
  return loaded.get(name);
}
const model = load('model');
const output = load('output');
const { formatOutputExample } = load('format-example');
const { findLayoutInsertSlot, findPatternInsertion } = load('layout');
const { BUILTIN_TEMPLATES, LEGACY_TEMPLATES, createPresetSection, SECTION_PRESETS } = load('templates');
const { createDailyReportStorage, REPORT_PREFIX, TEMPLATES_KEY, SIMPLE_MODULES_KEY, SIMPLE_ONLY_KEY } = load('storage');
const { buildSimpleImport, cleanSimpleImportSource, reviewSimpleImport } = load('simple-import');
const { openTemplateWork, recordTemplateEdit, stepTemplateHistory } = load('template-history');
const { getLocalDateString } = load('../dateUtils');
const {
  createSimpleField, createSimpleList, createSimpleTemplate, createToolboxExample, insertSimpleCard, insertSimpleModule,
  estimateSimpleTextWidth, minimumSimpleTextHeight, moveSimpleCard, replaceSimpleSelection,
  isSimplePeopleField, isSimplePeopleRange, simpleCardCaretStops, simpleCardNumbers, simpleEditLine, simplePatternParts, simplePeopleRange,
  simpleRemarksBlock, simpleTextCharacters, simpleTextLines, uniqueSimpleToken, simpleFlatPositions, placedSimpleBlocks, placedSimpleSections,
} = load('simple-template');
const DATE = '2026-12-02';
const { createField, createReport, createRow, createTemplate, duplicateTemplate, duplicateSection, createCrewLine } = model;
const { generateDailyReport: render, validateDailyReport: problems, templateIssue } = output;

test('填寫日報的日期一律帶入當天（舊的指定日期設定不再使用），可指定時間，日期與星期在補報時同步更新', async () => {
  const template = createSimpleTemplate();
  template.simple.text = '日期：〔日期〕 〔星期〕';
  const today = createReport(template);
  assert.equal(today.date, getLocalDateString(new Date()));
  assert.equal(today.time, undefined);

  template.output = { ...template.output, simpleDefaultDate: '2026-12-11', simpleShowTime: true, simpleDefaultTime: '08:30' };
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  const saved = await store.saveTemplate(template);
  assert.equal(saved.output.simpleDefaultDate, undefined, '儲存時拿掉舊的指定日期');
  assert.equal(createReport(template).date, getLocalDateString(new Date()), '舊模板就算有指定日期，也帶入當天');
  const report = createReport(saved, '2026-12-11');
  assert.equal(render(report), '日期：115/12/11 08:30 （五）');
  assert.equal(render(createReport(saved, DATE)), '日期：115/12/02 08:30 （三）');
  const changed = { ...report, date: '2026-12-12', time: '14:20' };
  await store.saveDraft(changed, 0);
  const [reloaded] = await createDailyReportStorage(disk).loadReports();
  assert.equal(render(reloaded.draft.report), '日期：115/12/12 14:20 （六）');
  assert.equal((await store.publish(changed, 0)).snapshot.text, '日期：115/12/12 14:20 （六）');
  assert.equal(problems({ ...report, time: '25:00' }).length, 1);
  assert.equal(templateIssue({ ...saved, output: { ...saved.output, simpleDefaultDate: '2026-02-30' } }), null);
  assert.match(templateIssue({ ...saved, output: { ...saved.output, simpleDefaultTime: '24:00' } }), /預設時間/u);
  const noClock = createReport({ ...saved, output: { ...saved.output, simpleShowTime: false } }, '2026-12-11');
  assert.equal(render(noClock), '日期：115/12/11 （五）');
  assert.equal(problems(noClock).length, 0);
  const currentClock = createReport({ ...saved, output: { ...saved.output, simpleDefaultTime: undefined } });
  assert.match(currentClock.time, /^\d{2}:\d{2}$/u);
});

test('簡易模板可復原刪除的卡片及欄位，再重做刪除，改做新動作後清除重做紀錄', () => {
  const template = createSimpleTemplate();
  const field = { ...createSimpleField('text'), label: '混凝土澆置', defaultValue: '核對工區' };
  const inserted = { ...template, simple: { text: '工作：〔文字〕' }, sections: [{ ...template.sections[0], fields: [field] }] };
  let edit = recordTemplateEdit(openTemplateWork(template), inserted);
  const removed = { ...inserted, simple: { text: '工作：' } };
  edit = recordTemplateEdit(edit, removed);
  edit = stepTemplateHistory(edit, 'undo');
  assert.equal(edit.value.simple.text, '工作：〔文字〕');
  assert.equal(edit.value.sections[0].fields[0], field);
  assert.equal(stepTemplateHistory(edit, 'redo').value, removed);
  const revised = recordTemplateEdit(edit, { ...inserted, name: '新名稱' });
  assert.equal(revised.future.length, 0);
  assert.equal(stepTemplateHistory(revised, 'redo'), revised);
});

test('日期卡片可隱藏年份，保留分隔方式、時間和獨立的星期卡片', async () => {
  const template = createSimpleTemplate();
  template.simple.text = '〔日期〕〔星期〕';
  const store = createDailyReportStorage(localStorage());
  const saved = await store.saveTemplate({ ...template, output: {
    ...template.output, simpleShowYear: false, simpleShowTime: true, simpleDefaultTime: '08:30',
  } });
  assert.equal((await store.loadTemplates()).find(item => item.id === saved.id).output.simpleShowYear, false);
  assert.equal(render(createReport(saved, DATE)), '12/02 08:30（三）');
  for (const [dateFormat, expected] of [['slash', '12/02'], ['dash', '12-02'], ['dot', '12.02'], ['chinese', '12月2日']]) {
    const settings = { ...saved.output, dateFormat, calendar: 'western' };
    assert.equal(output.formatSimpleDate(DATE, settings), expected);
  }
  assert.equal(output.formatSimpleDate(DATE, template.output), '115/12/02');
  assert.equal(output.formatReportDate(DATE, saved.output), '115/12/02（三）');
});

test('同類編號清單依文字排列接續，無項次的清單和其他種類各自處理', () => {
  const template = createSimpleTemplate();
  const lists = [
    createSimpleList('work'), createSimpleList('work', '工項清單 2'),
    createSimpleList('work', '工項清單 3'), createSimpleList('tasks'), createSimpleList('tasks', '待辦清單 2'),
  ];
  const [work, otherWork, unnumbered, tasks, otherTasks] = lists;
  unnumbered.simpleList.pattern = '〔施作工項〕';
  template.sections.push(...lists);
  template.simple.text = '〔工項清單 2〕\n〔待辦清單〕\n〔工項清單 3〕\n〔工項清單〕\n〔待辦清單 2〕';
  const report = createReport(template, DATE);
  for (const [section, names] of [[otherWork, ['吊裝', '打膠']], [tasks, ['查驗']], [unnumbered, ['工地巡查']],
    [work, ['搬運']], [otherTasks, ['試水', '核對']]]) {
    for (const name of names) pushRow(report, section.id, { [section.fields[0].id]: name });
  }
  assert.deepEqual(render(report).split('\n').filter(line => !line.includes('施工人員')),
    ['1. 吊裝', '2. 打膠', '1. 查驗', '工地巡查', '3. 搬運', '2. 試水', '3. 核對']);
  report.entries[otherWork.id].rows.pop();
  assert.match(render(report), /2\. 搬運/u);
});

test('跨卡片游標以卡片兩端為落點，可連續跨過相鄰卡片與跨行卡片', () => {
  const parts = simplePatternParts('甲〔日期〕〔星期〕\n乙〔人數〕丙');
  const [, date, weekday, , people] = parts;
  const stops = caret => simpleCardCaretStops(parts, caret, () => true);
  assert.equal(stops(0).before, undefined);
  assert.equal(stops(date.start).after, date.end);
  assert.equal(stops(date.end).after, weekday.end);
  assert.equal(stops(date.end).before, date.start);
  assert.equal(stops(weekday.end).after, people.end);
  assert.equal(stops(people.end).before, people.start);
  assert.equal(stops(people.end).after, undefined);
});

test('單筆格式的日期與星期可儲存，輸出採用填報日期時間，並只標記對應欄位範例', async () => {
  const template = createSimpleTemplate();
  const section = createSimpleList('tasks');
  section.simpleList.pattern = '〔項次〕待辦內容〔日期〕〔星期〕〔待辦內容〕';
  template.simple.text = '〔待辦清單〕';
  template.sections.push(section);
  template.output = { ...template.output, simpleShowTime: true, simpleDefaultTime: '07:45' };
  const store = createDailyReportStorage(localStorage());
  const saved = await store.saveTemplate(template);
  const report = createReport(saved, DATE);
  const [field] = saved.sections[1].fields;
  pushRow(report, section.id, { [field.id]: '待辦內容' });
  assert.equal(report.time, '07:45');
  assert.equal(render(report), '1. 待辦內容115/12/02 07:45（三）待辦內容');
  assert.equal(problems(report).length, 0);
  const exampleParts = output.generateSimpleReportParts(report, new Set([field.id]));
  assert.deepEqual(Array.from(exampleParts.filter(part => part.example), part => part.text), ['待辦內容']);
  assert.equal(exampleParts[1].example, undefined);
});

test('輸出範例反映日期、區塊標題、空白區塊與分隔線設定', () => {
  const base = model.DEFAULT_OUTPUT;
  assert.equal(formatOutputExample('date', base), '115/06/18（四）');
  assert.equal(formatOutputExample('date', { ...base, calendar: 'western', dateFormat: 'dash', weekday: false }), '2026-06-18');
  assert.doesNotMatch(formatOutputExample('sections', base), /待辦事項|──────/);
  const formatted = formatOutputExample('sections', {
    ...base, hideEmptySections: false, divider: true, blankLines: 0, itemNumbering: 'none',
  });
  assert.match(formatted, /（一）今日工項：\n鋼筋綁紮\n模板組立\n──────\n（二）待辦事項：/);
  assert.doesNotMatch(formatOutputExample('sections', { ...base, sectionTitles: false }), /今日工項|備註：/);
});

test('輸出範例反映欄位排列、單位、零值與百分比取位設定', () => {
  const base = model.DEFAULT_OUTPUT;
  assert.equal(formatOutputExample('fields', base), '工項：鋼筋綁紮\n出工：3人\n缺失：0件');
  assert.equal(formatOutputExample('fields', {
    ...base, fieldLayout: 'inline', fieldNames: false, unitPosition: 'before', unitSpace: true, hideZero: true,
  }), '鋼筋綁紮 人 3');
  assert.equal(formatOutputExample('percent', base), '135／144  →  93%');
  assert.equal(formatOutputExample('percent', { ...base, percentRounding: 'round' }), '135／144  →  94%');
  assert.equal(formatOutputExample('percent', { ...base, percentDigits: 2 }), '135／144  →  93.75%');
});

function setFixed(report, section, values) {
  Object.assign(report.entries[section].rows[0].values, values);
}
function pushRow(report, id, values) {
  const section = report.template.sections.find(item => item.id === id);
  report.entries[id].rows.push({ ...createRow(section.fields, report.date), values });
}
function subcontractor() {
  const report = createReport(LEGACY_TEMPLATES[0], DATE);
  setFixed(report, 'a.head', { 'a.head.project': '台北雙星', 'a.head.weather': ['weather-0'] });
  const [manager, onSite] = report.entries['a.crew'].crew;
  Object.assign(manager, { count: '2', note: '玄修/靜傑' });
  onSite.count = '14';
  pushRow(report, 'a.work', { 'a.work.name': 'C1-29F單元吊裝', 'a.work.percent': '93', 'a.work.due': DATE });
  pushRow(report, 'a.work', { 'a.work.name': 'C1-29F單元打膠', 'a.work.percent': '30', 'a.work.due': '2026-12-04' });
  pushRow(report, 'a.done', { 'a.done.name': 'C1-29F單元吊裝', 'a.done.ratio': { done: '135', total: '144' } });
  setFixed(report, 'a.note', { 'a.note.text': 'C棟NCR皆已回覆完成' });
  pushRow(report, 'a.tasks', { 'a.tasks.text': 'C1-4.5F預埋件安裝二級查驗' });
  pushRow(report, 'a.tasks', { 'a.tasks.text': 'C1-29F單元吊裝一級查驗' });
  return report;
}

test('案例 A 可完整生成分包商施工日報的 LINE 文字', () => {
  const report = subcontractor();
  assert.equal(problems(report).length, 0);
  assert.equal(render(report), [
    '115/12/02（三）晴 台北雙星', '',
    '（一）人數統計：', 'C棟管理人員：2人（玄修/靜傑）', 'CW總出工數：14人', '',
    '（二）今日工作分配：', '',
    '1. C1-29F單元吊裝', '    目前完成：93%', '    預計完成日期：12/02',
    '2. C1-29F單元打膠', '    目前完成：30%', '    預計完成日期：12/04', '',
    '（三）前日已完成工作：', '', '1. C1-29F單元吊裝135/144（93%）', '',
    '備註：', 'C棟NCR皆已回覆完成', '',
    'C棟待辦事項：', '', '1. C1-4.5F預埋件安裝二級查驗', '2. C1-29F單元吊裝一級查驗',
  ].join('\n'));
});

test('案例 B 使用相同引擎，工項只列施工人數', () => {
  const report = createReport(LEGACY_TEMPLATES[1], DATE);
  setFixed(report, 'b.head', { 'b.head.weather': ['weather-0'] });
  report.entries['b.crew'].crew[0].count = '2';
  report.entries['b.crew'].crew[1].count = '15';
  const work = [
    ['C1-29F單元吊裝', '7'], ['C1-29F單元打膠', '1'], ['C1-37F、38F二次件安裝', '4'],
    ['C1-24F、25F防側移角鋁安裝', '2'], ['C1-14F層間塞', '1'],
  ];
  for (const [name, workers] of work) pushRow(report, 'b.work', { 'b.work.name': name, 'b.work.workers': workers });
  assert.equal(problems(report).length, 0);
  assert.equal(render(report), [
    'C1棟帷幕工程_工具箱會議', '日期：115/12/02（三） 天氣：晴', '',
    '（一）出工人數', 'C棟管理人員：2人', 'C1棟帷幕實際出工數：15人', '',
    '（二）工項：', '', ...work.flatMap(([name, count], index) => [index + 1 + '. ' + name, '    施工人員：' + count + '人']),
  ].join('\n'));
});

test('案例 C 支援案籍、工種、工種子分類、零值、機具、時程與多筆施工', () => {
  const report = createReport(LEGACY_TEMPLATES[2], DATE);
  setFixed(report, 'c.info', {
    'c.info.name': '綜合營造工程', 'c.info.parcel': 'A-120',
    'c.info.permit': '2024-04-08', 'c.info.completion': '2027-01-01', 'c.info.occupancy': '2027-09-30',
  });
  setFixed(report, 'c.weather', { 'c.weather.weather': ['other:早霧'] });
  const crew = report.entries['c.crew'].crew;
  [crew[0].count, crew[1].count, crew[2].count, crew[3].count, crew[4].count] = ['9', '999', '10', '8', '0'];
  crew[1].children.forEach((child, index) => { child.count = ['4', '4', '3'][index]; });
  crew.push({ ...createCrewLine('機具組', '組'), count: '2' });
  pushRow(report, 'c.equipment', { 'c.equipment.name': '塔吊', 'c.equipment.qty': '1' });
  pushRow(report, 'c.schedule', { 'c.schedule.floor': '12F', 'c.schedule.work': '鋼筋綁紮', 'c.schedule.end': '2026-12-04' });
  pushRow(report, 'c.work', { 'c.work.name': '模板組立', 'c.work.content': '安裝 3 組' });
  pushRow(report, 'c.work', { 'c.work.name': '二樓灌漿' });
  assert.equal(problems(report).length, 0);
  const text = render(report);
  for (const expected of ['案名：綜合營造工程', '地號：A-120', '建照取得日期：113/04/08', '法定完工日期：116/01/01',
    '預計取得使照日期：116/09/30', '早霧', '水電：11人（水4人、電4人、消防3人）', '模板：0人',
    '合計：38人', '合計：2組', '1. 塔吊', '預計完成：12/04', '1. 模板組立', '2. 二樓灌漿']) {
    assert.ok(text.includes(expected), expected);
  }
  assert.doesNotMatch(text, /999|合計：40人/);
  report.template.output.hideZero = true;
  assert.doesNotMatch(render(report), /模板：0/);
});

test('135/144 可輸出 93%、94% 或 93.75%，零分母不產生非法值', () => {
  const report = subcontractor();
  assert.match(render(report), /135\/144（93%）/);
  report.template.output.percentRounding = 'round';
  assert.match(render(report), /135\/144（94%）/);
  report.template.output.percentDigits = 2;
  assert.match(render(report), /135\/144（93.75%）/);
  report.entries['a.done'].rows[0].values['a.done.ratio'] = { done: '0', total: '0' };
  assert.match(render(report), /0\/0/);
  assert.doesNotMatch(render(report), /NaN|Infinity|undefined|null|0\/0（/);
  report.entries['a.done'].rows[0].values['a.done.ratio'].done = '1';
  assert.match(problems(report)[0].message, /已完成不得大於總數量/);
});

test('模板可建為空白，14 種區塊按設定排序，複製時配置不同識別碼', () => {
  const template = createTemplate();
  assert.equal(templateIssue(template), null);
  assert.equal(template.sections.length, 0);
  assert.equal(Object.keys(SECTION_PRESETS).length, 14);
  template.sections = Object.keys(SECTION_PRESETS).map(kind => createPresetSection(kind));
  const copy = duplicateTemplate(template);
  assert.notEqual(copy.id, template.id);
  assert.notEqual(copy.sections[0].id, template.sections[0].id);
  const duplicate = duplicateSection(template.sections[0]);
  assert.notEqual(duplicate.fields[0].id, template.sections[0].fields[0].id);
  template.sections.push(duplicate);
  template.sections = model.moveReportItem(template.sections, 14, -1);
  assert.equal(template.sections[13].id, duplicate.id);
  const third = template.sections[2].id;
  template.sections = model.moveReportItem(template.sections, 13, -11);
  assert.equal(template.sections[2].id, duplicate.id);
  assert.equal(template.sections[3].id, third);
});

test('欄位以 ID 儲存，改名、重排仍讀到資料，自訂群組可包含加總及選單', () => {
  const template = createTemplate();
  const section = createPresetSection('blank');
  const left = createField('number', '白班');
  const right = createField('number', '晚班');
  const sum = { ...createField('sum', '合計'), sourceIds: [left.id, right.id, left.id], unit: '人' };
  const confirm = createField('checkbox', '已交接');
  const gate = { ...createField('multiple', '通道'), options: [{ id: 'gate-a', label: 'A 門' }, { id: 'gate-b', label: 'B 門' }], defaultValue: ['gate-a'] };
  const group = { ...createField('group', '班別'), fields: [left, right, sum, confirm, gate] };
  section.fields = [group];
  template.sections = [section];
  const report = createReport(template, DATE);
  const row = createRow(group.fields, DATE);
  row.values[left.id] = '2.1';
  row.values[right.id] = '0.4';
  row.values[confirm.id] = true;
  row.values[gate.id] = ['gate-a', 'gate-b'];
  report.entries[section.id].rows[0].values[group.id] = [row];
  const renderedGroup = report.template.sections[0].fields[0];
  renderedGroup.fields[0].label = '上午班';
  renderedGroup.fields = model.moveReportItem(renderedGroup.fields, 0, 1);
  assert.equal(problems(report).length, 0);
  assert.match(render(report), /上午班：2.1[\s\S]*合計：2.5人[\s\S]*已交接：已勾選[\s\S]*通道：A 門、B 門/);
  const copy = duplicateSection(section).fields[0];
  assert.notEqual(copy.fields[0].id, left.id);
  assert.equal(copy.fields[2].sourceIds[0], copy.fields[0].id);
});

test('自訂加總拒絕混合單位，選項名稱改動沿用原選項 ID', () => {
  const template = createTemplate();
  const section = createPresetSection('blank');
  const a = { ...createField('number', '勞工'), unit: '人', defaultValue: '3' };
  const b = { ...createField('number', '機具'), unit: '台', defaultValue: '2' };
  const sum = { ...createField('sum', '統計'), sourceIds: [a.id, b.id] };
  const choice = { ...createField('choice', '天氣'), options: [{ id: 'm', label: '晴朗' }], defaultValue: ['m'] };
  section.fields = [a, b, sum, choice];
  template.sections = [section];
  assert.match(templateIssue(template), /相同單位/);
  const report = createReport(template, DATE);
  assert.doesNotMatch(render(report), /統計：5/);
  report.template.sections[0].fields[3].options[0].label = '晴';
  assert.match(render(report), /天氣：晴/);
});

test('套用預設值與輸出設定，檢查日期、時間、百分比與必填', () => {
  const template = createTemplate();
  const section = createPresetSection('blank');
  const amount = { ...createField('number', '數量'), defaultValue: '2', unit: '台', required: true };
  const date = { ...createField('date', '日期'), defaultValue: 'today' };
  const time = { ...createField('time', '時間'), defaultValue: '13:58' };
  const pct = createField('percent', '進度');
  const secret = { ...createField('text', '內部'), defaultValue: '保留於 App', output: false };
  const blank = { ...createField('text', '補充'), hideEmpty: false };
  section.fields = [date, time, amount, pct, secret, blank];
  template.sections = [section, createPresetSection('blank')];
  Object.assign(template.output, { calendar: 'western', weekday: false, dateFormat: 'chinese', itemNumbering: 'none',
    sectionNumbering: 'chinese', unitPosition: 'before', unitSpace: true, fieldLayout: 'inline', divider: true, hideEmptySections: false });
  const report = createReport(template, DATE);
  assert.match(render(report), /一、自訂空白區塊：\n日期：2026年12月2日 時間：13:58 數量：台 2 補充：未填\n\n──────\n\n二、/);
  assert.doesNotMatch(render(report), /保留於 App/);
  const values = report.entries[section.id].rows[0].values;
  values[amount.id] = '';
  values[date.id] = '2026-02-29';
  values[pct.id] = '101';
  values[time.id] = '25:11';
  assert.equal(problems(report).length, 4);
  assert.match(problems(report).map(issue => issue.message).join(','), /必填/);
});

test('可持續新增工項，重新排序及刪除沿用相同資料模型', () => {
  const report = subcontractor();
  for (let i = 0; i < 150; i++) pushRow(report, 'a.work', { 'a.work.name': '追加工項 ' + i });
  const entry = report.entries['a.work'];
  const secondId = entry.rows[1].id;
  entry.rows = model.moveReportItem(entry.rows, 1, -1).filter(row => row.id !== secondId);
  assert.equal(entry.rows.length, 151);
  assert.match(render(report), /151\. 追加工項 149/);
});

function localStorage() {
  const values = new Map();
  return {
    values,
    getItem: async key => values.get(key) ?? null,
    getAllKeys: async () => [...values.keys()],
    multiGet: async keys => keys.map(key => [key, values.get(key) ?? null]),
    setItem: async (key, value) => { values.set(key, value); },
    removeItem: async key => { values.delete(key); },
  };
}

test('模板排版儲存後保留固定文字與換行，區塊編號只計入施工資料', async () => {
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  const template = createTemplate('自訂排版');
  const left = createPresetSection('management', 'management');
  const right = createPresetSection('equipment', 'equipment');
  template.sections = [
    { ...model.createSection('固定文字'), layout: { kind: 'text', text: '工地日報\n聯絡人：工務組' } },
    left,
    { ...model.createSection('空行'), layout: { kind: 'lineBreak' } },
    { ...model.createSection('空行'), layout: { kind: 'lineBreak' } },
    { ...model.createSection('固定文字'), layout: { kind: 'text', text: '   ' } },
    right,
  ];
  await store.saveTemplate(template);
  const reopened = (await store.loadTemplates()).find(item => item.id === template.id);
  const report = createReport(reopened, DATE);
  setFixed(report, left.id, { 'management.count': '2' });
  pushRow(report, right.id, { 'equipment.name': '塔吊', 'equipment.qty': '1' });
  assert.equal(render(report), '工地日報\n聯絡人：工務組\n\n（一）管理人員：\n管理人員：2人\n\n\n\n（二）施工機具：\n1. 塔吊\n數量：1台');
  assert.equal(reopened.sections[1].preset, 'management');
  const published = await store.publish(report, 0);
  assert.equal(published.snapshot.text, render(report));
});

test('拖到預覽時以目前視窗內的插入線定位，預覽外不插入', () => {
  const canvas = { x: 12, y: 70, width: 370, height: 800 };
  const viewport = { x: 0, y: 200, width: 394, height: 400 };
  const slots = [
    { beforeId: 'above', x: 12, y: 75, width: 370, height: 36 },
    { beforeId: 'work', x: 12, y: 211, width: 370, height: 36 },
    { beforeId: 'notes', x: 12, y: 410, width: 370, height: 36 },
    { beforeId: null, x: 12, y: 581, width: 370, height: 58 },
    { beforeId: 'below', x: 12, y: 672, width: 370, height: 36 },
  ];
  assert.equal(findLayoutInsertSlot({ x: 81, y: 204 }, canvas, viewport, slots).beforeId, 'work');
  assert.equal(findLayoutInsertSlot({ x: 81, y: 343 }, canvas, viewport, slots).beforeId, 'notes');
  assert.equal(findLayoutInsertSlot({ x: 81, y: 594 }, canvas, viewport, slots).beforeId, null);
  assert.equal(findLayoutInsertSlot({ x: 81, y: 78 }, canvas, viewport, slots), undefined);
  assert.equal(findLayoutInsertSlot({ x: 7, y: 594 }, canvas, viewport, slots), undefined);
});

test('重開後保留草稿與正式快照，模板改名和刪除後仍可查看', async () => {
  const disk = localStorage();
  disk.values.set('reportTemplates', '原有進度管理資料');
  const store = createDailyReportStorage(disk, () => 12345);
  const template = (await store.loadTemplates())[0];
  const report = subcontractor();
  const text = render(report);
  await store.saveDraft(report, 0);
  const reopened = createDailyReportStorage(disk);
  const [draft] = await reopened.loadReports();
  assert.equal(draft.draft.report.id, report.id);
  assert.equal(draft.draft.savedAt, 12345);
  assert.equal(draft.snapshot, undefined);
  await reopened.publish(draft.draft.report, 0);
  const renamed = await reopened.saveTemplate({ ...template, name: '新版本' });
  assert.equal(renamed.version, 2);
  await reopened.deleteTemplate(template.id);
  const again = createDailyReportStorage(disk);
  assert.equal((await again.loadTemplates()).some(item => item.id === template.id), false);
  const [item] = await again.loadReports();
  assert.equal(item.draft, undefined);
  assert.equal(item.snapshot.text, text);
  assert.equal(item.snapshot.report.template.version, 1);
  assert.equal(item.snapshot.report.template.name, '專業分包商施工日報');
  assert.equal(disk.values.get('reportTemplates'), '原有進度管理資料');
  assert.ok(disk.values.has(REPORT_PREFIX + report.id));
});

test('編輯正式日報時草稿不會改動歷史，正式儲存才更新，舊版本重送會被拒絕', async () => {
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  const initial = subcontractor();
  await store.publish(initial, 0);
  const edit = subcontractor();
  edit.id = initial.id;
  setFixed(edit, 'a.note', { 'a.note.text': '更新後的備註' });
  await store.saveDraft(edit, 1);
  const [drafted] = await store.loadReports();
  assert.match(drafted.snapshot.text, /NCR/);
  assert.equal(drafted.draft.baseRevision, 1);
  const results = await Promise.allSettled([store.publish(edit, 1), store.publish(edit, 1)]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const [updated] = await store.loadReports();
  assert.match(updated.snapshot.text, /更新後的備註/);
  assert.equal(updated.snapshot.revision, 2);
  assert.equal(updated.draft, undefined);
});

test('寫入失敗可安全重試，無法辨識的資料不會被覆寫', async () => {
  const disk = localStorage();
  let fail = true;
  const setItem = disk.setItem;
  disk.setItem = async (key, value) => {
    if (fail) { fail = false; throw new Error('disk failure'); }
    await setItem(key, value);
  };
  const store = createDailyReportStorage(disk);
  const report = subcontractor();
  await assert.rejects(store.saveDraft(report, 0), /disk failure/);
  await store.saveDraft(report, 0);
  disk.values.set(TEMPLATES_KEY, '{"schema":2,"data":[]}');
  await assert.rejects(store.saveTemplate(createTemplate()), /資料格式不正確/);
  assert.equal(disk.values.get(TEMPLATES_KEY), '{"schema":2,"data":[]}');
  assert.ok((await store.loadReports())[0].draft);
});

test('簡易模板能替換游標選取的文字，並分開兩個人數欄位', () => {
  const current = 'C棟管理人員：2人';
  const start = current.indexOf('2');
  const inserted = replaceSimpleSelection(current, '〔人數〕', { start, end: current.length });
  assert.equal(inserted.text, 'C棟管理人員：〔人數〕');
  assert.equal(inserted.selection.start, inserted.text.length);
  assert.equal(replaceSimpleSelection('日期：', '〔日期〕').text, '日期：〔日期〕');
  assert.equal(uniqueSimpleToken('人數', ['人數', '人數 2']), '人數 3');
});

test('簡易模板的拖曳標線能選擇卡片兩側、其他行與空白行，放手沿用相同位置', () => {
  const text = '班別〔日期〕\n\n備註';
  const target = { x: 20, y: 40, width: 310, height: 150 };
  const parts = [
    { x: 32, y: 48, width: 44, height: 26, start: 0, end: 2 },
    { x: 76, y: 48, width: 90, height: 34, start: 2, end: 6 },
    { x: 32, y: 84, width: 1, height: 24, start: 7, end: 7 },
    { x: 32, y: 108, width: 44, height: 24, start: 8, end: 10 },
  ];
  const before = findPatternInsertion({ x: 90, y: 62 }, target, parts);
  const after = findPatternInsertion({ x: 150, y: 62 }, target, parts);
  assert.equal(before.line.x, 74);
  assert.equal(after.line.x, 168);
  assert.equal(replaceSimpleSelection(text, '〔星期〕', { start: before.offset, end: before.offset }).text, '班別〔星期〕〔日期〕\n\n備註');
  assert.equal(replaceSimpleSelection(text, '〔星期〕', { start: after.offset, end: after.offset }).text, '班別〔日期〕〔星期〕\n\n備註');
  assert.equal(findPatternInsertion({ x: 80, y: 93 }, target, parts).offset, 7);
  assert.equal(findPatternInsertion({ x: 38, y: 119 }, target, parts).offset, 8);
  assert.equal(findPatternInsertion({ x: 18, y: 60 }, target, parts).offset, 0);
  assert.equal(findPatternInsertion({ x: 5, y: 60 }, target, parts), undefined);
});

test('靠近左側的放置位置會對準所在視覺行的行首，旁邊較高的卡片不會攔截', () => {
  const target = { x: 20, y: 40, width: 300, height: 110 };
  const row = { x: 30, y: 48, width: 280, height: 78, start: 0, end: 10 };
  const parts = [
    { x: 30, y: 57, width: 18, height: 24, start: 0, end: 1, character: true },
    { x: 48, y: 48, width: 60, height: 38, start: 1, end: 5 },
    { x: 30, y: 96, width: 18, height: 24, start: 5, end: 6, character: true },
    { x: 48, y: 89, width: 60, height: 38, start: 6, end: 10 },
  ];
  const at = (x, y) => findPatternInsertion({ x, y }, target, parts, [row]);
  assert.equal(at(15, 51).offset, 0);
  assert.equal(at(36, 51).line.x, 30);
  assert.equal(at(35, 93).offset, 5);
  assert.equal(at(44, 61).offset, 1);
  assert.equal(at(321, 61), undefined);
  assert.equal(at(30, 38), undefined);
});

test('拖放到兩行之間或稿件下方會另起一行，既有空白行仍可直接使用', () => {
  const target = { x: 10, y: 10, width: 300, height: 110 };
  const first = { x: 20, y: 18, width: 280, height: 24, start: 0, end: 2 };
  const second = { ...first, y: 42, start: 3, end: 5 };
  const parts = [{ ...first, width: 36 }, { ...second, width: 36 }];
  const at = (y, rows = [first, second]) => findPatternInsertion({ x: 35, y }, target, parts, rows);
  assert.equal(at(30).ownLine, undefined);
  const between = at(42);
  assert.equal(between.ownLine, true);
  assert.equal(between.line.width, 280);
  assert.equal(between.offset, 3);
  assert.equal(at(79).offset, 5);
  assert.equal(at(79).ownLine, true);
  assert.equal(at(79, [first, { ...second, start: 3, end: 3 }]).ownLine, undefined);
  const inserted = insertSimpleCard('甲乙\n丙丁', '〔日期〕', { start: 3, end: 3 }, true);
  assert.equal(inserted.text, '甲乙\n〔日期〕\n丙丁');
  assert.equal(inserted.selection.start, 7);
  assert.equal(insertSimpleCard('甲乙', '〔日期〕', { start: 2, end: 2 }, true).text, '甲乙\n〔日期〕');
  assert.equal(moveSimpleCard('甲乙〔日期〕', { start: 2, end: 6 }, 6, true).text, '甲乙\n〔日期〕');
});

test('簡易模板能在同一行文字的中間插入，並保留完整的組合字元', () => {
  const text = '施工👩🏽‍🔧記錄';
  const characters = simpleTextCharacters(text);
  assert.equal(characters[2].text, '👩🏽‍🔧');
  const parts = characters.map((character, index) => ({
    ...character, x: 30 + index * 20, y: 48, width: 20, height: 24, character: true,
  }));
  const target = { x: 20, y: 40, width: 200, height: 70 };
  const drop = findPatternInsertion({ x: 86, y: 60 }, target, parts);
  assert.equal(drop.line.x, 90);
  assert.equal(replaceSimpleSelection(text, '〔日期〕', { start: drop.offset, end: drop.offset }).text, '施工👩🏽‍🔧〔日期〕記錄');
});

test('已放入的簡易卡片可移到文字中間、跨行及移回前方，保留原本的欄位', async () => {
  const template = createSimpleTemplate();
  const field = { ...createSimpleField('people'), defaultValue: '2' };
  template.sections[0].fields = [field];
  const text = '〔人數〕施工👷\n今日出工';
  const [card] = simplePatternParts(text);
  assert.equal(moveSimpleCard(text, card, card.end), undefined);
  const moved = moveSimpleCard(text, card, text.indexOf('出工'));
  assert.equal(moved.text, '施工👷\n今日〔人數〕出工');
  assert.equal(moved.selection.start, moved.text.indexOf('出工'));
  assert.equal(moveSimpleCard(moved.text, simplePatternParts(moved.text)[1], 0).text, text);
  template.simple.text = moved.text;
  const store = createDailyReportStorage(localStorage());
  await store.saveTemplate(template);
  const saved = (await store.loadTemplates()).find(item => item.id === template.id);
  assert.equal(saved.sections[0].fields.length, 1);
  assert.equal(saved.sections[0].fields[0].id, field.id);
  assert.equal(render(createReport(saved, DATE)), '施工👷\n今日2人出工');
});

test('簡易日報的日期與星期可獨立設定，既有模板仍用全形括號', async () => {
  const template = createSimpleTemplate();
  template.simple.text = '日期：〔日期〕〔星期〕';
  assert.equal(render(createReport(template, DATE)), '日期：115/12/02（三）');
  Object.assign(template.output, { calendar: 'western', dateFormat: 'dash', simpleWeekdayFormat: 'weekday' });
  const store = createDailyReportStorage(localStorage());
  await store.saveTemplate(template);
  const saved = (await store.loadTemplates()).find(item => item.id === template.id);
  assert.equal(render(createReport(saved, DATE)), '日期：2026-12-02星期三');
  assert.equal(output.formatSimpleWeekday(DATE, { ...saved.output, simpleWeekdayFormat: 'half' }), '(三)');
  assert.equal(output.formatSimpleWeekday(DATE, { ...saved.output, simpleWeekdayFormat: 'week' }), '週三');
  assert.equal(output.formatSimpleWeekday(DATE, { ...saved.output, simpleWeekdayFormat: 'plain' }), '三');
  saved.output.weekday = false;
  assert.equal(render(createReport(saved, DATE)), '日期：2026-12-02');
});

test('簡易標題沿用同一個格式，依卡片出現順序編號並保留原日報的換行', async () => {
  const template = createSimpleTemplate();
  template.simple.text = '〔標題〕出工人數\n\n〔標題〕工項\n〔標題〕備註';
  assert.equal(render(createReport(template, DATE)), '（一）出工人數\n\n（二）工項\n（三）備註');
  template.output.simpleHeadingFormat = 'quotes';
  const store = createDailyReportStorage(localStorage());
  await store.saveTemplate(template);
  const saved = (await store.loadTemplates()).find(item => item.id === template.id);
  assert.equal(render(createReport(saved, DATE)), '「一」出工人數\n\n「二」工項\n「三」備註');
  saved.output.simpleHeadingFormat = 'digitComma';
  assert.equal(render(createReport(saved, DATE)), '1、出工人數\n\n2、工項\n3、備註');
  saved.output.simpleHeadingFormat = 'none';
  assert.equal(render(createReport(saved, DATE)), '出工人數\n\n工項\n備註');
});

test('簡易模板保留貼上的換行與空白行，卡片可插在新的一行', () => {
  const note = '甲乙〔標題〕\r\n\r\n備註\r';
  assert.deepEqual(JSON.parse(JSON.stringify(simpleTextLines(note))), [
    { text: '甲乙〔標題〕', start: 0, end: 6 }, { text: '', start: 8, end: 8 },
    { text: '備註', start: 10, end: 12 }, { text: '', start: 13, end: 13 },
  ]);
  const [, card] = simplePatternParts('甲乙〔標題〕備註');
  const broken = replaceSimpleSelection('甲乙〔標題〕備註', '\n', { start: card.end, end: card.end });
  assert.equal(replaceSimpleSelection(broken.text, '〔日期〕', broken.selection).text, '甲乙〔標題〕\n〔日期〕備註');
});

test('日報文字每次換行都增加輸入高度，包含結尾空白行和放大文字', () => {
  assert.equal(minimumSimpleTextHeight('', 24, 42), 66);
  assert.equal(minimumSimpleTextHeight('工項\n', 24, 42), 90);
  assert.equal(minimumSimpleTextHeight('工項\n\n', 24, 42), 114);
  assert.equal(minimumSimpleTextHeight('工項\n', 24), 48);
  assert.equal(minimumSimpleTextHeight('工項', 24), 24);
  assert.equal(minimumSimpleTextHeight('工項\r\n\r\n', 31.2), 94);
});

test('估算日報文字寬度：中文一個字寬、英數較窄，保底不會讓輸入框窄到一字一行', () => {
  assert.equal(estimateSimpleTextWidth('台北雙星', 17), 68);
  assert.equal(estimateSimpleTextWidth('', 17), 0);
  assert.equal(estimateSimpleTextWidth('（一）', 17), 51);
  assert.ok(estimateSimpleTextWidth('C1 15F', 17) < estimateSimpleTextWidth('台北雙星樓', 17));
  assert.ok(estimateSimpleTextWidth('C1 15F', 17) >= 50);
  assert.equal(estimateSimpleTextWidth('\t', 10), 12);
});

test('備註事項卡片連同自動標題自成一段、預設填「無」；人名卡片可多選並用「、」連接', async () => {
  const remarks = createSimpleField('remarks');
  assert.equal(remarks.kind, 'multiline');
  assert.equal(remarks.label, '備註事項');
  assert.equal(remarks.defaultValue, '無');
  const block = simpleRemarksBlock(remarks.simpleToken);
  assert.equal(block, '〔標題〕備註事項：\n〔備註事項〕');
  assert.equal(insertSimpleCard('甲乙', block, { start: 1, end: 1 }, true).text, '甲\n〔標題〕備註事項：\n〔備註事項〕\n乙');

  const names = createSimpleField('name');
  assert.equal(names.kind, 'multiple');
  assert.equal(names.label, '人名');
  assert.equal(names.allowOther, true);
  names.options = [{ id: 'a', label: '王小明' }, { id: 'b', label: '李大華' }];
  names.defaultValue = ['a', 'b', model.OTHER_OPTION_PREFIX + '陳師傅'];

  const template = createSimpleTemplate();
  template.sections[0].fields = [names, remarks];
  template.simple.text = insertSimpleCard('〔標題〕出席人員：〔人名〕', block, { start: 13, end: 13 }, true).text;
  assert.equal(template.simple.text, '〔標題〕出席人員：〔人名〕\n〔標題〕備註事項：\n〔備註事項〕');
  assert.equal(templateIssue(template), null);
  assert.equal(render(createReport(template, DATE)), '（一）出席人員：王小明、李大華、陳師傅\n（二）備註事項：\n無');
});

test('卡片後按換行時只移動游標及後續文字，並支援貼上多行', () => {
  const text = '〔標題〕人數統計：';
  const [, literal] = simplePatternParts(text);
  const typed = literal.text + '\n';
  const next = simpleEditLine(literal.text, typed, literal.start, { start: 5, end: 5 });
  assert.deepEqual({ ...next }, { start: 10, end: 10, caret: 10 });
  assert.equal(replaceSimpleSelection(text, typed, literal).text, '〔標題〕人數統計：\n');
  const pasted = simpleEditLine('甲乙尾', '甲\r\n新一行\n新乙尾', 4, { start: 1, end: 1 });
  assert.deepEqual({ ...pasted }, { start: 11, end: 14, caret: 12 });
});

test('簡易模板卡片可單獨移除，同類卡片重編顯示序號後仍使用原欄位', async () => {
  const template = createSimpleTemplate();
  const first = { ...createSimpleField('people'), defaultValue: '2' };
  const second = { ...createSimpleField('people', '人數 2'), defaultValue: '16' };
  template.sections[0].fields = [first, second];
  const original = '👷〔人數〕\n出工：〔人數 2〕';
  const cardParts = simplePatternParts(original).filter(part => part.kind === 'card');
  assert.equal(cardParts[0].start, 2);
  assert.equal(original.slice(cardParts[0].start, cardParts[0].end), '〔人數〕');
  assert.equal(simpleCardNumbers(original).get(cardParts[1].start), 2);
  assert.equal(simpleCardNumbers('〔人數 2〕、〔人數〕').get(0), 1);
  template.simple.text = replaceSimpleSelection(original, '', cardParts[0]).text;
  assert.equal(template.simple.text, '👷\n出工：〔人數 2〕');
  assert.equal(simpleCardNumbers(template.simple.text).size, 0);
  const store = createDailyReportStorage(localStorage());
  await store.saveTemplate(template);
  const saved = (await store.loadTemplates()).find(item => item.id === template.id);
  assert.equal(saved.sections[0].fields.length, 1);
  assert.equal(saved.sections[0].fields[0].id, second.id);
  assert.equal(render(createReport(saved, DATE)), '👷\n出工：16人');
});

test('重複插入共用設定卡片時，各位置依目前順序編號', () => {
  const text = '〔日期〕、〔日期〕，〔星期〕、〔日期〕';
  const cards = simplePatternParts(text).filter(part => part.kind === 'card');
  const numbers = simpleCardNumbers(text);
  assert.deepEqual(Array.from(cards, card => numbers.get(card.start)), [1, 2, undefined, 3]);
  const removed = replaceSimpleSelection(text, '', cards[0]).text;
  assert.deepEqual([...simpleCardNumbers(removed).values()], [1, 2]);
});

test('簡易模板的人數滑桿範圍會保存，而既有模板可沿用預設範圍', async () => {
  const template = createToolboxExample(createSimpleTemplate());
  const people = template.sections[0].fields.find(field => field.simpleToken === '管理人數');
  assert.equal(isSimplePeopleField(people), true);
  assert.equal(isSimplePeopleField(createSimpleField('number')), false);
  assert.deepEqual({ ...simplePeopleRange(template.output) }, { min: 0, max: 100 });
  assert.equal(isSimplePeopleRange({ min: 20, max: 20 }), false);
  assert.equal(isSimplePeopleRange({ min: -1, max: 100 }), false);
  const store = createDailyReportStorage(localStorage());
  await store.saveTemplate({ ...template, output: { ...template.output, simplePeopleRange: { min: 3, max: 240 } } });
  const saved = (await store.loadTemplates()).find(item => item.id === template.id);
  const report = createReport(saved, DATE);
  assert.deepEqual({ ...simplePeopleRange(report.template.output) }, { min: 3, max: 240 });
});

test('工具箱會議簡易模板依原始版面輸出工項、完成率及待辦清單', () => {
  const template = createToolboxExample(createSimpleTemplate());
  const report = createReport(template, '2026-12-04');
  const [header, work, done, tasks] = template.sections;
  const [project, weather, manager, crew] = header.fields;
  assert.equal(report.entries[header.id].rows[0].values[project.id], 'C1棟帷幕工程');
  setFixed(report, header.id, { [weather.id]: [weather.options[0].id], [manager.id]: '2', [crew.id]: '16' });
  const [workName, workers] = work.fields;
  for (const [name, people] of [
    ['C1-33F環梁連接片安裝', '2'], ['C1-31F單元垂直運輸', '10'],
    ['C1-29F單元打膠', '2'], ['C1-36-37F一次鋁繫件安裝', '2'],
  ]) pushRow(report, work.id, { [workName.id]: name, [workers.id]: people });
  pushRow(report, done.id, { [done.fields[0].id]: '29F單元吊裝', [done.fields[1].id]: { done: '144', total: '144' } });
  pushRow(report, tasks.id, { [tasks.fields[0].id]: 'C1-42F預埋件二級查驗' });
  pushRow(report, tasks.id, { [tasks.fields[0].id]: 'C1-31F一次鋁繫件二級查驗' });
  assert.equal(templateIssue(template), null);
  assert.equal(problems(report).length, 0);
  assert.equal(render(report), [
    'C1棟帷幕工程_工具箱會議', '日期：115/12/04（五） 天氣：晴', '',
    '（一）出工人數', 'C棟管理人員：2人', 'C1棟帷幕實際出工數：16人', '',
    '（二）工項：', '1. C1-33F環梁連接片安裝', '    施工人員：2人', '2. C1-31F單元垂直運輸',
    '    施工人員：10人', '3. C1-29F單元打膠', '    施工人員：2人', '4. C1-36-37F一次鋁繫件安裝',
    '    施工人員：2人', '', '（三）已完成工作：', '1. 29F單元吊裝144/144（100%）', '',
    '（四）待辦事項：', '1. C1-42F預埋件二級查驗', '2. C1-31F一次鋁繫件二級查驗',
  ].join('\n'));
  report.template.output = { ...report.template.output, calendar: 'western', dateFormat: 'dash', weekday: false, sectionNumbering: 'none' };
  assert.match(render(report), /日期：2026-12-04 天氣：晴\n\n出工人數/);
  const copy = duplicateTemplate(template);
  assert.equal(copy.simple.text, template.simple.text);
  assert.equal(copy.sections[1].simpleList.pattern, work.simpleList.pattern);
  assert.notEqual(copy.sections[1].fields[0].id, workName.id);
});

const toolboxImportSource = [
  'C1棟帷幕工程_工具箱會議',
  '日期：115/12/04（五） 天氣：晴',
  '',
  '（一）出工人數',
  'C棟管理人員：2人',
  'C1棟帷幕實際出工數：16人',
  '',
  '（二）工項：',
  '1. C1-33F環梁連接片安裝',
  '    施工人員：2人',
  '2. C1-31F單元垂直運輸',
  '    施工人員：10人',
  '3. C1-29F單元打膠',
  '    施工人員：2人',
  '4. C1-36-37F一次鋁繫件安裝',
  '    施工人員：2人',
  '',
  '（三）已完成工作：',
  '1. 29F單元吊裝144/144（100%）',
  '',
  '（四）待辦事項：',
  '1. C1-42F預埋件二級查驗',
  '2. C1-31F一次鋁繫件二級查驗',
].join('\n');

test('卡片模組可重複插入，日報文字裡只有一張模組卡片，保留換行、欄位設定及各自的清單資料', async () => {
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  const module = createSimpleTemplate();
  module.name = '每日現場';
  module.simple.text = '人數：〔人數〕\n〔工項清單〕';
  module.sections[0].fields = [{ ...createSimpleField('people'), defaultValue: '2', label: '現場人數' }];
  module.sections.push(createSimpleList('work'));
  await store.saveSimpleModule(module);
  const [saved] = await createDailyReportStorage(disk).loadSimpleModules();

  const template = createSimpleTemplate();
  template.simple.text = '日期：〔日期〕\n';
  template.output = { ...template.output, calendar: 'western' };
  const first = insertSimpleModule(template, saved, pattern => template.simple.text + pattern);
  const second = insertSimpleModule(first, saved, pattern => first.simple.text + '\n\n' + pattern);
  assert.equal(second.simple.text, '日期：〔日期〕\n〔每日現場〕\n\n〔每日現場 2〕', '模組放進去只是一張卡片');
  assert.deepEqual(JSON.parse(JSON.stringify(second.simple.blocks)), [
    { token: '每日現場', name: '每日現場', text: '人數：〔人數〕\n〔工項清單〕' },
    { token: '每日現場 2', name: '每日現場', text: '人數：〔人數 2〕\n〔工項清單 2〕' },
  ]);
  assert.equal(model.simpleFlatText(second.simple), '日期：〔日期〕\n人數：〔人數〕\n〔工項清單〕\n\n人數：〔人數 2〕\n〔工項清單 2〕');
  const [header, primaryList, secondaryList] = second.sections;
  assert.notEqual(header.fields[0].id, header.fields[1].id);
  assert.notEqual(primaryList.id, secondaryList.id);
  assert.notEqual(primaryList.fields[0].id, secondaryList.fields[0].id);
  assert.equal(header.fields[1].label, '現場人數');
  assert.equal(header.fields[1].defaultValue, '2');
  assert.equal(second.output.calendar, 'western');
  assert.equal(templateIssue(second), null);
  const target = await store.saveTemplate(second);

  const [edited] = await store.saveSimpleModule({ ...saved, name: '更名後的模組' });
  await assert.rejects(store.saveSimpleModule(saved), /卡片模組已變更/u);
  await store.deleteSimpleModule(edited.id);
  assert.equal((await store.loadSimpleModules()).length, 0);
  const reloaded = (await store.loadTemplates()).find(item => item.id === target.id);
  assert.equal(reloaded.simple.text, second.simple.text);
  assert.equal(JSON.stringify(reloaded.simple.blocks), JSON.stringify(second.simple.blocks));
});

test('模組卡片：輸出時換成裡面的內容；裡面可以再加卡片；空的模組會提醒；拿掉的模組儲存時一起清掉', async () => {
  const module = createSimpleTemplate();
  module.name = 'C棟出工';
  module.simple.text = '〔標題〕C棟管理：〔人數〕';
  module.sections[0].fields = [{ ...createSimpleField('people'), label: 'C棟管理' }];
  const base = createSimpleTemplate();
  base.simple.text = '〔標題〕日期：〔日期〕\n';
  base.output = { ...base.output, calendar: 'western' };
  let template = insertSimpleModule(base, module, marker => base.simple.text + marker);
  assert.equal(template.simple.text, '〔標題〕日期：〔日期〕\n〔C棟出工〕');
  // 在模組裡再加一張文字卡片
  const extra = { ...createSimpleField('text', '備註'), label: '備註' };
  template = {
    ...template, sections: [{ ...template.sections[0], fields: [...template.sections[0].fields, extra] }],
    simple: { ...template.simple, blocks: template.simple.blocks.map(block => ({ ...block, text: block.text + '\n備註：〔備註〕' })) },
  };
  assert.equal(templateIssue(template), null);
  assert.equal(placedSimpleSections(template)[0].fields.map(field => field.label).join('、'), 'C棟管理、備註');
  const report = createReport(template, DATE);
  const header = template.sections[0];
  report.entries[header.id].rows[0].values[header.fields[0].id] = '3';
  report.entries[header.id].rows[0].values[extra.id] = '吊車進場';
  assert.equal(render(report), '（一）日期：2026/12/02\n1. C棟管理：3人\n備註：吊車進場', '模組裡的標題自成一套，比日報標題低一層');
  const continued = { ...report, template: { ...template, output: { ...template.output, simpleBlockHeadingFormat: 'continue' } } };
  assert.equal(render(continued), '（一）日期：2026/12/02\n（二）C棟管理：3人\n備註：吊車進場', '選「接續日報的編號」時和以前一樣連著算');

  // 卡片編號：模組裡的標題是第 2 個
  const positions = simpleFlatPositions(template.simple);
  const start = positions.blockStart.get('C棟出工');
  assert.equal(positions.flat.slice(start, start + '〔標題〕'.length), '〔標題〕');
  assert.equal([...simpleCardNumbers(positions.flat).entries()].filter(([at]) => at === 0 || at === start).map(([, n]) => n).join(), '1,2');

  const empty = { ...template, simple: { ...template.simple, blocks: [{ ...template.simple.blocks[0], text: '  ' }] } };
  assert.match(templateIssue(empty), /「C棟出工」裡面還沒有內容/u);

  // 從日報文字拿掉模組卡片：儲存時模組和它的欄位一起清掉
  const removed = { ...template, simple: { ...template.simple, text: '〔標題〕日期：〔日期〕\n' } };
  assert.deepEqual(JSON.parse(JSON.stringify(placedSimpleBlocks(removed.simple))), { text: '〔標題〕日期：〔日期〕\n' });
  const saved = await createDailyReportStorage(localStorage()).saveTemplate(removed);
  assert.equal(saved.simple.blocks, undefined);
  assert.equal(saved.sections[0].fields.length, 0);

  // 複製模板：模組卡片一起複製，不會共用同一份
  const copy = duplicateTemplate(template);
  copy.simple.blocks[0].text = '改掉';
  assert.notEqual(template.simple.blocks[0].text, '改掉');
});

function fillExample(template, date, header, lists) {
  const report = createReport(template, date);
  const [base, ...sections] = template.sections;
  const byToken = token => base.fields.find(field => field.simpleToken === token);
  const values = Object.fromEntries(Object.entries(header).map(([token, value]) => {
    const field = byToken(token);
    assert.ok(field, token);
    return [field.id, field.kind === 'choice' ? [field.options.find(option => option.label === value).id] : value];
  }));
  setFixed(report, base.id, values);
  sections.forEach((section, index) => {
    for (const row of lists[index] ?? []) pushRow(report, section.id, Object.fromEntries(section.fields.map((field, column) =>
      [field.id, row[column]])));
  });
  return report;
}

test('內建的三份簡易模板範本，填好後輸出的文字和原本的日報一模一樣', () => {
  assert.equal(BUILTIN_TEMPLATES.map(template => template.name).join('、'), '工具箱會議日報、台北雙星工作分配、漾漾TAIPEI施工日報');
  for (const template of BUILTIN_TEMPLATES) {
    assert.ok(template.simple, template.name + ' 是簡易模板');
    assert.equal(templateIssue(template), null, template.name);
  }
  const [toolbox, assignment, site] = BUILTIN_TEMPLATES;

  const first = fillExample(toolbox, '2026-12-19', { 天氣: '晴', C棟管理人員: '1', C1棟帷幕實際出工數: '11' }, [
    [['C1-31F北向回補區單元吊裝', '9'], ['C1-44F預埋件安裝', '2']],
    [['31F單元吊裝', { done: '87', total: '144' }], ['30F單元吊裝', { done: '144', total: '144' }]],
    [['C1-43F預埋件一級查驗']],
  ]);
  assert.equal(problems(first).length, 0);
  assert.equal(render(first), [
    'C1棟帷幕工程_工具箱會議', '日期：115/12/19(六) 天氣：晴', '（一）出工人數', 'C棟管理人員：1人', 'C1棟帷幕實際出工數：11人', '',
    '（二）工項：', '1. C1-31F北向回補區單元吊裝', '施工人員：9人', '2. C1-44F預埋件安裝', '施工人員：2人', '',
    '（三）目前已完成工作', '1. 31F單元吊裝 87/144（60%）', '2. 30F單元吊裝 144/144（100%）', '',
    '（四）待辦事項：', '1. C1-43F預埋件一級查驗',
  ].join('\n'));

  const second = fillExample(assignment, '2026-12-19', { 天氣: '晴', C棟管理人員: '1', CW總出工數: '11' }, [
    [['C1-31F單元吊裝', '70', '12/19'], ['C1-22F梁下件滿焊', '65', '12/25'], ['C1-44F預埋件安裝', '50', '12/21']],
    [['C1-31F單元吊裝', { done: '87', total: '144' }], ['C1-30F單元吊裝', { done: '144', total: '144' }]],
    [['C1-31F回補區一級查驗'], ['C1-43F預埋件一級查驗']],
  ]);
  assert.equal(problems(second).length, 0);
  assert.equal(render(second), [
    '115/12/19（六）晴 台北雙星', '',
    '(一)人數統計：', 'C棟管理人員：1人（玄修）', 'CW總出工數：11人+溫經理+麒翔', '',
    '(二)今日工作分配：', '1. C1-31F單元吊裝', '目前完成：70%', '預計完成日期：12/19',
    '2. C1-22F梁下件滿焊', '目前完成：65%', '預計完成日期：12/25', '3. C1-44F預埋件安裝', '目前完成：50%', '預計完成日期：12/21', '',
    '(三)前日已完成工作：', '1. C1-31F單元吊裝 87/144（60%）', '2. C1-30F單元吊裝 144/144（100%）', '備註：', '',
    'C棟待辦事項：', '1. C1-31F回補區一級查驗', '2. C1-43F預埋件一級查驗',
  ].join('\n'));

  const counts = { 點工: '9', 水電: '11', 鋼筋: '10', 打石工: '3', 泥作: '8', 施工電梯: '1', 防水: '2', 石材: '8', 砌磚: '4', 油漆: '1', 導水板: '3', 垃圾管道機具打石: '1' };
  const work = [
    ['打石', '1F及1MF外牆土屎打石、10F室內隔間牆電管打石。'], ['水電', '10F水電吊管及壓接管加工、14FL消防放樣、5F梯廳管道電立管施作。'],
    ['泥作', '7F室內粉刷、B5F複壁牆及導水板粉刷。'], ['石材', '1F-3F外牆石材安裝鎖固、骨料焊燒。'], ['油漆', '3F室內平頂批土。'],
    ['模板', '無。'], ['砌磚', '9F室內隔間牆砌磚。'], ['導水板', 'B4-B5連續壁補導水板。'], ['防水', 'BF邊溝二次防水。'],
    ['鋼筋', '14FL梁筋吊料及綁紮。'], ['其他', '垃圾管道間小乖乖打石。'],
  ];
  const third = fillExample(site, '2024-05-11', {
    天氣: '晴', ...counts, 水電明細: '水*4、電*4、消防*3', 打石工明細: '模板*0、公司*3', 泥作明細: '室內*5+3、外牆*0、貼條*0',
  }, [work]);
  assert.equal(problems(third).length, 0);
  const trades = ['壓送', '點工', '放樣', '水電', '鋼筋', '模板', '施工架', '續接器', '打石工', '泥作', '抓漏', '施工電梯', '吊料', '防水', '崁縫',
    '木門', '石材', '砌磚', '防火門', '鋁窗', '油漆', '導水板', '植筋', '木工', '垃圾管道機具打石'];
  const notes = { 水電: '水*4、電*4、消防*3', 打石工: '模板*0、公司*3', 泥作: '室內*5+3、外牆*0、貼條*0' };
  assert.equal(render(third), [
    '案名：漾漾TAIPEI', '日期：113/05/11（六）', '三重區三重段373地號 天氣：晴', '建照取得日期：111年2月15日', '法定完工日期：117年11月8日',
    '預計取得使照日期：114年12月1日', '今日進度：', '本日出工人數',
    ...trades.map(name => name + '：' + (counts[name] ?? '0') + (['吊料', '防水', '崁縫'].includes(name) ? '工' : '人')
      + (notes[name] ? '（' + notes[name] + '）' : '')),
    '合計：61人', '', '機具：無', '13FL施工時程：4/14-4/30', '————————————',
    ...work.map(([trade, content], index) => (index + 1) + '. ' + trade + '：' + content),
  ].join('\n'), '合計自動加總，「工」也算進人數');
  const lift = site.sections[0].fields.find(field => field.simpleToken === '防水');
  assert.equal(isSimplePeopleField(lift), true, '單位是「工」也用人數按鈕');
});

test('更新後「我的模板」只留簡易模板，並放入三份範本；只做一次，刪掉的範本不會再出現', async () => {
  const disk = localStorage();
  const mine = { ...createSimpleTemplate(), id: 'mine', name: '我的簡易模板', simple: { text: '日期：〔日期〕' } };
  const oldBlock = { ...createTemplate('日進學'), id: 'old-block' };
  await disk.setItem(TEMPLATES_KEY, JSON.stringify({ schema: 1, data: [...LEGACY_TEMPLATES, oldBlock, mine] }));
  const store = createDailyReportStorage(disk);
  const templates = await store.loadTemplates();
  assert.equal(templates.map(item => item.name).join('、'), '我的簡易模板、工具箱會議日報、台北雙星工作分配、漾漾TAIPEI施工日報');
  assert.ok(await disk.getItem(SIMPLE_ONLY_KEY));
  await store.deleteTemplate(BUILTIN_TEMPLATES[2].id);
  const again = await createDailyReportStorage(disk).loadTemplates();
  assert.equal(again.length, 3);
  assert.ok(!again.some(item => item.id === BUILTIN_TEMPLATES[2].id), '刪掉的範本不會再加回來');

  const fresh = await createDailyReportStorage(localStorage()).loadTemplates();
  assert.equal(fresh.map(item => item.id).join(), BUILTIN_TEMPLATES.map(item => item.id).join());
  assert.ok(fresh.every(item => item.simple));
});

test('空白卡片模組無法存入，模組資料毀損時原有模板仍可讀取', async () => {
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  await assert.rejects(store.saveSimpleModule(createSimpleTemplate()), /至少加入一張卡片/u);
  await disk.setItem(SIMPLE_MODULES_KEY, '{"schema":1,"data":[null]}');
  await assert.rejects(store.loadSimpleModules(), /資料格式不正確/u);
  assert.equal((await store.loadTemplates()).length, BUILTIN_TEMPLATES.length);
});

test('匯入工具箱會議日報保留原本的換行、施工編號及全部清單列', async () => {
  const base = createSimpleTemplate();
  const review = reviewSimpleImport(toolboxImportSource, base.output, { cards: [], lists: [] });
  assert.deepEqual(Array.from(review.filter(item => item.kind === 'list'), item => item.rows.length), [4, 1, 2]);
  const { template, preview } = buildSimpleImport(base, toolboxImportSource, review, false);
  assert.equal(templateIssue(template), null);
  assert.equal(preview, toolboxImportSource);
  assert.match(template.simple.text, /〔標題〕工項：\n〔工項清單〕/u);
  assert.match(template.simple.text, /日期：〔日期〕〔星期〕 天氣：〔天氣〕/u);
  assert.equal(template.sections[0].fields.find(field => field.label === 'C棟管理人員').defaultValue, '');
  assert.equal(base.simple.text, '');
  const store = createDailyReportStorage(localStorage());
  const saved = await store.saveTemplate(template);
  assert.equal(saved.sections[1].simpleList.pattern, '〔項次〕〔施作工項〕\n    施工人員：〔施工人員〕');
  const daily = createReport(saved, DATE);
  assert.equal(daily.entries[saved.sections[1].id].rows.length, 0);
  assert.match(render(daily), /日期：115\/12\/02（三）/u);
});

test('匯入建議錨定原文，略過虛構資料及工程編號，使用者可取消個別卡片或保留預設', () => {
  const source = '工地名稱：測試工程\nC 棟管理人員：2 人\n樓層：C1-29F\n備註：護欄待確認';
  const base = createSimpleTemplate();
  const review = reviewSimpleImport(source, base.output, {
    lists: [{ kind: 'work', firstLine: 1, lastLine: 4 }],
    cards: [
      { kind: 'people', line: 2, quote: '8 人' },
      { kind: 'number', line: 3, quote: '29' },
      { kind: 'text', line: 4, quote: '護欄待確認' },
      { kind: 'text', line: 20, quote: '不存在' },
    ],
  });
  assert.deepEqual(Array.from(review, item => item.label), ['工地專案名稱', 'C 棟管理人員', '備註']);
  const result = buildSimpleImport(base, source, review.filter(item => item.label !== '備註'), true);
  assert.match(result.template.simple.text, /樓層：C1-29F\n備註：護欄待確認$/u);
  assert.equal(result.template.sections[0].fields.find(field => field.kind === 'number').defaultValue, '2');
  assert.equal(result.preview, source);
  assert.equal(templateIssue(result.template), null);
});

test('AI 可辨識自訂清單標題；AI 給的範圍少一列也收進整份清單，沒有 AI 時當成工項清單', () => {
  const base = createSimpleTemplate();
  const source = '明天確認\n1. 確認 C1-29F\n2. 核對 C1-30F';
  const partial = reviewSimpleImport(source, base.output, { cards: [], lists: [{ kind: 'tasks', firstLine: 2, lastLine: 2 }] });
  assert.equal(partial.length, 1);
  assert.equal(partial[0].list, 'tasks');
  assert.equal(partial[0].rows.length, 2, '不會少讀最後一筆');
  const local = reviewSimpleImport(source, base.output);
  assert.equal(local.length, 1);
  assert.equal(local[0].list, 'work');
  assert.equal(reviewSimpleImport('1. 只有一筆', base.output).length, 0, '沒有標題、只有一筆的不當清單');
  const full = reviewSimpleImport(source, base.output, { cards: [], lists: [{ kind: 'tasks', firstLine: 2, lastLine: 3 }] });
  assert.equal(full.length, 1);
  const result = buildSimpleImport(base, source, full, false);
  assert.equal(result.template.simple.text, '明天確認\n〔待辦清單〕');
  assert.equal(result.preview, source);
  assert.throws(() => reviewSimpleImport(source, base.output, { cards: [] }), /AI 回傳格式/);
});

const pastedReports = {
  toolbox: [
    'C1 棟帷幕工程_工具箱會議 ', '日期:115/12/19(六) 天氣：晴', ' (一）出工人數 ', 'C棟管理人員： 1人', 'C1 棟帷幕實際出工數：11人', '',
    '(二）工項:', '1. C1-31F北向回補區單元吊裝', '施工人員：9人', '2. C1-44F預埋件安裝', '施工人員：2人', '',
    '(三）目前已完成工作 ', '1. 31F單元吊裝 87/144（60%）', '2. 30F單元吊裝 144/144（100%）', '', '(四）待辦事項：', '1. C1-43F預埋件一級查驗',
  ].join('\n'),
  assignment: [
    '115/12/19（六）晴 台北雙星', '', '(一)人數統計：', 'C棟管理人員：1人（玄修）', 'CW總出工數：11人+溫經理+麒翔', '',
    '(二)今日工作分配：', '1. C1-31F單元吊裝', '目前完成：70%', '預計完成日期：12/19', '2. C1-22F梁下件滿焊', '目前完成：65%', '預計完成日期：12/25',
    '3. C1-44F預埋件安裝', '目前完成：50%', '預計完成日期：12/21', '', '（三）前日已完成工作：', '1. C1-31F單元吊裝 87/144（60%）',
    '2. C1-30F單元吊裝 144/144（100%）', '備註：', '', 'C棟待辦事項：', '1. C1-31F回補區一級查驗', '2. C1-43F預埋件一級查驗',
  ].join('\n'),
  site: [
    '案名：漾漾TAIPEI           ', '日期：113/05/11（六）', '三重區三重段373地號 天氣：晴', '本日出工人數',
    '壓送：0人                      點工：9人          放樣：0人      水電：11人（水*4、電*4、消防*3）     ',
    '吊料：0工                  防水：2工', '崁縫：0工', '合計：22人', '', '機具：無', '————————————',
    '1. 打石：1F外牆打石。', '2. 水電 : 10F水電吊管。            3. 泥作：7F室內粉刷。', '4.導水板：B4連續壁補導水板。',
  ].join('\n'),
};

test('貼上的日報先整理空白：行尾空白拿掉，擠在同一行、用一大串空白隔開的項目分成好幾行', () => {
  assert.equal(cleanSimpleImportSource('A：1人      B：2人   \n C：3人\r\n    施工人員：2人'), 'A：1人\nB：2人\nC：3人\n    施工人員：2人');
  assert.equal(cleanSimpleImportSource(toolboxImportSource), toolboxImportSource, '整齊的日報不會被改動');
});

test('辨識三份真實日報：括號混用的標題、清單明細、日期後面的天氣和工地名稱、「工」和合計自動加總', () => {
  const output = createSimpleTemplate().output;
  const kinds = items => items.map(item => item.kind === 'field' ? item.field + ':' + item.label : item.kind === 'list' ? item.list + ':' + item.rows.length : item.kind).join('、');

  const toolbox = cleanSimpleImportSource(pastedReports.toolbox);
  const first = reviewSimpleImport(toolbox, output);
  assert.equal(kinds(first), 'project:工地專案名稱、date、weekday、weather:天氣、heading、people:C棟管理人員、people:C1 棟帷幕實際出工數、work:2、completed:2、tasks:1');
  const firstBuilt = buildSimpleImport(createSimpleTemplate(), toolbox, first, false);
  assert.equal(firstBuilt.template.output.simpleHeadingFormat, 'full', '「(一）」括號混用也認得是標題編號');
  assert.match(firstBuilt.preview, /^（一）出工人數$/mu);

  const assignment = cleanSimpleImportSource(pastedReports.assignment);
  const second = reviewSimpleImport(assignment, output);
  assert.equal(kinds(second), 'date、weekday、weather:天氣、project:工地專案名稱、heading、people:C棟管理人員、people:CW總出工數、work:3、completed:2、tasks:2');
  const work = second.find(item => item.kind === 'list' && item.list === 'work');
  assert.equal(work.pattern, '〔項次〕〔施作工項〕\n目前完成：〔目前完成〕\n預計完成日期：〔預計完成日期〕');
  assert.equal(work.fields.map(field => field.kind + (field.unit ?? '')).join(), 'work,number%,text');
  const secondBuilt = buildSimpleImport(createSimpleTemplate(), assignment, second, false);
  assert.equal(secondBuilt.template.output.simpleHeadingFormat, 'half', '大部分是半形括號，就用半形');
  assert.equal(secondBuilt.preview, assignment.replace('（三）', '(三)'), '清單後面的「備註：」照原文保留');
  assert.match(secondBuilt.template.simple.text, /^〔日期〕〔星期〕〔天氣〕 〔工地專案名稱〕$/mu);

  const site = cleanSimpleImportSource(pastedReports.site);
  const third = reviewSimpleImport(site, output);
  const total = third.find(item => item.label === '合計');
  assert.equal(total.sample, '22人（自動加總）');
  assert.equal(third.filter(item => item.kind === 'field' && item.field === 'people').length, 8);
  assert.equal(third.find(item => item.kind === 'list').rows.length, 4, '沒有標題的清單、「4.導水板」也認得');
  const built = buildSimpleImport(createSimpleTemplate(), site, third, false);
  const header = built.template.sections[0];
  const sum = header.fields.find(field => field.kind === 'sum');
  assert.equal(sum.sourceIds.length, 7);
  assert.equal(header.fields.find(field => field.label === '防水').unit, '工');
  assert.equal(built.preview, site.replace('4.導水板', '4. 導水板'));
  assert.equal(templateIssue(built.template), null);
});

test('AI 找到的括號人名、補充文字、日期後的天氣和百分比都會採用，但清單格式不一致時保留原文', () => {
  const output = createSimpleTemplate().output;
  const source = '115/12/19（六）多雲 台北雙星\nC棟管理人員：1人（玄修）\nCW總出工數：11人+溫經理+麒翔\n整體進度：35%';
  const review = reviewSimpleImport(source, output, { lists: [], cards: [
    { kind: 'text', line: 2, quote: '玄修', label: '管理人員名字' },
    { kind: 'text', line: 3, quote: '+溫經理+麒翔', label: '另加人員' },
    { kind: 'number', line: 4, quote: '35', label: '整體進度' },
    { kind: 'text', line: 2, quote: '不存在', label: '亂寫' },
  ] });
  assert.equal(review.map(item => item.label).join('、'), '日期、星期、天氣、工地專案名稱、C棟管理人員、管理人員名字、CW總出工數、另加人員、整體進度');
  const built = buildSimpleImport(createSimpleTemplate(), source, review, false);
  assert.equal(built.template.simple.text,
    '〔日期〕〔星期〕〔天氣〕 〔工地專案名稱〕\nC棟管理人員：〔人數〕（〔文字〕）\nCW總出工數：〔人數 2〕〔文字 2〕\n整體進度：〔數字〕');
  assert.equal(built.template.sections[0].fields.find(field => field.label === '整體進度').unit, '%');
  assert.equal(built.preview, source);

  const mixed = '工項：\n1. 甲\n目前完成：10%\n2. 乙\n預計完成日期：12/20';
  assert.equal(reviewSimpleImport(mixed, output).some(item => item.kind === 'list'), false);
});

test('日報標題不誤認成星期，與計算不符的完成率保留原文字', () => {
  const base = createSimpleTemplate();
  const source = '115/12/06 日報\n\n已完成工作：\n1.  留設護欄135/144（95%）';
  const review = reviewSimpleImport(source, base.output);
  assert.equal(review.some(item => item.kind === 'weekday'), false);
  const { template, preview } = buildSimpleImport(base, source, review, false);
  assert.equal(preview, source);
  assert.equal(template.sections[1].simpleList.pattern, '〔項次〕 〔施作工項〕');
});

test('簡易模板只儲存使用中的欄位，已存日報保留自己的格式', async () => {
  const disk = localStorage();
  const store = createDailyReportStorage(disk);
  const form = createSimpleTemplate();
  const number = { ...createSimpleField('people'), defaultValue: '2' };
  form.simple.text = '出工：〔人數〕';
  form.sections[0].fields = [number, createSimpleField('text')];
  const saved = await store.saveTemplate(form);
  assert.equal(saved.sections[0].fields.length, 1);
  const reopened = (await createDailyReportStorage(disk).loadTemplates()).find(template => template.id === saved.id);
  const report = createReport(reopened, DATE);
  assert.equal(render(report), '出工：2人');
  await store.saveDraft(report, 0);
  const [draft] = await store.loadReports();
  await store.publish(draft.draft.report, 0);
  await store.saveTemplate({ ...saved, simple: { text: '今日總出工：〔人數〕' } });
  const [item] = await store.loadReports();
  assert.equal(item.snapshot.text, '出工：2人');
  await assert.rejects(store.saveTemplate({ ...saved, simple: { text: '出工：〔打錯欄位〕' } }), /找不到欄位/);
});
