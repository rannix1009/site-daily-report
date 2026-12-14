const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const filename = path.resolve(__dirname, '../lib/progressGuide.ts');
const loaded = new Module(filename, module);
loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { starter, formatGuide, editItemField, itemValue } = loaded.exports;
const common = { reportTitle: '台北雙星', date: '2026-11-27', weather: '陰', managerCount: '2', managerNames: '玄修/靜傑',
  actualWorkerCount: '12', notes: 'C棟NCR皆已回覆完成', todoItems: '1. C1-40F、41F預埋件安裝一級查驗\n2. C1-28F單元吊裝一級查驗' };
function item(name, data) {
  return Object.entries(data).reduce((i, [k, v]) => editItemField(i, k, v), { id: name, name, fields: [] });
}
const completed = [item('C1-28F單元吊裝', { quantity: '144/144' })];
test('每日回報：民國日期、人數、每項完成率及跨月日期、已完成數量、備註與待辦', () => {
  const { guide } = starter('daily');
  guide.managerLabel = 'C棟管理人員';
  guide.workerLabel = 'CW總出工數';
  guide.sections.find(s => s.kind === 'todo').title = 'C棟待辦事項';
  const items = [item('C1-24F~28F防側移角鋁安裝', { percent: '25', due: '11/27' }),
    item('C1-28F單元打膠', { percent: '85', due: '11/27' }), item('C1-22F樑下件安裝', { percent: '65', due: '2026-12-01' })];
  assert.equal(formatGuide(guide, common, items, completed, {}), [
    '115/11/27（五） 陰 台北雙星',
    '（一）人數統計：\nC棟管理人員：2人（玄修/靜傑）\nCW總出工數：12人',
    '（二）今日工作分配：\n1. C1-24F~28F防側移角鋁安裝\n目前完成：25%\n預計完成日期：11/27\n2. C1-28F單元打膠\n目前完成：85%\n預計完成日期：11/27\n3. C1-22F樑下件安裝\n目前完成：65%\n預計完成日期：12/1',
    '（三）前日已完成工作：\n1. C1-28F單元吊裝 144/144（100%）',
    '備註：\n1. C棟NCR皆已回覆完成', 'C棟待辦事項：\n' + common.todoItems,
  ].join('\n\n'));
});
test('工具箱會議：五項配工合計 17 人，手填總數優先，也保留明確的 0', () => {
  const { guide } = starter('toolbox');
  const v = { ...common, reportTitle: 'C1 棟帷幕工程', actualWorkerCount: '' };
  guide.managerLabel = 'C棟管理人員';
  guide.workerLabel = 'C1 棟帷幕實際出工數';
  const names = ['C1-24~27F防側移角鋁', 'C1-28F單元打膠', 'C1-22F樑下件', 'C1-14F層間塞', 'C1-30F單元垂直運輸（晚上出工）'];
  const nums = [6,1,2,2,6];
  const items = names.map((s,i) => item(s, { workers: String(nums[i]), percent: '25' }));
  const report = formatGuide(guide, v, items, completed, {});
  assert.equal(report, [
    'C1 棟帷幕工程_工具箱會議　日期：115/11/27（五）　天氣：陰',
    '（一）出工人數：\nC棟管理人員：2人\nC1 棟帷幕實際出工數：17人',
    '（二）工項：\n' + names.map((n,i) => (i + 1) + '. ' + n + '\n施工人員：' + nums[i] + '人').join('\n'),
    '（三）目前已完成工作：\n1. C1-28F單元吊裝 144/144（100%）', '（四）待辦事項：\n' + common.todoItems,
  ].join('\n\n'));
  assert.match(formatGuide(guide, { ...v, actualWorkerCount: '0' }, items, [], {}), /實際出工數：0人/);
});
test('個人段落、順序和顯示開關在 JSON 讀回後仍生效', () => {
  const { guide } = starter('daily');
  guide.sections = [{ id: 'inspect', kind: 'custom', title: '查驗', enabled: true }, ...guide.sections.filter(s => s.kind !== 'notes')];
  guide.columns = ['due'];
  const report = formatGuide(JSON.parse(JSON.stringify(guide)), common, [item('安裝', { due: '12/1', percent: '90' })], [], { inspect: '查驗鋁板' });
  assert.ok(report.indexOf('查驗：') < report.indexOf('人數統計：'));
  assert.match(report, /查驗：\n1\. 查驗鋁板/);
  assert.doesNotMatch(report, /90%|備註|前日已完成工作/);
  assert.equal(starter('daily').guide.sections[0].kind, 'crew');
});
test('修改舊工項沿用既有欄位，保留其他自訂欄位', () => {
  const old = { id: '42', name: '安裝', fields: [{ id: 'a', type: 'date', label: '預定進度', value: '2026-11-27' }, { id: 'b', type: 'text', label: '廠商', value: '甲' }] };
  const changed = editItemField(old, 'due', '12/1');
  assert.equal(changed.fields.length, 2);
  assert.equal(changed.fields[0].id, 'a');
  assert.equal(itemValue(changed, 'due'), '12/1');
  assert.deepEqual(changed.fields[1], old.fields[1]);
  assert.equal(itemValue(old, 'due'), '2026-11-27');
});

test('AI 範本保留段落順序與原文欄名，重複和自訂段落各自有獨立資料鍵', () => {
  const { guideFromAi } = loaded.exports;
  const input = { name: '晚班查驗', kind: 'toolbox', meetingTitle: '晚班會議', columns: ['workers', 'due', 'workers'],
    columnLabels: { workers: '配置人力' }, sections: [{ kind: 'custom', title: '交接' }, { kind: 'work', title: '施工作業' },
      { kind: 'work', title: '明日工作' }, { kind: 'inspection', title: '查驗結果' }] };
  const { guide } = guideFromAi(input, 'personal_one');
  assert.deepEqual(guide.sections.filter(s => s.enabled).map(s => s.title), ['交接','施工作業','明日工作','查驗結果']);
  assert.deepEqual(guide.columns, ['workers','due']);
  const custom = guide.sections.filter(s => s.kind === 'custom');
  assert.equal(new Set(custom.map(s => s.id)).size, 3);
  assert.notEqual(guideFromAi(input, 'personal_two').guide.sections[0].id, custom[0].id);
  assert.match(formatGuide(guide, common, [item('吊裝', { workers: '8' })], [], {}), /配置人力：8人/);
  assert.throws(() => guideFromAi({ sections: [] }, 'a'));
  assert.throws(() => guideFromAi({ sections: [null] }, 'a'));
});

test('進度預覽為空白期限使用當天，並保留之前選定的日期', () => {
  const { guide } = starter('daily');
  const report = formatGuide(guide, { ...common, date: '2026-11-21' }, [
    item('進場', {}), item('查驗', { due: '2026-12-01' }),
  ], [], {}, '2026-11-28');
  assert.match(report, /^115\/11\/21/);
  assert.match(report, /進場\n預計完成日期：11\/28/);
  assert.match(report, /查驗\n預計完成日期：12\/1/);
});
