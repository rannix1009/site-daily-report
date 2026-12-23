// Runs lib/backup/dataBackup.ts against a small fake of expo-file-system backed
// by Node's fs, to check a full export → restore round trip and the rollback.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL, fileURLToPath } = require('node:url');
const Module = require('node:module');
const ts = require('typescript');

// ---- fake expo-file-system -------------------------------------------------
const roots = { document: '', cache: '' };
const toUri = (part) => (typeof part === 'string' ? part : part.uri);
function joinUri(parts) {
  const [first, ...rest] = parts.map(toUri);
  return rest.reduce((uri, part) => uri.replace(/\/+$/, '') + '/' + part.replace(/^\/+/, ''), first);
}
class FakeFile {
  constructor(...parts) { this.uri = joinUri(parts).replace(/\/+$/, ''); }
  get fsPath() { return fileURLToPath(this.uri); }
  get name() { return path.basename(this.uri); }
  get exists() { return fs.existsSync(this.fsPath) && fs.statSync(this.fsPath).isFile(); }
  get size() { return fs.statSync(this.fsPath).size; }
  create() {
    if (fs.existsSync(this.fsPath)) throw new Error('exists: ' + this.fsPath);
    fs.writeFileSync(this.fsPath, Buffer.alloc(0));
  }
  delete() { fs.rmSync(this.fsPath); }
  move(destination) {
    const target = destination instanceof FakeDirectory ? path.join(destination.fsPath, this.name) : destination.fsPath;
    fs.renameSync(this.fsPath, target);
    this.uri = pathToFileURL(target).href;
  }
  open() {
    const fd = fs.openSync(this.fsPath, 'r+');
    let position = 0;
    return {
      readBytes(length) {
        const buffer = Buffer.alloc(length);
        const read = fs.readSync(fd, buffer, 0, length, position);
        position += read;
        return new Uint8Array(buffer.subarray(0, read));
      },
      writeBytes(bytes) { position += fs.writeSync(fd, bytes, 0, bytes.length, position); },
      get offset() { return position; },
      set offset(value) { position = value; },
      close() { fs.closeSync(fd); },
    };
  }
}
class FakeDirectory {
  constructor(...parts) { this.uri = joinUri(parts).replace(/\/*$/, '/'); }
  get fsPath() { return fileURLToPath(this.uri); }
  get name() { return path.basename(this.fsPath); }
  get exists() { return fs.existsSync(this.fsPath) && fs.statSync(this.fsPath).isDirectory(); }
  create(options = {}) {
    if (this.exists && options.idempotent) return;
    fs.mkdirSync(this.fsPath, { recursive: Boolean(options.intermediates) });
  }
  delete() { fs.rmSync(this.fsPath, { recursive: true }); }
  list() {
    return fs.readdirSync(this.fsPath, { withFileTypes: true }).map((entry) => {
      const uri = pathToFileURL(path.join(this.fsPath, entry.name)).href;
      return entry.isDirectory() ? new FakeDirectory(uri) : new FakeFile(uri);
    });
  }
  move(destination) {
    // Unix behaviour, like expo-file-system: into an existing folder, keeping the name.
    const target = destination.exists ? path.join(destination.fsPath, this.name) : destination.fsPath;
    fs.renameSync(this.fsPath, target);
    this.uri = pathToFileURL(target).href + '/';
  }
}
const Paths = {
  get document() { return new FakeDirectory(pathToFileURL(roots.document).href); },
  get cache() { return new FakeDirectory(pathToFileURL(roots.cache).href); },
  availableDiskSpace: 1e12,
};

// ---- other fakes ------------------------------------------------------------
const storage = new Map();
const storageControl = { failNextMultiSet: false };
const AsyncStorage = {
  async getAllKeys() { return [...storage.keys()]; },
  async multiGet(keys) { return keys.map((key) => [key, storage.has(key) ? storage.get(key) : null]); },
  async multiSet(pairs) {
    if (storageControl.failNextMultiSet) { storageControl.failNextMultiSet = false; throw new Error('disk full'); }
    for (const [key, value] of pairs) storage.set(key, value);
  },
  async clear() { storage.clear(); },
};
let pickedUri = null;
const fakes = {
  '@react-native-async-storage/async-storage': { __esModule: true, default: AsyncStorage },
  'expo-constants': { __esModule: true, default: { expoConfig: { version: '1.0.15' } } },
  'expo-document-picker': { getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: pickedUri }] }) },
  'expo-file-system': { File: FakeFile, Directory: FakeDirectory, Paths },
  'expo-sharing': { isAvailableAsync: async () => true, shareAsync: async () => {} },
  'react-native': { Platform: { OS: 'ios' } },
  '../coalescedStorage': { flushBeforeTransfer: async () => {} },
  '../appReload': { reloadApp: async () => {} },
};

function compile(filename, resolve) {
  const module = new Module(filename);
  module.require = resolve;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText, filename);
  return module.exports;
}
const libDir = path.resolve(__dirname, '../lib/backup');
const format = compile(path.join(libDir, 'format.ts'), () => { throw new Error('unexpected import'); });
const backup = compile(path.join(libDir, 'dataBackup.ts'), (name) => {
  if (name === '../projects') return compile(path.join(libDir, '../projects.ts'), () => { throw new Error('unexpected import'); });
  if (name === './format') return format;
  if (fakes[name]) return fakes[name];
  throw new Error('unexpected import ' + name);
});

// ---- helpers ------------------------------------------------------------------
function makePhone(label) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `sdr-${label}-`));
  const document = path.join(base, 'Documents');
  const cache = path.join(base, 'Caches');
  fs.mkdirSync(document);
  fs.mkdirSync(cache);
  return { document, cache };
}
function usePhone(phone) { roots.document = phone.document; roots.cache = phone.cache; }
function write(root, relative, content) {
  fs.mkdirSync(path.dirname(path.join(root, relative)), { recursive: true });
  fs.writeFileSync(path.join(root, relative), content);
}
function snapshot(root) {
  const out = {};
  const walk = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full, prefix + entry.name + '/');
      else out[prefix + entry.name] = fs.readFileSync(full).toString('hex');
    }
  };
  walk(root, '');
  return out;
}
const noProgress = () => {};
const photo = Buffer.from(Array.from({ length: 3 * 1024 * 1024 + 17 }, (_, i) => (i * 31) % 256));

let oldPhone;
let newPhone;
beforeEach(() => {
  storage.clear();
  oldPhone = makePhone('old');
  newPhone = makePhone('new');
  usePhone(oldPhone);
  write(oldPhone.document, 'todoPhotos/a.jpg', photo);
  write(oldPhone.document, 'recovery/before.json', '{"version":1}');
  write(oldPhone.document, 'siteImageLibrary/2026/12/b.png', 'png-bytes');
  write(oldPhone.document, '.hidden/skip.txt', 'not backed up');
  const oldRoot = Paths.document.uri;
  storage.set('@todos', JSON.stringify([{ photo: oldRoot + 'todoPhotos/a.jpg' }]));
  storage.set('@settings', '{"vocabulary":"TC1"}');
});

async function exportAndMoveToNewPhone() {
  const created = await backup.createBackup(noProgress);
  assert.equal(created.fileCount, 3);
  // "AirDrop" the backup to the new phone.
  usePhone(newPhone);
  pickedUri = pathToFileURL(path.join(newPhone.cache, 'picked.sitebackup')).href;
  fs.copyFileSync(created.file.fsPath, fileURLToPath(pickedUri));
  storage.clear();
  storage.set('@todos', '[]');
  storage.set('@new-phone-only', 'x');
  write(newPhone.document, 'todoPhotos/other.jpg', 'new phone photo');
  write(newPhone.document, '.keep/me', 'hidden stays');
}

test('a backup restores every file and record on another phone', async () => {
  await exportAndMoveToNewPhone();
  const picked = await backup.pickBackup();
  assert.equal(picked.manifest.files.length, 3);
  await backup.restoreBackup(picked, noProgress);

  const files = snapshot(newPhone.document);
  assert.deepEqual(Object.keys(files).sort(), [
    '.keep/me', 'recovery/before.json', 'siteImageLibrary/2026/12/b.png', 'todoPhotos/a.jpg',
  ]);
  assert.equal(files['todoPhotos/a.jpg'], photo.toString('hex'));
  assert.deepEqual([...storage.keys()].sort(), ['@settings', '@todos']);
  const newRoot = Paths.document.uri;
  assert.deepEqual(JSON.parse(storage.get('@todos')), [{ photo: newRoot + 'todoPhotos/a.jpg' }]);
  assert.equal(fs.existsSync(fileURLToPath(pickedUri)), false, 'the picked copy is cleaned up');
  assert.equal(fs.existsSync(path.join(newPhone.document, '.restore-staging')), false);
  assert.equal(fs.existsSync(path.join(newPhone.document, '.restore-previous')), false);
});

test('the Pro status and usage counts stay with each phone', async () => {
  storage.set('@site_pro_subscription_v1', '{"status":"pro"}');
  storage.set('@site_ai_costs_v1', '{"month":{}}');
  storage.set('@site_usage_quota_v1', '{"ai":3}');
  const created = await backup.createBackup(noProgress);
  usePhone(newPhone);
  pickedUri = pathToFileURL(path.join(newPhone.cache, 'picked.sitebackup')).href;
  fs.copyFileSync(created.file.fsPath, fileURLToPath(pickedUri));
  storage.clear();
  storage.set('@site_ai_costs_v1', '{"today":{}}');
  storage.set('@site_usage_quota_v1', '{"ai":1}');
  const picked = await backup.pickBackup();
  assert.ok(picked.manifest.storage.every(([key]) => !key.startsWith('@site_pro_') && !key.startsWith('@site_usage_') && key !== '@site_ai_costs_v1'),
    'the backup file has no Pro status or usage counts');
  await backup.restoreBackup(picked, noProgress);
  assert.equal(storage.get('@site_ai_costs_v1'), '{"today":{}}');
  assert.equal(storage.get('@site_usage_quota_v1'), '{"ai":1}', 'the new phone keeps its own usage');
  assert.equal(storage.has('@site_pro_subscription_v1'), false, 'Pro status is not copied from the old phone');
  assert.equal(storage.get('@settings'), '{"vocabulary":"TC1"}');
});

test('if saving the records fails, the phone keeps its current data', async () => {
  await exportAndMoveToNewPhone();
  const beforeFiles = snapshot(newPhone.document);
  const beforeStorage = new Map(storage);
  const picked = await backup.pickBackup();
  storageControl.failNextMultiSet = true;
  await assert.rejects(backup.restoreBackup(picked, noProgress), /disk full/);
  assert.deepEqual(snapshot(newPhone.document), beforeFiles);
  assert.deepEqual(storage, beforeStorage);
});

test('a truncated backup is refused before anything changes', async () => {
  await exportAndMoveToNewPhone();
  const pickedPath = fileURLToPath(pickedUri);
  fs.truncateSync(pickedPath, fs.statSync(pickedPath).size - 10);
  const beforeFiles = snapshot(newPhone.document);
  await assert.rejects(backup.pickBackup(), /不完整/);
  assert.deepEqual(snapshot(newPhone.document), beforeFiles);
  assert.equal(fs.existsSync(pickedPath), false);
});

test('多工地備份檢查與還原，拒絕孤立的工地資料', async () => {
  const key = '@sdr/site/north/@site_daily_report/report/v1/r1';
  storage.set(key, JSON.stringify({schema:1,data:{id:'r1',snapshot:{},draft:{}}}));
  assert.throws(() => backup.backupCounts([...storage]), /所屬工地/);
  storage.set('@sdr/projects/v1', JSON.stringify({active:'north',sites:[
    {id:'original',name:'原工地',archived:true},{id:'north',name:'北區',archived:false},
  ]}));
  await exportAndMoveToNewPhone();
  const picked = await backup.pickBackup();
  assert.deepEqual(backup.backupCounts(picked.manifest.storage), {sites:2,reports:1,drafts:1,unreadable:0});
  assert.equal(backup.backupCounts([['@site_daily_report/report/v1/r1','{']]).unreadable,1);
  assert.throws(() => format.parseBackupManifest({...picked.manifest,storage:[['a','1'],['a','2']]}), /重複/);
  await backup.restoreBackup(picked, noProgress);
  assert.equal(JSON.parse(storage.get('@sdr/projects/v1')).active,'north');
  assert.equal(JSON.parse(storage.get(key)).data.id,'r1');
});

test('只搬走部分舊檔案時發生錯誤，已搬走及未搬走的舊檔案都留下', async () => {
  await exportAndMoveToNewPhone();
  const picked = await backup.pickBackup();
  write(newPhone.document,'first/save.txt','A');
  write(newPhone.document,'last/save.txt','B');
  const files = snapshot(newPhone.document);
  const saved = new Map(storage);
  const move = FakeDirectory.prototype.move;
  let moved = 0;
  FakeDirectory.prototype.move = function (destination) {
    if (destination.name === '.restore-previous' && ++moved === 2) throw new Error('interrupted');
    move.call(this, destination);
  };
  try { await assert.rejects(backup.restoreBackup(picked,noProgress),/interrupted/); }
  finally { FakeDirectory.prototype.move = move; }
  assert.deepEqual(snapshot(newPhone.document),files);
  assert.deepEqual(storage,saved);
});
