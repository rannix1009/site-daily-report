// 自訂表單（表單範本編輯器 assets/pdf-editor）的「工項」卡片和更明顯的「AI 辨識這一頁」：
// 工項一行一項、可往下新增、可選編號格式（1. 1 1、 (1) 一、 一 （一） ① 不編號），印出時靠左上；
// AI 辨識這一頁是整排的大按鈕，固定使用 GPT-6.1 Terra。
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

/** 編輯器裡 <item-list-format> 這段是純函式，單獨拿出來跑 */
function formatBlock() {
  const start = editor.indexOf('// <item-list-format>');
  const end = editor.indexOf('// </item-list-format>');
  assert.ok(start > 0 && end > start, '找不到工項格式那一段');
  const names = ['itemNumberStyles', 'itemMax', 'itemSamples', 'chineseNumber', 'circledNumber', 'itemStyleOf', 'itemMarker',
    'splitItems', 'itemRows', 'joinItems', 'formatItemsText'];
  return new Function(`'use strict';\n${editor.slice(start, end)}\nreturn { ${names.join(', ')} };`)();
}
const f = formatBlock();
const sample = 'C1-23F回補區預埋件安裝\nC1-6F裙樓B區二次件放樣\nC1-12F北向單元垂直運輸';

test('工項印出來一行一項，前面加上卡片選的編號格式', () => {
  assert.equal(f.formatItemsText(sample, 'dot'), '1. C1-23F回補區預埋件安裝\n2. C1-6F裙樓B區二次件放樣\n3. C1-12F北向單元垂直運輸');
  const first = style => f.formatItemsText(sample, style).split('\n')[0];
  assert.equal(first('plain'), '1 C1-23F回補區預埋件安裝');
  assert.equal(first('comma'), '1、C1-23F回補區預埋件安裝');
  assert.equal(first('paren'), '(1) C1-23F回補區預埋件安裝');
  assert.equal(first('cn-comma'), '一、C1-23F回補區預埋件安裝');
  assert.equal(first('cn'), '一 C1-23F回補區預埋件安裝');
  assert.equal(first('cn-paren'), '（一）C1-23F回補區預埋件安裝');
  assert.equal(first('circle'), '① C1-23F回補區預埋件安裝');
  assert.equal(first('none'), 'C1-23F回補區預埋件安裝');
  assert.deepEqual(Object.values(f.itemNumberStyles), ['1.', '1', '1、', '(1)', '一、', '一', '（一）', '①', '不編號']);
  // 沒設定或設定壞掉時用「1.」
  assert.equal(f.itemStyleOf({}), 'dot');
  assert.equal(f.itemStyleOf({ itemNumber: 'roman' }), 'dot');
  assert.equal(f.itemStyleOf({ itemNumber: 'cn-paren' }), 'cn-paren');
});

test('國字和圈圈數字：十、十一、二十、九十九；①～㊿，再多改成 (51)', () => {
  const cn = { 1: '一', 9: '九', 10: '十', 11: '十一', 19: '十九', 20: '二十', 21: '二十一', 35: '三十五', 50: '五十', 99: '九十九' };
  for (const [n, text] of Object.entries(cn)) assert.equal(f.chineseNumber(Number(n)), text, n);
  assert.equal(f.chineseNumber(100), '100');
  assert.equal(f.circledNumber(1), '①');
  assert.equal(f.circledNumber(20), '⑳');
  assert.equal(f.circledNumber(21), '㉑');
  assert.equal(f.circledNumber(35), '㉟');
  assert.equal(f.circledNumber(36), '㊱');
  assert.equal(f.circledNumber(50), '㊿');
  assert.equal(f.circledNumber(51), '(51)');
  assert.equal(f.itemMax, 50, '每張卡片最多 50 項，圈圈數字剛好夠用');
});

test('填寫中的空白行不印，編號照實際印出的順序；全部空白就是沒填', () => {
  assert.equal(f.formatItemsText('A\n\n  \nB\n', 'dot'), '1. A\n2. B');
  assert.deepEqual(f.splitItems(' A \n\nB'), ['A', 'B']);
  assert.deepEqual(f.itemRows(''), ['']);
  assert.deepEqual(f.itemRows('A\n'), ['A', '']);
  assert.equal(f.joinItems(['', '  ']), '', '只有空白行時當作沒填（進度、打勾都不算）');
  assert.equal(f.joinItems(['A', '']), 'A\n');
  assert.equal(f.formatItemsText('', 'dot'), '');
  assert.equal(f.splitItems(Array.from({ length: 60 }, (_, i) => 'x' + i).join('\n')).length, 50);
  assert.ok(f.itemSamples.includes('C1-23F回補區預埋件安裝'), '預覽用的範例');
});

test('工項卡片出現在卡片列、填寫畫面、設定和 PDF', () => {
  assert.match(editor, /floor: '樓層', items: '工項',/);
  assert.match(editor, /items: '', check: false/);
  assert.match(page, /\.tools\{display:grid;grid-template-columns:repeat\(5,minmax\(0,1fr\)\)/, '10 張卡片排成 5 + 5');
  assert.match(page, /\[data-field-type=items\]\{--field-color:#/);
  // 印出：工項靠左上，有自己的畫法
  assert.match(editor, /if \(field\.type === 'items'\) return formatItemsText\(value, itemStyleOf\(field\)\);/);
  assert.match(editor, /\} else if \(field\.type === 'items'\) \{\n\s+paintItems\(ctx, field, value, w, h, resolution\);/);
  assert.match(editor, /ctx\.textAlign = 'left';/);
  assert.match(editor, /rows\.push\(\{ marker: part \? '' : marker, text: line, indent \}\)/, '換行的字對齊在編號後面');
  // 填寫：一行一項、Enter 和「＋ 新增工項」往下加、× 刪除、每行都有閃電
  assert.match(editor, /function itemsInput\(field, value, onChangeItems, label, disabled = false, quick = false\)/);
  assert.match(editor, /button\('＋ 新增工項', \(\) => insert\(rows\.length, \[''\]\)/);
  assert.match(editor, /if \(event\.key === 'Enter'\) \{ event\.preventDefault\(\); insert\(index \+ 1, \[''\]\); \}/);
  assert.match(editor, /event\.key === 'Backspace' && !box\.value && rows\.length > 1/);
  assert.match(editor, /if \(quick && !disabled\) parts\.push\(quickFillButton\(field, box, \{/);
  assert.match(editor, /\} else if \(field\.type === 'items'\) item\.append\(\.\.\.itemsPanel\(field, head\)\);/);
  assert.match(editor, /button\('加入常用工項'/);
  // 設定：編號格式九選一、預覽、預設工項、常用工項；換類型時清掉編號格式
  assert.match(editor, /choiceRow\(Object\.entries\(itemNumberStyles\), style,/);
  assert.match(editor, /meta\('預設工項（開啟表單時先填好，可不填）', list\)/);
  assert.match(editor, /meta\('常用工項（填寫時點一下就加入）', presets\)/);
  assert.match(editor, /floorRange: undefined, itemNumber: undefined \}\);/);
  assert.match(editor, /const presetTypes = \['text', 'number', 'percent', 'items'\];/);
});

test('AI 辨識表單也會建議工項卡片', () => {
  const recognition = compile('lib/pdfFieldRecognition.ts', (name) => {
    if (name === './aiProxy') return { ensureAiConfigured() {}, fetchAiChat() { throw new Error('not used'); } };
    if (name === '@/constants/ai-model') return { AI_CHAT_MODEL: 'gpt-6-luna' };
    throw new Error('unexpected import ' + name);
  });
  const fields = recognition.parsePdfFieldSuggestions(JSON.stringify({ fields: [
    { label: '今日施工項目', type: 'items', boxId: 'B01' },
  ] }));
  assert.deepEqual(fields.map((field) => [field.label, field.type]), [['今日施工項目', 'items']]);
  assert.match(read('lib/pdfFieldRecognition.ts'), /items 要分行列出好幾項工作的大格/);
});

test('「AI 辨識這一頁」是整排的大按鈕，寫出用 GPT-6.1 Terra，而且真的固定用 Terra', () => {
  assert.match(page, /<button type="button" id="recognize-fields" class="ai-button"/);
  assert.match(page, /<small id="recognize-note">自動找出這一頁可填寫的欄位 · GPT-6\.1 Terra<\/small>/);
  assert.match(page, /\.ai-button\{width:100%;[^}]*border:1\.5px solid var\(--accent\)/);
  assert.match(editor, /'正在用 GPT-6\.1 Terra 找出可填寫的欄位，約需 10～30 秒'/);
  // 不跟著上方工具列固定，捲動時不會一直佔住畫面
  const controlsEnd = page.indexOf('<div class="stack ai-panel" id="recognition-controls">');
  assert.ok(controlsEnd > page.indexOf('id="copy-sync-row"'));
  assert.match(page.slice(page.indexOf('id="copy-sync-row"'), controlsEnd), /<\/label>\n {2}<\/div>\n {2}$/);
  const models = compile('constants/ai-model.ts', (name) => { throw new Error('unexpected import ' + name); });
  assert.equal(models.ENHANCED_MODEL, 'gpt-6.1-terra');
  assert.ok(models.alwaysEnhanced('form'), '表單辨識不分方案都用 Terra');
  assert.ok(!models.enhancementEligible('form'), '也不扣每週的加強次數');
  assert.match(read('lib/pdfFieldRecognition.ts'), /\{ feature: 'form' \}/);
});
