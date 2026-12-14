import {
  createCrewLine, createField, createSection, DEFAULT_OUTPUT, newReportId,
  type CrewLine, type FieldKind, type ReportField, type ReportSection, type ReportTemplate,
} from './model';

export const SECTION_PRESETS = {
  project: '工程基本資料', weather: '日期與天氣', management: '管理人員',
  crew: '出工人數', work: '今日施工工項', progress: '施工進度',
  schedule: '施工時程', completed: '已完成工作', equipment: '施工機具',
  materials: '材料進場', tasks: '待辦事項', issues: '缺失與異常',
  notes: '備註', blank: '自訂空白區塊',
} as const;
export type SectionPreset = keyof typeof SECTION_PRESETS;

function field<K extends FieldKind>(scope: string, key: string, kind: K, title: string,
  options?: Partial<ReportField & { kind: K }>): ReportField {
  return { ...createField(kind, title, scope + '.' + key), ...options } as ReportField;
}

const WEATHER = ['晴', '陰', '多雲', '雨', '午後雷陣雨'].map((label, i) => ({ id: 'weather-' + i, label }));
const weather = (id: string, labeled = false, separator: 'space' | 'none' = 'space') => field(id, 'weather', 'choice', '天氣', {
  options: WEATHER, allowOther: true, placement: 'inline', labelMode: labeled ? 'show' : 'hide', separator,
});
const reportDate = (id: string, labeled = false) => field(id, 'date', 'date', '日期', {
  reportDate: true, labelMode: labeled ? 'show' : 'hide', placement: 'line',
});
const line = (id: string, title: string): CrewLine => ({
  ...createCrewLine(title), id,
});

export function createPresetSection(preset: SectionPreset, id = newReportId()): ReportSection {
  const base = { ...createSection(SECTION_PRESETS[preset], id), preset };
  const f = <K extends FieldKind>(key: string, kind: K, title: string, options?: Partial<ReportField & { kind: K }>) =>
    field(id, key, kind, title, options);
  const workName = () => f('name', 'text', '工項名稱', { required: true, labelMode: 'hide' });
  const repeat = (fields: ReportField[]): ReportSection => ({ ...base, mode: 'repeat', fields });
  switch (preset) {
    case 'project': return { ...base, fields: [
      f('name', 'text', '案名', { required: true }), f('parcel', 'text', '地號'),
      f('permit', 'date', '建照取得日期'), f('completion', 'date', '法定完工日期'),
      f('occupancy', 'date', '預計取得使照日期'),
    ] };
    case 'weather': return { ...base, showTitle: false, fields: [reportDate(id), weather(id)] };
    case 'management': return { ...base, fields: [f('count', 'number', '管理人員', { unit: '人' }), f('names', 'text', '人員姓名')] };
    case 'crew': return { ...base, crew: { showTotals: true, defaults: [] } };
    case 'work': return { ...repeat([workName(), f('content', 'multiline', '施工內容', { placement: 'detail' })]), gapAfterTitle: true };
    case 'progress': return repeat([workName(), f('ratio', 'ratio', '施工進度', { placement: 'detail' })]);
    case 'schedule': return repeat([
      f('floor', 'text', '樓層', { labelMode: 'hide', required: true }),
      f('work', 'text', '施工項目'),
      f('start', 'date', '預計開始', { format: 'short', placement: 'detail' }),
      f('end', 'date', '預計完成', { format: 'short', placement: 'detail' }),
    ]);
    case 'completed': return { ...repeat([
      workName(), f('ratio', 'ratio', '完成數量', { labelMode: 'hide', placement: 'inline', separator: 'none' }),
    ]), gapAfterTitle: true };
    case 'equipment': return repeat([f('name', 'text', '機具名稱', { required: true, labelMode: 'hide' }), f('qty', 'number', '數量', { unit: '台' })]);
    case 'materials': return repeat([f('name', 'text', '材料名稱', { required: true, labelMode: 'hide' }), f('qty', 'number', '數量'), f('time', 'time', '進場時間')]);
    case 'tasks': return { ...repeat([f('text', 'text', '待辦內容', { required: true, labelMode: 'hide' })]), gapAfterTitle: true };
    case 'issues': return repeat([f('text', 'multiline', '缺失與異常', { required: true, labelMode: 'hide' })]);
    case 'notes': return { ...base, numbering: 'none', fields: [f('text', 'multiline', '備註', { labelMode: 'hide' })] };
    case 'blank': return base;
  }
}

const PRESET_A: ReportTemplate = {
  id: 'builtin-subcontractor', version: 1, name: '專業分包商施工日報', output: { ...DEFAULT_OUTPUT },
  sections: [
    { ...createPresetSection('weather', 'a.head'), fields: [
      reportDate('a.head'), weather('a.head', false, 'none'),
      field('a.head', 'project', 'text', '案名', { labelMode: 'hide', placement: 'inline', required: true }),
    ] },
    { ...createPresetSection('crew', 'a.crew'), title: '人數統計', crew: {
      showTotals: false, defaults: [line('a.manager', 'C棟管理人員'), line('a.crewTotal', 'CW總出工數')],
    } },
    { ...createPresetSection('work', 'a.work'), title: '今日工作分配', fields: [
      field('a.work', 'name', 'text', '工項名稱', { required: true, labelMode: 'hide' }),
      field('a.work', 'percent', 'percent', '目前完成', { placement: 'detail' }),
      field('a.work', 'due', 'date', '預計完成日期', { format: 'short', placement: 'detail' }),
    ] },
    { ...createPresetSection('completed', 'a.done'), title: '前日已完成工作' },
    createPresetSection('notes', 'a.note'),
    { ...createPresetSection('tasks', 'a.tasks'), title: 'C棟待辦事項', numbering: 'none' },
  ],
};

const PRESET_B: ReportTemplate = {
  id: 'builtin-toolbox', version: 1, name: '工具箱會議日報', output: { ...DEFAULT_OUTPUT },
  sections: [
    { ...createPresetSection('weather', 'b.head'), fields: [
      field('b.head', 'meeting', 'text', '會議名稱', { defaultValue: 'C1棟帷幕工程_工具箱會議', labelMode: 'hide', required: true, placement: 'line' }),
      reportDate('b.head', true), weather('b.head', true),
    ] },
    { ...createPresetSection('crew', 'b.crew'), colon: false, crew: {
      showTotals: false, defaults: [line('b.manager', 'C棟管理人員'), line('b.crewTotal', 'C1棟帷幕實際出工數')],
    } },
    { ...createPresetSection('work', 'b.work'), title: '工項', fields: [
      field('b.work', 'name', 'text', '工項名稱', { required: true, labelMode: 'hide' }),
      field('b.work', 'workers', 'number', '施工人員', { unit: '人', placement: 'detail' }),
    ] },
    createPresetSection('completed', 'b.done'),
    createPresetSection('tasks', 'b.tasks'),
  ],
};

const PRESET_C: ReportTemplate = {
  id: 'builtin-general', version: 1, name: '營造工程綜合日報', output: { ...DEFAULT_OUTPUT },
  sections: [
    createPresetSection('project', 'c.info'),
    createPresetSection('weather', 'c.weather'),
    { ...createPresetSection('crew', 'c.crew'), crew: { showTotals: true, defaults: [
      line('c.day', '點工'),
      { ...line('c.util', '水電'), children: [
        { id: 'c.water', label: '水', count: '' },
        { id: 'c.power', label: '電', count: '' },
        { id: 'c.fire', label: '消防', count: '' },
      ] },
      line('c.steel', '鋼筋'), line('c.masonry', '泥作'), line('c.formwork', '模板'),
    ] } },
    createPresetSection('equipment', 'c.equipment'), createPresetSection('schedule', 'c.schedule'),
    createPresetSection('work', 'c.work'), createPresetSection('materials', 'c.materials'),
    createPresetSection('issues', 'c.issues'), createPresetSection('notes', 'c.note'),
  ],
};

export const BUILTIN_TEMPLATES = [PRESET_A, PRESET_B, PRESET_C];
