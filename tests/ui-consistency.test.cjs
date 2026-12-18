/* global __dirname */
// 全 App 介面一致性：字的大小、圓角只用規定的幾種；「已複製」等提示用小提示。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');

function sourceFiles() {
  const files = [];
  const walk = dir => {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name);
      if (fs.statSync(full).isDirectory()) walk(full);
      else if (/\.tsx?$/.test(name) && !/\+api\.ts$/.test(name)) files.push(full);
    }
  };
  walk(path.join(root, 'app'));
  walk(path.join(root, 'components'));
  return files.filter(file => !/themed-text|parallax-scroll-view|hello-wave/.test(file));
}

/** 找出樣式物件裡直接寫數字的 fontSize／borderRadius */
function numericStyleValues(key) {
  const found = [];
  for (const file of sourceFiles()) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = node => {
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && key.test(node.name.text)
        && ts.isNumericLiteral(node.initializer) && ts.isObjectLiteralExpression(node.parent)) {
        const sizes = {};
        let dynamicSize = false;
        for (const prop of node.parent.properties) {
          if (!ts.isPropertyAssignment(prop) || !ts.isIdentifier(prop.name)) continue;
          if (!/^(width|height|minHeight|minWidth|maxWidth|maxHeight|size)$/.test(prop.name.text)) continue;
          if (ts.isNumericLiteral(prop.initializer)) sizes[prop.name.text] = Number(prop.initializer.text);
          else dynamicSize = true;
        }
        found.push({
          file: path.relative(root, file),
          line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          value: Number(node.initializer.text),
          circle: Object.values(sizes).some(size => Math.abs(size / 2 - Number(node.initializer.text)) <= 1),
          dynamicSize,
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return found;
}

test('font sizes use the shared iOS scale (big display numbers excepted)', () => {
  const allowed = new Set([8, 11, 12, 13, 15, 16, 17, 20, 22, 28, 34]);
  const wrong = numericStyleValues(/^fontSize$/)
    .filter(item => Number.isInteger(item.value) && item.value < 36 && !allowed.has(item.value));
  assert.deepEqual(wrong.map(item => `${item.file}:${item.line} fontSize ${item.value}`), []);
});

test('corner radii use 8 / 10 / 12 / 16 / 24 / 999 (circles and thin bars excepted)', () => {
  const allowed = new Set([8, 10, 12, 16, 24, 999]);
  const wrong = numericStyleValues(/^border(Top|Bottom)?(Left|Right|Start|End)?Radius$/)
    .filter(item => item.value > 3 && !item.circle && !item.dynamicSize && !allowed.has(item.value));
  assert.deepEqual(wrong.map(item => `${item.file}:${item.line} radius ${item.value}`), []);
});

test('copy confirmations use the small toast instead of a popup that needs 好', () => {
  const popups = [];
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(?:Alert\.alert|notify)\(\s*['`](已複製|複製成功)/g)) {
      popups.push(`${path.relative(root, file)}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
  assert.deepEqual(popups, []);
});

function loadToast() {
  const file = path.join(root, 'lib/toast.ts');
  const module = new Module(file);
  module.filename = file;
  const output = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    fileName: file,
  }).outputText;
  module._compile(output, file);
  return module.exports;
}

test('toast messages reach every listener, skip blank text and stay longer for longer text', () => {
  const { showToast, subscribeToast, toastDuration } = loadToast();
  const seen = [];
  const stop = subscribeToast(toast => seen.push(toast));
  showToast('已複製');
  showToast('   ');
  showToast('複製失敗，請再試一次', 'error');
  stop();
  showToast('不會收到');
  assert.deepEqual(seen.map(toast => [toast.message, toast.kind]), [['已複製', 'success'], ['複製失敗，請再試一次', 'error']]);
  assert.ok(seen[1].id > seen[0].id);
  assert.ok(toastDuration('已複製') < toastDuration('已複製錯誤紀錄，可以貼到 LINE 或 Email 傳給開發者'));
  assert.ok(toastDuration('很'.repeat(500)) <= 4500);
});
