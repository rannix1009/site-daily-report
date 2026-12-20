/* global __dirname */
// 現場翻譯：長的翻譯可以捲動、狀態字不寫進輸入框、免費次數用完不重複跳視窗。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'app/(tabs)/translate.tsx'), 'utf8');

test('long translations scroll instead of covering the language buttons', () => {
  assert.ok(/<ScrollView\s+style=\{styles\.resultScroll\}/.test(source), 'result area is a ScrollView');
  assert.ok(!source.includes("padding: 20, justifyContent: 'center' }}>"), 'old fixed result area is gone');
});

test('recording status is shown in the input but never saved into what was typed', () => {
  assert.ok(!/set(Engineer|Worker)Input\('(🎙️|⏳)/.test(source), 'status text is not written into the input');
  assert.ok(source.includes('const inputValue = voiceStatus ?? currentInput'), 'input shows the status while busy');
  assert.ok(source.includes('cleanDraftInput(draft.engineerInput)'), 'old drafts with status text are cleaned');
});

test('free-limit errors only show the 專業版 prompt, not a second error popup', () => {
  assert.ok(source.includes("import { isProLimitError } from '@/lib/proUpsell'"));
  assert.ok((source.match(/!isProLimitError\(err\)/g) || []).length >= 2, 'voice and text translation both skip the popup');
  assert.ok(source.includes('if (isProLimitError(error)) throw error;'), 'transcription keeps the limit error as is');
});

test('play button and back translation only show for a real translation', () => {
  assert.ok(source.includes('{isSuccessfulTranslation(foreignResult) && ('));
  assert.ok(source.includes('{isSuccessfulTranslation(chineseResult) && ('));
  assert.ok(source.includes("!value.includes('沒有聽清楚')"));
});

test('switching language keeps the Chinese already typed; deleting works on the web too', () => {
  const switchLang = source.slice(source.indexOf('const switchLang'), source.indexOf('const saveHistoryItems'));
  assert.ok(!switchLang.includes("setEngineerInput('')"), 'Chinese input is kept');
  assert.ok(switchLang.includes("setWorkerInput('')"), 'foreign input is cleared');
  assert.ok(source.includes('window.confirm('), 'web uses the browser confirm dialog');
});
