const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Module = require('node:module');
const ts = require('typescript');

function load(name) {
  const filename = path.resolve(__dirname, '../lib', name + '.ts');
  const module = new Module(filename);
  module.require = dependency => {
    assert.equal(dependency, './dateUtils');
    return load('dateUtils');
  };
  module._compile(ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, filename);
  return module.exports;
}
const { summarizeWeather } = load('homeWeather');

test('forecast uses the local date and keeps millimetres distinct from percentages', () => {
  const hours = Array.from({ length: 72 }, (_, i) => ({
    time: new Date(2026, 10, 21, i).toISOString(),
    data: {
      instant: { details: { air_temperature: 10 + i % 24, wind_speed: 6 } },
      next_1_hours: { summary: { symbol_code: 'cloudy' }, details: { precipitation_amount: 0.4 } },
      next_6_hours: { summary: { symbol_code: 'fair_day' }, details: { probability_of_precipitation: 12 } },
    },
  }));
  const weather = summarizeWeather({ properties: { timeseries: hours } }, '樣本站', new Date(2026, 10, 21, 12, 37));
  assert.equal(weather.temperature, 22);
  assert.equal(weather.feels, null);
  assert.equal(weather.rain, '0.4 mm');
  assert.deepEqual(weather.days.map(day => day.date), ['2026-11-21','2026-11-22','2026-11-23']);
  assert.equal(weather.days[1].high, 33);
  assert.equal(weather.days[1].rain, '12%');
});

test('missing observations do not become zero-degree weather', () => {
  assert.throws(() => summarizeWeather({properties:{timeseries:[]}}, '樣本站'), /氣溫/);
});
