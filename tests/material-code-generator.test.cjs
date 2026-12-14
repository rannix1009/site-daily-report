/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/materialCodeGenerator.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const generator = {};
runInNewContext(outputText, { exports: generator });
const { buildMaterialCodes, parseMaterialCodeExamples, readPastedMaterialCodes, partitionMaterialCodes } = generator;

const context = { floor: '屋突層', building: 'C1', material: '預埋件' };
const sequence = (first, last, overrides = {}) => ({ kind: 'sequence', first, last, digits: '', step: '1', exclude: '', ...overrides });
const text = value => ({ kind: 'text', value });

test('首尾範例保留固定前後綴和前導零，拒絕推測多段變化', () => {
  const parsed = parseMaterialCodeExamples('TC1-E23-01-A', 'TC1-E23-03-A');
  assert.equal(parsed.error, '');
  assert.deepEqual([...buildMaterialCodes(parsed.segments, context).codes], ['TC1-E23-01-A', 'TC1-E23-02-A', 'TC1-E23-03-A']);
  assert.match(parseMaterialCodeExamples('C1-A01-01', 'C1-A02-05').error, /自訂組合/);
});

test('流水編號支援指定間隔、前導零、排除區間、倒序和字母', () => {
  const descending = buildMaterialCodes([text('M'), sequence('9', '1', { digits: '3', step: '2', exclude: '3~5' })], context);
  assert.deepEqual([...descending.codes], ['M009', 'M007', 'M001']);
  assert.deepEqual([...buildMaterialCodes([sequence('e', 'a', { exclude: 'C' })], context).codes], ['e', 'd', 'b', 'a']);
  assert.match(buildMaterialCodes([sequence('1', '3', { exclude: '1~3' })], context).error, /排除/);
  assert.match(buildMaterialCodes([sequence('1', '3', { step: '0' })], context).error, /間隔/);
});

test('指定清單混合區間與單號，組合支援多段流水編號與工地資料', () => {
  const mixed = buildMaterialCodes([{ kind: 'list', value: '01~05、08、11~13' }], context);
  assert.deepEqual([...mixed.codes], ['01', '02', '03', '04', '05', '08', '11', '12', '13']);
  const combined = buildMaterialCodes([
    { kind: 'context', source: 'building' }, { kind: 'separator', value: '-' },
    { kind: 'options', value: 'N\nW' }, sequence('01', '02'), text('/'), sequence('1', '2'),
    { kind: 'context', source: 'floor' },
  ], context);
  assert.equal(combined.codes.length, 8);
  assert.equal(combined.codes[0], 'C1-N01/1屋突層');
  assert.equal(combined.codes.at(-1), 'C1-W02/2屋突層');
  assert.match(buildMaterialCodes([sequence('1', '100'), sequence('A', 'K')], context).error, /1,000/);
});

test('貼上清單保留編號內部空白，重複檢查涵蓋本批和既有的大小寫與全形差異', () => {
  const pasted = readPastedMaterialCodes('JTTT607  5.14\r\nTC1-E23-01\nＴＣ１-E23-01\n M-07 ');
  const work = partitionMaterialCodes(pasted.codes, ['m-07']);
  assert.deepEqual([...work.additions], ['JTTT607  5.14', 'TC1-E23-01']);
  assert.equal(work.duplicateCount, 2);
  assert.match(readPastedMaterialCodes('X'.repeat(81)).error, /80/);
});

test('編號依卡片順序拼接，只使用使用者加入的分隔符號', () => {
  const separator = { kind: 'separator', value: '-' };
  const cards = [text('TC1'), separator, { kind: 'options', value: 'E、W' }, text('23'), separator, sequence('01', '02')];
  assert.deepEqual([...buildMaterialCodes(cards, context).codes], ['TC1-E23-01', 'TC1-E23-02', 'TC1-W23-01', 'TC1-W23-02']);
  const withoutSeparators = cards.filter(card => card.kind !== 'separator');
  assert.equal(buildMaterialCodes(withoutSeparators, context).codes[0], 'TC1E2301');
});
