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

const dim = load('photoDimension');

test('尺寸數字：接受千分位與小數，拒絕非正數', () => {
  assert.equal(dim.parseDimensionValue('1,200'), 1200);
  assert.equal(dim.parseDimensionValue(' 2.5 '), 2.5);
  assert.equal(dim.parseDimensionValue('.5'), 0.5);
  assert.equal(dim.parseDimensionValue('3．2'), 3.2);
  assert.equal(dim.parseDimensionValue('0'), null);
  assert.equal(dim.parseDimensionValue('-3'), null);
  assert.equal(dim.parseDimensionValue('abc'), null);
  assert.equal(dim.parseDimensionValue(''), null);
});

test('尺寸標籤與小數位數', () => {
  assert.equal(dim.dimensionLabel('120', 'cm'), '120 cm');
  assert.equal(dim.dimensionLabel('  ', 'cm'), '');
  assert.equal(dim.formatDimensionNumber(1234.6, 'mm'), '1235');
  assert.equal(dim.formatDimensionNumber(45.25, 'cm'), '45.3');
  assert.equal(dim.formatDimensionNumber(145.25, 'cm'), '145');
  assert.equal(dim.formatDimensionNumber(1.5, 'm'), '1.5');
  assert.equal(dim.formatDimensionNumber(1.256, 'm'), '1.26');
});

test('依比例基準線估算，長寬比例不同的圖片也用實際像素算', () => {
  const pixels = dim.dimensionPixels({ x: 0, y: 0 }, { x: 0.5, y: 0 }, 2000, 1000);
  assert.equal(pixels, 1000);
  assert.equal(dim.dimensionPixels({ x: 0, y: 0 }, { x: 0, y: 1 }, 2000, 1000), 1000);
  const reference = { value: '100', unit: 'cm', pixels: 1000 };
  assert.equal(dim.estimateDimension(reference, 500, 'cm'), '50');
  assert.equal(dim.estimateDimension(reference, 1500, 'mm'), '1500');
  assert.equal(dim.estimateDimension(reference, 1500, 'm'), '1.5');
  assert.equal(dim.estimateDimension({ ...reference, value: '' }, 500, 'cm'), null);
  assert.equal(dim.estimateDimension({ ...reference, pixels: 0 }, 500, 'cm'), null);
});

test('標籤沿著線但不會倒過來', () => {
  assert.equal(dim.uprightAngle({ x: 0, y: 0 }, { x: 1, y: 0 }, 100, 100), 0);
  assert.equal(dim.uprightAngle({ x: 1, y: 0 }, { x: 0, y: 0 }, 100, 100), 0);
  assert.equal(dim.uprightAngle({ x: 0, y: 0 }, { x: 0, y: 1 }, 100, 100), 90);
  assert.equal(dim.uprightAngle({ x: 0, y: 1 }, { x: 0, y: 0 }, 100, 100), 90);
  assert.equal(Math.round(dim.uprightAngle({ x: 1, y: 1 }, { x: 0, y: 0 }, 100, 100)), 45);
  assert.equal(dim.isDimensionUnit('cm'), true);
  assert.equal(dim.isDimensionUnit('inch'), false);
});
