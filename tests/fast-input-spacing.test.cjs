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

const data = new Map();
const AsyncStorage = {
  getItem: async key => (data.has(key) ? data.get(key) : null),
  setItem: async (key, value) => { data.set(key, value); },
};
const lib = load('fastInputSpacing', { '@react-native-async-storage/async-storage': { default: AsyncStorage } });

test('開啟空格：選項之間加一個空格', () => {
  assert.equal(lib.appendFastInputPiece('', 'C棟', true), 'C棟');
  assert.equal(lib.appendFastInputPiece('C棟', '3F', true), 'C棟 3F');
  assert.equal(lib.appendFastInputPiece('C棟 3F', '灌漿', true), 'C棟 3F 灌漿');
});

test('開啟空格：目前文字最後已有空格或換行，不重複加', () => {
  assert.equal(lib.appendFastInputPiece('C棟 ', '3F', true), 'C棟 3F');
  assert.equal(lib.appendFastInputPiece('C棟\n', '3F', true), 'C棟\n3F');
});

test('關閉空格：選項連在一起', () => {
  assert.equal(lib.appendFastInputPiece('', 'C棟', false), 'C棟');
  assert.equal(lib.appendFastInputPiece('C棟', '3F', false), 'C棟3F');
  assert.equal(lib.appendFastInputPiece('C棟3F', '灌漿', false), 'C棟3F灌漿');
  // 使用者自己打的空格保留
  assert.equal(lib.appendFastInputPiece('C棟 ', '3F', false), 'C棟 3F');
});

test('新的一段開頭是換行時，不另外加空格', () => {
  assert.equal(lib.appendFastInputPiece('C棟', '\n3F', true), 'C棟\n3F');
});

test('設定沒存過時預設開啟，存了會記住；三個頁面各自記住', async () => {
  data.clear();
  for (const key of [lib.TODO_FAST_INPUT_SPACE_KEY, lib.QUICK_INPUT_SPACE_KEY, lib.CAMERA_REPORT_SPACE_KEY]) {
    assert.equal(await lib.loadFastInputSpace(key), true);
  }
  await lib.saveFastInputSpace(lib.CAMERA_REPORT_SPACE_KEY, false);
  assert.equal(await lib.loadFastInputSpace(lib.CAMERA_REPORT_SPACE_KEY), false);
  assert.equal(await lib.loadFastInputSpace(lib.QUICK_INPUT_SPACE_KEY), true);
  assert.equal(await lib.loadFastInputSpace(lib.TODO_FAST_INPUT_SPACE_KEY), true);
  await lib.saveFastInputSpace(lib.CAMERA_REPORT_SPACE_KEY, true);
  assert.equal(await lib.loadFastInputSpace(lib.CAMERA_REPORT_SPACE_KEY), true);
});
