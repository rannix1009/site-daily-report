import { numberFromInput, type DailyReport, type EntryValue, type ReportField, type ReportRow, type SavedReport } from './model';
import { crewCount, ratioNumbers, rowsValue } from './output';
import { isSimplePeopleField } from './simple-template';

/**
 * 從正式日報整理統計：
 * 1. 出工人數：每天每個工種／廠商／工項幾個人，整個月加起來是幾「人日」。
 * 2. 進度和估驗數量：「完成數量」（例如 135/144）每天的累計，算出這個月完成多少，乘上單價就是估驗金額。
 */
export type PeopleRecord = { date: string; label: string; count: number };
export type QuantityRecord = { date: string; label: string; done: number; total: number; unit: string };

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
  return [...latest.values()].map(item => item.report).sort((a, b) => a.date.localeCompare(b.date));
}

const textOf = (value: EntryValue | undefined) => typeof value === 'string' ? value.trim() : '';

/** 這一列的名稱：第一個有填的文字欄位（例如「施作工項」） */
function rowName(fields: ReportField[], row: ReportRow) {
  for (const field of fields) {
    if ((field.kind === 'text' || field.kind === 'multiline') && textOf(row.values[field.id])) {
      return textOf(row.values[field.id]).split(/\r?\n/)[0].slice(0, 40);
    }
  }
  return '';
}

const isPeopleField = (field: ReportField) =>
  field.kind === 'number' && (field.unit.trim().normalize('NFKC') === '人' || isSimplePeopleField(field));

function walkRows(fields: ReportField[], rows: ReportRow[], repeat: boolean, visit: (field: ReportField, row: ReportRow, name: string) => void) {
  for (const row of rows) {
    const name = repeat ? rowName(fields, row) : '';
    for (const field of fields) {
      if (field.kind === 'group') walkRows(field.fields, rowsValue(row.values[field.id]), true, visit);
      else visit(field, row, name);
    }
  }
}

export function peopleRecords(report: DailyReport): PeopleRecord[] {
  const records: PeopleRecord[] = [];
  const add = (label: string, count: number | null) => {
    if (count !== null && count > 0) records.push({ date: report.date, label: label.trim() || '未命名', count });
  };
  for (const section of report.template.sections) {
    const entry = report.entries[section.id];
    if (!entry) continue;
    if (section.crew) {
      for (const line of entry.crew) {
        if (line.label.trim() && (!line.unit.trim() || line.unit.trim().normalize('NFKC') === '人')) add(line.label, crewCount(line));
      }
    }
    walkRows(section.fields, entry.rows, section.mode === 'repeat', (field, row, name) => {
      if (isPeopleField(field)) add(name || field.label, numberFromInput(row.values[field.id]));
    });
  }
  return records;
}

export function quantityRecords(report: DailyReport): QuantityRecord[] {
  const records: QuantityRecord[] = [];
  for (const section of report.template.sections) {
    const entry = report.entries[section.id];
    if (!entry) continue;
    walkRows(section.fields, entry.rows, section.mode === 'repeat', (field, row, name) => {
      if (field.kind !== 'ratio') return;
      const ratio = ratioNumbers(row.values[field.id]);
      if (!ratio || ratio.planned <= 0) return;
      records.push({ date: report.date, label: (name || field.label).trim() || '未命名', done: ratio.completed,
        total: ratio.planned, unit: field.unit.trim() });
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
export type PeopleStats = { month: string; dates: string[]; rows: PeopleRow[]; dateTotals: Record<string, number>; total: number };

/** 某個月的出工人數：每個名稱的人日、出工天數，以及每天的合計 */
export function peopleStats(reports: readonly DailyReport[], month: string): PeopleStats {
  const { start, end } = monthRange(month);
  const rows = new Map<string, PeopleRow>();
  const dateTotals: Record<string, number> = {};
  for (const report of reports) {
    if (report.date < start || report.date > end) continue;
    for (const record of peopleRecords(report)) {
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
    month, dates, dateTotals,
    rows: [...rows.values()].sort((a, b) => b.total - a.total || a.label.localeCompare(b.label)),
    total: Object.values(dateTotals).reduce((sum, value) => sum + value, 0),
  };
}

export type QuantityRow = {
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
export function quantityStats(reports: readonly DailyReport[], month: string): QuantityRow[] {
  const { start, end } = monthRange(month);
  const before = new Map<string, QuantityRecord>();
  const inMonth = new Map<string, QuantityRecord>();
  for (const report of reports) {
    if (report.date > end) continue;
    for (const record of quantityRecords(report)) {
      const target = report.date < start ? before : inMonth;
      const current = target.get(record.label);
      // 同一天同一個工項填了好幾次時，取最大的累計
      if (!current || record.date > current.date || (record.date === current.date && record.done >= current.done)) {
        target.set(record.label, record);
      }
    }
  }
  return [...inMonth.values()].map(record => {
    const previous = before.get(record.label)?.done ?? 0;
    return {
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
  return buildCsv(rows);
}

export function quantityCsv(rows: readonly QuantityRow[], prices: Record<string, number>, month: string) {
  const table: (string | number)[][] = [[
    '工項', '單位', '總數量', '上期累計', '本期完成', '累計完成', '完成%', '單價', '本期估驗金額', '累計金額', '最後填報日',
  ]];
  let periodSum = 0;
  let doneSum = 0;
  for (const row of rows) {
    const price = prices[row.label];
    const period = price ? money(row.period * price) : '';
    const done = price ? money(row.done * price) : '';
    if (typeof period === 'number') periodSum += period;
    if (typeof done === 'number') doneSum += done;
    table.push([row.label, row.unit, row.total, row.before, row.period, row.done, Math.floor(row.percent * 10) / 10,
      price ?? '', period, done, row.lastDate.replace(/-/g, '/')]);
  }
  table.push(['合計', '', '', '', '', '', '', '', periodSum || '', doneSum || '', '']);
  table.unshift([`${month.replace('-', ' 年 ')} 月 進度與估驗數量表`]);
  return buildCsv(table);
}
