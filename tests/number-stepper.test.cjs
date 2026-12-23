const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (file) => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');

test('樓層、完成進度、材料編號、百分比共用同一個數字調整列', () => {
  const fast = read('components/FastInputPanel.tsx');
  const camera = read('app/(tabs)/explore.tsx');
  const percent = read('components/site/PercentControl.tsx');
  for (const [name, source] of [['快速輸入', fast], ['相機回報', camera]]) {
    assert.doesNotMatch(source, /function CodeStepper|<CodeStepper/, `${name}不再自己畫一份`);
    assert.match(source, /import \{ NumberStepper \} from '@\/components\/site\/NumberStepper';/, name);
    assert.match(source, /label=\{floorRangeMode === 'single' \? '樓層' : '起'\}/, `${name}：單號時寫「樓層」`);
    assert.match(source, /會寫入：\{progressText\}/, `${name}：完成進度先顯示會寫入什麼`);
  }
  assert.match(percent, /<NumberStepper label="%數"/);
});

test('數字調整列：名稱不限寬度，放不下時按鈕換行，文字不會擠在一起', () => {
  const stepper = read('components/site/NumberStepper.tsx');
  const style = (name) => stepper.match(new RegExp(`\\n  ${name}: (\\{[^}]*\\}|\\{[\\s\\S]*?\\n  \\})`))?.[1] ?? '';
  assert.match(style('top'), /flexWrap: 'wrap'/);
  assert.match(style('buttons'), /marginLeft: 'auto'/, '換行後按鈕靠右');
  assert.doesNotMatch(style('label'), /width:/, '名稱不固定寬度，字放大也不會被切掉');
  assert.match(style('label'), /flexShrink: 0/);
  assert.match(style('value'), /fontSize: 17/, '數字用大字，和名稱分得開');
  assert.match(stepper, /accessibilityLabel=\{`\$\{label\} \$\{step > 0 \? '加' : '減'\} \$\{Math\.abs\(step\)\}`\}/);
});
