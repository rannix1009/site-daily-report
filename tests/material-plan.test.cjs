/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const test = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = readFileSync(join(__dirname, '../lib/materialPlan.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const functions = {};
runInNewContext(outputText, { exports: functions });
const { materialPlanDocument, pointOnMaterialPlan, restoreMaterialPlanPositions } = functions;

test('manual coordinates stay aligned through zoom and pan, and taps outside the paper are ignored', () => {
  const viewport = { width: 400, height: 320 };
  const plan = { width: 840, height: 600 };
  const original = pointOnMaterialPlan({ x: 305, y: 85 }, viewport, plan, 0.5, { x: 0, y: 0 });
  assert.equal(original.x, 75);
  assert.equal(original.y, 25);
  const zoomed = pointOnMaterialPlan({ x: 312, y: 50 }, viewport, plan, 1, { x: -98, y: 40 });
  assert.equal(zoomed.x, original.x);
  assert.equal(zoomed.y, original.y);
  assert.equal(pointOnMaterialPlan({ x: 200, y: 1 }, viewport, plan, 0.4, { x: 0, y: 0 }), null);
});

test('undo restores pin positions while leaving newer labels and material records available', () => {
  const previous = [{ id: 'part-a', status: '待裝', x: 18, y: 42 }];
  const records = [{ id: 'part-a', status: '已滿焊', x: 33, y: 42 }, { id: 'part-b', status: '已查驗', x: 50, y: 50 }];
  const restored = restoreMaterialPlanPositions(records, previous);
  assert.deepEqual(JSON.parse(JSON.stringify(restored)), [
    { id: 'part-a', status: '已滿焊', x: 18, y: 42 },
    { id: 'part-b', status: '已查驗' },
  ]);
});

test('the exported PDF layout uses A3 landscape and safely includes the drawing and custom legend', () => {
  const document = materialPlanDocument('C1 <24F>', 'data:image/png;base64,ABC', [
    { label: '已查驗 & 已滿焊', color: '#336699' },
    { label: '備註', color: 'red" onclick="oops' },
  ]);
  assert.match(document, /A3 landscape/);
  assert.match(document, /C1 &lt;24F&gt;/);
  assert.match(document, /data:image\/png;base64,ABC/);
  assert.match(document, /#336699[^>]*><\/i>已查驗 &amp; 已滿焊/);
  assert.doesNotMatch(document, /onclick/);
});

test('iOS PDF export captures the full native view at its own scale and shares an A3 PDF', async () => {
  const capture = [];
  const released = [];
  const prints = [];
  const shares = [];
  const nativeSource = readFileSync(join(__dirname, '../lib/materialPlanExport.ts'), 'utf8');
  const compiled = ts.transpileModule(nativeSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const dependencies = {
    'expo-file-system': { File: class { async base64() { return 'ABC'; } } },
    'expo-print': { printToFileAsync: async (options) => { prints.push(options); return { uri: 'file:///temp.pdf' }; } },
    'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async (uri) => { shares.push(uri); } },
    'react-native': { Platform: { OS: 'ios' } },
    'react-native-view-shot': {
      captureRef: async (_, options) => { capture.push(options); return 'file:///plan.png'; },
      releaseCapture: (uri) => { released.push(uri); },
    },
    './materialPlan': functions,
    './generatedExports': { persistGeneratedPdf: (_, filename) => ({ filename, uri: 'file:///output/' + filename }) },
    './photoLibrary': {},
  };
  const native = {};
  runInNewContext(compiled, { exports: native, require: (id) => dependencies[id] });
  await native.exportMaterialPlan({}, { width: 840, height: 594 }, '預埋件 · 6F', [], 'pdf');
  assert.deepEqual(JSON.parse(JSON.stringify(capture)), [{ format: 'png', useRenderInContext: true }]);
  assert.equal(prints[0].width, 1191);
  assert.equal(prints[0].height, 842);
  assert.match(prints[0].html, /data:image\/png;base64,ABC/);
  assert.deepEqual(shares, ['file:///output/預埋件 · 6F.pdf']);
  assert.deepEqual(released, ['file:///plan.png']);
});
