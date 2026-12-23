import { getLocalDateString } from './dateUtils';
import { generateDailyReport } from './daily-report/output';
import type { SavedReport } from './daily-report/model';
import type { Site } from './projects';

export const SEARCH_LABELS = {
  daily_report: '施工日報', todo: '待辦', voice_log: '備忘錄', material: '材料', image_library: '相片',
  forms: '表單', summary_report: '週報／月報', translate: '翻譯', fast_input: '快速輸入', explore: '相機回報', counter: '計數器',
};
export type SearchType = keyof typeof SEARCH_LABELS;
export type SearchHit = {
  site: Site; kind: SearchType; id: string; title: string; detail: string; date: string;
  params?: Record<string, string>; normalized: string; dueDate?: string; completed?: boolean;
};
type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj => v && typeof v === 'object' && !Array.isArray(v) ? v as Obj : {};
const items = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
const text = (v: unknown) => typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : '';
const parts = (...values: unknown[]) => values.flat().map(text).filter(Boolean).join(' · ');
const dateAt = (v: unknown) => typeof v === 'number' && Number.isFinite(new Date(v).getTime()) ? getLocalDateString(new Date(v)) : '';
const normalize = (v: string) => v.normalize('NFKC').toLowerCase().replace(/[\s/_.·－-]+/g, '');

export function matchRecords(records: SearchHit[], query: string, kind?: SearchType) {
  const terms = query.trim().split(/\s+/).map(normalize).filter(Boolean);
  if (!terms.length) return [];
  return records.filter(r => (!kind || r.kind === kind) && terms.every(t => r.normalized.includes(t)));
}

// Only index the text a user can see. Never scan a device's entire storage, raw media or credentials.
export function indexSite(site: Site, values: Map<string, unknown>, reports: SavedReport[]) {
  const hits: SearchHit[] = [];
  function add(kind: SearchType, id: string, title: string, detail = '', date = '', params?: Record<string, string>, todo?: {dueDate: string; completed: boolean}) {
    if (!title && !detail) return;
    hits.push({ site, kind, id, title: title || SEARCH_LABELS[kind], detail, date, params, ...todo,
      normalized: normalize([site.name, SEARCH_LABELS[kind], date, title, detail].join('\n')) });
  }
  for (const saved of reports) {
    if (saved.snapshot) {
      const { report, text: body } = saved.snapshot;
      add('daily_report', saved.id, report.template.name, body, report.date, { reportId: saved.id });
    }
    if (saved.draft) {
      const report = saved.draft.report;
      add('daily_report', 'draft-' + saved.id, '草稿 · ' + report.template.name, generateDailyReport(report), report.date,
        { draftId: saved.id });
    }
  }
  for (const [key, kind] of [['@site_daily_report/templates/v1', '模板'], ['@site_daily_report/simple-modules/v1', '卡片模組']]) {
    for (const t of items(obj(values.get(key)).data)) {
      const simple = obj(t.simple);
      const lines = [
        text(simple.text),
        ...items(simple.blocks).map(b => parts(b.name, b.text)),
        ...items(t.sections).map(s => parts(obj(s.simpleList).pattern, items(s.fields).map(f => f.label))),
      ];
      add('daily_report', kind + '-' + text(t.id), kind + ' · ' + text(t.name), lines.filter(Boolean).join('\n'));
    }
  }
  for (const t of items(values.get('constructionTodos'))) {
    add('todo', text(t.id), text(t.text), parts(t.completed ? '已完成' : '未完成', t.floor, t.tags, t.note,
      Object.values(obj(t.customValues)), dateAt(t.createdAt)), text(t.dueDate) || dateAt(t.createdAt), { todoId: text(t.id) }, { dueDate: text(t.dueDate), completed: !!t.completed });
  }
  for (const m of items(values.get('@voice_logs_history'))) {
    add('voice_log', text(m.id), text(m.summaryText) || text(m.polishedText) || text(m.originalText),
      [...new Set([text(m.polishedText), text(m.originalText), parts(m.note, m.tags, m.floor, m.vendors)])].filter(Boolean).join('\n'),
      dateAt(m.timestamp), { memoId: text(m.id), fromCalendar: '1' });
  }
  for (const j of items(values.get('@memo_journals'))) {
    add('voice_log', 'j-' + text(j.id), text(j.title) || '整篇備忘錄', text(j.body), text(j.date), { journalId: text(j.id) });
  }
  const catalog = obj(values.get('@site_image_library_v1'));
  const albums = new Map(items(catalog.albums).map(a => [a.id, a.name]));
  for (const p of items(catalog.photos)) {
    add('image_library', text(p.id), text(p.name) || '工地相片', parts(albums.get(p.albumId), p.location, p.tags),
      text(p.date), { photoId: text(p.id) });
  }
  for (const m of items(values.get('site-daily-report.period-summaries.v1')))
    add('summary_report', text(m.id), text(m.label), text(m.text), dateAt(m.createdAt));
  for (const m of items(values.get('customPdfTemplates_v1')))
    add('forms', text(m.id), text(m.name), parts(items(m.fields).map(f => f.label ?? f.name)));
  for (const m of items(values.get('translationHistory_v1')))
    add('translate', text(m.id), text(m.sourceText), parts(m.translatedText, m.backTranslation), dateAt(m.timestamp));
  for (const m of items(obj(values.get('site-daily-report.tap-counter.v1')).counters))
    add('counter', text(m.id), text(m.name), text(m.count) + text(m.unit));
  const draft = obj(values.get('fastInputDraft_v1'));
  if (text(draft.textContent)) add('fast_input', 'draft', '快速輸入草稿', text(draft.textContent), text(draft.reportDate));
  const camera = obj(values.get('cameraReportDraft_v1'));
  for (const r of [...items(values.get('dailyReports')), camera]) {
    const info = parts(r.floorWorkItem, items(r.photoItems ?? r.photos).map(p => p.text));
    if (info || text(r.id)) add('explore', text(r.id) || 'draft', parts(r.projectName, r.floorNumber), info, text(r.reportDate));
  }

  const labels = new Map(items(values.get('materialControlCategoriesV1')).map(c => [text(c.id), text(c.label)]));
  labels.set('embed', text(obj(values.get('materialControlBuiltinLabelsV1')).embed) || '預埋件');
  const status = obj(values.get('materialControlStatusCategoriesV1'));
  const materials = { ...obj(values.get('materialControlGenericItemsV1')), embed: values.get('curtainWallMaterials') };
  const files = obj(values.get('materialFloorFilesV1'));
  const floors = obj(values.get('materialControlFloorsV1'));
  for (const [category, label] of labels) {
    const data = obj(obj(materials)[category]);
    const attachments = obj(files[category]);
    const savedFloors = floors[category];
    const names = new Set([...Object.keys(data), ...Object.keys(attachments),
      ...Array.isArray(savedFloors) ? savedFloors.map(text) : []]);
    const statuses = new Map(items(status[category]).map(s => [s.id, s.label]));
    for (const floor of names) {
      const params = { category, floor };
      const prefix = category + '/' + floor + '/';
      const units = items(data[floor]);
      const docs = items(attachments[floor]);
      if (!units.length && !docs.length) add('material', prefix, parts(label, floor), '樓層', '', params);
      for (const u of units) add('material', prefix + text(u.id), parts(label, floor, u.code ?? u.num),
        parts(u.direction, statuses.get(u.status), u.hasIssue ? '缺失' : '', u.issueTags, u.issueNote,
          Object.values(obj(u.issuePhotoDescriptions))), dateAt(u.issueUpdatedAt ?? u.createdAt), params);
      for (const f of docs) add('material', prefix + text(f.id), text(f.name), parts(label, floor, f.kind), dateAt(f.addedAt), params);
    }
  }
  return hits;
}

export const SEARCH_KEYS = ['@site_daily_report/templates/v1', '@site_daily_report/simple-modules/v1', 'constructionTodos', '@voice_logs_history', '@memo_journals',
  '@site_image_library_v1', 'site-daily-report.period-summaries.v1', 'translationHistory_v1', 'site-daily-report.tap-counter.v1',
  'fastInputDraft_v1', 'cameraReportDraft_v1', 'dailyReports', 'customPdfTemplates_v1', 'materialControlCategoriesV1',
  'materialControlBuiltinLabelsV1', 'materialControlStatusCategoriesV1', 'materialControlGenericItemsV1', 'curtainWallMaterials',
  'materialFloorFilesV1', 'materialControlFloorsV1'];
