/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const pdf = {};
const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/photoPdf.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
runInNewContext(outputText, { exports: pdf });

test('照片 PDF：直式往下排、橫式往右排，一頁 1 到 8 張都放得下', () => {
  const grid = (count, orientation) => {
    const { columns, rows } = pdf.photoPdfGrid(count, orientation);
    assert.ok(columns * rows >= count, count + ' 張要放得下');
    return columns + 'x' + rows;
  };
  assert.equal([1, 2, 3, 4, 5, 6, 7, 8].map((count) => grid(count, 'portrait')).join(), '1x1,1x2,1x3,2x2,2x3,2x3,2x4,2x4');
  assert.equal([1, 2, 3, 4, 5, 6, 7, 8].map((count) => grid(count, 'landscape')).join(), '1x1,2x1,3x1,2x2,3x2,3x2,4x2,4x2');
  assert.equal(pdf.photoPdfPageCount(9, 4), 3);
  assert.equal(pdf.photoPdfPageCount(8, 4), 2);
  assert.equal(pdf.photoPdfPageCount(0, 4), 0);
});

test('照片 PDF：最後一列不滿時置中', () => {
  const { slots } = pdf.photoPdfSlots(5, 'portrait');
  assert.deepEqual(JSON.parse(JSON.stringify(slots[4])), { row: 2, column: 0, offset: 0.5 });
  const landscape = pdf.photoPdfSlots(7, 'landscape').slots;
  assert.equal(landscape[6].offset, 0.5);
  assert.equal(pdf.photoPdfSlots(8, 'landscape').slots[7].offset, 0);
});

test('照片 PDF：A4 頁面、每頁頁碼、照片說明，文字不會被當成網頁標籤', () => {
  const photos = Array.from({ length: 5 }, (_, index) => ({ src: 'data:image/jpeg;base64,AAA' + index, caption: '<C1> 33F · 2026-12-19' }));
  const html = pdf.photoPdfHtml({ title: 'C1 帷幕 & 預埋件', orientation: 'landscape', perPage: 4, photos });
  assert.match(html, /@page \{ size: A4 landscape; margin: 0; \}/);
  // 照紙寬等比例排（iPhone 產生 PDF 會縮放網頁，固定尺寸會跑到左上角）
  assert.match(html, /\.page \{ width: 100%; aspect-ratio: 842 \/ 593;/);
  assert.doesNotMatch(html, /\.page \{[^}]*(px|mm);/, '頁面本身不用固定尺寸');
  assert.match(html, /object-fit: contain/);
  assert.equal((html.match(/<section class="page/g) || []).length, 2);
  assert.match(html, /第 1 \/ 2 頁/);
  assert.match(html, /第 2 \/ 2 頁/);
  assert.equal((html.match(/<img /g) || []).length, 5);
  assert.match(html, /C1 帷幕 &amp; 預埋件/);
  assert.match(html, /&lt;C1&gt; 33F · 2026-12-19/);
  assert.doesNotMatch(html, /<C1>/);
  const plain = pdf.photoPdfHtml({ title: '', orientation: 'portrait', perPage: 1, photos: [{ src: 'x' }], fill: true });
  assert.match(plain, /aspect-ratio: 595 \/ 840;/);
  assert.match(plain, /object-fit: cover/, '填滿格子');
  assert.doesNotMatch(plain, /<figcaption>/, '沒有說明就不留說明列');
});

test('照片 PDF：檔名、說明文字、縮圖大小', () => {
  assert.equal(pdf.photoPdfFilename('C1/帷幕:照片', '2026-12-19'), 'C1_帷幕_照片_2026-12-19.pdf');
  assert.equal(pdf.photoPdfFilename('  ', '2026-12-19'), '工地照片_2026-12-19.pdf');
  assert.equal(pdf.photoPdfCaption({ name: 'IMG_1', location: ' C1-33F ', date: '2026-12-19' }), 'IMG_1 · C1-33F · 2026-12-19');
  assert.equal(pdf.photoPdfCaption({ name: '預埋件', location: '', date: '' }), '預埋件');
  assert.ok(pdf.photoPdfImageSize(1) > pdf.photoPdfImageSize(8));
});
