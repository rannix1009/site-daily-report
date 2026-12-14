/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '../lib/appUpdateNotice.ts'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const logic = {};
runInNewContext(outputText, { exports: logic });
const { getAppUpdateNotice } = logic;

const embeddedState = {
  currentlyRunning: { updateId: 'embedded', isEmbeddedLaunch: true, isEmergencyLaunch: false },
  isUpdatePending: false,
  isDownloading: false,
  isRestarting: false,
  isStartupProcedureRunning: false,
};

test('prompts only after a distinct update has downloaded and is ready to apply', () => {
  const candidate = { type: 'new', updateId: 'new-update' };
  const ready = { ...embeddedState, downloadedUpdate: candidate, isUpdatePending: true };
  assert.equal(getAppUpdateNotice(ready, true)?.kind, 'downloaded');
  assert.equal(getAppUpdateNotice(ready, true)?.id, candidate.updateId);
  assert.equal(getAppUpdateNotice({ ...ready, isDownloading: true }, true), undefined);
  assert.equal(getAppUpdateNotice({ ...ready, isUpdatePending: false }, true), undefined);
  assert.equal(getAppUpdateNotice({ ...ready, downloadedUpdate: undefined }, true), undefined);
  assert.equal(getAppUpdateNotice({ ...ready, downloadedUpdate: { type: 'rollback' } }, true), undefined);
});

test('an update already applied at startup can be announced without asking for another restart', () => {
  const running = {
    ...embeddedState,
    currentlyRunning: { updateId: 'current-update', isEmbeddedLaunch: false, isEmergencyLaunch: false },
    downloadedUpdate: { type: 'new', updateId: 'current-update' },
    isUpdatePending: true,
  };
  assert.equal(getAppUpdateNotice(running, true)?.kind, 'applied');
  assert.equal(getAppUpdateNotice(running, false), undefined);
  assert.equal(getAppUpdateNotice({ ...running, isStartupProcedureRunning: true }, true), undefined);
  assert.equal(getAppUpdateNotice({ ...running, isRestarting: true }, true), undefined);
  const recovery = { ...running, currentlyRunning: { ...running.currentlyRunning, isEmergencyLaunch: true } };
  assert.equal(getAppUpdateNotice(recovery, true), undefined);
});
