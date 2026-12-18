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

const code = load('materialCodeFormat');
const [embed, secondary, unit] = code.DEFAULT_CODE_MATERIALS;

test('材料編號：預設三種和舊版寫出來的一樣', () => {
  assert.equal(code.materialCodeRange(embed, 1, 1), 'M001');
  assert.equal(code.materialCodeRange(embed, 15, 10), 'M010~M015');
  assert.equal(code.materialCodeRange(secondary, 7, 7), 'L007');
  assert.equal(code.materialCodeRange(unit, 5, 5, { floor: 13, dir: 'N' }), 'TC1-N13-05');
  assert.equal(code.materialCodeRange(unit, 5, 16, { floor: 13, dir: 'E' }), 'TC1-E13-05~TC1-E13-16');
  assert.equal(code.materialCodeRange(unit, 5, 5, { floor: null }), '', '要樓層但沒選樓層');
});

test('材料編號：自訂格式、位數', () => {
  const custom = { id: 'x', name: '鋼構', format: '{樓層}F-S{編號}', digits: 4, max: 999 };
  assert.equal(code.materialCodeText(custom, 12, { floor: 3 }), '3F-S0012');
  assert.equal(code.materialCodeExamples(custom).single, '12F-S0001');
  assert.equal(code.materialCodeExamples({ ...embed, max: 1 }).range, 'M001~M002');
});

test('材料編號：格式檢查', () => {
  assert.equal(code.checkCodeFormat('M{編號}').error, undefined);
  assert.equal(code.checkCodeFormat('M｛編號｝').format, 'M{編號}', '全形大括號換成半形');
  assert.match(code.checkCodeFormat('').error, /請輸入/);
  assert.match(code.checkCodeFormat('M001').error, /一定要有/);
  assert.match(code.checkCodeFormat('M{編號}{號碼}').error, /看不懂/);
  assert.match(code.checkCodeFormat('M{編號}}').error, /成對/);
  assert.match(code.checkCodeFormat('{編號}' + 'A'.repeat(40)).error, /最多/);
});

test('材料編號：名稱檢查', () => {
  assert.equal(code.checkCodeMaterialName('  帷幕 單元 ', []).name, '帷幕 單元');
  assert.match(code.checkCodeMaterialName('', []).error, /請輸入/);
  assert.match(code.checkCodeMaterialName('預埋件', code.DEFAULT_CODE_MATERIALS).error, /已經有/);
  assert.match(code.checkCodeMaterialName('一二三四五六七八九十一二三', []).error, /最多/);
});

test('材料編號：存起來的資料壞掉時的處理', () => {
  assert.deepEqual(code.normalizeCodeMaterials(null), code.cloneDefaultCodeMaterials());
  assert.deepEqual(code.normalizeCodeMaterials([]), code.cloneDefaultCodeMaterials());
  const list = code.normalizeCodeMaterials([
    { id: 'a', name: '甲', format: 'A{編號}', digits: 9, max: 5000 },
    { id: 'a', name: '重複 id', format: 'B{編號}', digits: 2, max: 10 },
    { id: 'b', name: '甲', format: 'B{編號}', digits: 2, max: 10 },
    { id: 'c', name: '沒有編號', format: 'C', digits: 2, max: 10 },
    { id: 'd', name: '丁', format: 'D{編號}', digits: 0, max: 0 },
  ]);
  assert.deepEqual(list.map((item) => item.id), ['a', 'd']);
  assert.equal(list[0].digits, 4);
  assert.equal(list[0].max, code.CODE_MAX_LIMIT);
  assert.equal(list[1].digits, 1);
  assert.equal(list[1].max, 1);
});

test('材料編號：浮水印照格式找出編號', () => {
  const pattern = code.materialCodeStampPattern(code.DEFAULT_CODE_MATERIALS);
  const find = (text) => [...text.matchAll(new RegExp(pattern, 'g'))].map((match) => match[2]);
  assert.deepEqual(find('12F M001~M005 安裝'), ['M001~M005']);
  assert.deepEqual(find('TC1-N13-05 吊裝 L012'), ['TC1-N13-05', 'L012']);
  assert.deepEqual(find('數量 152 支'), []);
  assert.equal(code.materialCodeStampPattern([{ id: 'n', name: '純數字', format: '{編號}', digits: 3, max: 9 }]), undefined);
});
