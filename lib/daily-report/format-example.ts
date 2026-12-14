import { createField, createReport, createSection, type OutputSettings, type ReportSection } from './model';
import { formatReportDate, formatReportPercent, generateDailyReport } from './output';

export type FormatExampleGroup = 'date' | 'sections' | 'fields' | 'percent';
const EXAMPLE_DATE = '2026-06-18';

const work: ReportSection = {
  ...createSection('今日工項', 'work'), mode: 'repeat',
  fields: [{ ...createField('text', '工項', 'task'), labelMode: 'hide' }],
};
const empty: ReportSection = createSection('待辦事項', 'empty');
const note: ReportSection = {
  ...createSection('備註', 'note'),
  fields: [{ ...createField('text', '內容', 'note-text'), labelMode: 'hide' }],
};
const fields: ReportSection = {
  ...createSection('施工資料', 'fields'), showTitle: false,
  fields: [
    createField('text', '工項', 'task'),
    { ...createField('number', '出工', 'people'), unit: '人' },
    { ...createField('number', '缺失', 'issues'), unit: '件' },
  ],
};

export function formatOutputExample(group: FormatExampleGroup, output: OutputSettings) {
  if (group === 'date') return formatReportDate(EXAMPLE_DATE, output);
  if (group === 'percent') return '135／144  →  ' + formatReportPercent((135 / 144) * 100, output);

  const report = createReport({
    id: 'format-example', name: '輸出範例', version: 1, output,
    sections: group === 'fields' ? [fields] : [work, empty, note],
  }, EXAMPLE_DATE);
  if (group === 'fields') report.entries.fields.rows[0].values = { task: '鋼筋綁紮', people: '3', issues: '0' };
  else {
    report.entries.work.rows = [
      { id: 'item-1', values: { task: '鋼筋綁紮' } },
      { id: 'item-2', values: { task: '模板組立' } },
    ];
    report.entries.note.rows[0].values = { 'note-text': '通道保持暢通' };
  }
  return generateDailyReport(report);
}
