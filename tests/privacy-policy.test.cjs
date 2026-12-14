const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = new Map();

/** Loads a TypeScript file, resolving '@/…' and relative imports to other project files. */
function load(relativePath) {
  const filename = path.resolve(root, relativePath);
  if (cache.has(filename)) return cache.get(filename);
  const module = new Module(filename);
  cache.set(filename, module.exports);
  module.require = (dependency) => {
    const target = dependency.startsWith('@/')
      ? dependency.slice(2)
      : path.relative(root, path.resolve(path.dirname(filename), dependency));
    if (!dependency.startsWith('@/') && !dependency.startsWith('.')) throw new Error('unexpected import ' + dependency);
    return load(target + '.ts');
  };
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  cache.set(filename, module.exports);
  return module.exports;
}

const policy = load('constants/privacy-policy.ts');
const support = load('constants/support.ts');
const policyPage = load('app/privacy-policy+api.ts');
const supportPage = load('app/support+api.ts');

test('the hosted policy page renders every section and names OpenAI', async () => {
  const response = policyPage.GET();
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  for (const section of policy.PRIVACY_POLICY_SECTIONS) {
    assert.ok(html.includes(section.heading), section.heading);
  }
  assert.ok(html.includes('OpenAI'));
  assert.ok(html.includes(policy.PRIVACY_POLICY_EFFECTIVE_DATE));
  assert.ok(!/<script/i.test(html));
});

test('the policy names a contact email', () => {
  assert.match(policy.PRIVACY_CONTACT_EMAIL, /^[^@\s]+@[^@\s]+\.[^@\s]+$/);
  assert.ok(policy.privacyContactText().includes(policy.PRIVACY_CONTACT_EMAIL));
});

test('the support page has contact details, every question and a policy link', async () => {
  const response = supportPage.GET();
  assert.match(response.headers.get('content-type'), /text\/html/);
  const html = await response.text();
  assert.ok(html.includes(`mailto:${support.SUPPORT_EMAIL}`));
  for (const item of support.SUPPORT_FAQ) assert.ok(html.includes(item.question), item.question);
  assert.ok(html.includes('href="/privacy-policy"'));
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
