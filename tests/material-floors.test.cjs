const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/materialFloors.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const floors = {};
runInNewContext(outputText, { exports: floors });

test('樓層由高到低按數字排列，地下層順序正確，特殊樓層保留手動相對順序', () => {
  const order = ['B2F', '屋突層', '5F', '10F', 'B1F', '全形１７Ｆ', '6F'];
  assert.equal(floors.materialFloorNumber('Ｂ２Ｆ'), -2);
  assert.equal(floors.materialFloorNumber('12樓'), 12);
  const info = { '6F': { addedAt: 10, special: true } };
  const result = floors.projectMaterialFloors(order, info, new Map(), 'all', 'descending');
  assert.deepEqual([...result], ['10F', '5F', 'B1F', 'B2F', '屋突層', '全形１７Ｆ', '6F']);
  assert.equal(order[0], 'B2F');
});

test('缺失與特殊樓層可篩選，新增時間排序會將沒有時間的舊樓層排在後面', () => {
  const order = ['3F', '機房層', '22F', 'R1F'];
  const info = { '22F': { addedAt: 200 }, 'R1F': { addedAt: 100 } };
  const issues = new Map([['3F', 2], ['22F', 1], ['R1F', 0]]);
  const project = (filter, sort) => [...floors.projectMaterialFloors(order, info, issues, filter, sort)];
  assert.deepEqual(project('issues', 'descending'), ['22F', '3F']);
  assert.deepEqual(project('special', 'newest'), ['R1F', '機房層']);
  assert.deepEqual(project('all', 'newest'), ['22F', 'R1F', '3F', '機房層']);
  assert.deepEqual(project('all', 'specialFirst'), ['機房層', 'R1F', '3F', '22F']);
  assert.deepEqual(project('all', 'manual'), order);
});
