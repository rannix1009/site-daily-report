/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function load(name) {
  const code = readFileSync(join(__dirname, '../lib', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports }, { filename: name + '.ts' });
  return exports;
}

const memo = load('memoDetails');

test('從備忘錄內容找出發生時間', () => {
  const cases = [
    ['下午三點半在 12F 驗收模板', '15:30'],
    ['早上9點20分鋼筋進場', '09:20'],
    ['14:05 水電來看管線', '14:05'],
    ['14：05 全形冒號也可以', '14:05'],
    ['晚上七點澆置完成', '19:00'],
    ['中午十二點午休', '12:00'],
    ['中午1點復工', '13:00'],
    ['上午十點十五分會勘', '10:15'],
    ['三點二十分泥作收工', '15:20'],
    ['8點鷹架檢查', '08:00'],
    ['凌晨十二點灌漿結束', '00:00'],
    ['上午10點會勘，下午4點複查', '10:00'],
  ];
  for (const [text, time] of cases) assert.equal(memo.findTimeInText(text), time, text);
});

test('不像時間的「點」不會被當成發生時間', () => {
  for (const text of ['多注意一點', '差一點就漏掉', '以下3點要注意', '第2點請改善', '地點在 B1', '工期兩個小時', '重點：模板', '']) {
    assert.equal(memo.findTimeInText(text), null, text);
  }
});

test('內容有提到的廠商會被找出來，一個字的名稱不自動帶入', () => {
  assert.deepEqual([...memo.findVendorsInText('水電和鋼筋明天進場', ['鋼筋', '模板', '水電', '電'])], ['鋼筋', '水電']);
  assert.deepEqual([...memo.findVendorsInText('ABC 營造來電', ['abc 營造'])], ['abc 營造']);
  assert.deepEqual([...memo.findVendorsInText('沒有提到', ['鋼筋'])], []);
});

test('廠商清單會整理空白與重複，名稱太長或保留字不能新增', () => {
  assert.deepEqual([...memo.normalizeVendorList([' 水電 ', '水電', '', 3, '模板', 'x'.repeat(13)])], ['水電', '模板']);
  assert.deepEqual([...memo.normalizeVendorList('壞資料')], []);
  assert.equal(memo.checkVendorName('  '), '請輸入廠商名稱。');
  assert.match(memo.checkVendorName('全部'), /篩選/);
  assert.match(memo.checkVendorName('一二三四五六七八九十一二三'), /12 個字/);
  assert.equal(memo.checkVendorName('大成機電'), null);
});

test('發生時間只改時、分，日期不變', () => {
  const base = new Date(2026, 11, 14, 8, 41, 27, 300).getTime();
  const moved = new Date(memo.replaceTimestampTime(base, '15:30'));
  assert.deepEqual([moved.getFullYear(), moved.getMonth(), moved.getDate(), moved.getHours(), moved.getMinutes(), moved.getSeconds()],
    [2026, 11, 14, 15, 30, 0]);
  assert.equal(memo.replaceTimestampTime(base, '25:00'), base);
  assert.equal(memo.isMemoTime('09:05'), true);
  assert.equal(memo.isMemoTime('9:05'), false);
  assert.equal(memo.formatMemoTime(new Date(2026, 0, 1, 7, 3)), '07:03');
});
