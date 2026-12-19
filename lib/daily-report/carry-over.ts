import {
  cloneData, createReport, createRow, newReportId,
  type CrewLine, type DailyReport, type EntryValue, type ReportDraft, type ReportField, type ReportRow, type ReportTemplate, type SavedReport,
} from './model';

/** The newest saved report (draft or formal) of each template, for「沿用上一份日報」. */
export function latestReportsByTemplate(records: readonly SavedReport[]) {
  const latest = new Map<string, { report: DailyReport; savedAt: number }>();
  for (const record of records) {
    for (const saved of [record.draft, record.snapshot]) {
      if (!saved) continue;
      const templateId = saved.report.template.id;
      const current = latest.get(templateId);
      if (!current || saved.savedAt > current.savedAt) latest.set(templateId, { report: saved.report, savedAt: saved.savedAt });
    }
  }
  return latest;
}

export type TemplateToday = {
  /** 今天還沒寫完的草稿：點模板就繼續填這份，不會多建一份 */
  draft?: ReportDraft;
  /** 今天已經存了正式日報 */
  saved: boolean;
  /** 最近一份日報，給「沿用上次」用 */
  previous?: DailyReport;
};

/** 施工日報首頁：每個模板今天的狀態 */
export function templatesToday(records: readonly SavedReport[], today: string) {
  const status = new Map<string, TemplateToday>();
  const of = (templateId: string) => {
    let item = status.get(templateId);
    if (!item) status.set(templateId, item = { saved: false });
    return item;
  };
  for (const [templateId, { report }] of latestReportsByTemplate(records)) of(templateId).previous = report;
  for (const record of records) {
    const { draft, snapshot } = record;
    if (snapshot?.report.date === today) of(snapshot.report.template.id).saved = true;
    if (draft?.report.date !== today) continue;
    const item = of(draft.report.template.id);
    if (!item.draft || draft.savedAt > item.draft.savedAt) item.draft = draft;
  }
  return status;
}

function refreshRowIds(rows: ReportRow[]): ReportRow[] {
  return rows.map(row => ({
    ...row,
    id: newReportId(),
    values: Object.fromEntries(Object.entries(row.values).map(([key, value]) => [
      key, Array.isArray(value) && value.every(item => item && typeof item === 'object' && 'values' in item)
        ? refreshRowIds(value as ReportRow[]) : value,
    ])),
    links: undefined,
  }));
}

/** Values that must not be copied to a new day: the report date and fields that default to today. */
function carriesOver(field: ReportField) {
  if (field.kind === 'sum') return false;
  return !(field.kind === 'date' && (field.reportDate || field.defaultValue === 'today'));
}

function carryRow(fields: ReportField[], previous: ReportRow | undefined, fresh: ReportRow): ReportRow {
  if (!previous) return fresh;
  const values: Record<string, EntryValue> = { ...fresh.values };
  for (const field of fields) {
    if (!carriesOver(field) || !(field.id in previous.values)) continue;
    const value = cloneData(previous.values[field.id]);
    values[field.id] = field.kind === 'group' && Array.isArray(value) ? refreshRowIds(value as ReportRow[]) : value;
  }
  return { ...fresh, values };
}

function refreshCrew(lines: CrewLine[]): CrewLine[] {
  return lines.map(line => ({ ...line, id: newReportId(), children: line.children.map(child => ({ ...child, id: newReportId() })) }));
}

/**
 * A new report from the current template, filled with the previous report's values
 * for every section and field that still exists. The date is the new day's date.
 */
export function createReportFromPrevious(template: ReportTemplate, previous: DailyReport, date?: string): DailyReport {
  const report = createReport(template, date);
  for (const section of template.sections) {
    const before = previous.entries[section.id];
    const entry = report.entries[section.id];
    if (!before || !entry) continue;
    const rows = section.mode === 'fixed'
      ? [carryRow(section.fields, before.rows[0], entry.rows[0] ?? createRow(section.fields, report.date))]
      : before.rows.map(row => carryRow(section.fields, row, createRow(section.fields, report.date)));
    report.entries[section.id] = { rows, crew: section.crew ? refreshCrew(cloneData(before.crew)) : entry.crew };
  }
  return report;
}
