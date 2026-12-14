const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(relativePath, resolveDependency = () => { throw new Error('unexpected import'); }) {
  const filename = path.resolve(__dirname, '..', relativePath);
  const module = new Module(filename);
  module.require = resolveDependency;
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return module.exports;
}

const policy = load('constants/privacy-policy.ts');
const page = load('app/privacy-policy+api.ts', (dependency) => {
  assert.equal(dependency, '@/constants/privacy-policy');
  return policy;
});

test('the hosted policy page renders every section and names OpenAI', async () => {
  const response = page.GET();
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  for (const section of policy.PRIVACY_POLICY_SECTIONS) {
    assert.ok(html.includes(section.heading), section.heading);
  }
  assert.ok(html.includes('OpenAI'));
  assert.ok(html.includes(policy.PRIVACY_POLICY_EFFECTIVE_DATE));
  assert.ok(!/<script/i.test(html));
});

test('the consent summary lists what is sent to the AI service', () => {
  const { sentItems, notes } = policy.AI_CONSENT_SUMMARY;
  assert.ok(sentItems.length >= 3);
  assert.ok(notes.some((note) => note.includes('撤回')));
});

test('every section has a heading', () => {
  for (const section of policy.PRIVACY_POLICY_SECTIONS) assert.ok(section.heading.trim());
});
