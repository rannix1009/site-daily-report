import { numberFromInput, type DailyReport, type EntryValue, type ReportField, type ReportRow, type SavedReport } from './model';
import { crewCount, ratioNumbers, ratioValue, rowsValue } from './output';
import { isSimplePeopleField } from './simple-template';

/**
 * 從正式日報整理統計：
 * 1. 實際出工與管理人員列入人日，另列工項分配與人工。
 * 2. 進度和估驗數量：「完成數量」（例如 135/144）每天的累計，算出這個月完成多少，乘上單價就是估驗金額。
 */
export const ATTENDANCE = { worker: '實際出工', manager: '管理人員', assignment: '工項分配', ignore: '不列入統計' } as const;
export type AttendanceRole = keyof typeof ATTENDANCE;
export function attendanceRole(field: ReportField, repeated: boolean): AttendanceRole {
  if (field.attendance && Object.hasOwn(ATTENDANCE, field.attendance)) return field.attendance;
  if (/管理人|管理員|監工|工地主任/.test(field.label)) return 'manager';
  if (/實際出工|總出工|出工總/.test(field.label)) return 'worker';
  return repeated && /施工人|施作人|分配|人數|工項/.test(field.label + (field.simpleToken ?? '')) ? 'assignment' : 'worker';
}
export type PeopleRecord = { role: AttendanceRole | 'labor'; date: string; label: string; count: number };
export type QuantityRecord = { key: string; date: string; label: string; done: number; total: number; unit: string };

/** 每一天、每一個模板只算最後存的那一份正式日報（避免重複存的日報算兩次） */
export function latestFormalReports(saved: readonly SavedReport[]): DailyReport[] {
  const latest = new Map<string, { savedAt: number; report: DailyReport }>();
  for (const item of saved) {
    const snapshot = item.snapshot;
    if (!snapshot) continue;
    const key = snapshot.report.date + '|' + snapshot.report.template.id;
    const current = latest.get(key);
    if (!current || snapshot.savedAt >= current.savedAt) latest.set(key, { savedAt: snapshot.savedAt, report: snapshot.report });
  }
  return [...latest.values()].sort((a, b) => a.report.date.localeCompare(b.report.date) || a.savedAt - b.savedAt || a.report.id.localeCompare(b.report.id)).map(item => item.report);
}

const textOf = (value: EntryValue | undefined) => typeof value === 'string' ? value.trim() : '';

const locationField = /^(?:棟別|棟號|樓層|施工樓層|施工位置|區域|區段|工區)$/;
function walkRows(fields: ReportField[], rows: ReportRow[], repeat: boolean,
  visit: (field: ReportField, row: ReportRow, name: string, place: string, repeated: boolean) => void,
  parent = '') {
  for (const row of rows) {
    const texts = fields.filter(f => (f.kind === 'text' || f.kind === 'multiline') && textOf(row.values[f.id]));
    const name = texts.find(f => /工項|施作內容|工作名稱|工種/.test(f.label))
      ?? texts.find(f => !locationField.test(f.label));
    const place = [parent, ...texts.filter(f => locationField.test(f.label)).map(f => textOf(row.values[f.id]))]
      .filter(Boolean).join(' ');
    for (const field of fields) {
      if (field.kind === 'group') walkRows(field.fields, rowsValue(row.values[field.id]), true, visit, place);
      else visit(field, row, repeat && name ? textOf(row.values[name.id]) : '', place, repeat);
    }
  }
}

export function peopleRecords(report: DailyReport): PeopleRecord[] {
  const records: PeopleRecord[] = [];
  const add = (label: string, count: number | null, role: AttendanceRole, unit: string) => {
    if (count === null || count < 0 || role === 'ignore' || !['', '人', '工'].includes(unit)) return;
    records.push({ date: report.date, label: label.trim() || '未命名', count, role: unit === '工' ? 'labor' : role });
  };
  for (const section of report.template.sections) {
    const entry = report.entries[section.id];
    if (!entry || !section.visible) continue;
    if (section.crew) for (const line of entry.crew) {
      if (line.label.trim()) add(line.label, crewCount(line), /管理人|監工/.test(line.label) ? 'manager' : 'worker',
        line.unit.trim().normalize('NFKC'));
    }
    walkRows(section.fields, entry.rows, section.mode === 'repeat', (field, row, name, _, repeated) => {
      const unit = field.unit.trim().normalize('NFKC');
      if (field.kind === 'number' && (unit === '人' || unit === '工' || isSimplePeopleField(field))) {
        add(name || field.label, numberFromInput(row.values[field.id]), attendanceRole(field, repeated), unit);
      }
    });
  }
  return records;
}

export function quantityRecords(report: DailyReport): QuantityRecord[] {
  const records: QuantityRecord[] = [];
  for (const section of report.template.sections) {
    const entry = report.entries[section.id];
    if (!entry || !section.visible) continue;
    walkRows(section.fields, entry.rows, section.mode === 'repeat', (field, row, name, place) => {
      if (field.kind !== 'ratio') return;
      const ratio = ratioNumbers(row.values[field.id]);
      if (!ratio || ratio.planned <= 0) return;
      const location = ratioValue(row.values[field.id]).location?.trim() || place;
      const task = (name || field.label).trim() || '未命名';
      const unit = field.unit.trim();
      const label = [location, task].filter(Boolean).join(' · ');
      const key = JSON.stringify([location, task, unit].map(v => v.normalize('NFKC').replace(/\s+/g, ' ')));
      records.push({ key, date: report.date, label, done: ratio.completed, total: ratio.planned, unit });
    });
  }
  return records;
}

/** 「2026-12」這個月的第一天和最後一天 */
export function monthRange(month: string) {
  const [year, value] = month.split('-').map(Number);
  const last = new Date(year, value, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}`, days: last };
}

export function shiftMonth(month: string, delta: number) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(year, value - 1 + delta, 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export type PeopleRow = { label: string; total: number; days: number; byDate: Record<string, number> };
export type PeopleStats = { managers: number; workers: number; assignments: number; labor: number; overlaps: string[]; month: string; dates: string[]; rows: PeopleRow[]; dateTotals: Record<string, number>; total: number };

/** 某個月的出工人數：每個名稱的人日、出工天數，以及每天的合計 */
export function peopleStats(reports: readonly DailyReport[], month: string, period?: { start: string; end: string }): PeopleStats {
  const { start, end } = period ?? monthRange(month);
  const rows = new Map<string, PeopleRow>();
  const dateTotals: Record<string, number> = {};
  const daily = new Map<string, PeopleRecord[]>();
  const overlaps = new Set<string>();
  let managers = 0, workers = 0, assignments = 0, labor = 0;
  // 正式日報已依儲存時間排序。同日的出工、工項分配、人工分別取最後有填的資料。
  const metric = (r: PeopleRecord) => r.role === 'manager' || r.role === 'worker' ? 'attendance' : r.role;
  for (const report of reports) {
    if (report.date < start || report.date > end) continue;
    const items = peopleRecords(report);
    if (!items.length) continue;
    const previous = daily.get(report.date) ?? [];
    const incoming = new Set(items.map(metric));
    if (incoming.has('attendance') && previous.some(r => metric(r) === 'attendance')) overlaps.add(report.date);
    daily.set(report.date, [...previous.filter(r => !incoming.has(metric(r))), ...items]);
  }
  for (const items of daily.values()) {
    for (const record of items) {
      if (record.role === 'assignment') { assignments += record.count; continue; }
      if (record.role === 'labor') { labor += record.count; continue; }
      if (!record.count) continue;
      if (record.role === 'manager') managers += record.count;
      else workers += record.count;
      const row = rows.get(record.label) ?? { label: record.label, total: 0, days: 0, byDate: {} };
      if (!row.byDate[record.date]) row.days += 1;
      row.byDate[record.date] = (row.byDate[record.date] ?? 0) + record.count;
      row.total += record.count;
      rows.set(record.label, row);
      dateTotals[record.date] = (dateTotals[record.date] ?? 0) + record.count;
    }
  }
  const dates = Object.keys(dateTotals).sort();
  return {
    month, dates, dateTotals, workers, managers, assignments, labor, overlaps: [...overlaps],
    rows: [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)),
    total: Object.values(dateTotals).reduce((sum, value) => sum + value, 0),
  };
}

export type QuantityRow = {
  key: string; conflict: boolean;
  label: string; unit: string; total: number;
  /** 上個月底以前的累計完成 */
  before: number;
  /** 這個月底的累計完成 */
  done: number;
  /** 這個月完成 = 月底累計 − 上個月底累計 */
  period: number;
  percent: number;
  lastDate: string;
};

/** 某個月的進度：日報裡的完成數量是「累計」，取每個工項在月底前最後一次的數字 */
export function quantityStats(reports: readonly DailyReport[], month: string, period?: { start: string; end: string }): QuantityRow[] {
  const { start, end } = period ?? monthRange(month);
  const conflicts = new Set<string>();
  const before = new Map<string, QuantityRecord>();
  const inMonth = new Map<string, QuantityRecord>();
  for (const report of reports) {
    if (report.date > end) continue;
    for (const record of quantityRecords(report)) {
      const target = report.date < start ? before : inMonth;
      const current = target.get(record.key);
      if (current && (current.date === record.date || current.total !== record.total || current.done > record.done)) {
        conflicts.add(record.key);
      }
      if (!current || record.date >= current.date) target.set(record.key, record);
    }
  }
  return [...inMonth.values()].map(record => {
    const prior = before.get(record.key);
    const previous = prior?.done ?? 0;
    return {
      key: record.key, conflict: conflicts.has(record.key) || previous > record.done || (!!prior && prior.total !== record.total),
      label: record.label, unit: record.unit, total: record.total, before: previous, done: record.done,
      period: Math.max(0, record.done - previous),
      percent: record.total ? Math.min(100, record.done / record.total * 100) : 0,
      lastDate: record.date,
    };
  }).sort((a, b) => a.label.localeCompare(b.label, 'zh-Hant'));
}

/** 金額：四捨五入到元 */
export const money = (value: number) => Math.round(value);

/** 數字顯示：最多兩位小數，有千分位 */
export function formatNumber(value: number) {
  return value.toLocaleString('zh-TW', { maximumFractionDigits: 2 });
}

/** CSV 一格：有逗號、引號或換行時加上引號 */
function csvCell(value: string | number) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
}

/** Excel 可以直接打開的 CSV（開頭加 BOM，中文才不會變亂碼） */
export function buildCsv(rows: readonly (readonly (string | number)[])[]) {
  return '﻿' + rows.map(row => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
}

export function peopleCsv(stats: PeopleStats) {
  const labels = stats.rows.map(row => row.label);
  const rows: (string | number)[][] = [['日期', ...labels, '合計']];
  for (const date of stats.dates) {
    rows.push([date.replace(/-/g, '/'), ...stats.rows.map(row => row.byDate[date] ?? ''), stats.dateTotals[date] ?? 0]);
  }
  rows.push(['合計（人日）', ...stats.rows.map(row => row.total), stats.total]);
  rows.push(['出工天數', ...stats.rows.map(row => row.days), stats.dates.length]);
  rows.push(['實際出工（人日）', stats.workers], ['管理人員（人日）', stats.managers],
    ['工項分配（人次，不計人日）', stats.assignments], ['人工（工，不計人日）', stats.labor]);
  if (stats.overlaps.length) rows.push(['同日多模板僅採最後一份出工紀錄', ...stats.overlaps]);
  return buildCsv(rows);
}

export function priceFor(row: QuantityRow, prices: Record<string, number>) {
  if (Object.hasOwn(prices, row.key)) return prices[row.key] || undefined;
  return Object.hasOwn(prices, row.label) ? prices[row.label] : undefined;
}

export function quantityCsv(rows: readonly QuantityRow[], prices: Record<string, number>, month: string) {
  const table: (string | number)[][] = [[
    '工項', '單位', '總數量', '上期累計', '本期完成', '累計完成', '完成%', '單價', '本期估驗金額', '累計金額', '最後填報日', '核對提示',
  ]];
  let periodSum = 0;
  let doneSum = 0;
  for (const row of rows) {
    const price = priceFor(row, prices);
    const period = price ? money(row.period * price) : '';
    const done = price ? money(row.done * price) : '';
    if (typeof period === 'number') periodSum += period;
    if (typeof done === 'number') doneSum += done;
    table.push([row.label, row.unit, row.total, row.before, row.period, row.done, Math.floor(row.percent * 10) / 10,
      price ?? '', period, done, row.lastDate.replace(/-/g, '/'), row.conflict ? '請核對位置及累計' : '']);
  }
  table.push(['合計', '', '', '', '', '', '', '', periodSum || '', doneSum || '', '']);
  table.unshift([`${month.replace('-', ' 年 ')} 月 進度與估驗數量表`]);
  return buildCsv(table);
}
