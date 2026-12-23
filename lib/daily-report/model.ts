import { getLocalDateString } from '../dateUtils';

export const FIELD_TYPES = {
  text: '單行文字', multiline: '多行文字', number: '數字', percent: '百分比',
  date: '日期', time: '時間', choice: '單選', multiple: '多選',
  checkbox: '核取方塊', sum: '自動加總', ratio: '完成數量及比例', group: '重複資料群組',
} as const;

export const NUMBERING = {
  none: '不編號', full: '（一）', half: '(一)', decimal: '1.', chinese: '一、',
} as const;
export type Numbering = keyof typeof NUMBERING;
export const SIMPLE_HEADING_FORMATS = {
  ...NUMBERING, quotes: '「一」', digitComma: '1、', digitFull: '（1）', digitQuotes: '「1」', digitPlain: '1', hanPlain: '一',
} as const;
export type SimpleHeadingFormat = keyof typeof SIMPLE_HEADING_FORMATS;
export type DateFormat = 'slash' | 'dash' | 'dot' | 'chinese';
export const SIMPLE_WEEKDAY_FORMATS = {
  full: '（一）', half: '(一)', weekday: '星期一', week: '週一', plain: '一',
} as const;
export type SimpleWeekdayFormat = keyof typeof SIMPLE_WEEKDAY_FORMATS;
export type SimplePeopleRange = { min: number; max: number };
export type OutputSettings = {
  calendar: 'roc' | 'western';
  dateFormat: DateFormat;
  weekday: boolean;
  simpleShowYear?: boolean;
  /** 舊版「指定日期」設定，已不使用：填寫日報一律帶入當天 */
  simpleDefaultDate?: string;
  simpleShowTime?: boolean;
  simpleDefaultTime?: string;
  simpleWeekdayFormat?: SimpleWeekdayFormat;
  simpleHeadingFormat?: SimpleHeadingFormat;
  /**
   * 卡片模組裡的〔標題〕：每個模組自成一套、從 1 開始編號。
   * 沒設定時自動比日報標題低一層（一、→（一）→ 1. →（1））；'continue' 是舊的做法，和日報的標題一起往下編。
   */
  simpleBlockHeadingFormat?: SimpleHeadingFormat | 'continue';
  simplePeopleRange?: SimplePeopleRange;
  sectionTitles: boolean;
  sectionNumbering: Numbering;
  itemNumbering: Numbering;
  fieldNames: boolean;
  fieldLayout: 'lines' | 'inline';
  unitPosition: 'after' | 'before';
  unitSpace: boolean;
  blankLines: number;
  divider: boolean;
  hideEmptySections: boolean;
  hideZero: boolean;
  percentDigits: number;
  percentRounding: 'round' | 'truncate';
};

export const DEFAULT_OUTPUT: OutputSettings = {
  calendar: 'roc', dateFormat: 'slash', weekday: true, sectionTitles: true,
  sectionNumbering: 'full', itemNumbering: 'decimal', fieldNames: true,
  fieldLayout: 'lines', unitPosition: 'after', unitSpace: false,
  blankLines: 1, divider: false, hideEmptySections: true, hideZero: false,
  percentDigits: 0, percentRounding: 'truncate',
};

type FieldOptions = {
  id: string;
  label: string;
  unit: string;
  placeholder: string;
  required: boolean;
  output: boolean;
  hideEmpty: boolean;
  hideZero: boolean;
  labelMode?: 'show' | 'hide';
  placement?: 'line' | 'inline' | 'detail';
  separator?: 'space' | 'none';
  simpleToken?: string;
  timeFormat?: import('../timeFormat').TimeFormat;
  /** 樓層卡片（文字欄位）：可複選樓層或選區間，資料存「3,5-7,12」 */
  floorFormat?: import('../floorFormat').FloorFormat;
  attendance?: 'worker' | 'manager' | 'assignment' | 'ignore';
};
export type ReportOption = { id: string; label: string };
export type RatioValue = { done: string; total: string; location?: string };
export type InputField = FieldOptions & (
  | { kind: 'text' | 'multiline' | 'number' | 'percent' | 'time'; defaultValue: string }
  | { kind: 'date'; defaultValue: string; format?: 'short'; reportDate?: boolean }
  | { kind: 'checkbox'; defaultValue: boolean }
  | { kind: 'choice' | 'multiple'; options: ReportOption[]; defaultValue: string[]; allowOther?: boolean }
  | { kind: 'ratio'; defaultValue: RatioValue; ratioMode?: 'percent' }
  | { kind: 'sum'; sourceIds: string[] }
);
export type GroupField = FieldOptions & { kind: 'group'; fields: InputField[] };
export type ReportField = InputField | GroupField;
export type FieldKind = ReportField['kind'];

export type CrewMember = { id: string; label: string; count: string };
export type CrewLine = CrewMember & { unit: string; note: string; children: CrewMember[] };
export type ReportSection = {
  id: string;
  title: string;
  preset?: string;
  layout?: { kind: 'text'; text: string } | { kind: 'lineBreak' };
  mode: 'fixed' | 'repeat';
  visible: boolean;
  fields: ReportField[];
  showTitle?: boolean;
  numbering?: Numbering;
  colon?: boolean;
  gapAfterTitle?: boolean;
  crew?: { defaults: CrewLine[]; showTotals: boolean };
  simpleList?: { token: string; pattern: string };
};
export type ReportTemplate = {
  id: string;
  version: number;
  name: string;
  sections: ReportSection[];
  output: OutputSettings;
  simple?: SimpleText;
};

/**
 * 放進簡易模板的卡片模組：日報文字裡只有一張〔token〕卡片，
 * 裡面的卡片和文字放在 text（點卡片進「編輯單筆格式」修改）。
 */
export type SimpleBlock = { token: string; name: string; text: string };
export type SimpleText = { text: string; blocks?: SimpleBlock[] };

/** 把模組卡片換成它裡面的內容，輸出、檢查、找欄位都用這份 */
export function simpleFlatText(simple: SimpleText | undefined) {
  if (!simple) return '';
  const blocks = simple.blocks;
  if (!blocks?.length) return simple.text;
  return simple.text.replace(/〔([^〔〕\r\n]+)〕/g, (marker, token: string) =>
    blocks.find(block => block.token === token)?.text ?? marker);
}

export type ReportLink = { module: 'material' | 'todo' | 'photo'; id: string };
export type EntryValue = string | boolean | string[] | RatioValue | ReportRow[];
export type ReportRow = { id: string; values: Record<string, EntryValue>; links?: ReportLink[] };
export type ReportEntry = { rows: ReportRow[]; crew: CrewLine[] };
export type DailyReport = {
  id: string;
  template: ReportTemplate;
  date: string;
  time?: string;
  entries: Record<string, ReportEntry>;
  links?: ReportLink[];
};
export type ReportSnapshot = {
  revision: number;
  savedAt: number;
  report: DailyReport;
  text: string;
};
export type ReportDraft = { report: DailyReport; savedAt: number; baseRevision: number };
export type SavedReport = { id: string; draft?: ReportDraft; snapshot?: ReportSnapshot };

export function newReportId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
}

export function createField(kind: FieldKind, label: string = FIELD_TYPES[kind], id = newReportId()): ReportField {
  const base: FieldOptions = { id, label, unit: '', placeholder: '', required: false, output: true, hideEmpty: true, hideZero: false };
  switch (kind) {
    case 'group': return { ...base, kind, fields: [] };
    case 'sum': return { ...base, kind, sourceIds: [] };
    case 'ratio': return { ...base, kind, defaultValue: { done: '', total: '' } };
    case 'checkbox': return { ...base, kind, defaultValue: false };
    case 'choice':
    case 'multiple': return { ...base, kind, options: [], defaultValue: [] };
    default: return { ...base, kind, defaultValue: '' };
  }
}

export function createSection(title = '新區塊', id = newReportId()): ReportSection {
  return { id, title, mode: 'fixed', visible: true, fields: [] };
}

export function createTemplate(name = '新施工日報'): ReportTemplate {
  return { id: newReportId(), version: 0, name, sections: [], output: { ...DEFAULT_OUTPUT } };
}

export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function duplicateFields<T extends ReportField>(fields: T[]): T[] {
  const ids = new Map(fields.map(field => [field.id, newReportId()]));
  return fields.map(field => ({
    ...field,
    id: ids.get(field.id)!,
    ...(field.kind === 'group' ? { fields: duplicateFields(field.fields) } : {}),
    ...(field.kind === 'sum' ? { sourceIds: field.sourceIds.flatMap(id => ids.has(id) ? [ids.get(id)!] : []) } : {}),
  }));
}

export function duplicateSection(section: ReportSection): ReportSection {
  const copy = cloneData(section);
  return {
    ...copy, id: newReportId(), fields: duplicateFields(copy.fields),
    crew: copy.crew && { ...copy.crew, defaults: cloneCrew(copy.crew.defaults) },
  };
}

export function duplicateTemplate(template: ReportTemplate): ReportTemplate {
  return {
    ...createTemplate(template.name + ' 副本'),
    sections: template.sections.map(duplicateSection),
    output: { ...template.output },
    ...(template.simple && { simple: cloneData(template.simple) }),
  };
}

export function createCrewLine(label = '', unit = '人'): CrewLine {
  return { id: newReportId(), label, count: '', unit, note: '', children: [] };
}

function cloneCrew(lines: CrewLine[]): CrewLine[] {
  return lines.map(line => ({ ...line, id: newReportId(), children: line.children.map(child => ({ ...child, id: newReportId() })) }));
}

export const OTHER_OPTION_PREFIX = 'other:';

export function createRow(fields: ReportField[], date: string): ReportRow {
  const values: ReportRow['values'] = {};
  for (const field of fields) {
    if (field.kind === 'sum' || (field.kind === 'date' && field.reportDate)) continue;
    values[field.id] = field.kind === 'group' ? []
      : field.kind === 'date' && field.defaultValue === 'today' ? date
      : cloneData(field.defaultValue);
  }
  return { id: newReportId(), values };
}

export function localReportTime(date = new Date()) {
  return [date.getHours(), date.getMinutes()].map(value => String(value).padStart(2, '0')).join(':');
}

export function simpleReportShowsTime(template: ReportTemplate) {
  const text = template.simple && simpleFlatText(template.simple);
  return !!template.output.simpleShowTime && !!text && (text.includes('〔日期〕') || template.sections.some(section => {
    const list = section.simpleList;
    return !!list && text.includes('〔' + list.token + '〕') && list.pattern.includes('〔日期〕');
  }));
}

export function createReport(template: ReportTemplate, date?: string): DailyReport {
  const now = new Date();
  // 填寫施工日報時，日期一律預設當天（要補報可以在填報畫面改日期）
  const reportDate = date ?? getLocalDateString(now);
  return {
    id: newReportId(),
    date: reportDate,
    ...(simpleReportShowsTime(template) && { time: template.output.simpleDefaultTime ?? localReportTime(now) }),
    template: cloneData(template),
    entries: Object.fromEntries(template.sections.map(section => [
      section.id,
      { rows: section.mode === 'fixed' ? [createRow(section.fields, reportDate)] : [], crew: cloneCrew(section.crew?.defaults ?? []) },
    ])),
  };
}

export function moveReportItem<T>(items: T[], index: number, offset: number) {
  const target = index + offset;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length || !offset) return items;
  const next = [...items];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  return next;
}

export function dateParts(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (year < 1 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return { year, month, day, weekday: date.getUTCDay() };
}

export function numberFromInput(value: unknown) {
  const normalized = typeof value === 'string' ? value.trim().normalize('NFKC') : '';
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return null;
  const number = Number(normalized);
  return Number.isFinite(number) && number <= Number.MAX_SAFE_INTEGER ? number : null;
}

export function isTime(value: unknown) {
  return typeof value === 'string' && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value);
}

export function isNumericSource(field: ReportField) {
  return field.kind === 'number' || field.kind === 'percent';
}
