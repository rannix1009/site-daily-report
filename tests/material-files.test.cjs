const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function load(name, deps) {
  const filename = path.join(root, 'lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => {
    if (id in deps) return deps[id];
    throw new Error('Unexpected dependency ' + id);
  };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

function fakeStorage() {
  const data = new Map();
  const writes = [];
  return {
    __esModule: true, data, writes,
    default: {
      getItem: async key => data.has(key) ? data.get(key) : null,
      setItem: async (key, value) => { writes.push([key, value]); data.set(key, value); },
    },
  };
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

test('檔案儲存：照片、PDF、CAD、Excel、Word 分得出來', () => {
  const files = load('materialFiles', { '@/lib/projectStorage': fakeStorage() });
  assert.equal(files.materialFileKind('IMG_0001.HEIC'), 'image');
  assert.equal(files.materialFileKind('平面圖.pdf'), 'pdf');
  assert.equal(files.materialFileKind('12F 帷幕.DWG'), 'cad');
  assert.equal(files.materialFileKind('進度.xlsx'), 'excel');
  assert.equal(files.materialFileKind('會議記錄.docx'), 'word');
  assert.equal(files.materialFileKind('沒有副檔名', 'image/jpeg'), 'image', '沒有副檔名時看檔案類型');
  assert.equal(files.materialFileKind('壓縮檔.zip'), 'other');
  assert.equal(files.formatFileSize(1536), '1.5 KB');
  assert.equal(files.formatFileSize(3 * 1024 * 1024), '3.0 MB');
  assert.equal(files.formatFileSize(undefined), '');
});

test('檔案儲存：改檔名保留副檔名，奇怪的符號會拿掉', () => {
  const files = load('materialFiles', { '@/lib/projectStorage': fakeStorage() });
  assert.equal(files.renamedFileName('平面圖.pdf', '12F 平面圖'), '12F 平面圖.pdf');
  assert.equal(files.renamedFileName('平面圖.pdf', '12F 平面圖.pdf'), '12F 平面圖.pdf');
  assert.equal(files.renamedFileName('a.dwg', 'A/B:C'), 'A B C.dwg');
  assert.equal(files.renamedFileName('a.dwg', '   '), '', '空白不能當檔名');
});

test('檔案儲存：樓層改名時檔案跟著搬、刪除樓層時一起拿掉，壞掉的紀錄略過', () => {
  const files = load('materialFiles', { '@/lib/projectStorage': fakeStorage() });
  const file = (id, name) => ({ id, name, uri: 'file:///materialFiles/' + id, kind: 'pdf', addedAt: 1 });
  let store = files.withFloorFiles({}, 'curtain', '12F', [file('a', 'a.pdf')]);
  store = files.withFloorFiles(store, 'curtain', '13F', [file('b', 'b.pdf')]);
  store = files.renameFloorFiles(store, 'curtain', '12F', '13F');
  assert.deepEqual(files.floorFiles(store, 'curtain', '12F'), []);
  assert.deepEqual(files.floorFiles(store, 'curtain', '13F').map(item => item.id), ['b', 'a']);
  const { store: left, removed } = files.removeFloorFiles(store, 'curtain', '13F');
  assert.deepEqual(removed.map(item => item.id), ['b', 'a']);
  assert.deepEqual(left, {}, '最後一層刪掉後整個材料也拿掉');

  const parsed = files.parseMaterialFiles(JSON.stringify({
    curtain: { '1F': [file('ok', 'ok.xlsx'), { id: 'bad' }, { ...file('x', 'x.dwg'), kind: 'nope' }] },
    broken: 'oops',
  }));
  assert.deepEqual(parsed.curtain['1F'].map(item => [item.id, item.kind]), [['ok', 'pdf'], ['x', 'cad']]);
  assert.deepEqual(files.parseMaterialFiles('not json'), {});
});

test('材料資料延後存檔：連按很多下只存最後一次，而且畫面不用等', async () => {
  const storage = fakeStorage();
  const soon = load('coalescedStorage', { '@/lib/projectStorage': storage });
  const saves = [1, 2, 3].map(n => soon.saveJsonSoon('curtainWallMaterials', { n }, 20));
  assert.equal(storage.writes.length, 0, '按下去當下還沒開始存');
  await Promise.all(saves);
  assert.deepEqual(storage.writes, [['curtainWallMaterials', '{"n":3}']]);

  void soon.saveJsonSoon('curtainWallMaterials', { n: 4 }, 10_000);
  await soon.flushJsonSoon();
  assert.equal(storage.data.get('curtainWallMaterials'), '{"n":4}', 'App 切到背景時馬上存');
  await wait(5);
  assert.equal(storage.writes.length, 2);
});

test('材料管控：大資料都走延後存檔，樓層列不用每次重畫', () => {
  const material = read('app/(tabs)/material.tsx');
  assert.doesNotMatch(material, /AsyncStorage\.(setItem|multiSet)\([^)]*(MATERIAL_STORAGE_KEY|GENERIC_MATERIALS_KEY)/);
  assert.match(material, /AppState\.addEventListener\('change'[^\n]*flushJsonSoon/);
  assert.match(material, /const MaterialFloorRow = React\.memo\(/);
  assert.match(material, /NavMenuButton/);
  assert.match(material, /title="編輯樓層"|編輯樓層/);
  assert.match(material, /'grid', 'map', 'files'/);
});

test('相機回報：棟別後面不再自動加「-」', () => {
  const explore = read('app/(tabs)/explore.tsx');
  assert.doesNotMatch(explore, /\$\{building\}-/);
  assert.match(explore, /function withBuilding\(/);
});

test('整篇備忘錄：滑動時不跳鍵盤，工具列有快速輸入', () => {
  const editor = read('components/journal/JournalEditor.tsx');
  assert.match(editor, /editable=\{typing \|\| !scrolling\}/);
  assert.match(editor, /label="快速輸入"/);
});

test('提醒：重新安裝後打開 App 會再問一次通知權限', () => {
  for (const file of ['lib/todoReminders.ts', 'lib/weatherAlerts.ts']) {
    const source = read(file);
    assert.doesNotMatch(source, /ensureAlertPermission\(false\)/, file);
    assert.match(source, /ensureAlertPermission\(true\)/, file);
  }
});

test('批次生成：三種方式上下排、有說明，編號組合下面有預覽', () => {
  const generator = read('components/material/MaterialCodeGenerator.tsx');
  assert.match(generator, /const modeInfo = \{/);
  assert.match(generator, /accessibilityRole="radiogroup"/);
  assert.match(generator, /組合後的編號/);
});
