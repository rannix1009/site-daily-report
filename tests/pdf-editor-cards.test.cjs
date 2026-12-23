// 自訂表單（表單範本編輯器 assets/pdf-editor）的「時間」「樓層」卡片：
// 印出的格式要和快速輸入的時間（lib/timeFormat.ts）、樓層（12F／12F~24F）相同，
// 卡片也要出現在卡片列、設定、填寫畫面和 AI 辨識裡。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const editor = read('assets/pdf-editor/editor.txt');
const page = read('assets/pdf-editor/editor.html');

function compile(relative, resolve) {
  const filename = path.join(root, relative);
  const module = new Module(filename);
  module.require = resolve;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return module.exports;
}

/** 編輯器裡 <time-floor-format> 這段是純函式，單獨拿出來跑 */
function formatBlock() {
  const start = editor.indexOf('// <time-floor-format>');
  const end = editor.indexOf('// </time-floor-format>');
  assert.ok(start > 0 && end > start, '找不到時間、樓層格式那一段');
  const names = ['timeJoins', 'timeBrackets', 'timeBracketNames', 'clockNow', 'laterClock', 'timeFormatOf', 'splitTime',
    'joinTime', 'formatTimeText', 'timeSample', 'changeTimeMode', 'floorMax', 'floorNumber', 'splitFloor', 'joinFloor',
    'formatFloorText', 'changeFloorMode'];
  return new Function(`'use strict';\n${editor.slice(start, end)}\nreturn { ${names.join(', ')} };`)();
}
const f = formatBlock();
const clock = compile('lib/timeFormat.ts', (name) => { throw new Error('unexpected import ' + name); });

test('時間卡片印出的樣子和快速輸入的時間格式完全相同', () => {
  assert.deepEqual(f.timeJoins, [...clock.TIME_JOINS]);
  assert.deepEqual(f.timeBrackets, JSON.parse(JSON.stringify(clock.TIME_BRACKETS)));
  for (const range of [false, true]) {
    for (const colon of [true, false]) {
      for (const join of clock.TIME_JOINS) {
        for (const bracket of Object.keys(clock.TIME_BRACKETS)) {
          const format = { range, colon, join, bracket };
          const value = range ? '08:05-17:30' : '08:05';
          const field = { timeRange: range || undefined, timeColon: colon ? undefined : false, timeJoin: join, timeBracket: bracket };
          assert.deepEqual(f.timeFormatOf(field), format);
          assert.equal(f.formatTimeText(value, format), clock.formatClock(value, format), JSON.stringify(format));
          assert.equal(f.timeSample(format), clock.formatSample(format));
        }
      }
    }
  }
  assert.deepEqual(f.timeFormatOf({}), clock.CLOCK_DEFAULT, '沒設定時和快速輸入的預設一樣：單獨時間、17:00、無外框');
  assert.equal(f.formatTimeText('08:00', f.timeFormatOf({ timeColon: false, timeBracket: 'box' })), '【0800】');
  assert.equal(f.formatTimeText('22:00-06:00', f.timeFormatOf({ timeRange: true, timeJoin: ' ~ ' })), '22:00 ~ 06:00', '跨夜也照樣印');
});

test('時間卡片：沒選完不印、切換單獨或區間和快速輸入一樣補 2 小時', () => {
  const range = f.timeFormatOf({ timeRange: true });
  assert.equal(f.formatTimeText('08:00-', range), '', '區間只選了開始時不印');
  assert.equal(f.formatTimeText('-17:00', range), '');
  assert.equal(f.formatTimeText('', range), '');
  assert.equal(f.formatTimeText('25:00', f.timeFormatOf({})), '', '不合理的時間不印');
  assert.equal(f.formatTimeText('08:00', range), '08:00', '值本身是單獨時間時就印單獨時間（填寫時可切換）');
  assert.equal(f.changeTimeMode('08:00', true), '08:00-10:00');
  assert.equal(f.changeTimeMode('23:30', true), '23:30-01:30');
  assert.equal(f.changeTimeMode('08:00-17:00', true), '08:00-17:00');
  assert.equal(f.changeTimeMode('08:00-17:00', false), '08:00');
  assert.equal(f.changeTimeMode('', true), '');
  assert.equal(f.changeTimeMode('', false), '');
  assert.equal(f.joinTime(true, '', ''), '', '兩格都清空時是空值，不是「-」');
  assert.equal(f.joinTime(true, '08:00', ''), '08:00-');
  assert.equal(f.laterClock('08:15'), clock.laterTime('08:15'));
  assert.equal(f.clockNow(new Date(2026, 11, 22, 7, 5)), clock.clockNow(new Date(2026, 11, 22, 7, 5)));
});

test('樓層卡片和快速輸入一樣：單號 12F、區間 12F~24F、1F～50F', () => {
  assert.equal(f.formatFloorText('12'), '12F');
  assert.equal(f.formatFloorText('12-24'), '12F~24F');
  assert.equal(f.formatFloorText('24-12'), '12F~24F', '起迄反過來也由小排到大');
  assert.equal(f.formatFloorText('12-12'), '12F', '起迄相同只印一層');
  assert.equal(f.formatFloorText('12-'), '12F');
  assert.equal(f.formatFloorText('80'), '50F', '最高 50F');
  assert.equal(f.formatFloorText('0'), '');
  assert.equal(f.formatFloorText(''), '');
  assert.equal(f.formatFloorText('abc'), '');
  assert.equal(f.changeFloorMode('12', true), '12-12', '切到區間時，迄號先跟起號一樣');
  assert.equal(f.changeFloorMode('12-24', false), '12');
  assert.equal(f.changeFloorMode('', true), '');
  assert.equal(f.joinFloor(false, 7, 9), '7');
  assert.equal(f.floorMax, 50);
  const fast = read('components/FastInputPanel.tsx');
  assert.match(fast, /const FLOOR_MAX = 50;/, '快速輸入的樓層也是 1F～50F');
  assert.match(fast, /return `\$\{a\}F~\$\{b\}F`;/, '快速輸入的樓層區間也是 12F~24F');
});

test('時間、樓層卡片出現在卡片列、設定、填寫畫面、預覽和 PDF', () => {
  assert.match(editor, /const labels = \{ text: '文字', number: '數字', percent: '百分比', date: '日期', time: '時間', floor: '樓層', items: '工項',\s*check: '勾選', signature: '簽名', image: '圖片' \};/);
  assert.match(editor, /time: '', floor: '', items: '', check: false/);
  assert.match(editor, /const textTypes = \['text', 'number', 'percent', 'date', 'time', 'floor'\];/, '值會像文字一樣印在框的正中間');
  assert.match(editor, /if \(field\.type === 'time'\) return formatTimeText\(value, timeFormatOf\(field\)\);/);
  assert.match(editor, /if \(field\.type === 'floor'\) return formatFloorText\(value\);/);
  // 設定：和快速輸入的時間設定一樣的四項
  for (const title of ['時間方式', '時間寫法', '區間連接符號', '外框', '樓層方式']) assert.ok(editor.includes(`meta('${title}'`), title);
  assert.match(editor, /choiceRow\(\[\['single', '單獨時間'\], \['range', '時間區間'\]\]/);
  assert.match(editor, /choiceRow\(\[\['single', '單號'\], \['range', '區間'\]\]/);
  assert.match(editor, /\[-10, -1, 1, 10\]/, '樓層有 −10 −1 +1 +10，和快速輸入一樣');
  assert.match(editor, /type: 'range', min: '1', max: String\(floorMax\)/, '樓層有滑桿');
  // 填寫畫面
  assert.match(editor, /field\.type === 'time'\) \{\n\s+input = timeInput\(field, values\[field\.key\]/);
  assert.match(editor, /field\.type === 'floor'\) \{\n\s+input = floorInput\(field, values\[field\.key\]/);
  assert.match(editor, /range \? '現在開始' : '現在'/);
  assert.match(editor, /結束時間在隔天/);
  // 換卡片類型時清掉舊的時間、樓層設定；改成同步填寫時跟著對方的方式
  assert.match(editor, /timeRange: undefined, timeColon: undefined,\s*timeJoin: undefined, timeBracket: undefined, floorRange: undefined/);
  assert.match(editor, /timeRange: target\.timeRange, floorRange: target\.floorRange/);
  // 卡片列排成兩行（5 + 5），每種卡片有自己的顏色
  assert.match(page, /\.tools\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/);
  assert.match(page, /\[data-field-type=time\]\{--field-color:#/);
  assert.match(page, /\[data-field-type=floor\]\{--field-color:#/);
  assert.match(page, /\.segmented\[data-count="2"\]/);
  assert.match(page, /\.segmented\[data-count="4"\]/);
});

test('AI 辨識表單也會建議時間、樓層卡片', () => {
  const recognition = compile('lib/pdfFieldRecognition.ts', (name) => {
    if (name === './aiProxy') return { ensureAiConfigured() {}, fetchAiChat() { throw new Error('not used'); } };
    if (name === '@/constants/ai-model') return { AI_CHAT_MODEL: 'gpt-6-luna' };
    throw new Error('unexpected import ' + name);
  });
  const fields = recognition.parsePdfFieldSuggestions(JSON.stringify({ fields: [
    { label: '作業時間', type: 'time', boxId: 'B01' },
    { label: '施工樓層', type: 'floor', boxId: 'B02' },
    { label: '亂填', type: 'clock', boxId: 'B03' },
  ] }));
  assert.deepEqual(fields.map((field) => [field.label, field.type]), [['作業時間', 'time'], ['施工樓層', 'floor']]);
  const source = read('lib/pdfFieldRecognition.ts');
  assert.match(source, /time 只填時間的空格/);
  assert.match(source, /floor 樓層/);
});
