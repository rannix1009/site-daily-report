/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function load(name, imports = {}) {
  const code = readFileSync(join(__dirname, '../lib', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(code, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: path => imports[path] }, { filename: name + '.ts' });
  return exports;
}

const { buildHomeSchedule, parseScheduleRows } = load('homeSchedule', { './dateUtils': load('dateUtils') });
const stamp = (day) => new Date(day + 'T12:00:00').getTime();
const plain = (value) => JSON.parse(JSON.stringify(value));
const today = '2026-12-13';

test('首頁日曆依本機日期整理待辦與備忘錄，同日的日期及期限合為一筆', () => {
  const { byDate } = buildHomeSchedule(
    [{ id: 'todo', text: '工區查驗', createdAt: stamp(today), dueDate: today }],
    [{ id: 'memo', summaryText: '現場交代', timestamp: stamp(today) }],
    today,
  );
  assert.deepEqual(plain(byDate.get(today)).map(item => [item.kind, item.title, item.deadline]), [
    ['todo', '工區查驗', true], ['memo', '現場交代', false],
  ]);
});

test('備忘錄只顯示在事件日期，舊資料留下的期限與優先度不再使用', () => {
  const { byDate } = buildHomeSchedule([], [
    { id: 'old', summaryText: '舊的備忘', timestamp: stamp(today), dueDate: stamp('2026-12-15'), priority: '低' },
    { id: 'new', summaryText: '新的備忘', timestamp: stamp(today) },
    { id: 'urgent', summaryText: '舊的高優先', timestamp: stamp(today), priority: '高' },
  ], today);
  assert.equal(byDate.get('2026-12-15'), undefined);
  assert.deepEqual(plain(byDate.get(today)).map(item => [item.id, item.deadline]),
    [['old', false], ['new', false], ['urgent', false]]);
});

test('下一筆取今天起最早期限的未完成待辦，同日優先比較優先度', () => {
  const { upcoming } = buildHomeSchedule([
    { id: 'past', text: '逾期', dueDate: '2026-12-12' },
    { id: 'done', text: '已完成', dueDate: today, completed: true },
    { id: 'no-deadline', text: '無期限', createdAt: stamp(today) },
    { id: 'later', text: '明年再查', dueDate: '2027-01-08' },
    { id: 'lower', text: '較低優先', dueDate: '2026-12-29', priority: 'low' },
    { id: 'higher', text: '先做', dueDate: '2026-12-29', priority: 'high' },
  ], [{ id: 'memo', originalText: '備忘期限', dueDate: stamp(today) }], today);
  assert.equal(upcoming.id, 'higher');
  assert.equal(upcoming.date, '2026-12-29');
});

test('舊紀錄缺少日期或含不合法日期時仍可顯示其他有效事項', () => {
  const { byDate, upcoming } = buildHomeSchedule([
    null, { id: 'invalid', text: '日期不正確', dueDate: '2026-02-30' },
    { id: 'missing', text: '缺少日期', dueDate: null },
  ], [{ id: 'real', polishedText: ' 備忘錄\n內容 ', timestamp: stamp(today) }], today);
  assert.equal(byDate.size, 1);
  assert.equal(byDate.get(today)[0].title, '備忘錄 內容');
  assert.equal(upcoming, undefined);
  assert.throws(() => parseScheduleRows('{}'), /無法讀取/);
});
