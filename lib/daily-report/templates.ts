import {
  createCrewLine, createField, createSection, DEFAULT_OUTPUT, newReportId,
  type CrewLine, type FieldKind, type InputField, type OutputSettings, type ReportField, type ReportSection, type ReportTemplate,
} from './model';
import { createSimpleField, type SimpleFieldKind } from './simple-template';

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

/** 舊版「區塊」模板：現在只用簡易模板，這些只留給以前的日報輸出測試用 */
export const LEGACY_TEMPLATES = [PRESET_A, PRESET_B, PRESET_C];
/** 舊版區塊模板的識別碼（更新時從「我的模板」移除） */
export const LEGACY_TEMPLATE_IDS = LEGACY_TEMPLATES.map(template => template.id);

// ---- 簡易模板範本 ----

function simpleField(kind: SimpleFieldKind, token: string, label: string, options: Record<string, unknown> = {}) {
  return { ...createSimpleField(kind, token), label, ...options } as InputField;
}

function simpleList(title: string, token: string, pattern: string, fields: InputField[]): ReportSection {
  return { ...createSection(title), mode: 'repeat', fields, simpleList: { token, pattern } };
}

function simpleTemplate(id: string, name: string, text: string[], header: InputField[], lists: ReportSection[],
  output: Partial<OutputSettings> = {}): ReportTemplate {
  return {
    id, version: 1, name, output: { ...DEFAULT_OUTPUT, ...output },
    simple: { text: text.join('\n') },
    sections: [{ ...createSection('基本資料'), fields: header }, ...lists],
  };
}

const workName = () => simpleField('work', '施作工項', '施作工項', { required: true });
const finished = () => simpleList('已完成工作', '已完成工作', '〔項次〕〔施作工項〕 〔完成數量〕', [
  workName(), simpleField('quantity', '完成數量', '完成數量'),
]);
const todo = (title = '待辦事項') => simpleList(title, '待辦清單', '〔項次〕〔待辦內容〕', [
  simpleField('text', '待辦內容', '待辦內容', { required: true }),
]);

/** 範本 1：C1棟帷幕工程 工具箱會議 */
function toolboxMeeting() {
  return simpleTemplate('builtin-simple-toolbox', '工具箱會議日報', [
    '〔工地專案名稱〕_工具箱會議',
    '日期：〔日期〕〔星期〕 天氣：〔天氣〕',
    '〔標題〕出工人數',
    'C棟管理人員：〔C棟管理人員〕',
    'C1棟帷幕實際出工數：〔C1棟帷幕實際出工數〕',
    '', '〔標題〕工項：', '〔工項清單〕',
    '', '〔標題〕目前已完成工作', '〔已完成工作〕',
    '', '〔標題〕待辦事項：', '〔待辦清單〕',
  ], [
    simpleField('project', '工地專案名稱', '工地專案名稱', { defaultValue: 'C1棟帷幕工程', required: true }),
    { ...createSimpleField('weather'), required: true },
    simpleField('people', 'C棟管理人員', 'C棟管理人員', { required: true }),
    simpleField('people', 'C1棟帷幕實際出工數', 'C1棟帷幕實際出工數', { required: true }),
  ], [
    simpleList('工項', '工項清單', '〔項次〕〔施作工項〕\n施工人員：〔施工人員〕', [workName(), createSimpleField('workers')]),
    finished(), todo(),
  ], { simpleWeekdayFormat: 'half' });
}

/** 範本 2：台北雙星 每日人數統計與工作分配 */
function dailyAssignment() {
  const manager = { id: newReportId(), label: '玄修' };
  return simpleTemplate('builtin-simple-assignment', '台北雙星工作分配', [
    '〔日期〕〔星期〕〔天氣〕 〔工地專案名稱〕',
    '', '〔標題〕人數統計：',
    'C棟管理人員：〔C棟管理人員〕（〔管理人員〕）',
    'CW總出工數：〔CW總出工數〕〔另加人員〕',
    '', '〔標題〕今日工作分配：', '〔工項清單〕',
    '', '〔標題〕前日已完成工作：', '〔已完成工作〕',
    '備註：〔備註〕',
    '', 'C棟待辦事項：', '〔待辦清單〕',
  ], [
    { ...createSimpleField('weather'), required: true },
    simpleField('project', '工地專案名稱', '工地專案名稱', { defaultValue: '台北雙星', required: true }),
    simpleField('people', 'C棟管理人員', 'C棟管理人員', { required: true }),
    simpleField('name', '管理人員', '管理人員名字', { options: [manager], defaultValue: [manager.id] }),
    simpleField('people', 'CW總出工數', 'CW總出工數', { required: true }),
    simpleField('text', '另加人員', '另加人員', { defaultValue: '+溫經理+麒翔' }),
    simpleField('text', '備註', '備註'),
  ], [
    simpleList('今日工作分配', '工項清單', '〔項次〕〔施作工項〕\n目前完成：〔目前完成〕\n預計完成日期：〔預計完成日期〕', [
      workName(),
      simpleField('number', '目前完成', '目前完成', { unit: '%' }),
      simpleField('text', '預計完成日期', '預計完成日期', { placeholder: '例如 12/19' }),
    ]),
    { ...finished(), title: '前日已完成工作' }, todo('C棟待辦事項'),
  ], { simpleHeadingFormat: 'half' });
}

// 範本 3 的工種：名稱、單位、括號裡的細項（預設文字）
const SITE_TRADES: readonly (readonly [string, '人' | '工', string?])[] = [
  ['壓送', '人'], ['點工', '人'], ['放樣', '人'], ['水電', '人', '水*0、電*0、消防*0'], ['鋼筋', '人'], ['模板', '人'],
  ['施工架', '人'], ['續接器', '人'], ['打石工', '人', '模板*0、公司*0'], ['泥作', '人', '室內*0、外牆*0、貼條*0'],
  ['抓漏', '人'], ['施工電梯', '人'], ['吊料', '工'], ['防水', '工'], ['崁縫', '工'], ['木門', '人'], ['石材', '人'],
  ['砌磚', '人'], ['防火門', '人'], ['鋁窗', '人'], ['油漆', '人'], ['導水板', '人'], ['植筋', '人'], ['木工', '人'],
  ['垃圾管道機具打石', '人'],
];

/** 範本 3：漾漾TAIPEI 各工種出工人數與施工項目 */
function siteDaily() {
  const trades = SITE_TRADES.map(([name, unit, detail]) => ({
    name, detail,
    count: simpleField('people', name, name, { unit, defaultValue: '0' }),
    note: detail ? simpleField('text', name + '明細', name + '明細', { defaultValue: detail }) : undefined,
  }));
  const total = { ...createField('sum', '合計'), simpleToken: '合計', unit: '人', sourceIds: trades.map(trade => trade.count.id) } as InputField;
  return simpleTemplate('builtin-simple-site', '漾漾TAIPEI施工日報', [
    '案名：〔工地專案名稱〕',
    '日期：〔日期〕〔星期〕',
    '三重區三重段373地號 天氣：〔天氣〕',
    '建照取得日期：111年2月15日',
    '法定完工日期：117年11月8日',
    '預計取得使照日期：114年12月1日',
    '今日進度：',
    '本日出工人數',
    ...trades.map(trade => trade.name + '：〔' + trade.name + '〕' + (trade.note ? '（〔' + trade.name + '明細〕）' : '')),
    '合計：〔合計〕',
    '', '機具：〔機具〕',
    '〔施工樓層〕施工時程：〔施工時程〕',
    '————————————',
    '〔工項清單〕',
  ], [
    simpleField('project', '工地專案名稱', '案名', { defaultValue: '漾漾TAIPEI', required: true }),
    { ...createSimpleField('weather'), required: true },
    ...trades.flatMap(trade => trade.note ? [trade.count, trade.note] : [trade.count]),
    total,
    simpleField('text', '機具', '機具', { defaultValue: '無' }),
    simpleField('text', '施工樓層', '施工樓層', { defaultValue: '13FL' }),
    simpleField('text', '施工時程', '施工時程', { defaultValue: '4/14-4/30' }),
  ], [
    simpleList('施工項目', '工項清單', '〔項次〕〔工種〕：〔施作工項〕', [
      simpleField('text', '工種', '工種', { required: true, placeholder: '例如 打石、水電' }),
      simpleField('work', '施作工項', '施工內容', { required: true }),
    ]),
  ]);
}

/** 內建模板：三份簡易模板範本（第一次使用時也會放進「我的模板」） */
export const BUILTIN_TEMPLATES: ReportTemplate[] = [toolboxMeeting(), dailyAssignment(), siteDaily()];

// 新工地使用空白的現場資料，既有工地及其歷史快照保持原狀。
export function templatesForSite(name: string): ReportTemplate[] {
  const header = () => [
    simpleField('project', '工地專案名稱', '工地專案名稱', { defaultValue: name, required: true }),
    { ...createSimpleField('weather'), required: true },
  ];
  const staffing = () => [
    simpleField('people', '管理人員', '管理人員', { required: true, attendance: 'manager' }),
    simpleField('people', '實際出工', '實際出工', { required: true, attendance: 'worker' }),
  ];
  const work = (progress: boolean) => simpleList('工項', '工項清單', progress
    ? '〔項次〕〔施作工項〕\n目前完成：〔目前完成〕\n預計完成日期：〔預計完成日期〕'
    : '〔項次〕〔施作工項〕\n施工人員：〔施工人員〕', progress
    ? [workName(), simpleField('number', '目前完成', '目前完成', { unit: '%' }),
      simpleField('text', '預計完成日期', '預計完成日期', { placeholder: '例如 12/19' })]
    : [workName(), createSimpleField('workers')]);
  const people = ['管理人員：〔管理人員〕', '實際出工：〔實際出工〕'];
  const tasks = ['', '〔標題〕待辦事項：', '〔待辦清單〕'];
  const trades = SITE_TRADES.map(([label, unit]) => simpleField('people', label, label, { unit, defaultValue: '0' }));
  const totals = ['人', '工'].map(unit => ({
    ...createField('sum', '合計' + unit), simpleToken: '合計' + unit, unit,
    sourceIds: trades.filter(f => f.unit === unit).map(f => f.id),
  }) as InputField);
  return [
    simpleTemplate('builtin-simple-toolbox', '工具箱會議日報', [
      '〔工地專案名稱〕_工具箱會議', '日期：〔日期〕〔星期〕 天氣：〔天氣〕',
      '', '〔標題〕出工人數', ...people, '', '〔標題〕工項：', '〔工項清單〕',
      '', '〔標題〕已完成工作：', '〔已完成工作〕', ...tasks,
    ], [...header(), ...staffing()], [work(false), finished(), todo()]),
    simpleTemplate('builtin-simple-assignment', '每日工作分配', [
      '〔日期〕〔星期〕〔天氣〕 〔工地專案名稱〕', '', '〔標題〕人數統計：', ...people,
      '', '〔標題〕今日工作分配：', '〔工項清單〕', '', '〔標題〕前日已完成工作：', '〔已完成工作〕',
      '備註：〔備註〕', ...tasks,
    ], [...header(), ...staffing(), createSimpleField('remarks','備註')], [work(true), finished(), todo()]),
    simpleTemplate('builtin-simple-site', '綜合施工日報', [
      '案名：〔工地專案名稱〕', '日期：〔日期〕〔星期〕 天氣：〔天氣〕', '', '本日出工人數',
      ...trades.map(f => f.label + '：〔' + f.label + '〕'), '合計：〔合計人〕、〔合計工〕',
      '', '機具：〔機具〕', '〔施工樓層〕施工時程：〔施工時程〕', '〔工項清單〕',
    ], [...header(), ...trades, ...totals, ...['機具','施工樓層','施工時程'].map(label => simpleField('text',label,label))],
      [simpleList('施工項目', '工項清單', '〔項次〕〔工種〕：〔施作工項〕', [simpleField('text', '工種', '工種'), workName()])]),
  ];
}
