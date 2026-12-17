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

const { clearButtonPlacement } = load('clearButtonPlacement');

test('單行輸入框、聊天列：叉叉放正中間', () => {
  assert.deepEqual(clearButtonPlacement({ fontSize: 16, padding: 14 }, 48, false, false, 44), { centered: true, top: 0 });
  assert.deepEqual(clearButtonPlacement({ fontSize: 16, paddingTop: 14 }, 200, true, true, 44), { centered: true, top: 0 });
});

test('現場翻譯那種只有一行字的多行輸入框：放正中間（原本會偏下）', () => {
  // paddingTop/Bottom 14、16 號字，只有一行時高度約 47
  assert.deepEqual(clearButtonPlacement({ fontSize: 16, paddingTop: 14, paddingBottom: 14 }, 47, true, false, 44), { centered: true, top: 0 });
});

test('比較高的多行輸入框：叉叉和第一行字對齊', () => {
  const placed = clearButtonPlacement({ fontSize: 16, padding: 12, minHeight: 72 }, 72, true, false, 44);
  assert.equal(placed.centered, false);
  // 叉叉的中心 = 上方留白 + 半行字高
  assert.equal(placed.top + 22, 12 + 19 / 2);
  const withLineHeight = clearButtonPlacement({ fontSize: 16, paddingVertical: 8, lineHeight: 24 }, 100, true, false, 44);
  assert.deepEqual(withLineHeight, { centered: false, top: 8 + 12 - 22 });
});

test('還沒量到高度時，先和第一行字對齊', () => {
  assert.equal(clearButtonPlacement({ fontSize: 16, padding: 10 }, 0, true, false, 44).centered, false);
});
