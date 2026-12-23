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
          key: node.name.text,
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
    // 只有四個角都一樣的 borderRadius 才可能是圓形；上、下兩角（彈出面板）一定要用規定的值
    .filter(item => item.value > 3 && !item.circle && !(item.dynamicSize && item.key === 'borderRadius') && !allowed.has(item.value));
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

test('empty states say 還沒有… instead of 尚無 / 目前沒有', () => {
  const old = [];
  for (const file of sourceFiles()) {
    const lines = fs.readFileSync(file, 'utf8').split('\n');
    lines.forEach((line, index) => {
      if (/尚無/.test(line) || /(title|>|['`])\s*目前沒有(?!內建)/.test(line)) old.push(`${path.relative(root, file)}:${index + 1}`);
    });
  }
  assert.deepEqual(old, []);
});

test('home menu groups have 4 tiles each, with two short subtitle lines', () => {
  const source = fs.readFileSync(path.join(root, 'app/(tabs)/index.tsx'), 'utf8');
  const block = source.slice(source.indexOf('const MENU_GROUPS = ['), source.indexOf('const MENU_ITEMS'));
  const groups = block.split(/\{ title: '/).slice(1);
  assert.equal(groups.length, 4);
  // 中文字算 1 格、英數字和空白算半格；13 號字在 iPhone 兩欄卡片裡一行約 9 格，戶外模式約 8 格
  const width = text => [...text].reduce((sum, char) => sum + (/[\u0000-ÿ]/.test(char) ? 0.55 : 1), 0);
  for (const group of groups) {
    const subtitles = [...group.matchAll(/subtitle: '([^']*)'/g)].map(match => match[1]);
    assert.equal(subtitles.length, 4, group.slice(0, 12));
    for (const subtitle of subtitles) {
      const lines = subtitle.split('\\n');
      assert.equal(lines.length, 2, subtitle);
      for (const line of lines) assert.ok(width(line) <= 8, `${subtitle}：「${line}」太長`);
    }
  }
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

test('popup titles say what happened instead of 提示／錯誤／需要權限', () => {
  const vague = [];
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/(?:Alert\.alert|notify)\(\s*'(提示|錯誤|發生錯誤|需要權限)'/g)) {
      vague.push(`${path.relative(root, file)}:${text.slice(0, match.index).split('\n').length} ${match[1]}`);
    }
  }
  assert.deepEqual(vague, []);
});

test('pick-one buttons use the shared selected look (yellow outline), not a filled yellow button', () => {
  const filled = [];
  for (const file of sourceFiles()) {
    const text = fs.readFileSync(file, 'utf8');
    for (const match of text.matchAll(/variant=\{[^}]*===[^}]*\? 'primary' : 'secondary'\}/g)) {
      filled.push(`${path.relative(root, file)}:${text.slice(0, match.index).split('\n').length}`);
    }
  }
  assert.deepEqual(filled, []);
  const button = fs.readFileSync(path.join(root, 'components/ui/app-button.tsx'), 'utf8');
  assert.match(button, /selected\?: boolean/);
  assert.match(button, /AppTheme\.selectedBorder/);
});

test('full-screen windows close with the same round gray button, and 完成 sits top-left', () => {
  const workspace = fs.readFileSync(path.join(root, 'components/home/workspace.tsx'), 'utf8');
  assert.match(workspace, /style=\{s\.close\}/);
  assert.doesNotMatch(workspace, /先不要/);
  const styles = fs.readFileSync(path.join(root, 'components/home/workspace-styles.ts'), 'utf8');
  assert.match(styles, /close: AppStyles\.sheetCloseButton/);
  const guide = fs.readFileSync(path.join(root, 'app/guide.tsx'), 'utf8');
  assert.match(guide, /leftExtra=\{\s*<IosNavTextButton label="完成"/);
});

test('date fields show their title on the left, like 備註 and 樓層', () => {
  const create = fs.readFileSync(path.join(root, 'components/site/EntryCreateFields.tsx'), 'utf8');
  assert.match(create, /<Text style=\{styles\.label\}>\{dateLabel\}<\/Text>/);
  const edit = fs.readFileSync(path.join(root, 'components/site/EntryEditSheet.tsx'), 'utf8');
  assert.match(edit, /<View style=\{styles\.dateHeader\}>\s*<Text style=\{styles\.label\}>\{title\}<\/Text>/);
});

test('crowded button labels shrink to fit instead of ending in …', () => {
  const journal = fs.readFileSync(path.join(root, 'components/journal/JournalEditor.tsx'), 'utf8');
  assert.match(journal, /styles\.toolText[^>]*numberOfLines=\{1\}\s*adjustsFontSizeToFit/);
  const explore = fs.readFileSync(path.join(root, 'app/(tabs)/explore.tsx'), 'utf8');
  assert.equal((explore.match(/styles\.topActionText[\s\S]{0,140}?adjustsFontSizeToFit/g) || []).length, 3);
});
