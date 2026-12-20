const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

function load(name, dependencies) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => {
    if (Object.hasOwn(dependencies, id)) return dependencies[id];
    throw new Error('Unexpected dependency ' + id);
  };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

const data = new Map();
const storage = { getItem: async key => data.get(key) ?? null, setItem: async (key, value) => data.set(key, value) };
const layout = load('fastInputLayout', { '@react-native-async-storage/async-storage': { default: storage, __esModule: true } });

/** Types the phrases in order, as the fast-input page does, and returns the text. */
function compose(steps, pinned, spaced) {
  let state = { text: '', parts: [] };
  for (const [phrase, source] of steps) state = layout.placeText(state.text, state.parts, phrase, source, pinned, spaced);
  return state;
}

test('without fixed items, phrases are added in the order they are tapped', () => {
  assert.equal(compose([['12F'], ['C1', 'building'], ['安裝']], []).text, '12F C1 安裝');
});

test('fixed items always go first, in their set order, wherever they are tapped', () => {
  const pinned = ['date', 'time', 'floor'];
  const result = compose([['安裝', 'workType'], ['12F', 'floor'], ['C1', 'building'], ['14:30', 'time'], ['115.12.17', 'date']], pinned);
  assert.equal(result.text, '115.12.17 14:30 12F 安裝 C1');
});

test('the same fixed item tapped twice keeps its entries together', () => {
  const result = compose([['115.12.17', 'date'], ['12F', 'floor'], ['12.18', 'date']], ['date', 'floor']);
  assert.equal(result.text, '115.12.17 12.18 12F');
});

test('typing after the fixed part keeps it, a line break stays in place', () => {
  let state = compose([['12F', 'floor']], ['date', 'floor']);
  state = { text: state.text + '\n完成放樣', parts: state.parts };
  state = layout.placeText(state.text, state.parts, '115.12.17', 'date', ['date', 'floor']);
  assert.equal(state.text, '115.12.17 12F\n完成放樣');
});

test('when the opening was edited by hand, the fixed item starts the text again', () => {
  let state = compose([['12F', 'floor']], ['floor']);
  state = { text: '改過的內容', parts: state.parts };
  state = layout.placeText(state.text, state.parts, '13F', 'floor', ['floor']);
  assert.equal(state.text, '13F 改過的內容');
  assert.deepEqual(state.parts, [{ source: 'floor', text: '13F' }]);
});

test('dates use the chosen separator, and the short form drops the year', () => {
  assert.equal(layout.formatFastInputDate('2026-12-17', '.'), '115.12.17');
  assert.equal(layout.formatFastInputDate('2026-12-17', '/'), '115/12/17');
  assert.equal(layout.formatFastInputDate('2026-12-07', '-'), '115-12-7');
  assert.equal(layout.formatFastInputDate('2026-12-17', ' ', true), '12 17');
});

test('settings are cleaned up when read back', async () => {
  assert.deepEqual(layout.normalizeFastInputSettings({ dateSeparator: '*', pinned: ['date', 'date', 3, 'floor'], dateCollapsed: 'yes' }),
    { dateSeparator: '.', pinned: ['date', 'floor'], dateCollapsed: false });
  await layout.saveFastInputSettings({ dateSeparator: '/', pinned: ['time'], dateCollapsed: true });
  assert.deepEqual(await layout.loadFastInputSettings(), { dateSeparator: '/', pinned: ['time'], dateCollapsed: true });
});

test('spacing off: phrases are joined without spaces, fixed items still go first', () => {
  assert.equal(compose([['C棟'], ['3F'], ['灌漿']], [], false).text, 'C棟3F灌漿');
  const result = compose([['安裝', 'workType'], ['12F', 'floor'], ['115.12.17', 'date']], ['date', 'floor'], false);
  assert.equal(result.text, '115.12.1712F安裝');
});

test('spacing on: no extra space after a line break', () => {
  const state = layout.placeText('完成放樣\n', [], '12F', undefined, [], true);
  assert.equal(state.text, '完成放樣\n12F');
});

test('every ⚡ that opens the 快速輸入 panel uses the 快速輸入 settings (spacing, date separator, fixed order)', () => {
  const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  const hook = read('hooks/use-quick-input-prefs.ts');
  assert.ok(hook.includes('QUICK_INPUT_SPACE_KEY'), 'reads the same spacing switch as the 快速輸入 page');
  assert.ok(hook.includes('loadFastInputSettings'), 'reads the same date separator and fixed order');
  for (const file of ['components/daily-report/quick-fill.tsx', 'app/(tabs)/forms.tsx', 'app/(tabs)/voice_log.tsx']) {
    const source = read(file);
    assert.ok(source.includes('useQuickInputPrefs('), file);
    assert.ok(/\.panelProps\}/.test(source), file + ' passes the date settings to the panel');
  }
});
