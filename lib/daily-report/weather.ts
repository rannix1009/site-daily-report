import { simpleTokenBase, SIMPLE_FIELDS } from './simple-template';
import type { DailyReport, ReportField } from './model';

/**
 * Today's forecast (the home screen's weather card, MET Norway symbol codes)
 * turned into the daily report's weather choice, e.g. 'partlycloudy_day' → 多雲.
 * The first label the template offers wins.
 */
export function weatherChoicesForSymbol(symbol: string): string[] {
  if (symbol.includes('thunder')) return ['雷陣雨', '午後雷陣雨', '雷雨', '雨'];
  if (/rain|sleet|snow/.test(symbol)) return ['雨', '小雨', '陣雨', '大雨'];
  if (symbol.startsWith('clearsky')) return ['晴', '晴天', '晴朗'];
  if (/partlycloudy|fair/.test(symbol)) return ['多雲', '晴時多雲', '晴'];
  if (symbol.startsWith('cloudy') || symbol.startsWith('fog')) return ['陰', '陰天', '多雲'];
  return [];
}

export function isWeatherField(field: ReportField) {
  if (field.kind !== 'choice') return false;
  if (field.simpleToken && simpleTokenBase(field.simpleToken) === SIMPLE_FIELDS.weather.label) return true;
  return field.label.includes('天氣');
}

/** Selects today's weather in every weather choice of the report. Returns how many fields changed. */
export function applyWeatherToReport(report: DailyReport, symbol: string): { report: DailyReport; changed: number } {
  const candidates = weatherChoicesForSymbol(symbol);
  if (!candidates.length) return { report, changed: 0 };
  let changed = 0;
  const entries = { ...report.entries };
  for (const section of report.template.sections) {
    const entry = entries[section.id];
    if (!entry) continue;
    const rows = entry.rows.map(row => {
      let values = row.values;
      for (const field of section.fields) {
        if (field.kind !== 'choice' || !isWeatherField(field)) continue;
        const option = candidates.map(label => field.options.find(item => item.label.trim() === label)).find(Boolean);
        if (!option) continue;
        values = { ...values, [field.id]: [option.id] };
        changed += 1;
      }
      return values === row.values ? row : { ...row, values };
    });
    entries[section.id] = { ...entry, rows };
  }
  return { report: changed ? { ...report, entries } : report, changed };
}
