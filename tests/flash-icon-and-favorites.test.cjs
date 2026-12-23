// 全 App 的閃電圖示統一用首頁「快速輸入」那一個（Ionicons flash，實心），
// 「自訂常用功能」排成和首頁一樣的方塊（手機兩欄、iPad 四欄，由左到右、由上到下）。
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const read = (relative) => fs.readFileSync(path.join(root, relative), 'utf8');

function compile(relative) {
  const filename = path.join(root, relative);
  const module = new Module(filename);
  module.require = (name) => { throw new Error('unexpected import ' + name); };
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return module.exports;
}

function sourceFiles(dir) {
  return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const relative = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(tsx?|txt|html)$/.test(entry.name) ? [relative] : [];
  });
}
// 註解不算，只看畫面上真的會出現的程式
const withoutComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/^\s*\*.*$/gm, '');

test('全 App 只用首頁快速輸入的實心閃電：沒有 flash-outline，也沒有 ⚡ 表情符號', () => {
  const home = read('app/(tabs)/index.tsx');
  assert.match(home, /title: '快速輸入', subtitle: '[^']*', icon: 'flash'/, '首頁快速輸入用的是 Ionicons 的 flash');
  const files = [...sourceFiles('app'), ...sourceFiles('components'), 'assets/pdf-editor/editor.txt', 'assets/pdf-editor/editor.html'];
  for (const file of files) {
    const code = withoutComments(read(file));
    assert.ok(!code.includes('flash-outline'), file + ' 還有空心閃電 flash-outline');
    assert.ok(!code.includes('⚡'), file + ' 還有 ⚡ 表情符號');
  }
  // 表單編輯器（網頁）用同一個圖示的形狀，從 App 內建的 Ionicons 字型取出
  const editor = read('assets/pdf-editor/editor.txt');
  assert.match(editor, /const flashPath = 'M309 18Q318 14 326\.5 19/);
  assert.match(read('assets/pdf-editor/editor.html'), /\.quick-fill \.flash-icon\{width:21px;height:21px;fill:var\(--accent\)\}/);
  assert.match(read('components/site/TodoSettingsSheet.tsx'), /新增待辦 → <Ionicons name="flash"/);
});

test('自訂常用功能的方塊排法和首頁一樣：由左到右、由上到下', () => {
  const grid = compile('lib/favoriteGrid.ts');
  assert.equal(grid.favoriteColumns(390), 2, '手機兩欄');
  assert.equal(grid.favoriteColumns(820), 4, 'iPad 四欄');
  // 兩欄時：第 1、2 個在第一排，第 3 個換到第二排最左邊
  assert.deepEqual(grid.gridSlot(0, 2, 150, 134), { x: 0, y: 0 });
  assert.deepEqual(grid.gridSlot(1, 2, 150, 134), { x: 162, y: 0 });
  assert.deepEqual(grid.gridSlot(2, 2, 150, 134), { x: 0, y: 146 });
  assert.deepEqual(grid.gridSlot(5, 4, 100, 134), { x: 112, y: 146 });
  // 拖到哪裡就排到哪一格，拖出範圍停在最前或最後
  assert.equal(grid.slotAt(160, 0, 4, 2, 150, 134), 1);
  assert.equal(grid.slotAt(0, 150, 4, 2, 150, 134), 2);
  assert.equal(grid.slotAt(170, 150, 4, 2, 150, 134), 3);
  assert.equal(grid.slotAt(-80, -80, 4, 2, 150, 134), 0);
  assert.equal(grid.slotAt(900, 900, 5, 2, 150, 134), 4, '最後一排只有一個時，停在最後一個');
  assert.deepEqual(grid.moveId(['a', 'b', 'c', 'd'], 'a', 3), ['b', 'c', 'd', 'a']);
  assert.deepEqual(grid.moveId(['a', 'b', 'c', 'd'], 'd', 0), ['d', 'a', 'b', 'c']);
  const same = ['a', 'b'];
  assert.equal(grid.moveId(same, 'a', 0), same);
  assert.equal(grid.gridHeight(5, 2, 134), 3 * 134 + 2 * 12);
  assert.equal(grid.gridHeight(0, 2, 134), 0);

  const workspace = read('components/home/workspace.tsx');
  assert.match(workspace, /const basis = favoriteColumns\(width\) === 4 \? '23\.5%' : '48%';/, '首頁也用同一個欄數規則');
  assert.match(workspace, /<FavoriteGrid items=\{chosen\} columns=\{columns\}/);
  assert.match(workspace, /<AddableGrid items=\{others\} columns=\{columns\}/);
  assert.match(workspace, /下面的排列就是首頁的樣子：由左到右、由上到下。/);
  assert.ok(!workspace.includes('DraggableSettingsRow'), '不再是上下一列一列的清單');
  const component = read('components/home/favorite-grid.tsx');
  assert.match(component, /\.activateAfterLongPress\(220\)/, '長按才拖，平常照樣可以捲動');
  assert.match(component, /order\.value = moveId\(order\.value, id, target\);/, '拖過去時其他方塊即時讓位');
  assert.match(component, /scrollTo\(scrollRef, 0, next, false\)/, '拖到邊緣會自動捲動');
  assert.match(component, /<Ionicons name=\{item\.icon as IconName\} size=\{23\} color=\{c\.primaryFill\} \/>/, '圖示和首頁方塊一樣');
});
