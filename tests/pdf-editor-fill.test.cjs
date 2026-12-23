// 自訂表單（表單範本編輯器 assets/pdf-editor）填寫畫面：
// ⚡ 快速輸入、日期「填入目前時間」、橫向手寫簽名板、拿掉「完成此欄」、每格用卡片顏色的外框。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');
const editor = read('assets/pdf-editor/editor.txt');
const page = read('assets/pdf-editor/editor.html');
const workspace = read('components/PdfTemplateWorkspace.tsx');
const quickFill = read('components/daily-report/quick-fill.tsx');

function between(startMark, endMark) {
  const start = editor.indexOf(startMark);
  const end = editor.indexOf(endMark, start);
  assert.ok(start > 0 && end > start, '找不到 ' + startMark);
  return editor.slice(start, end);
}

/** 簽名板的座標換算、裁切範圍：<signature-geometry> 這段是純函式 */
const geometry = new Function(`'use strict';\n${between('// <signature-geometry>', '// </signature-geometry>')}\nreturn { padPoint, inkBox };`)();

/** 日期「填入目前時間」：todayDate、todayValue、startValue，加上它們用到的 pad2、clockNow、joinDate */
const dates = new Function(`'use strict';
  ${between('// <time-floor-format>', '// </time-floor-format>')}
  ${between('  const joinDate = ', '\n')}
  ${between('  function todayDate(', '  function supportsDefault(')}
  return { todayDate, todayValue, startValue, clockNow };`)();

test('簽名板轉 90 度（手機直拿）時，手指的位置換成橫向簽名板上的位置', () => {
  // 簽名板本身 600×300（橫向），轉 90 度後在螢幕上佔 300 寬、600 高，左上角在 (20, 40)
  const rect = { left: 20, top: 40, right: 320, bottom: 640 };
  const W = 600, H = 300;
  for (const [x, y] of [[0, 0], [W, 0], [0, H], [W, H], [123, 45], [480, 210]]) {
    // 順時針轉 90 度：簽名板的 x 往螢幕下方、y 往螢幕左方，左上角在螢幕的右上
    assert.deepEqual(geometry.padPoint(rect, rect.right - y, rect.top + x, true, false), [x, y]);
    // 按「轉向」逆時針轉 90 度：x 往螢幕上方、y 往螢幕右方，左上角在螢幕的左下
    assert.deepEqual(geometry.padPoint(rect, rect.left + y, rect.bottom - x, true, true), [x, y]);
  }
  // 橫向的螢幕（平板、電腦）不用轉
  assert.deepEqual(geometry.padPoint({ left: 10, top: 5, right: 610, bottom: 305 }, 110, 55, false, false), [100, 50]);
});

test('確定簽名時只留下有筆跡的部分，小小一筆也不會被放到很大', () => {
  assert.equal(geometry.inkBox([], 10, 100, 50), null);
  const box = geometry.inkBox([[[100, 100], [300, 140]], [[200, 180]]], 10, 100, 50);
  assert.deepEqual(box, { left: 90, top: 90, width: 220, height: 100 });
  const dot = geometry.inkBox([[[200, 150]]], 10, 200, 100);
  assert.deepEqual(dot, { left: 100, top: 100, width: 200, height: 100 }, '一個點：至少留下簽名板三分之一大小，點在正中間');
});

test('日期卡片「填入目前時間」：開啟表單時填入當天（含時間的卡片加上現在的時間）', () => {
  assert.equal(dates.todayDate(new Date(2026, 0, 5, 9, 7)), '2026-01-05');
  assert.equal(dates.todayDate(new Date(2026, 11, 22)), '2026-12-22');
  const today = dates.todayDate();
  assert.equal(dates.startValue({ type: 'date', dateToday: true, default: '2020-01-01' }), today);
  assert.match(dates.startValue({ type: 'date', dateToday: true, dateTime: true, default: '' }), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
  assert.ok(dates.startValue({ type: 'date', dateToday: true, dateTime: true }).startsWith(today + 'T'));
  assert.equal(dates.startValue({ type: 'date', default: '2020-01-01' }), '2020-01-01', '沒勾就用原本的預設日期');
  assert.equal(dates.startValue({ type: 'text', dateToday: true, default: '晴' }), '晴');
  // 開啟表單、蓋住原有內容的預覽都用這個值；同步、換類型時跟著處理
  assert.match(editor, /const today = f\.type === 'date' && f\.dateToday === true && !kept;\s*values\[f\.key\] \?\?= today \? startValue\(f\) : kept \?\? startValue\(f\);/);
  assert.match(editor, /shownDefault = field\.coverOriginal && textTypes\.includes\(field\.type\) \? startValue\(field\)/);
  assert.match(editor, /dateToday: target\.dateToday/);
  assert.match(editor, /dateTime: undefined, dateToday: undefined/);
  assert.match(editor, /填入目前時間（開啟表單時自動填入當天的/);
  // 填寫時日期旁有「今天」（含時間是「現在」），西元／民國在同一列
  assert.match(editor, /button\(withTime \? '現在' : '今天'/);
  assert.match(editor, /\{ extra: picker, today: true \}/);
});

test('預設日期的格子不會超出外框（iPhone 日期格子自帶最小寬度）', () => {
  assert.match(page, /input\[type=date\],input\[type=time\]\{-webkit-appearance:none;appearance:none;min-width:0;max-width:100%/);
  assert.match(page, /\.meta,\.stack>\*\{min-width:0\}/);
  assert.match(page, /\.date-row>input\{flex:1 1 0;min-width:0\}/);
});

test('文字、數字、百分比欄位有閃電（快速輸入），打開 App 的快速輸入，按「填入」放回這一格', () => {
  assert.match(editor, /function quickFillButton\(field, input, row\)/);
  assert.match(editor, /ask\('quickFill', \{ label: name\(\), type: number \? field\.type : 'text'/);
  assert.match(editor, /control\.append\(flashIcon\(\)\);/, '按鈕上是首頁快速輸入的閃電圖示，不是 ⚡ 表情符號');
  assert.match(editor, /action === 'confirmDiscard' \|\| action === 'quickFill' \? 900000/, '等使用者選的時間要夠長');
  assert.match(editor, /if \(field\.fixed\) item\.append\(control\);\s*else item\.append\(element\('div', \{ class: 'quick-row' \}, \[control, quickFillButton\(field, input\)\]\)/);
  assert.match(workspace, /if \(action === 'quickFill'\) return askQuickFill\(data\);/);
  assert.match(workspace, /\{quickFillSheet\}/);
  assert.match(workspace, /closed: \(\) => answer\(null\)/, '關掉視窗要回覆，表單才不會一直等');
  assert.match(quickFill, /close=\{\(\) => \{ request\.closed\?\.\(\); open\(null\); \}\}/);
});

test('簽名：按「手寫簽名」跳出整個畫面的橫向簽名板，點兩下、長按不會跳出 iPhone 選單', () => {
  const signature = between('  function openSignature(field, refresh) {', '  function linesFor(');
  assert.match(signature, /rotated = height > width;/);
  assert.match(signature, /rotate\(' \+ \(flipped \? -90 : 90\) \+ 'deg\)/);
  for (const action of ['contextmenu', 'selectstart', 'dblclick']) assert.ok(signature.includes(`'${action}'`), action);
  assert.match(signature, /\['touchstart', 'touchend'\]/);
  assert.match(signature, /document\.activeElement\?\.blur\?\.\(\)/, '先收起鍵盤，點兩下才不會跳出貼上選單');
  assert.match(page, /\.signature-overlay\{position:fixed;inset:0;z-index:50;[^}]*-webkit-touch-callout:none/);
  assert.match(page, /html\.signing,html\.signing body\{overflow:hidden;-webkit-user-select:none/);
  assert.match(editor, /openSignature\(field, refresh\)/);
});

test('拿掉「完成此欄」，每一格用卡片顏色的外框、間距變小，填好會打勾', () => {
  for (const removed of ['完成此欄', 'completed', 'completions', 'fill-meta', 'field-done']) {
    assert.ok(!editor.includes(removed), '編輯器還有 ' + removed);
    assert.ok(!page.includes(removed), '畫面還有 ' + removed);
  }
  assert.match(page, /\.field-item\{display:grid;gap:6px;[^}]*border:1\.5px solid var\(--field-color\)/);
  assert.match(page, /\.field-item\[data-filled=true\] \.item-title::after\{content:"✓"/);
  assert.match(editor, /'data-field-type': field\.type \}, \[head\]\)/);
  assert.match(editor, /'已填 ' \+ filled \+ ' \/ ' \+ total \+ ' 個欄位'/);
});
