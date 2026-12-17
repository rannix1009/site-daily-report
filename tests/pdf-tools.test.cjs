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

const tools = load('pdfTools');
const plain = value => JSON.parse(JSON.stringify(value));
const file = (key, count, extra = {}) => ({
  key, name: key + '.pdf', size: 1000, sizes: Array.from({ length: count }, () => [595, 842]), removed: [], ...extra,
});

test('pages are listed file by file, numbered across files, skipping deleted pages', () => {
  const pages = tools.listPdfPages([file('a', 3, { removed: [2] }), file('b', 2)]);
  assert.deepEqual(pages.map(p => [p.id, p.page, p.number, p.fileIndex]),
    [['a#1', 1, 1, 0], ['a#3', 3, 2, 0], ['b#1', 1, 3, 1], ['b#2', 2, 4, 1]]);
});

test('deleting pages keeps the original page numbers and drops empty files', () => {
  const files = [file('a', 3), file('b', 2)];
  const next = tools.removePdfPages(files, ['a#2', 'b#1', 'b#2']);
  assert.equal(next.length, 1);
  assert.deepEqual(plain(next[0].removed), [2]);
  assert.deepEqual(tools.listPdfPages(next).map(p => p.id), ['a#1', 'a#3']);
  // 沒有刪到的檔案保持同一個物件（復原時不會亂掉）
  assert.equal(tools.removePdfPages(files, ['a#1'])[1], files[1]);
  // 原本的清單沒有被改到
  assert.deepEqual(plain(files[0].removed), []);
});

test('files can be moved up and down for merging', () => {
  const files = [file('a', 1), file('b', 1), file('c', 1)];
  assert.deepEqual(tools.movePdfFile(files, 'c', -1).map(f => f.key), ['a', 'c', 'b']);
  assert.deepEqual(tools.movePdfFile(files, 'a', 1).map(f => f.key), ['b', 'a', 'c']);
  assert.equal(tools.movePdfFile(files, 'a', -1), files);
  assert.equal(tools.movePdfFile(files, 'c', 1), files);
});

test('page ranges and file names are short and readable', () => {
  assert.equal(tools.pdfPageRanges([9, 1, 2, 3, 5, 8, 2]), '1–3、5、8–9');
  assert.equal(tools.pdfPageRanges([]), '');
  assert.equal(tools.pdfBaseName('結構圖/A棟:3F.PDF'), '結構圖_A棟_3F');
  assert.equal(tools.mergedPdfName([{ name: '日報.pdf' }]), '日報_整理後.pdf');
  assert.equal(tools.mergedPdfName([{ name: '日報.pdf' }, { name: '照片.pdf' }]), '日報_等2份_合併.pdf');
  assert.equal(tools.splitPdfName([{ name: '圖說.pdf' }], [3, 4, 5]), '圖說_第3-5頁.pdf');
  assert.equal(tools.splitPdfName([{ name: '圖說.pdf' }, { name: 'b.pdf' }], [2]), '分割_第2頁.pdf');
  const many = Array.from({ length: 40 }, (_, i) => i * 2 + 1);
  assert.equal(tools.splitPdfName([{ name: '圖說.pdf' }], many), '圖說_選取40頁.pdf');
});

test('size limits are explained in Chinese', () => {
  assert.equal(tools.pdfLimitProblem([], [{ name: 'a.pdf', size: 5 * 1024 * 1024 }]), null);
  assert.match(tools.pdfLimitProblem([], [{ name: '大.pdf', size: 31 * 1024 * 1024 }]), /「大\.pdf」超過 30 MB/);
  const current = [file('a', 1, { size: 29 * 1024 * 1024 }), file('b', 1, { size: 29 * 1024 * 1024 })];
  assert.match(tools.pdfLimitProblem(current, [{ name: 'c.pdf', size: 25 * 1024 * 1024 }]), /80 MB/);
  assert.equal(tools.formatPdfSize(2.5 * 1024 * 1024), '2.5 MB');
  assert.equal(tools.formatPdfSize(300), '1 KB');
});

test('PDF 裁剪：再裁一次時換算回整頁', () => {
  assert.equal(tools.composePdfCrop(undefined, undefined), undefined);
  assert.deepEqual(tools.composePdfCrop(undefined, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 }), { x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
  assert.deepEqual(tools.composePdfCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.4 }, undefined), { x: 0.2, y: 0.2, w: 0.5, h: 0.4 });
  assert.deepEqual(plain(tools.composePdfCrop({ x: 0.2, y: 0.2, w: 0.5, h: 0.4 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })),
    { x: 0.45, y: 0.4, w: 0.25, h: 0.2 });
});
