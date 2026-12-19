/* global __dirname */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

function load(name, dependencies) {
  const source = fs.readFileSync(path.resolve(__dirname, '../lib', name + '.ts'), 'utf8');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  const module = { exports: {} };
  vm.runInNewContext(outputText, {
    module, exports: module.exports,
    require(id) {
      assert.ok(id in dependencies, 'Unexpected dependency ' + id);
      return dependencies[id];
    },
  });
  return module.exports;
}

const plain = (value) => JSON.parse(JSON.stringify(value));

test('phone search reads only chosen albums, walks each page, and keeps one result for shared membership', async () => {
  const calls = [];
  const asset = (id) => ({ id, filename: id + '.heic', uri: 'ph://' + id, width: 1600, height: 900 });
  const phone = load('sitePhoneAlbums', {
    'react-native': { Platform: { OS: 'ios' } },
    '@react-native-async-storage/async-storage': { getItem: async () => '["a","b"]' },
    './dateUtils': { getLocalDateString: () => '2026-12-01' },
    'expo-media-library': {
      getPermissionsAsync: async () => ({ granted: true, accessPrivileges: 'all' }),
      getAlbumsAsync: async () => ['a', 'private', 'b'].map((id) => ({ id, title: id })),
      getAssetsAsync: async (options) => {
        calls.push([options.album.id, options.after, options.mediaType]);
        if (options.album.id === 'a' && !options.after) {
          return { assets: [asset('first')], hasNextPage: true, endCursor: '1' };
        }
        return { assets: [asset('shared')], hasNextPage: false };
      },
    },
  });
  const snapshot = await phone.readPhoneAlbums({ showAll: true });
  assert.deepEqual(calls, [['a', undefined, 'photo'], ['a', '1', 'photo'], ['b', undefined, 'photo']]);
  assert.deepEqual(plain(snapshot.photos.map(({ id, phone }) => [id, phone.albumIds])),
    [['phone:first', ['phone-album:a']], ['phone:shared', ['phone-album:a', 'phone-album:b']]]);
});

test('limited access never lists or searches albums and never sends an iPhone deletion', async () => {
  const phone = load('sitePhoneAlbums', {
    'react-native': { Platform: { OS: 'ios' } },
    '@react-native-async-storage/async-storage': { getItem: async () => '["work"]' },
    './dateUtils': {},
    'expo-media-library': {
      getPermissionsAsync: async () => ({ granted: true, accessPrivileges: 'limited', status: 'granted' }),
      getAlbumsAsync: async () => assert.fail('Limited access must not read albums'),
      getAssetsAsync: async () => assert.fail('Limited access must not read photos'),
      deleteAssetsAsync: async () => assert.fail('Limited access must not delete photos'),
    },
  });
  const snapshot = await phone.readPhoneAlbums({ showAll: true });
  assert.deepEqual(plain(snapshot.selectedIds), ['work']);
  assert.equal(snapshot.photos.length, 0);
  await assert.rejects(phone.listPhoneLibraryPhotos(null, () => {}), /完整相片取用/);
  await assert.rejects(phone.deletePhonePhotos(['id']), /完整相片取用/);
});

test('phone library preview pages by local dates and only restores confirmed photos', async () => {
  const storage = new Map([['@site_image_phone_albums_v1', '["work"]']]);
  const pages = [];
  const progress = [];
  const asset = (id) => ({ id, filename: id + '.jpg', uri: 'ph://' + id, creationTime: new Date(2026, 11, 1, 12).getTime() });
  const phone = load('sitePhoneAlbums', {
    'react-native': { Platform: { OS: 'ios' } },
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
    './dateUtils': load('dateUtils', {}),
    'expo-media-library': {
      getPermissionsAsync: async () => ({ granted: true, accessPrivileges: 'all' }),
      getAlbumsAsync: async () => [{ id: 'work', title: '工地' }],
      getAssetsAsync: async (options) => {
        pages.push(options);
        if (options.album) return { assets: [asset('shared')], hasNextPage: false };
        if (!options.after) return { assets: [asset('private'), asset('shared')], hasNextPage: true, endCursor: 'next', totalCount: 3 };
        return { assets: [asset('selected')], hasNextPage: false, totalCount: 3 };
      },
    },
  });
  const range = { from: '2026-11-30', through: '2026-12-01' };
  const preview = await phone.listPhoneLibraryPhotos(range, (...args) => progress.push(args));
  assert.equal(preview.length, 3);
  assert.equal(pages[0].createdAfter, new Date(2026, 10, 30).getTime() - 1);
  assert.equal(pages[0].createdBefore, new Date(2026, 11, 2).getTime());
  assert.equal(pages[1].after, 'next');
  assert.deepEqual(progress, [[2, 3], [3, 3]]);
  assert.throws(() => phone.phoneLibraryDateFilter({ from: '2026-11-31', through: range.through }), /日期範圍/);
  assert.throws(() => phone.phoneLibraryDateFilter({ from: range.through, through: range.from }), /日期範圍/);
  assert.deepEqual(plain((await phone.readPhoneAlbums()).photos.map((photo) => photo.id)), ['phone:shared']);

  await Promise.all([
    phone.changePhoneLibrarySelection(['shared'], 'add'),
    phone.changePhoneLibrarySelection(['shared', 'selected'], 'add'),
  ]);
  const restored = await phone.readPhoneAlbums();
  assert.deepEqual(plain(restored.libraryIds), ['shared', 'selected']);
  assert.deepEqual(plain(restored.photos.map((photo) => [photo.id, photo.phone.albumIds])), [
    ['phone:shared', ['phone-album:work', phone.phoneLibraryScope]],
    ['phone:selected', [phone.phoneLibraryScope]],
  ]);
  const rest = await phone.changePhoneLibrarySelection(['shared'], 'remove');
  const removed = phone.removePhoneLibraryPhotos(restored, rest);
  assert.deepEqual(plain(removed.photos[0].phone.albumIds), ['phone-album:work']);
  assert.deepEqual(plain(await phone.changePhoneLibrarySelection([], 'clear')), []);

  const controller = new AbortController();
  const aborted = await phone.listPhoneLibraryPhotos(null, () => controller.abort(), controller.signal);
  assert.equal(aborted.length, 0);
});

test('phone photo indexing aborts between photos and reuses completed results on resume', async () => {
  const files = new Set();
  const exports = [];
  const indexed = [];
  const assets = load('siteImageAssets', {
    'expo-file-system': {
      Paths: { cache: 'file:///cache', document: 'file:///docs' },
      Directory: class {
        constructor(...parts) { this.uri = parts.join('/') + '/'; }
        create() {}
      },
      File: class {
        constructor(...parts) {
          this.uri = parts.map((part) => part.uri ?? part).join('/').replace('index//', 'index/');
        }
        get exists() { return files.has(this.uri); }
        delete() { files.delete(this.uri); }
      },
    },
    'expo-image-manipulator': {},
    'expo-modules-core': { requireOptionalNativeModule: () => ({
      exportPhoneImageAsync: async (id, folder) => {
        exports.push(id);
        const uri = folder + id + '.jpg';
        files.add(uri);
        return uri;
      },
      indexAsync: async (_, uri, region) => { indexed.push(region); files.add(uri); },
    }) },
    'react-native': { Platform: { OS: 'ios' } },
    'expo-media-library': { getPermissionsAsync: async () => true },
    './sitePhoneAlbums': { hasFullPhotoAccess: (value) => value === true },
    './persistentFiles': {},
  });
  const photos = ['a', 'b', 'c'].map((id) => ({ id, phone: { assetId: id, revision: 1 } }));
  const controller = new AbortController();
  await assets.preparePhoneImageIndex(photos, () => controller.abort(), controller.signal);
  assert.deepEqual(exports, ['a']);
  const progress = [];
  assert.equal((await assets.preparePhoneImageIndex(photos, (done) => progress.push(done))).skipped, 0);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.deepEqual(exports, ['a', 'b', 'c']);
  assert.deepEqual(indexed, [false, false, false]);
  assert.equal([...files].filter((uri) => uri.endsWith('.jpg')).length, 0);
});

test('legacy stamp defaults stay opaque and full transparency survives saving', async () => {
  const storage = new Map([['photoStampAppearance:report', '{"size":0.033,"style":"light"}']]);
  const stamps = load('photoStampPrefs', {
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  assert.equal((await stamps.loadStampAppearance('report')).opacity, 1);
  assert.equal(stamps.normalizeStampOpacity(NaN), 1);
  assert.equal(stamps.normalizeStampOpacity(1.2), 1);
  await stamps.saveStampAppearance('report', { size: 0.05, style: 'plain', opacity: 0 });
  assert.deepEqual(plain(await stamps.loadStampAppearance('report')), { size: 0.05, style: 'plain', opacity: 0 });
  assert.equal((await stamps.loadStampAppearance('time')).opacity, 1);
});

test('photo stamps retain several presets per kind and format retro dates without changing stored text', async () => {
  const storage = new Map([['photoStampAppearance:time', '{"size":0.041,"style":"dark"}']]);
  const stamps = load('photoStampPrefs', {
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  assert.deepEqual(plain(await stamps.loadStampPreferences('time')), {
    appearance: { size: 0.041, style: 'dark', opacity: 1 }, presets: [],
  });
  const retro = { size: 0.052, style: 'retro', opacity: 0.8 };
  const plainTime = { size: 0.03, style: 'plain', opacity: 0.6 };
  await Promise.all([stamps.saveStampPreset('time', retro), stamps.saveStampPreset('time', plainTime)]);
  const saved = await stamps.saveStampPreset('time', retro);
  assert.deepEqual(plain(saved.presets.map(preset => preset.appearance)), [retro, plainTime]);
  assert.deepEqual(plain(await stamps.loadStampAppearance('time')), retro);
  assert.equal((await stamps.loadStampPreferences('report')).presets.length, 0);
  await stamps.deleteStampPreset('time', saved.presets[1].id);
  assert.equal((await stamps.loadStampPreferences('time')).presets.length, 1);
  assert.equal(stamps.stampDisplayText('115.6.8 08:30', 'retro'), '’26 06 08  08:30');
  assert.equal(stamps.stampDisplayText('115.6.8 08:30', 'dark'), '115.6.8 08:30');
});

test('stamp transparency changes the background alone, including saved time borders and custom ink', async () => {
  const storage = new Map();
  const stamps = load('photoStampPrefs', {
    '@react-native-async-storage/async-storage': {
      getItem: async key => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  for (const [kind, style] of [['time', 'dark'], ['report', 'light']]) {
    const preset = { style, size: .032, opacity: 0, ink: '#FF9C57', border: 'dashed' };
    const original = stamps.stampColors({ ...preset, opacity: 1 });
    await stamps.saveStampPreset(kind, preset);
    const loaded = (await stamps.loadStampPreferences(kind)).appearance;
    assert.deepEqual(plain(loaded), preset);
    assert.equal(stamps.stampColors(loaded).ink, original.ink);
    assert.match(stamps.stampColors(loaded).background, /,0\)$/);
    assert.match(original.background, /,1\)$/);
    assert.equal(stamps.sameStampAppearance(loaded, { ...preset, border: 'none' }), false);
  }
  assert.equal(stamps.stampAlpha({ style: 'retro', opacity: 1 }), 0);
  assert.equal(stamps.stampAlpha({ style: 'retro', opacity: 0.4, backdrop: true }), 0.4);
});

test('shape and brush resizing preserves direction, remains in bounds and does not mutate undo state', () => {
  const tools = load('photoObjectStyle', {});
  const original = { a: { x: 1, y: .5 }, b: { x: .75, y: .375 }, width: .02, border: 'dashed' };
  const large = tools.resizeDrawing(original, 1);
  assert.deepEqual(plain(large), { ...original, a: { x: 1, y: .6875 }, b: { x: 0, y: .1875 } });
  assert.equal(tools.drawingSize(original), .25);
  const brush = { points: [original.a, original.b], marker: true };
  assert.deepEqual(plain(tools.resizeDrawing(brush, 1)), { points: [{ x: 1, y: .6875 }, { x: 0, y: .1875 }], marker: true });
  const dot = { points: [original.a] };
  assert.equal(tools.resizeDrawing(dot, .25), dot);
});

test('gallery edits keep original, use independent layer files and roll back a failed copy', async () => {
  const original = { id: 'old', albumId: 'site', name: '工地照', location: '3F', tags: '查驗', date: '2026-12-01',
    sourceReportPhotoId: 'report', sourcePhoneAssetId: 'phone' };
  let raw = JSON.stringify({ albums: [{ id: 'site', name: '工地' }], photos: [original] });
  let fail = false;
  const files = new Map();
  const library = load('siteImageLibrary', {
    '@react-native-async-storage/async-storage': {
      getItem: async () => raw,
      setItem: async (_, next) => { if (fail) throw Error('full'); raw = next; },
    },
    './siteImageAssets': {
      saveImageAsset: async (id, source) => { files.set(id, source.editor); return { width: 160, height: 120 }; },
      removeImageAsset: async id => files.delete(id),
    },
  });
  const result = { uri: 'flattened', baseUri: 'source', width: 1600, height: 1200,
    annotations: [{ kind: 'rect', border: 'dotted' }] };
  const saved = await library.saveEditedSiteImage(original, result);
  const copy = saved.catalog.photos[0];
  assert.equal(saved.added, true);
  assert.notEqual(copy.id, original.id);
  assert.equal(copy.albumId, 'site');
  assert.equal(copy.sourcePhoneAssetId, undefined);
  assert.deepEqual(plain(files.get(copy.id).annotations), result.annotations);
  assert.equal(files.get(copy.id).baseUri, 'source');
  assert.deepEqual(JSON.parse(raw).photos[1], original);
  fail = true;
  await assert.rejects(library.saveEditedSiteImage(copy, result), /full/);
  assert.equal(files.size, 1);
  fail = false;
  await library.deleteSiteImages([copy.id]);
  assert.equal(files.size, 0);
  assert.deepEqual(JSON.parse(raw).photos, [original]);
});

test('photo history restores original pixels and annotations through crop undo and redo', () => {
  const edits = load('photoEditHistory', {});
  const original = { uri: 'original.jpg', width: 1200, height: 800, annotations: [] };
  const marked = { ...original, annotations: [{ x: 0.5, y: 0.4 }] };
  const cropped = { uri: 'cropped.jpg', width: 600, height: 450, annotations: [{ x: 0.25, y: 0.2 }] };
  const croppedHistory = edits.recordPhotoEdit(edits.recordPhotoEdit(edits.openPhotoHistory(original), marked), cropped);
  const beforeCrop = edits.stepPhotoHistory(croppedHistory, 'undo');
  assert.equal(beforeCrop.current, marked);
  assert.equal(edits.stepPhotoHistory(beforeCrop, 'undo').current, original);
  assert.equal(edits.stepPhotoHistory(beforeCrop, 'redo').current, cropped);
  assert.equal(edits.recordPhotoEdit(beforeCrop, { ...marked, annotations: [] }).future.length, 0);
});

test('stamp position snaps into six regions and legacy pairs migrate to independent line breaks', async () => {
  const storage = new Map();
  const stamps = load('photoStampPrefs', {
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  assert.deepEqual([0.25, 0.75].flatMap((y) => [0.1, 0.5, 0.9].map((x) => stamps.stampPositionAt(x, y))),
    ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']);
  assert.equal(stamps.stampPositionAt(1.1, -0.2), 'top-right');
  const fields = { date: '12/01', project: '雙星', building: 'C1 棟', caption: '  安裝\n已查驗  ' };
  const layout = { position: 'top-right', order: ['project', 'building', 'date', 'caption'] };
  assert.equal(stamps.buildStampText(layout, fields), '雙星\nC1 棟\n12/01\n安裝\n已查驗');
  await stamps.saveStampLayout({ ...layout, inlinePairs: [true, false] });
  const saved = await stamps.loadStampLayout();
  assert.equal(saved.position, 'top-right');
  assert.deepEqual(plain(saved.lineBreaks), [false, true, true]);
  assert.equal(stamps.buildStampText(saved, fields), '雙星　C1 棟\n12/01\n安裝\n已查驗');
  assert.equal(stamps.buildStampText(saved, { ...fields, building: '', caption: '' }), '雙星\n12/01');
  await stamps.saveStampLayout({ ...saved, lineBreaks: [false, false, true] });
  const combined = await stamps.loadStampLayout();
  assert.deepEqual(plain(combined.lineBreaks), [false, false, true]);
  assert.equal(stamps.buildStampText(combined, fields), '雙星　C1 棟　12/01\n安裝\n已查驗');
  assert.equal(stamps.buildStampText(combined, { ...fields, building: '' }), '雙星　12/01\n安裝\n已查驗');
  assert.equal(stamps.buildStampText({ ...combined, lineBreaks: [true, false, true] }, fields),
    '雙星\nC1 棟　12/01\n安裝\n已查驗');
});

test('stamp cards move between lines, start new lines and hide fields without losing their place', async () => {
  const storage = new Map();
  const stamps = load('photoStampPrefs', {
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  const fields = { date: '12/01', project: '雙星', building: 'C1 棟', caption: '安裝' };
  const layout = { position: 'bottom-left', order: ['date', 'project', 'building', 'caption'], lineBreaks: [false, true, false] };
  const lines = stamps.getStampLines(layout);
  assert.deepEqual(plain(lines), [['date', 'project'], ['building', 'caption']]);

  // 把「棟別」拖到第一行最後面
  const joined = stamps.moveStampField(lines, 'building', { line: 0, index: 2 });
  assert.deepEqual(plain(joined), [['date', 'project', 'building'], ['caption']]);
  const joinedLayout = stamps.stampLayoutFromLines(layout, joined);
  assert.deepEqual(plain(joinedLayout.order), ['date', 'project', 'building', 'caption']);
  assert.equal(stamps.buildStampText(joinedLayout, fields), '12/01　雙星　C1 棟\n安裝');

  // 把「日期」拖到最上面另起一行，空掉的行會自動消失
  const topLine = stamps.moveStampField(joined, 'date', { newLine: 0 });
  assert.deepEqual(plain(topLine), [['date'], ['project', 'building'], ['caption']]);
  // 同一行裡往後移：index 以其他卡片計算
  assert.deepEqual(plain(stamps.moveStampField(lines, 'date', { line: 0, index: 1 })), [['project', 'date'], ['building', 'caption']]);
  // 單獨一行的卡片移到最後一行
  assert.deepEqual(plain(stamps.moveStampField(topLine, 'date', { newLine: 3 })), [['project', 'building'], ['caption'], ['date']]);

  // 隱藏「專案名稱」：照片上不印，但卡片仍在原位置
  const hidden = stamps.toggleStampField(joinedLayout, 'project');
  assert.deepEqual(plain(hidden.hidden), ['project']);
  assert.equal(stamps.buildStampText(hidden, fields), '12/01　C1 棟\n安裝');
  assert.deepEqual(plain(stamps.getStampLines(hidden)), [['date', 'project', 'building'], ['caption']]);
  await stamps.saveStampLayout(hidden);
  const saved = await stamps.loadStampLayout();
  assert.deepEqual(plain(saved.hidden), ['project']);
  assert.equal(stamps.buildStampText(saved, fields), '12/01　C1 棟\n安裝');
  assert.deepEqual(plain(stamps.toggleStampField(saved, 'project').hidden), []);
  // 全部隱藏時沒有浮水印文字
  const none = ['date', 'project', 'building', 'caption'].reduce((value, field) => stamps.toggleStampField(value, field), layout);
  assert.equal(stamps.buildStampText(none, fields), '');
});

test('preset item types retain defaults on reload and format number and quantity variants', async () => {
  const storage = new Map();
  const items = load('sitePresetItem', {});
  const theme = load('../constants/app-theme', {
    '@/constants/display-mode': { readOutdoorMode: () => false, enableOutdoorText: () => {} },
  });
  const tagColors = load('../constants/tag-colors', { '@/constants/app-theme': theme });
  const presets = load('sitePresets', {
    './sitePresetItem': items,
    '@/constants/tag-colors': tagColors,
    '@react-native-async-storage/async-storage': {
      getItem: async (key) => storage.get(key),
      setItem: async (key, value) => { storage.set(key, value); },
    },
  });
  const custom = { ...presets.createCustomCategory('工項', ['查驗', '預埋件', '安裝']), color: '#C9955A', itemSystems: [
    null, { kind: 'number', prefix: 'PJ-', infix: 'A-', digits: '007', suffix: 'F' },
    { kind: 'quantity', mode: 'progress', first: '0', second: '12' },
  ] };
  await presets.saveSitePresets([...presets.createDefaultCategories(), custom]);
  const saved = (await presets.loadSitePresets()).find((category) => category.id === custom.id);
  assert.deepEqual(plain(saved.itemSystems), custom.itemSystems);
  assert.equal(saved.color, tagColors.SITE_PRESET_COLORS[3]);
  assert.equal(items.formatPresetItem('查驗', null), '查驗');
  assert.equal(items.formatPresetItem('預埋件', saved.itemSystems[1]), '預埋件 PJ-A-007F');
  assert.equal(items.formatPresetItem('安裝', saved.itemSystems[2]), '安裝 0/12 完成 0%');
  assert.equal(items.formatPresetItem('安裝', { kind: 'quantity', mode: 'progress', first: '4', second: '8' }), '安裝 4/8 完成 50%');
  assert.equal(items.formatPresetItem('到料', { kind: 'quantity', mode: 'single', first: '0', second: '' }), '到料 0');
  assert.equal(items.formatPresetItem('到料', { kind: 'quantity', mode: 'range', first: '4', second: '8' }), '到料 4–8');
  assert.equal(items.formatPresetItem('安裝', { kind: 'quantity', mode: 'progress', first: '4', second: '0' }), '');
  assert.equal(items.formatPresetItem('到料', { kind: 'quantity', mode: 'range', first: '9', second: '8' }), '');
});

test('dragging across rows with different heights selects the destination row and settles at its edge', () => {
  const { findPresetDropPosition } = load('sitePresetOrder', {});
  const positions = [{ y: 16, height: 48 }, { y: 64, height: 184 }, { y: 248, height: 56 }];
  assert.deepEqual(plain(findPresetDropPosition(1, 3, -70, 56, positions)), { index: 0, shift: -48 });
  assert.deepEqual(plain(findPresetDropPosition(1, 3, 80, 56, positions)), { index: 2, shift: 56 });
  assert.deepEqual(plain(findPresetDropPosition(0, 3, 45, 56, positions)), { index: 0, shift: 0 });
  assert.deepEqual(plain(findPresetDropPosition(0, 3, 70, 56, positions)), { index: 1, shift: 184 });
});

test('editing a saved memo leaves other records and an unsuccessful draft write intact', async () => {
  let raw = JSON.stringify([{ id: 'one', originalText: '原文', polishedText: '校正', photos: ['keep'] }, { id: 'two' }]);
  let rejectWrite = true;
  const storage = {
    getItem: async () => raw,
    setItem: async (_, value) => { if (rejectWrite) throw new Error('busy'); raw = value; },
  };
  const memos = load('voiceLogStorage', {
    '@react-native-async-storage/async-storage': storage,
    './tagRenames': load('tagRenames', { '@react-native-async-storage/async-storage': storage }),
  });
  await assert.rejects(memos.editVoiceMemo('one', (record) => ({ ...record, tags: ['查驗'] })), /busy/);
  assert.equal(JSON.parse(raw)[0].tags, undefined);
  rejectWrite = false;
  await memos.editVoiceMemo('one', (record) => ({ ...record, tags: ['查驗'] }));
  assert.deepEqual(JSON.parse(raw), [
    { id: 'one', originalText: '原文', polishedText: '校正', photos: ['keep'], tags: ['查驗'] }, { id: 'two' },
  ]);
});

test('retaining a linked photo is idempotent and batch deletion only cleans matching library copies', async () => {
  let raw = JSON.stringify({ albums: [], photos: [{ id: 'keep', name: '既有照片' }] });
  let imports = 0;
  const removed = [];
  const library = load('siteImageLibrary', {
    '@react-native-async-storage/async-storage': {
      getItem: async () => raw,
      setItem: async (_, updated) => { raw = updated; },
    },
    './siteImageAssets': {
      saveImageAsset: async () => { imports++; return { width: 100, height: 100 }; },
      removeImageAsset: async (id) => { removed.push(id); },
    },
  });
  const input = { source: { uri: 'file:///photo.jpg' }, name: '工地照片', date: '2026-12-01',
    location: '', tags: '', projectAlbum: '工地', sourcePhoneAssetId: 'ios-original' };
  const [first, retry] = await Promise.all([library.importSiteImage(input), library.importSiteImage(input)]);
  assert.equal(imports, 1);
  assert.equal(first.added, true);
  assert.equal(retry.added, false);
  const savedId = first.catalog.photos[0].id;
  const result = await library.deleteSiteImages([savedId, savedId, 'ios-original']);
  assert.equal(result.removed, 1);
  assert.deepEqual(removed, [savedId]);
  assert.deepEqual(JSON.parse(raw).photos, [{ id: 'keep', name: '既有照片' }]);
});

test('photo export preserves supported files and cleans temporary JPEGs after a failed album save', async () => {
  const originals = [];
  const libraryWrites = [];
  const removed = [];
  const previewJpeg = 'file:///cache/album-copy.jpg';
  const album = load('photoLibrary', {
    'expo-file-system': { File: class {
      constructor(uri) { this.uri = uri; }
      get exists() { return true; }
      delete() { removed.push(this.uri); }
    } },
    'expo-image-manipulator': {
      SaveFormat: { JPEG: 'jpeg' },
      ImageManipulator: { manipulate(uri) {
        originals.push(uri);
        return { renderAsync: async () => ({ saveAsync: async () => ({ uri: previewJpeg }) }) };
      } },
    },
    'expo-media-library': { saveToLibraryAsync: async (uri) => {
      libraryWrites.push(uri);
      if (uri === previewJpeg) throw new Error('Save failed');
    } },
  });
  await album.savePhotoCopyToLibraryAsync('file:///photo.heic');
  await assert.rejects(album.savePhotoCopyToLibraryAsync('file:///old-photo.original'), /Save failed/);
  assert.deepEqual(originals, ['file:///old-photo.original']);
  assert.deepEqual(libraryWrites, ['file:///photo.heic', previewJpeg]);
  assert.deepEqual(removed, [previewJpeg]);
});
