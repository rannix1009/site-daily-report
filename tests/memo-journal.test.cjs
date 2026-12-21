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

const text = load('memoJournalText');
const journal = (id, date, extra = {}) => ({ id, title: '', date, body: '', createdAt: 1, updatedAt: 1, ...extra });

test('整篇備忘錄：預設名稱、日期顯示、字數、預覽', () => {
  assert.equal(text.defaultJournalTitle('2026-12-17'), '12月17日 備忘錄');
  assert.equal(text.journalTitle({ title: '  ', date: '2026-12-17' }), '12月17日 備忘錄');
  assert.equal(text.journalTitle({ title: '吊裝', date: '2026-12-17' }), '吊裝');
  assert.equal(text.formatJournalDate('2026-12-17'), '2026/12/17（四）');
  assert.equal(text.countJournalChars('上午 吊裝\n下午 查驗'), 8);
  assert.equal(text.journalPreview('第一行\n\n第二行'), '第一行 第二行');
  assert.equal(text.journalPreview('一二三四五', 3), '一二三…');
});

test('整篇備忘錄：新的在前面，搜尋名稱、內容、日期', () => {
  const list = [
    journal('a', '2026-12-15', { body: 'C1 15F 吊裝', updatedAt: 5 }),
    journal('b', '2026-12-17', { title: '查驗', updatedAt: 2 }),
    journal('c', '2026-12-17', { body: '材料進場', updatedAt: 9 }),
  ];
  assert.deepEqual(text.sortJournals(list).map(item => item.id), ['c', 'b', 'a']);
  assert.deepEqual(text.searchJournals(list, '吊裝').map(item => item.id), ['a']);
  assert.deepEqual(text.searchJournals(list, '查驗').map(item => item.id), ['b']);
  assert.deepEqual(text.searchJournals(list, '12/17 材料').map(item => item.id), ['c']);
  assert.equal(text.searchJournals(list, '  ').length, 3);
});

test('整篇備忘錄：語音文字放在游標位置，前後自動換行', () => {
  assert.deepEqual(text.insertJournalText('', '你好'), { body: '你好', cursor: 2 });
  assert.deepEqual(text.insertJournalText('第一段', '第二段'), { body: '第一段\n第二段', cursor: 7 });
  assert.deepEqual(text.insertJournalText('上午\n下午', ' 中午 ', 3), { body: '上午\n中午\n下午', cursor: 5 });
  assert.deepEqual(text.insertJournalText('AB', '中', 1), { body: 'A\n中\nB', cursor: 3 });
  assert.deepEqual(text.insertJournalText('AB', '  '), { body: 'AB', cursor: 2 });
});

test('整篇備忘錄：讀懂 AI 整理的回覆', () => {
  assert.deepEqual(text.parseOrganizedJournal('{"title":"吊裝","text":"【上午】\\n・吊裝"}'), { title: '吊裝', text: '【上午】\n・吊裝' });
  const fence = '`'.repeat(3);
  assert.deepEqual(text.parseOrganizedJournal(fence + 'json\n{"title":"T","text":"內容"}\n' + fence), { title: 'T', text: '內容' });
  assert.deepEqual(text.parseOrganizedJournal('# 標題\n**重點**'), { title: '', text: '標題\n重點' });
});

test('生成施工日報：備忘錄帶著內容和日期去施工日報的 AI 填入', () => {
  const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const memo = read('app/(tabs)/voice_log.tsx');
  assert.ok(memo.includes("pathname: '/daily_report', params: { aiAutoFill: JSON.stringify({ reportText, date: journal.date }) }"));
  assert.ok(memo.includes('.slice(0, JOURNAL_REPORT_LIMIT)'));
  const report = read('app/(tabs)/daily_report.tsx');
  assert.ok(report.includes('createReport(recent, reportDate)'), '用備忘錄的日期建立日報');
  assert.ok(!fs.existsSync(path.join(__dirname, '../lib/dailyReportHandoff.ts')), '舊的「工作日誌」交接已移除');
});

test('沒網路的錄音：記號不重複、轉好放回原位、記號被刪就加在最後', () => {
  const at = new Date(2026, 11, 18, 9, 5);
  const first = text.journalRecordingMarker(at, ['早上吊裝']);
  assert.equal(first, '〔錄音 09:05 待轉文字〕');
  const second = text.journalRecordingMarker(at, ['早上吊裝\n' + first]);
  assert.equal(second, '〔錄音 09:05（2） 待轉文字〕');
  assert.equal(text.journalRecordingMarker(at, ['', first, second]), '〔錄音 09:05（3） 待轉文字〕');

  const body = 'A\n' + first + '\nB';
  assert.equal(text.fillJournalRecording(body, first, ' 15F 灌漿 '), 'A\n15F 灌漿\nB');
  assert.equal(text.fillJournalRecording('A\nB', first, '補充'), 'A\nB\n補充');
  assert.equal(text.fillJournalRecording(body, first, ''), 'A\nB');
});

test('放棄錄音：拿掉記號和它那一行', () => {
  const marker = '〔錄音 14:00 待轉文字〕';
  assert.equal(text.removeJournalMarker('A\n' + marker + '\nB', marker), 'A\nB');
  assert.equal(text.removeJournalMarker('A\n' + marker, marker), 'A');
  assert.equal(text.removeJournalMarker(marker + '\nB', marker), 'B');
  assert.equal(text.removeJournalMarker(marker, marker), '');
  assert.equal(text.removeJournalMarker('前' + marker + '後', marker), '前後');
  assert.equal(text.removeJournalMarker('沒有記號', marker), '沒有記號');
});

test('清單卡片的日期：今年不寫年份，別年加上年份', () => {
  assert.equal(text.formatJournalShortDate('2026-12-18', '2026-12-18'), '12/18（五）');
  assert.equal(text.formatJournalShortDate('2026-01-05', '2026-12-18'), '1/5（一）');
  assert.equal(text.formatJournalShortDate('2025-12-18', '2026-12-18'), '2025/12/18（四）');
  assert.equal(text.formatJournalShortDate('壞掉', '2026-12-18'), '壞掉');
});
