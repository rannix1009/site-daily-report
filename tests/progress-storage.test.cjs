const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');
const filename = path.resolve(__dirname, '../lib/progressStorage.ts');
const loaded = new Module(filename, module);
loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, filename);
const { readProgressSnapshot, PROGRESS_KEYS } = loaded.exports;
function storage(values) {
  return { getItem: async key => values[key] ?? null, setItem: () => assert.fail('Reading must never write data') };
}
test('fresh installation is distinguished from a saved empty work list', async () => {
  const empty = await readProgressSnapshot(storage({}));
  assert.deepEqual(empty, [null, null, null, null, null]);
  const saved = await readProgressSnapshot(storage({ [PROGRESS_KEYS[0]]: '[]' }));
  assert.equal(saved[0], '[]');
});
test('valid old report and custom fields are preserved byte-for-byte', async () => {
  const raw = JSON.stringify([{ id: 'old', name: '59F 安裝', fields: [{ id: 'f', label: '進度', type: 'progress', value: '8/12' }], custom: '保留' }]);
  const values = { [PROGRESS_KEYS[0]]: raw, [PROGRESS_KEYS[2]]: '[{"id":"custom","content":"{{名稱}}"}]', [PROGRESS_KEYS[4]]: '{"managerCount":"3"}' };
  const result = await readProgressSnapshot(storage(values));
  assert.equal(result[0], raw);
  assert.equal(result[2], values[PROGRESS_KEYS[2]]);
  assert.equal(result[4], values[PROGRESS_KEYS[4]]);
});
test('malformed JSON fails without replacing stored data', async () => {
  await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[0]]: '{broken' })));
});
test('invalid records and null fields fail before editing is enabled', async () => {
  for (const value of ['{}', '[null]', '[{"fields":null}]', '[{"fields":[null]}]']) {
    await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[0]]: value })));
  }
});
test('malformed templates and global report are rejected', async () => {
  await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[2]]: '[null]' })));
  await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[4]]: 'null' })));
});
test('storage read failure propagates instead of presenting an empty report', async () => {
  await assert.rejects(readProgressSnapshot({ getItem: async () => { throw new Error('disk failure'); } }), /disk failure/);
});

test('invalid guided templates and custom responses fail before editing', async () => {
  await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[2]]: '[{"id":"personal_1","guide":{"kind":"daily"}}]' })));
  await assert.rejects(readProgressSnapshot(storage({ [PROGRESS_KEYS[4]]: '{"customAnswers":{"id":42}}' })));
});
