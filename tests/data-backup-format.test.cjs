const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relativePath) {
  const filename = path.resolve(__dirname, '..', relativePath);
  const module = new Module(filename);
  module.require = () => { throw new Error('unexpected import'); };
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return module.exports;
}

const format = load('lib/backup/format.ts');

const validManifest = () => ({
  format: 'site-daily-report-backup',
  version: 1,
  createdAt: '2026-12-15T01:30:00.000Z',
  app: { version: '1.0.15', platform: 'ios' },
  documentRoot: 'file:///var/mobile/Containers/Data/Application/OLD/Documents/',
  storage: [['@todo', '[{"photo":"file:///var/mobile/Containers/Data/Application/OLD/Documents/todoPhotos/a.jpg"}]']],
  files: [{ path: 'todoPhotos/a.jpg', size: 3 }, { path: 'recovery/before.json', size: 2 }],
});

test('the header round-trips the manifest length and rejects other files', () => {
  const header = format.encodeBackupHeader(1234);
  assert.equal(header.length, format.BACKUP_HEADER_BYTES);
  assert.equal(format.decodeBackupHeader(header), 1234);
  const pdf = new TextEncoder().encode('%PDF-1.7 something long');
  assert.throws(() => format.decodeBackupHeader(pdf), /不是工地管理的備份檔/);
});

test('a written backup can be read back byte for byte', () => {
  const manifest = validManifest();
  const manifestBytes = new TextEncoder().encode(JSON.stringify(manifest));
  const parts = [format.encodeBackupHeader(manifestBytes.length), manifestBytes, Uint8Array.of(1, 2, 3), Uint8Array.of(9, 8)];
  const file = Buffer.concat(parts.map((part) => Buffer.from(part)));
  assert.equal(file.length, format.expectedBackupLength(manifestBytes.length, manifest.files));

  const length = format.decodeBackupHeader(new Uint8Array(file.subarray(0, format.BACKUP_HEADER_BYTES)));
  const start = format.BACKUP_HEADER_BYTES;
  const parsed = format.parseBackupManifest(JSON.parse(new TextDecoder().decode(file.subarray(start, start + length))));
  assert.deepEqual(parsed.files, manifest.files);
  const data = file.subarray(start + length);
  assert.deepEqual([...data.subarray(0, 3)], [1, 2, 3]);
  assert.deepEqual([...data.subarray(3)], [9, 8]);
});

test('paths that could escape the Documents folder are refused', () => {
  for (const bad of ['../etc/passwd', '/abs/file', 'a/../../b', 'a//b', '.restore-staging/x', '%2E%2E/x',
    'photos/%2E%2E', 'photos/a%2Fb.jpg', 'a\\b', 'photos/%E0%A4%A', '']) {
    assert.equal(format.isSafeBackupPath(bad), false, bad);
  }
  for (const good of ['todoPhotos/a.jpg', 'siteImageLibrary/2026/%E5%B7%A5%E5%9C%B0.jpg', 'recovery/before.json']) {
    assert.equal(format.isSafeBackupPath(good), true, good);
  }
  const manifest = validManifest();
  manifest.files.push({ path: '../outside', size: 1 });
  assert.throws(() => format.parseBackupManifest(manifest), /檔案清單已損毀/);
});

test('manifests from other apps, newer versions or with bad data are refused', () => {
  assert.throws(() => format.parseBackupManifest({ ...validManifest(), format: 'other' }), /不是工地管理的備份檔/);
  assert.throws(() => format.parseBackupManifest({ ...validManifest(), version: 2 }), /較新版本/);
  assert.throws(() => format.parseBackupManifest({ ...validManifest(), storage: [['key', 3]] }), /資料區段已損毀/);
  const duplicated = validManifest();
  duplicated.files.push({ path: 'todoPhotos/a.jpg', size: 3 });
  assert.throws(() => format.parseBackupManifest(duplicated), /重複/);
  assert.throws(() => format.parseBackupManifest({ ...validManifest(), files: [{ path: 'a.jpg', size: -1 }] }), /檔案清單已損毀/);
});

test('saved file paths are moved to the new Documents folder', () => {
  const manifest = validManifest();
  const newRoot = 'file:///var/mobile/Containers/Data/Application/NEW/Documents/';
  const value = format.rewriteDocumentRoot(manifest.storage[0][1], manifest.documentRoot, newRoot);
  assert.ok(value.includes('/NEW/Documents/todoPhotos/a.jpg'));
  assert.ok(!value.includes('/OLD/'));
  assert.equal(format.rewriteDocumentRoot('no paths here', manifest.documentRoot, newRoot), 'no paths here');
  // Same phone: nothing changes.
  assert.equal(format.rewriteDocumentRoot(manifest.storage[0][1], manifest.documentRoot, manifest.documentRoot), manifest.storage[0][1]);
});

test('file names and sizes are readable', () => {
  assert.equal(format.backupFileName(new Date(2026, 11, 5, 8, 3)), '工地管理備份-20261205-0803.sitebackup');
  assert.equal(format.formatBytes(512), '1 KB');
  assert.equal(format.formatBytes(5 * 1024 * 1024), '5.0 MB');
  assert.equal(format.formatBytes(3 * 1024 * 1024 * 1024), '3.00 GB');
});
