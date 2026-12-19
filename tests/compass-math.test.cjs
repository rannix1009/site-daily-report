const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const Module = require('node:module');

function load(name) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const loaded = new Module(filename, module);
  loaded.require = id => { throw new Error('Unexpected dependency ' + id); };
  const compilerOptions = { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 };
  loaded._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), { compilerOptions }).outputText, filename);
  return loaded.exports;
}

const compass = load('compassMath');

test('方位名稱和「北偏東」寫法', () => {
  assert.equal(compass.directionName(0), '北');
  assert.equal(compass.directionName(359), '北');
  assert.equal(compass.directionName(44), '東北');
  assert.equal(compass.directionName(-90), '西');
  assert.equal(compass.directionName(200), '南');
  assert.equal(compass.quadrantText(0), '正北');
  assert.equal(compass.quadrantText(359.6), '正北');
  assert.equal(compass.quadrantText(15), '北偏東 15°');
  assert.equal(compass.quadrantText(90), '正東');
  assert.equal(compass.quadrantText(135), '南偏東 45°');
  assert.equal(compass.quadrantText(210), '南偏西 30°');
  assert.equal(compass.quadrantText(300), '北偏西 60°');
});

test('指針走最短的路：359° 到 1° 只轉 2°', () => {
  assert.equal(compass.turnDelta(359, 1), 2);
  assert.equal(compass.turnDelta(1, 359), -2);
  assert.equal(compass.turnDelta(10, 190), 180);
  assert.equal(compass.turnDelta(720 + 5, 0), -5);
});

test('真北要有定位才有，沒有時退回磁北', () => {
  assert.deepEqual(compass.pickHeading({ trueHeading: 12.5, magHeading: 17, accuracy: 3 }, 'true'),
    { degrees: 12.5, reference: 'true', accuracy: 3 });
  assert.deepEqual(compass.pickHeading({ trueHeading: 12.5, magHeading: 17, accuracy: 3 }, 'magnetic'),
    { degrees: 17, reference: 'magnetic', accuracy: 3 });
  assert.equal(compass.pickHeading({ trueHeading: -1, magHeading: 17 }, 'true').reference, 'magnetic');
  assert.equal(compass.pickHeading({ trueHeading: -1, magHeading: -1 }, 'true'), null);
  assert.equal(compass.pickHeading({ trueHeading: 360, magHeading: 0 }, 'true').degrees, 0);
});

test('準確度提示和正對東西南北', () => {
  assert.equal(compass.accuracyNote(3), null);
  assert.equal(compass.accuracyNote(null), null);
  assert.match(compass.accuracyNote(2), /20～35°/);
  assert.equal(compass.accuracyNote(0), '方向不準');
  assert.equal(compass.cardinalHit(358.5), '北');
  assert.equal(compass.cardinalHit(91), '東');
  assert.equal(compass.cardinalHit(45), null);
});

test('複製的文字可以直接貼到 LINE', () => {
  const at = new Date(2026, 11, 19, 10, 5);
  assert.equal(compass.headingCopyText({ degrees: 44.6, reference: 'true', accuracy: 3 }, at),
    '2026/12/19 10:05 手機朝向 東北 45°（北偏東 45°，真北）');
  assert.equal(compass.headingCopyText({ degrees: 359.7, reference: 'magnetic', accuracy: 3 }, at),
    '2026/12/19 10:05 手機朝向 北 0°（正北，磁北）');
});
