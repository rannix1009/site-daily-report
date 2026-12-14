/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/materialStatusOrder.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const helpers = {};
runInNewContext(outputText, { exports: helpers });
const { materialStatusRoles, preserveMaterialStatusRoles } = helpers;

test('既有材料的標籤可重新排序，儲存與重開後保留原本的預設狀態和完成統計', () => {
  const pending = { id: 'pending', color: '#434343' };
  const delivered = { id: 'delivered', color: '#449944' };
  const installed = { id: 'installed', color: '#993399' };
  const original = [pending, delivered, installed];
  const reordered = preserveMaterialStatusRoles([installed, { ...pending, color: '#67B1FF' }, delivered], original);
  const restored = JSON.parse(JSON.stringify(reordered));
  assert.deepEqual(restored.map(status => status.id), ['installed', 'pending', 'delivered']);
  assert.equal(restored[1].color, '#67B1FF');
  assert.equal(materialStatusRoles(restored).initial, 'pending');
  assert.equal(materialStatusRoles(restored).completed, 'installed');
});

test('刪除負責統計的標籤時選用最後一個有效標籤，單一標籤可兼具兩個角色', () => {
  const original = [{ id: 'installed', completed: true }, { id: 'pending', initial: true }, { id: 'checked' }];
  const remaining = preserveMaterialStatusRoles(original.slice(1), original);
  assert.equal(materialStatusRoles(remaining).initial, 'pending');
  assert.equal(materialStatusRoles(remaining).completed, 'checked');
  const only = preserveMaterialStatusRoles(remaining.slice(0, 1), remaining);
  assert.equal(materialStatusRoles(only).completed, 'pending');
});
