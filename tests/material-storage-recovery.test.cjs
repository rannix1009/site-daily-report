const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/materialStorageRecovery.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const recovery = {};
runInNewContext(outputText, { exports: recovery });

test('遺失的儲存項目可使用預設值，損壞或形狀錯誤的資料則標記為需要備份', () => {
  const { readMaterialJson, isMaterialRecord } = recovery;
  const invalid = [];
  for (const raw of [null, '{broken', 'null', '[]']) {
    assert.equal(readMaterialJson(raw, isMaterialRecord, () => invalid.push(raw)), undefined);
  }
  assert.deepEqual(invalid, ['{broken', 'null', '[]']);
  assert.equal(readMaterialJson('{"embed":[]}', isMaterialRecord, () => assert.fail()).embed.length, 0);
});

test('過濾異常及重複的材料設定，保留其他有效材料和既有識別碼', () => {
  let invalid = 0;
  const names = recovery.readCustomMaterialNames([
    null,
    { id: 'embed', label: '預埋件' },
    { id: 'custom-a1', label: ' 二次件 ' },
    { id: 'custom-a1', label: '重複' },
    { id: 'custom-b2', label: '單元' },
  ], () => invalid++);
  assert.deepEqual(JSON.parse(JSON.stringify(names)), [
    { id: 'custom-a1', label: '二次件' },
    { id: 'custom-b2', label: '單元' },
  ]);
  assert.equal(invalid, 3);
});
