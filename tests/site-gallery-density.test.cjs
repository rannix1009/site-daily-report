/* global __dirname */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const gallery = {};
const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/siteGalleryDensity.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
runInNewContext(outputText, { exports: gallery });

test('雙指內縮增加欄數，展開減少欄數，最多五欄最少一欄', () => {
  assert.equal(gallery.galleryPinchTarget(2, 0.98, 2), 2);
  assert.equal(gallery.galleryPinchTarget(2, 0.78, 2), 3);
  assert.equal(gallery.galleryPinchTarget(2, 0.25, 3), 5);
  assert.equal(gallery.galleryPinchTarget(5, 2, 5), 3);
  assert.equal(gallery.galleryPinchTarget(3, 5, 3), 1);
  assert.equal(gallery.galleryPinchTarget(2, NaN, 3), 3);
});

test('欄數在門檻附近保持穩定，反向縮放可回到初始欄數', () => {
  assert.equal(gallery.galleryPinchTarget(2, 1 / 1.18, 2), 2);
  assert.equal(gallery.galleryPinchTarget(2, 1 / 1.18, 3), 3);
  assert.equal(gallery.galleryPinchTarget(2, 1, 3), 2);
  assert.equal(gallery.galleryPinchTarget(2, 1.28, 3), 1);
});

test('重新排列時，手指之間的照片仍以原來的視窗高度作為定位基準', () => {
  const { tile, gap, height } = gallery.galleryGridMetrics(390, 2);
  const gridTop = 200;
  const anchor = gallery.captureGalleryAnchor({ offset: 600, gridTop, columns: 2, tile, gap, height,
    photoCount: 100, focusX: tile + gap + 2, focusY: 250 });
  assert.equal(anchor.index, 7);
  const next = gallery.galleryGridMetrics(390, 4);
  const stride = next.height + next.gap;
  const offset = gallery.galleryOffsetForAnchor(anchor, 4, stride, gridTop);
  assert.equal(Math.floor((offset + 250 - gridTop) / stride), 1);
  assert.equal(gallery.galleryOffsetForAnchor(anchor, 2, height + gap, gridTop), 600);
});

test('手勢落在工具列或清單最後一列空位時保留合理定位', () => {
  const base = { gridTop: 200, columns: 4, tile: 86, gap: 4, height: 86, photoCount: 9 };
  const header = gallery.captureGalleryAnchor({ ...base, offset: 10, focusY: 60 });
  assert.equal(gallery.galleryOffsetForAnchor(header, 3, 120, 200), 10);
  const last = gallery.captureGalleryAnchor({ ...base, offset: 200, focusX: 350, focusY: 215 });
  assert.equal(last.index, 8);
});
