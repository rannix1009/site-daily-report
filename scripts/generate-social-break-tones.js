#!/usr/bin/env node
/**
 * Generates the reminder tones used by the 社交暫離 screen as WAV files.
 *
 * Every tone is synthesized here from plain sine waves, so the app ships no
 * recorded or copied ringtone from another app or phone maker.
 *
 *   node scripts/generate-social-break-tones.js
 *
 * Prints each file's duration in milliseconds; keep the durationMs values in
 * app/(tabs)/social_break.tsx in step with them.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Buffer } = require('node:buffer');

const SAMPLE_RATE = 22050;
const OUT_DIR = path.join(path.dirname(require.resolve('../package.json')), 'assets', 'audio');

const NOTE = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98 };

function createBuffer(seconds) {
  return new Float32Array(Math.round(seconds * SAMPLE_RATE));
}

/** A steady tone with short fades so it does not click. */
function addSteadyTone(buffer, start, length, frequencies, gain) {
  const first = Math.round(start * SAMPLE_RATE);
  const count = Math.round(length * SAMPLE_RATE);
  const fade = Math.round(0.008 * SAMPLE_RATE);
  for (let i = 0; i < count && first + i < buffer.length; i += 1) {
    const envelope = Math.min(1, i / fade, (count - i) / fade);
    let sample = 0;
    for (const frequency of frequencies) sample += Math.sin((2 * Math.PI * frequency * i) / SAMPLE_RATE);
    buffer[first + i] += (sample / frequencies.length) * gain * envelope;
  }
}

/** A plucked, mallet-like note: quick attack, exponential decay, a soft overtone. */
function addPluck(buffer, start, frequency, gain, decaySeconds, overtone = 0.25) {
  const first = Math.round(start * SAMPLE_RATE);
  const count = Math.round(decaySeconds * 5 * SAMPLE_RATE);
  const attack = Math.round(0.004 * SAMPLE_RATE);
  for (let i = 0; i < count && first + i < buffer.length; i += 1) {
    const t = i / SAMPLE_RATE;
    const envelope = Math.min(1, i / attack) * Math.exp(-t / decaySeconds);
    const sample =
      Math.sin(2 * Math.PI * frequency * t) +
      overtone * Math.sin(2 * Math.PI * frequency * 2.01 * t) * Math.exp(-t / (decaySeconds / 3));
    buffer[first + i] += sample * gain * envelope;
  }
}

function writeWav(name, buffer) {
  const dataBytes = buffer.length * 2;
  const wav = Buffer.alloc(44 + dataBytes);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + dataBytes, 4);
  wav.write('WAVE', 8);
  wav.write('fmt ', 12);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(SAMPLE_RATE, 24);
  wav.writeUInt32LE(SAMPLE_RATE * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(dataBytes, 40);
  let peak = 0;
  for (const sample of buffer) peak = Math.max(peak, Math.abs(sample));
  const scale = peak > 0.9 ? 0.9 / peak : 1;
  buffer.forEach((sample, index) => {
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample * scale)) * 32767), 44 + index * 2);
  });
  fs.writeFileSync(path.join(OUT_DIR, name), wav);
  console.log(`${name}: ${Math.round((buffer.length / SAMPLE_RATE) * 1000)} ms`);
}

// 1. Phone ring: a generic two-frequency double ring.
{
  const buffer = createBuffer(6);
  for (const cycle of [0, 3]) {
    addSteadyTone(buffer, cycle + 0, 0.4, [440, 480], 0.5);
    addSteadyTone(buffer, cycle + 0.6, 0.4, [440, 480], 0.5);
  }
  writeWav('social-break-phone.wav', buffer);
}

// 2. Chime A: a bright four-note mallet figure.
{
  const buffer = createBuffer(7.2);
  for (const cycle of [0, 2.4, 4.8]) {
    [NOTE.G5, NOTE.C6, NOTE.E6, NOTE.D6].forEach((frequency, index) => {
      addPluck(buffer, cycle + index * 0.18, frequency, 0.45, 0.22);
    });
    [NOTE.C6, NOTE.G6].forEach((frequency, index) => {
      addPluck(buffer, cycle + 0.9 + index * 0.18, frequency, 0.45, 0.3);
    });
  }
  writeWav('social-break-chime-a.wav', buffer);
}

// 3. Chime B: a soft falling two-note bell.
{
  const buffer = createBuffer(7);
  for (const cycle of [0, 1.75, 3.5, 5.25]) {
    addPluck(buffer, cycle, NOTE.A5, 0.5, 0.45, 0.4);
    addPluck(buffer, cycle + 0.45, NOTE.E5, 0.5, 0.55, 0.4);
  }
  writeWav('social-break-chime-b.wav', buffer);
}

// 4. Chime C: a quick rising arpeggio.
{
  const buffer = createBuffer(7);
  for (const cycle of [0, 2.3, 4.6]) {
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((frequency, index) => {
      addPluck(buffer, cycle + index * 0.12, frequency, 0.4, 0.18, 0.15);
    });
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((frequency, index) => {
      addPluck(buffer, cycle + 0.7 + index * 0.12, frequency, 0.4, 0.25, 0.15);
    });
  }
  writeWav('social-break-chime-c.wav', buffer);
}
