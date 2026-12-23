// Run locally with Node 22.18+ or 24+. No API call to OpenAI, no write to Redis.
import { readFile } from 'node:fs/promises';
import { AI_FEATURES, METER_FIELDS, addTotals, emptyTotals, featureKey, validTotals } from '../lib/aiMeter.ts';

const [month = new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 7), logFile] = process.argv.slice(2);
const totals = new Map();

async function readRedis() {
  const base = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, '');
  const token = process.env.UPSTASH_REDIS_REST_READ_ONLY_TOKEN?.trim() || process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (!base?.startsWith('https://') || !token) throw new Error('請設定 Upstash HTTPS 網址與唯讀權杖，或指定伺服器紀錄檔。');
  const response = await fetch(base, {
    method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(['HGETALL', 'sdr:ai-usage:v1:' + month]), signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('無法讀取月統計，HTTP ' + response.status);
  const { result } = await response.json();
  if (!Array.isArray(result) || result.length % 2) throw new Error('月統計回傳格式錯誤。');
  for (let i = 0; i < result.length; i += 2) {
    const [key, field] = String(result[i]).split(':');
    if (featureKey(key) !== key || !METER_FIELDS.includes(field)) continue;
    const row = totals.get(key) ?? emptyTotals();
    row[field] = Number(result[i + 1]);
    if (!validTotals(row)) throw new Error('統計數值格式錯誤。');
    totals.set(key, row);
  }
}

async function readLogs() {
  let failed = 0;
  for (const line of (await readFile(logFile, 'utf8')).split(/\r?\n/)) {
    if (!line.includes('SDR_AI_USAGE ')) continue;
    const match = line.match(/SDR_AI_USAGE (\{[^{}]+\})/);
    let item;
    try { item = JSON.parse(match?.[1]); } catch { failed++; continue; }
    if (item.month !== month) continue;
    if (!validTotals(item)) { failed++; continue; }
    const key = featureKey(item.feature);
    totals.set(key, addTotals(totals.get(key), item));
  }
  if (failed) console.warn('略過 ' + failed + ' 筆格式不完整的用量紀錄。');
}

function display(label, row) {
  return { 功能: label, 次數: row.calls, 輸入: row.input, 其中快取: row.cached, 輸出: row.output,
    語音秒數: row.seconds, 時長估算次數: row.estimated, 未計價次數: row.unpriced, 預估美元: (row.nanoUsd / 1e9).toFixed(9) };
}

try {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Error('月份請用 YYYY-MM。');
  if (logFile) await readLogs();
  else await readRedis();
  console.log(month + '　台灣時間　' + (logFile ? '伺服器紀錄' : 'Redis 月統計'));
  const rows = [...totals.entries()].sort((a, b) => b[1].nanoUsd - a[1].nanoUsd);
  if (!rows.length) console.log('沒有可用的紀錄，請確認資料來源與月份。');
  else console.table([...rows.map(([key, value]) => display(AI_FEATURES[key], value)),
    display('合計', rows.reduce((sum, [, row]) => addTotals(sum, row), emptyTotals()))]);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
