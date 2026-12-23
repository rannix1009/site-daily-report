import AsyncStorage from '@react-native-async-storage/async-storage';
import { taipeiDayKey } from '@/constants/pro-plan';
import { addTotals, emptyTotals, featureKey, validTotals, type AiFeature, type AiTotals } from './aiMeter';

const KEY = '@site_ai_costs_v1';
export type Breakdown = Partial<Record<AiFeature, AiTotals>>;
type Ledger = { day: string; today: Breakdown; month: Breakdown; last: Breakdown };
let writes: Promise<void> = Promise.resolve();
function safeRows(value: unknown): Breakdown {
  const rows: Breakdown = {};
  if (value && typeof value === 'object') for (const [name, item] of Object.entries(value)) {
    if (featureKey(name) === name && validTotals(item)) rows[name] = item;
  }
  return rows;
}

async function read(now: number): Promise<Ledger> {
  const day = taipeiDayKey(now);
  const raw = await AsyncStorage.getItem(KEY);
  const previous = raw ? JSON.parse(raw) as Ledger : null;
  const month = day.slice(0, 7);
  const last = new Date(Date.parse(month + '-01T00:00:00Z') - 1).toISOString().slice(0, 7);
  const then = previous?.day?.slice(0, 7);
  return { day, today: previous?.day === day ? safeRows(previous.today) : {},
    month: then === month ? safeRows(previous?.month) : {},
    last: then === last ? safeRows(previous?.month) : then === month ? safeRows(previous?.last) : {} };
}

export function recordDeviceUsage(feature: AiFeature, header: string | null) {
  const now = Date.now();
  writes = writes.then(async () => {
    let row: unknown;
    try { row = header ? JSON.parse(header) : null; } catch { row = null; }
    const delta = validTotals(row) ? row : { ...emptyTotals(), calls: 1, unpriced: 1 };
    const ledger = await read(now);
    for (const group of [ledger.month, ledger.today]) group[feature] = addTotals(group[feature], delta);
    await AsyncStorage.setItem(KEY, JSON.stringify(ledger));
  }).catch(() => { console.warn('無法記錄本機 AI 使用量'); });
  return writes;
}

export async function readDeviceUsage() {
  await writes;
  return read(Date.now());
}
