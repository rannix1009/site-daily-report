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
const AsyncStorage = {
  getItem: async key => (data.has(key) ? data.get(key) : null),
  setItem: async (key, value) => { data.set(key, value); },
};
const storage = { '@react-native-async-storage/async-storage': { default: AsyncStorage } };
const lib = load('voiceLogStorage', { ...storage, './tagRenames': load('tagRenames', storage) });

test('相機回報備忘錄：好幾行的工項整段保留', () => {
  assert.equal(lib.compactCameraReportText('工項：C1-3F 模板\n東側柱位補強'), '工項：C1-3F 模板\n東側柱位補強');
  assert.equal(lib.compactCameraReportText('工項：C1-3F'), '工項：C1-3F');
  assert.equal(lib.compactCameraReportText('工項：'), '工項：未填寫');
});

test('相機回報備忘錄：舊格式只留下工項那一行', () => {
  assert.equal(lib.compactCameraReportText('📷 相機回報\n日期：2026-01-02\n工項：C1-3F 模板\n照片：2 張'), '工項：C1-3F 模板');
  assert.equal(lib.compactCameraReportText('日期：2026-01-02'), '工項：未填寫');
});

test('新增相機回報備忘錄：工項的換行會存進去', async () => {
  data.clear();
  const memo = await lib.addCameraReportToVoiceLogs({ reportDate: '2026-12-18', floorWorkItem: ' D1-14:05\n第二行 ', photoItems: [] });
  assert.equal(memo.polishedText, '工項：D1-14:05\n第二行');
  const saved = JSON.parse(data.get(lib.VOICE_LOGS_STORAGE_KEY));
  assert.equal(saved[0].id, memo.id);
  assert.equal(lib.compactCameraReportText(saved[0].originalText), memo.originalText);
});
