const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

function load(name) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => { throw new Error('Unexpected dependency ' + id); };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

const pin = load('materialPinStyle');
const tags = load('materialIssueTags');
const text = load('materialIssueText');

test('點位樣式：壞資料換回預設、數值限制在範圍內', () => {
  assert.deepEqual(pin.normalizeMaterialPinStyle(null), pin.DEFAULT_MATERIAL_PIN_STYLE);
  const style = pin.normalizeMaterialPinStyle({ shape: 'star', border: 'thick', width: 9999, height: 0, fontSize: 12.6, bold: false });
  assert.equal(style.shape, 'rounded');
  assert.equal(style.border, 'thick');
  assert.equal(style.width, pin.MATERIAL_PIN_LIMITS.width.max);
  assert.equal(style.height, pin.MATERIAL_PIN_LIMITS.height.min);
  assert.equal(style.fontSize, 13);
  assert.equal(style.bold, false);
  assert.deepEqual(pin.readMaterialPinStyles([1, 2]), {});
  assert.equal(pin.readMaterialPinStyles({ embed: { width: 80 } }).embed.width, 80);
});

test('點位樣式：外框形狀、外框線、字體換算', () => {
  const base = pin.DEFAULT_MATERIAL_PIN_STYLE;
  // 預設和原本「點位大小 12」一樣：長 62、高 12、字 9、圓角 4、細框 1
  const box = pin.materialPinBox(base);
  assert.deepEqual([box.long, box.thickness, box.font, box.radius, box.border, box.fontWeight], [62, 12, 9, 4, 1, '700']);
  assert.equal(pin.materialPinBox({ ...base, shape: 'square' }).radius, 0);
  assert.equal(pin.materialPinBox({ ...base, shape: 'capsule', height: 20 }).radius, 10);
  assert.equal(pin.materialPinBox({ ...base, border: 'none' }).border, 0);
  assert.equal(pin.materialPinBox({ ...base, borderColor: 'black' }).borderColor, '#000000');
  assert.equal(pin.materialPinBox({ ...base, bold: false }).fontWeight, '400');
  // 寬度比高度小時，長邊至少等於高度（不會變成直立的細條）
  assert.equal(pin.materialPinBox({ ...base, width: 12, height: 30 }).long, 30);
  // 字比點位內部高：自動縮到放得下（高 22、粗框 3 → 內部 16 → 字最大 14）
  assert.equal(pin.materialPinBox({ ...base, height: 22, border: 'thick', fontSize: 40 }).font, 14);
  assert.equal(pin.materialPinBox({ ...base, height: 40, fontSize: 12 }).font, 12);
});

test('有缺失的點位一律紅底白字；字色自動跟著進度標籤', () => {
  const base = pin.DEFAULT_MATERIAL_PIN_STYLE;
  assert.equal(pin.materialPinTextColor(base, '#123456', true), pin.MATERIAL_ISSUE_PIN_TEXT);
  assert.equal(pin.materialPinTextColor(base, '#123456', false), '#123456');
  assert.equal(pin.materialPinTextColor({ ...base, textColor: 'black' }, '#FFFFFF', false), '#000000');
  assert.match(pin.MATERIAL_ISSUE_PIN_COLOR, /^#[0-9A-F]{6}$/i);
});

test('問題類型：新增、改名、刪除，不可重複或空白', () => {
  const list = tags.DEFAULT_MATERIAL_ISSUE_TAGS;
  assert.deepEqual(tags.addIssueTag(list, '  位置偏移 ').list.slice(-1), ['位置偏移']);
  assert.ok(tags.addIssueTag(list, '漏水').error);
  assert.ok(tags.addIssueTag(list, '   ').error);
  const renamed = tags.renameIssueTag(list, '漏水', '滲水');
  assert.equal(renamed.list[list.indexOf('漏水')], '滲水');
  assert.ok(tags.renameIssueTag(list, '漏水', '其他').error);
  assert.deepEqual(tags.renameIssueTag(list, '漏水', '漏水').list, list);
  assert.ok(!tags.removeIssueTag(list, '其他').includes('其他'));
  assert.equal(tags.cleanIssueTagName('一'.repeat(40)).length, tags.MATERIAL_ISSUE_TAG_MAX_LENGTH);
});

test('問題類型：每個材料各自一份、改名同步已選類型、刪掉的舊類型仍可取消', () => {
  const options = tags.readIssueTagOptions({ embed: ['位置偏移', '位置偏移', 3, ''], bad: 'x' });
  assert.deepEqual(options, { embed: ['位置偏移'] });
  assert.deepEqual(tags.issueTagsFor(options, 'custom-1'), tags.DEFAULT_MATERIAL_ISSUE_TAGS);
  assert.deepEqual(tags.renameTagInSelection(['漏水', '滲水'], '漏水', '滲水'), ['滲水']);
  assert.deepEqual(tags.renameTagInSelection(['其他'], '漏水', '滲水'), ['其他']);
  assert.deepEqual(tags.issueTagChoices(['漏水'], ['漏水', '舊類型']), ['漏水', '舊類型']);
});

test('複製文字：第一行「樓層 材料名稱 編號」用空格隔開，空的欄位不出現', () => {
  assert.equal(
    text.materialIssueCopyText({ floor: '15F', material: '預埋件', code: 'M-001', tags: ['漏水', '其他'], note: ' 南側 ', photoDescriptions: ['', '裂縫'] }),
    '15F 預埋件 M-001\n問題類型：漏水、其他\n備註說明：南側\n照片2說明：裂縫'
  );
  assert.equal(text.materialIssueCopyText({ floor: '5F起底單元', material: '帷幕單元', code: 'TC1-S5-08U', tags: [], note: '', photoDescriptions: [] }),
    '5F起底單元 帷幕單元 TC1-S5-08U');
});

test('材料名稱：不可空白、不可和其他材料同名', () => {
  assert.equal(text.checkMaterialName('  玻璃  ', ['預埋件']).label, '玻璃');
  assert.ok(text.checkMaterialName('', ['預埋件']).error);
  assert.ok(text.checkMaterialName('預埋件', ['預埋件']).error);
  assert.ok(!text.checkMaterialName('玻璃', []).error);
});
