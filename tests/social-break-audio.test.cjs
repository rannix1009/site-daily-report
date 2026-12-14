/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(
  readFileSync(join(__dirname, '../lib/social-break-audio.ts'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } },
);

function setup() {
  const exports = {};
  const log = [];
  const player = {
    isLoaded: false,
    currentTime: 0,
    muted: true,
    seekTo: async time => { log.push(['seek', time]); },
    play() { log.push(['play', this.loop, this.muted, this.volume]); },
  };
  runInNewContext(outputText, {
    exports,
    require(name) {
      assert.equal(name, 'expo-audio');
      return { setAudioModeAsync: async mode => log.push(['mode', { ...mode }]) };
    },
  });
  return { playTone: exports.playSocialBreakTone, player, log };
}

test('the first banner sound starts without seeking and uses foreground playback in Silent Mode', async () => {
  const { playTone, player, log } = setup();
  await playTone(player, true, () => false);
  assert.deepEqual(log, [
    ['mode', {
      playsInSilentMode: true,
      allowsRecording: false,
      shouldPlayInBackground: false,
      interruptionMode: 'mixWithOthers',
    }],
    ['play', true, false, 0.7],
  ]);
});

test('replaying a loaded sound starts from the beginning and preview does not loop', async () => {
  const { playTone, player, log } = setup();
  player.isLoaded = true;
  player.currentTime = 3;
  await playTone(player, false, () => false);
  assert.deepEqual(log.slice(1), [['seek', 0], ['play', false, false, 0.7]]);
});

test('closing the reminder during the rewind prevents late playback', async () => {
  const { playTone, player, log } = setup();
  let closed = false;
  player.isLoaded = true;
  player.currentTime = 4;
  player.seekTo = async () => { closed = true; };
  await playTone(player, true, () => closed);
  assert.deepEqual(log.map(([event]) => event), ['mode']);
});
