const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(name, dependencies) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const module = new Module(filename);
  module.require = key => {
    assert.ok(key in dependencies, 'Unexpected dependency ' + key);
    return dependencies[key];
  };
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  module._compile(outputText, filename);
  return module.exports;
}

test('camera reads text-only drafts and preserves photos when updating their container path', async () => {
  const old = { version: 1, floorWorkItem: '安裝', projectName: 'Ａ棟' };
  let raw = JSON.stringify(old);
  const storage = { getItem: async () => raw, setItem: async (_, next) => { raw = next; } };
  const drafts = load('cameraReportDraft', {
    '@react-native-async-storage/async-storage': { default: storage },
    './persistentFiles': { currentMediaUri: uri => uri.replace('/old/', '/new/') },
  });
  assert.deepEqual(await drafts.loadCameraReportDraft(), { ...old, photos: [] });
  const photo = { id: '1', uri: '/old/photo.jpg', rawUri: '/old/raw.jpg', savedToAlbum: true };
  raw = JSON.stringify({ ...old, photos: [photo] });
  const draft = await drafts.loadCameraReportDraft();
  assert.deepEqual(draft.photos[0], { ...photo, uri: '/new/photo.jpg', rawUri: '/new/raw.jpg' });
  await drafts.saveCameraReportDraft(draft);
  assert.deepEqual(JSON.parse(raw), draft);
  raw = '{bad';
  await assert.rejects(drafts.loadCameraReportDraft());
  assert.equal(raw, '{bad');
});

test('pre-update snapshot survives later writes and a failed first read can be retried', async () => {
  const files = new Map();
  class Directory {
    constructor(...parts) { this.uri = parts.map(p => p.uri ?? p).join('/'); }
    create() {}
  }
  class File extends Directory {
    get exists() { return files.has(this.uri); }
    create() { files.set(this.uri, ''); }
    write(value) { files.set(this.uri, value); }
    text() { return files.get(this.uri); }
    delete() { files.delete(this.uri); }
    move(other) { const value = this.text(); this.delete(); this.uri = other.uri; this.write(value); }
  }
  let rows;
  const api = load('originalDataSnapshot', {
    'react-native': { Platform: { OS: 'ios' } },
    'expo-file-system': { File, Directory, Paths: { document: 'docs' } },
    '@react-native-async-storage/async-storage': { default: {
      getAllKeys: async () => ['dailyReports'],
      multiGet: async () => { if (!rows) throw new Error('read failed'); return rows; },
    } },
  });
  await assert.rejects(api.preserveOriginalRecords());
  assert.equal(files.size, 0);
  rows = [['dailyReports', '[{"photoUri":"file:///Documents/reportPhotos/old.jpg"}]']];
  await api.preserveOriginalRecords();
  const raw = await api.readOriginalRecordsForCleanup();
  assert.deepEqual(JSON.parse(raw).entries, rows);
  rows = [['dailyReports', '[]']];
  await api.preserveOriginalRecords();
  assert.equal(await api.readOriginalRecordsForCleanup(), raw);
  assert.equal(files.size, 1);
});

test('photo cleanup keeps shared photos and all files referenced by the original snapshot', async () => {
  const root = 'file:///new/Documents';
  const folder = root + '/reportPhotos';
  const uris = ['shared.jpg', 'original.jpg', 'discarded.jpg'].map(name => folder + '/' + name);
  const files = new Set(uris);
  class Directory {
    constructor(...parts) { this.uri = parts.join('/'); }
  }
  class File extends Directory {
    get exists() { return files.has(this.uri); }
    get name() { return this.uri.split('/').pop(); }
    get parentDirectory() { return new Directory(this.uri.slice(0, this.uri.lastIndexOf('/'))); }
    delete() { files.delete(this.uri); }
  }
  const api = load('persistentFiles', {
    'expo-file-system': { File, Directory, Paths: { document: root } },
    './originalDataSnapshot': { readOriginalRecordsForCleanup: async () => 'file:///old/Documents/reportPhotos/original.jpg' },
    '@react-native-async-storage/async-storage': { default: {
      getAllKeys: async () => ['memo'],
      multiGet: async () => [['memo', JSON.stringify({ photoUris: [uris[0]] })]],
    } },
  });
  await api.cleanupUnreferencedManagedMediaFiles(uris);
  assert.deepEqual([...files], uris.slice(0, 2));
});
