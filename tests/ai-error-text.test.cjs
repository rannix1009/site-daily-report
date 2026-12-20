/* global __dirname */
// AI 失敗時的說明用看得懂的中文；免費次數用完不重複跳視窗；編輯照片的副本也算張數。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

function loadAiErrorText() {
  const { outputText } = ts.transpileModule(read('lib/aiErrorText.ts'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
  });
  const module = { exports: {} };
  new Function('module', 'exports', outputText)(module, module.exports);
  return module.exports;
}

test('AI error messages are plain Chinese, never OpenAI / Proxy / API key', () => {
  const { explainAiError } = loadAiErrorText();
  const cases = [
    new Error('proxy_not_configured'),
    new Error('Incorrect API key provided'),
    new Error('GPT Error: 401'),
    new Error('GPT Error: 429'),
    new Error('insufficient_quota'),
    new Error('Request failed 504 timed out'),
    new Error('Network request failed'),
    new Error('Something odd happened'),
  ];
  for (const error of cases) {
    const text = explainAiError(error);
    assert.ok(/[\u3400-\u9fff]/u.test(text), text);
    assert.ok(!/OpenAI|Proxy|OPENAI_API_KEY|Expo Go|帳戶餘額/.test(text.split('\n')[0]), text);
  }
  assert.equal(explainAiError(new Error('Network request failed')), '網路連線失敗，請確認手機有網路。');
  assert.equal(explainAiError(new Error('沒有產生錄音檔')), '沒有產生錄音檔');
});

test('home, forms, translate and weekly report all use the shared message', () => {
  for (const file of ['app/(tabs)/index.tsx', 'app/(tabs)/forms.tsx', 'app/(tabs)/translate.tsx', 'app/(tabs)/summary_report.tsx']) {
    const source = read(file);
    assert.ok(source.includes("import { explainAiError } from '@/lib/aiErrorText'"), file);
    assert.ok(!/AI Proxy|OpenAI 額度/.test(source), file + ' has no technical error text');
  }
});

test('weekly report: when the free AI uses are gone, only the 專業版 prompt shows', () => {
  const source = read('app/(tabs)/summary_report.tsx');
  const catchBlock = source.slice(source.indexOf('if (controller.signal.aborted)'), source.indexOf("Alert.alert('無法產生報告'"));
  assert.ok(catchBlock.includes('isProLimitError(error)'));
});

test('saving an edited photo copy counts toward the free photo limit', () => {
  assert.ok(/export function saveEditedSiteImage\([^)]*maxPhotos\?: number\)/.test(read('lib/siteImageLibrary.ts')));
  const screen = read('app/(tabs)/image_library.tsx');
  assert.ok(screen.includes('saveEditedSiteImage(editor.photo, result, maxPhotos)'));
});
