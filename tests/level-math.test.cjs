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

const level = load('levelMath');
const G = 9.81;
const rad = degrees => degrees * Math.PI / 180;
const close = (actual, expected, message) => assert.ok(Math.abs(actual - expected) < 0.01, `${message}: ${actual} ≠ ${expected}`);

test('平放：iPhone 與 Android 的重力方向統一後都算成水平', () => {
  const ios = level.downVector({ x: 0, y: 0, z: -G }, 'ios');
  const android = level.downVector({ x: 0, y: 0, z: G }, 'android');
  for (const key of ["x", "y", "z"]) close(android[key], ios[key], key);
  assert.equal(level.levelMode(ios, 'standing'), 'flat');
  const reading = level.readLevel(ios, 'flat');
  assert.equal(reading.level, true);
  close(reading.tilt, 0, 'tilt');
});

test('平放：右邊低時氣泡往左跑，上緣低時氣泡往下跑', () => {
  const right = level.readLevel({ x: G * Math.sin(rad(2)), y: 0, z: -G * Math.cos(rad(2)) }, 'flat');
  close(right.x, 2, '左右');
  assert.ok(right.bubble.x < 0);
  assert.equal(right.level, false);
  const top = level.readLevel({ x: 0, y: G * Math.sin(rad(3)), z: -G * Math.cos(rad(3)) }, 'flat');
  close(top.y, 3, '前後');
  assert.ok(top.bubble.y > 0);
  const steep = level.readLevel({ x: G * Math.sin(rad(30)), y: 0, z: -G * Math.cos(rad(30)) }, 'flat');
  assert.ok(Math.hypot(steep.bubble.x, steep.bubble.y) <= 1.000001, '氣泡不會跑出圓框');
});

test('立起：直放、斜放與橫放都量和最近的水平差幾度', () => {
  const upright = { x: 0, y: -G, z: 0 };
  assert.equal(level.levelMode(upright, 'flat'), 'standing');
  const straight = level.readLevel(upright, 'standing');
  close(straight.angle, 0, '直放');
  assert.equal(straight.level, true);
  const tilted = level.readLevel({ x: G * Math.sin(rad(1.5)), y: -G * Math.cos(rad(1.5)), z: 0 }, 'standing');
  close(tilted.angle, 1.5, '斜放');
  close(tilted.horizon, -1.5, '水平線');
  const sideways = level.readLevel({ x: G * Math.sin(rad(91)), y: -G * Math.cos(rad(91)), z: 0 }, 'standing');
  close(sideways.angle, 1, '橫放');
  close(sideways.upright, -90, '文字轉正');
  close(sideways.horizon, -91, '橫放水平線');
});

test('平放和立起之間的角度維持原本模式，不會一直跳', () => {
  const between = { x: 0, y: -G * Math.sin(rad(40)), z: -G * Math.cos(rad(40)) };
  assert.equal(level.levelMode(between, 'flat'), 'flat');
  assert.equal(level.levelMode(between, 'standing'), 'standing');
});

test('歸零後同樣的擺放讀成 0 度，校正值可存可讀', () => {
  const surface = { x: G * Math.sin(rad(0.8)), y: G * Math.sin(rad(-0.4)), z: -G };
  const calibration = level.zeroCalibration(surface, 'flat', level.EMPTY_CALIBRATION);
  assert.equal(level.isCalibrated(calibration), true);
  const reading = level.readLevel(surface, 'flat', calibration);
  close(reading.x, 0, 'x');
  close(reading.y, 0, 'y');
  assert.deepEqual(level.parseCalibration(JSON.parse(JSON.stringify(calibration))), calibration);
  assert.deepEqual(level.parseCalibration({ flatX: 'x', flatY: 99, standing: null }), level.EMPTY_CALIBRATION);
  assert.equal(level.isCalibrated(level.EMPTY_CALIBRATION), false);
});

test('顯示角度與坡度', () => {
  assert.equal(level.formatDegrees(-1.24), '1.2°');
  assert.equal(level.formatDegrees(0.03), '0.0°');
  assert.equal(level.formatSlope(1), '坡度 1.7%・每公尺差 17 mm');
  assert.equal(level.formatSlope(0.2), '坡度 0.3%・每公尺差 3.5 mm');
});
