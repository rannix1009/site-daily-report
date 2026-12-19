import {
  createField, createReport, createRow, dateParts, numberFromInput, OTHER_OPTION_PREFIX, SIMPLE_HEADING_FORMATS, SIMPLE_WEEKDAY_FORMATS,
  type EntryValue, type InputField, type OutputSettings, type ReportTemplate, type SimpleHeadingFormat, type SimpleWeekdayFormat,
} from './model';
import { formatReportPercent, formatSimpleHeading, generateDailyReport, ratioNumbers } from './output';
import {
  createSimpleField, createSimpleList, createSimpleTemplate, simpleMarker, simpleTextLines, uniqueSimpleToken,
  SIMPLE_FIELDS, SIMPLE_ITEM_TOKENS, SIMPLE_LISTS, type SimpleFieldKind, type SimpleListKind, type SimpleSelection,
} from './simple-template';

export const SIMPLE_IMPORT_MAX_LENGTH = 12_000;
const fieldKinds = ['project', 'people', 'weather', 'text', 'number'] as const;
type ImportFieldKind = (typeof fieldKinds)[number];
type SourceLine = ReturnType<typeof simpleTextLines>[number];
type Placement = SimpleSelection;
/** 清單裡每一筆會用到的卡片 */
type ListField = { token: string; kind: SimpleFieldKind; label: string; unit?: string; required?: boolean };
type FieldCandidate = {
  kind: 'field'; field: ImportFieldKind; value: string; unit?: string; unitSpace?: boolean;
  /** 「合計」：等於前面這些人數加起來，改成自動加總 */
  total?: Candidate[];
};
type Candidate = { label: string; sample: string; spans: Placement[] } & (
  | FieldCandidate
  | { kind: 'date'; date: string; calendar: OutputSettings['calendar']; format: OutputSettings['dateFormat'] }
  | { kind: 'weekday'; format: SimpleWeekdayFormat }
  | { kind: 'heading'; format: SimpleHeadingFormat }
  | { kind: 'list'; list: SimpleListKind; pattern: string; fields: ListField[]; rows: Record<string, EntryValue>[]; unitSpace?: boolean }
);

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * 先整理從 LINE 貼上的文字：拿掉行尾空白和行首多出來的一個空格，
 * 一行裡用一大串空白隔開的好幾項拆成好幾行。
 */
export function cleanSimpleImportSource(source: string) {
  return source.replace(/\r\n?/gu, '\n').split('\n').map(line => line
    .replace(/[ \t 　]+$/u, '')
    .replace(/^ (?=\S)/u, '')
    .replace(/(\S)[ \t 　]{4,}(?=\S)/gu, '$1\n')).join('\n');
}

function literalSpan(line: SourceLine, quote: string): Placement | undefined {
  const index = line.text.indexOf(quote);
  if (index < 0 || line.text.indexOf(quote, index + 1) !== -1) return;
  return { start: line.start + index, end: line.start + index + quote.length };
}

const reportDatePattern = /(?:民國)?[0-9０-９]{2,4}(?:[./-][0-9０-９]{1,2}[./-][0-9０-９]{1,2}|年[0-9０-９]{1,2}月[0-9０-９]{1,2}日)/u;
const weekdays = '日一二三四五六';

function detectDate(lines: SourceLine[]): Extract<Candidate, { kind: 'date' }> | undefined {
  for (const line of lines.slice(0, 8)) {
    const raw = reportDatePattern.exec(line.text);
    if (!raw || /(預計|完成|截止|開工|完工|施工期限)/u.test(line.text.slice(0, raw.index))) continue;
    const match = /^(民國)?(\d{2,4})([./\-年])(\d{1,2})([./\-月])(\d{1,2})(日)?$/u.exec(raw[0].normalize('NFKC'));
    if (!match) continue;
    const [, era, year, separator, month, second, day, suffix] = match;
    if (separator === '年' ? second !== '月' || !suffix : separator !== second || !!suffix) continue;
    const calendar = era || year.length < 4 ? 'roc' : 'western';
    const westernYear = Number(year) + (calendar === 'roc' ? 1911 : 0);
    const date = [String(westernYear).padStart(4, '0'), month.padStart(2, '0'), day.padStart(2, '0')].join('-');
    const span = literalSpan(line, raw[0]);
    if (!span || !dateParts(date)) continue;
    // The date card generates the year and month/day, while a literal 民國 prefix stays in place.
    if (era) span.start += era.length;
    const format = separator === '/' ? 'slash' : separator === '-' ? 'dash' : separator === '.' ? 'dot' : 'chinese';
    return { kind: 'date', label: '日期', sample: raw[0], spans: [span], date, calendar, format };
  }
}

function detectWeekday(source: string, date: Extract<Candidate, { kind: 'date' }>): Candidate | undefined {
  const day = weekdays[dateParts(date.date)!.weekday];
  const offset = date.spans[0].end;
  for (const [format, example] of Object.entries(SIMPLE_WEEKDAY_FORMATS)) {
    const text = example.replace('一', day);
    const after = source.slice(offset);
    const spaces = after.match(/^[ \t　]*/u)![0].length;
    const rest = after.slice(spaces + text.length);
    if (after.startsWith(text, spaces) && (format !== 'plain' || !rest || /^[\s、，,。:：]/u.test(rest))) return {
      kind: 'weekday', label: '星期', sample: text, format: format as SimpleWeekdayFormat,
      spans: [{ start: offset + spaces, end: offset + spaces + text.length }],
    };
  }
}

const halfWidth = (text: string) => text.normalize('NFKC');

function detectHeadings(lines: SourceLine[], output: OutputSettings): Candidate | undefined {
  const matches = lines.flatMap(line => {
    const match = /^([ \t]*)([（(][一二三四五六七八九十\d]+[）)]|[一二三四五六七八九十]+、|\d+、|「[一二三四五六七八九十\d]+」)/u.exec(line.text);
    if (!match) return [];
    const start = line.start + match[1].length;
    return [{ text: match[2], span: { start, end: start + match[2].length } }];
  });
  if (!matches.length) return;
  // 全形、半形括號混用（例如「(一）」）也算同一種編號，選最接近原文的格式
  let best: { format: SimpleHeadingFormat; exact: number } | undefined;
  for (const format of Object.keys(SIMPLE_HEADING_FORMATS) as SimpleHeadingFormat[]) {
    const expected = matches.map((_, index) => formatSimpleHeading(index + 1, { ...output, simpleHeadingFormat: format }));
    if (!matches.every((item, index) => halfWidth(item.text) === halfWidth(expected[index]))) continue;
    const exact = matches.filter((item, index) => item.text === expected[index]).length;
    if (!best || exact > best.exact) best = { format, exact };
  }
  if (best) return { kind: 'heading', format: best.format, label: '標題編號',
    sample: matches.slice(0, 4).map(item => item.text).join('、'), spans: matches.map(item => item.span) };
}

const peoplePattern = /^([0-9０-９]+)([ \t　]*)([人工])$/u;
const weatherPattern = /[晴陰云雲霧雨雪雷颱風曝凍霾]/u;
const weatherWords = ['晴時多雲', '多雲時晴', '午後雷陣雨', '雷陣雨', '陣雨', '大雨', '小雨', '豪雨', '多雲', '陰天', '晴天', '雨天', '晴', '陰', '雨', '霧'];
const wordCharacter = /[\p{Script=Han}A-Za-z0-9]/u;

function detectField(line: SourceLine, lineIndex: number, kind: ImportFieldKind, literal: string, name?: string,
  fromAi = false, at?: number): Candidate | undefined {
  const sample = literal.trim();
  const span = at === undefined ? sample && literalSpan(line, sample)
    : { start: line.start + at, end: line.start + at + sample.length };
  if (!span || sample.length > 180 || /[〔〕]/u.test(sample)) return;
  const prefix = line.text.slice(0, span.start - line.start);
  let tail = line.text.slice(span.end - line.start);
  const originalLabel = prefix.match(/([^:：\r\n]{1,40})[:：][ \t　]*$/u)?.[1].trim().replace(/^\d+\.\s*/u, '');
  const aiLabel = fromAi ? name?.replace(/[\r\n〔〕]/gu, '').trim().slice(0, 40) || undefined : undefined;
  let value = sample;
  let shown = sample;
  let unit: string | undefined;
  let unitSpace: boolean | undefined;
  if (kind === 'people') {
    const people = peoplePattern.exec(sample);
    if (!people || !Number.isSafeInteger(Number(people[1].normalize('NFKC')))
      || (originalLabel === undefined && /[A-Za-z0-9_.\/-]$/u.test(prefix))) return;
    value = people[1].normalize('NFKC');
    unitSpace = !!people[2];
    unit = people[3];
  }
  if (kind === 'number') {
    if (numberFromInput(sample) === null || !(originalLabel || aiLabel)) return;
    // 「70%」：百分比符號一起換成卡片，卡片的單位是 %
    if (/^[%％]/u.test(tail)) {
      span.end += 1;
      shown += tail[0];
      tail = tail.slice(1);
      unit = '%';
    }
    if (/[A-Za-z0-9_.\/%％-]/u.test(tail.charAt(0)) || /[A-Za-z0-9_.\/-]$/u.test(prefix)) return;
  }
  if (kind === 'weather') {
    const labeled = /(?:天氣|氣象)[:：][ \t　]*$/u.test(prefix);
    if (!weatherPattern.test(sample) || sample.length > 12 || !(labeled || (fromAi && sample.length <= 6 && lineIndex < 3))) return;
  }
  if (kind === 'text' && !originalLabel && !aiLabel) return;
  if (kind === 'project' && !/工地|案名|專案|工區|工程/u.test(prefix + sample) && !/^\s*[_－-]?\s*工具箱/u.test(tail)
    && !(fromAi && lineIndex < 3 && sample.length <= 30 && !/[:：]/u.test(sample))) return;
  const label = kind === 'weather' || kind === 'project' ? SIMPLE_FIELDS[kind].label
    : aiLabel || originalLabel || name?.replace(/[\r\n]/g, '').trim().slice(0, 40) || SIMPLE_FIELDS[kind].label;
  return { kind: 'field', field: kind, label, sample: shown, value, unit, unitSpace, spans: [span] };
}

/** 日期（和星期）後面直接接天氣、工地名稱，例如「115/12/19（六）晴 台北雙星」 */
function detectAfterDate(lines: SourceLine[], end: number): Candidate[] {
  const index = lines.findIndex(line => line.start <= end && end <= line.end);
  const line = lines[index];
  if (!line || /(?:天氣|氣象)[:：]/u.test(line.text)) return [];
  const rest = line.text.slice(end - line.start);
  const spaces = rest.match(/^[ \t　]*/u)![0].length;
  const word = weatherWords.find(item => rest.startsWith(item, spaces) && !wordCharacter.test(rest.charAt(spaces + item.length)));
  if (!word) return [];
  const start = end + spaces;
  const found: Candidate[] = [{ kind: 'field', field: 'weather', label: SIMPLE_FIELDS.weather.label, sample: word, value: word,
    spans: [{ start, end: start + word.length }] }];
  const after = rest.slice(spaces + word.length);
  const project = after.trim();
  if (project.length >= 2 && project.length <= 30 && !/[:：〔〕]/u.test(project)) {
    const projectStart = start + word.length + after.indexOf(project);
    found.push({ kind: 'field', field: 'project', label: SIMPLE_FIELDS.project.label, sample: project, value: project,
      spans: [{ start: projectStart, end: projectStart + project.length }] });
  }
  return found;
}

const itemLine = /^([ \t]*)([1-9]\d{0,2})\.[ \t]?([^\r\n]*\S[^\r\n]*)$/u;
const detailLine = /^([ \t　]*)([^\s:：0-9０-９][^:：\r\n]{0,19}?)([ \t]*[:：][ \t]*)(\S(?:.*\S)?)([ \t　]*)$/u;
const workerLabel = /^(?:施工人員|施作人員|施工人數|出工人數)$/u;
// 只有一筆的清單，後面沒有縮排的「名稱：內容」只有像明細的才算進這一筆（避免把「備註：…」吃進去）
const detailHint = /人員|人數|完成|進度|日期|數量|樓層|位置|區域|工班|廠商|時間/u;
const ratioEnd = /([0-9]+)\/([0-9]+)（([0-9]+(?:\.[0-9]+)?)%）$/u;

type Detail = {
  indent: string; label: string; separator: string; trailing: string;
  kind: SimpleFieldKind; unit?: string; value: EntryValue; unitSpace?: boolean;
};

function readDetail(text: string): Detail | undefined {
  const match = detailLine.exec(text);
  if (!match || itemLine.test(text)) return;
  const [, indent, rawLabel, separator, raw, trailing] = match;
  const label = rawLabel.trim();
  const base = { indent, label, separator, trailing };
  const count = /^([0-9０-９]+)([ \t　]*)([人工])$/u.exec(raw);
  if (count) {
    const value = String(Number(count[1].normalize('NFKC')));
    return workerLabel.test(label) && count[3] === '人'
      ? { ...base, kind: 'workers', value, unitSpace: !!count[2] }
      : { ...base, kind: 'people', unit: count[3], value, unitSpace: !!count[2] };
  }
  const percent = /^([0-9０-９]+(?:\.[0-9]+)?)[%％]$/u.exec(raw);
  if (percent) return { ...base, kind: 'number', unit: '%', value: percent[1].normalize('NFKC') };
  return { ...base, kind: 'text', value: raw };
}

type RawRow = { indent: string; item: string; details: Detail[]; line: number };

/**
 * 從第一筆「1. …」開始讀清單，一直讀到不是下一筆為止。
 * 每一筆底下的「施工人員：9人」「目前完成：70%」「預計完成日期：12/19」也會變成清單裡的卡片。
 */
function detectList(lines: SourceLine[], list: SimpleListKind, output: OutputSettings, minRows = 1): Candidate | undefined {
  const raw: RawRow[] = [];
  for (let index = 0; index < lines.length && raw.length < 160;) {
    const match = itemLine.exec(lines[index].text);
    if (!match || Number(match[2]) !== raw.length + 1) break;
    const row: RawRow = { indent: match[1], item: match[3], details: [], line: index };
    for (index++; index < lines.length; index++) {
      const detail = readDetail(lines[index].text);
      if (!detail) break;
      row.details.push(detail);
    }
    raw.push(row);
  }
  if (raw.length < minRows || !raw.length) return;
  const shapeOf = (detail: Detail) => detail.label + '|' + detail.kind + '|' + (detail.unit ?? '');
  if (raw.length === 1) {
    const cut = raw[0].details.findIndex(detail => !detail.indent && !detailHint.test(detail.label));
    if (cut >= 0) raw[0].details = raw[0].details.slice(0, cut);
  }
  const shape = raw[0].details.map(shapeOf);
  for (const [index, row] of raw.entries()) {
    if (row.details.length < shape.length || row.details.slice(0, shape.length).some((detail, at) => shapeOf(detail) !== shape[at])) return;
    if (row.details.length > shape.length) {
      if (index !== raw.length - 1) return;
      row.details = row.details.slice(0, shape.length);
    }
  }

  const nameToken = list === 'tasks' ? '待辦內容' : '施作工項';
  const used = new Set<string>([nameToken, '完成數量', '施工人員', ...SIMPLE_ITEM_TOKENS]);
  const detailFields: ListField[] = raw[0].details.map(detail => {
    if (detail.kind === 'workers') return { token: '施工人員', kind: 'workers', label: detail.label };
    const token = uniqueSimpleToken(detail.label, used);
    used.add(token);
    return { token, kind: detail.kind, label: detail.label, unit: detail.unit };
  });
  let pattern: string | undefined;
  let firstName = '';
  let unitSpace: boolean | undefined;
  let ratioUsed = false;
  const rows: Record<string, EntryValue>[] = [];
  for (const row of raw) {
    const leading = row.item.match(/^[ \t　]*/u)![0];
    let name = row.item.trim();
    let nextPattern = row.indent + '〔項次〕' + leading + simpleMarker(nameToken);
    const values: Record<string, EntryValue> = {};
    const ratio = list === 'completed' ? ratioEnd.exec(name) : null;
    if (ratio) {
      const amounts = { done: ratio[1], total: ratio[2] };
      const percent = ratioNumbers(amounts)?.percent;
      if (percent != null && formatReportPercent(percent, output) === ratio[3] + '%') {
        const before = name.slice(0, ratio.index);
        name = before.trimEnd();
        if (!name) return;
        nextPattern += before.slice(name.length) + '〔完成數量〕';
        values.完成數量 = amounts;
        ratioUsed = true;
      }
    }
    nextPattern += row.item.slice(row.item.trimEnd().length);
    for (const [index, detail] of row.details.entries()) {
      const field = detailFields[index];
      if (detail.unitSpace !== undefined) {
        if (unitSpace !== undefined && unitSpace !== detail.unitSpace) return;
        unitSpace = detail.unitSpace;
      }
      nextPattern += '\n' + detail.indent + detail.label + detail.separator + simpleMarker(field.token) + detail.trailing;
      values[field.token] = detail.value;
    }
    if (pattern !== undefined && pattern !== nextPattern) return;
    pattern = nextPattern;
    values[nameToken] = name;
    if (!firstName) firstName = name;
    rows.push(values);
  }
  if (!pattern) return;
  const fields: ListField[] = [
    { token: nameToken, kind: list === 'tasks' ? 'text' : 'work', label: nameToken, required: true },
    ...(ratioUsed ? [{ token: '完成數量', kind: 'quantity', label: '完成數量' } as ListField] : []),
    ...detailFields,
  ];
  const last = raw[raw.length - 1];
  const end = lines[last.line + last.details.length].end;
  return { kind: 'list', list, label: SIMPLE_LISTS[list], sample: rows.length + ' 筆 · ' + firstName, rows, pattern, fields, unitSpace,
    spans: [{ start: lines[0].start, end }] };
}

function headingListKind(text: string): SimpleListKind | undefined {
  const label = text.trim().replace(/^[（(][^）)]{1,4}[）)]\s*/u, '').replace(/[:：]\s*$/u, '');
  if (/^(?:今日工作分配|今日施工|今日施工工項|工項|施作工項|施工內容|施工項目|今日進度|工作分配)$/u.test(label)) return 'work';
  if (/^(?:前日|目前|昨日)?已完成(?:工作|工項)?$/u.test(label)) return 'completed';
  if (/^(?:[\w一二三四五六七八九十]+棟)?待辦(?:事項|清單)?$/u.test(label)) return 'tasks';
}

function localCandidates(source: string, lines: SourceLine[], output: OutputSettings) {
  const lists: (Candidate | undefined)[] = [];
  const others: (Candidate | undefined)[] = [];
  const date = detectDate(lines);
  if (date) {
    const weekday = detectWeekday(source, date);
    others.push(date, weekday, ...detectAfterDate(lines, (weekday ?? date).spans[0].end));
  }
  others.push(detectHeadings(lines, output));
  lines.forEach((line, index) => {
    const project = /^(.+?)\s*[_－-]\s*工具箱會議\s*$/u.exec(line.text.trim())
      ?? /^(?:案名|專案名稱|工地名稱)[:：]\s*(.+?)\s*$/u.exec(line.text.trim());
    if (project) others.push(detectField(line, index, 'project', project[1]));
    const weather = /(?:天氣|氣象)[:：]\s*([^\s，,、。；;]+)/u.exec(line.text);
    if (weather) others.push(detectField(line, index, 'weather', weather[1]));
    for (const count of line.text.matchAll(/[0-9０-９]+[ \t　]*(?:人|工(?![\p{Script=Han}]))/gu)) {
      others.push(detectField(line, index, 'people', count[0], undefined, false, count.index));
    }
    const type = headingListKind(line.text);
    if (!type) return;
    const following = lines.slice(index + 1);
    const start = following.findIndex(item => !!item.text.trim());
    if (start >= 0) lists.push(detectList(following.slice(start), type, output));
  });
  return { lists, others };
}

/** 沒有標題的編號清單（至少兩筆），例如「————」底下的「1. 打石：…」 */
function untitledLists(lines: SourceLine[], output: OutputSettings) {
  return lines.flatMap((line, index) => itemLine.exec(line.text)?.[2] === '1'
    ? [detectList(lines.slice(index), 'work', output, 2)] : []);
}

function suggestedCandidates(result: unknown, lines: SourceLine[], output: OutputSettings) {
  if (!object(result)) throw new Error('AI 回傳格式不正確。');
  if (!Array.isArray(result.cards) || !Array.isArray(result.lists)) throw new Error('AI 回傳格式不正確。');
  const lists = result.lists.slice(0, 20).flatMap((item): (Candidate | undefined)[] => {
    if (!object(item) || typeof item.kind !== 'string' || !Object.hasOwn(SIMPLE_LISTS, item.kind)
      || typeof item.firstLine !== 'number' || !Number.isInteger(item.firstLine)
      || item.firstLine < 1 || item.firstLine > lines.length) return [];
    // AI 給的第一行可能是清單標題，往下找一行；清單讀到最後一筆為止，不會少讀
    const start = [item.firstLine - 1, item.firstLine].find(index => lines[index] && itemLine.exec(lines[index].text)?.[2] === '1');
    return start === undefined ? [] : [detectList(lines.slice(start), item.kind as SimpleListKind, output)];
  });
  const cards = result.cards.slice(0, 80).flatMap((item): (Candidate | undefined)[] => {
    if (!object(item) || typeof item.line !== 'number' || !Number.isInteger(item.line)
      || typeof item.quote !== 'string' || typeof item.kind !== 'string' || !fieldKinds.some(kind => kind === item.kind)) return [];
    const line = lines[item.line - 1];
    return line ? [detectField(line, item.line - 1, item.kind as ImportFieldKind, item.quote,
      typeof item.label === 'string' ? item.label : undefined, true)] : [];
  });
  return { lists, cards };
}

const totalLabel = /^(?:合計|總計|共計|小計|總人數|合計人數|總出工人?數)$/u;

export function reviewSimpleImport(source: string, output: OutputSettings, ai?: unknown) {
  const lines = simpleTextLines(source);
  const local = localCandidates(source, lines, output);
  const proposed = ai === undefined ? { lists: [], cards: [] } : suggestedCandidates(ai, lines, output);
  const accepted: Candidate[] = [];
  const used: Placement[] = [];
  // Whole lists take priority over fields inside the same list. The only text removed is a reviewed span of the source.
  const candidates = [...local.lists, ...proposed.lists, ...untitledLists(lines, output), ...local.others, ...proposed.cards]
    .filter((item): item is Candidate => !!item);
  for (const candidate of [...candidates.filter(item => item.kind === 'list'), ...candidates.filter(item => item.kind !== 'list')]) {
    if (candidate.spans.some(span => used.some(other => span.start < other.end && other.start < span.end))) continue;
    accepted.push(candidate);
    used.push(...candidate.spans);
  }
  accepted.sort((a, b) => a.spans[0].start - b.spans[0].start);
  // 「合計：61人」剛好等於前面的人數加起來，就改成自動加總
  let group: Candidate[] = [];
  for (const item of accepted) {
    if (item.kind !== 'field' || item.field !== 'people') continue;
    if (!totalLabel.test(item.label)) {
      group.push(item);
      continue;
    }
    const sum = group.reduce((total, member) => total + (member.kind === 'field' ? Number(member.value) : 0), 0);
    if (group.length >= 2 && sum === Number(item.value)) {
      item.total = group;
      item.sample += '（自動加總）';
    }
    group = [];
  }
  return accepted;
}

function withSample(field: InputField, sample: string, useDefault: boolean): { field: InputField; value: EntryValue } {
  if (field.kind === 'choice') {
    const value = [field.options.find(option => option.label === sample)?.id ?? OTHER_OPTION_PREFIX + sample];
    return { field: useDefault ? { ...field, defaultValue: value } : field, value };
  }
  return { field: useDefault && (field.kind === 'text' || field.kind === 'number') ? { ...field, defaultValue: sample } : field, value: sample };
}

export function buildSimpleImport(base: ReportTemplate, source: string, selected: Candidate[], useDefaults: boolean) {
  const header = { ...(base.sections[0] ?? createSimpleTemplate().sections[0]), fields: [] as InputField[] };
  const sections = [header] as ReportTemplate['sections'];
  const output = { ...base.output };
  const tokens = new Set<string>();
  const placements: (Placement & { marker: string })[] = [];
  const samples: Record<string, EntryValue> = {};
  const listSamples = new Map<string, Record<string, EntryValue>[]>();
  const fieldIds = new Map<Candidate, string>();
  const recognized = selected.find(item => item.kind === 'date') ?? detectDate(simpleTextLines(source));
  const dated = selected.find(item => item.kind === 'date');
  if (dated) { output.calendar = dated.calendar; output.dateFormat = dated.format; }
  const unit = selected.find(item => 'unitSpace' in item && item.unitSpace !== undefined);
  if (unit && 'unitSpace' in unit) { output.unitPosition = 'after'; output.unitSpace = !!unit.unitSpace; }

  for (const candidate of selected) {
    let token: string;
    switch (candidate.kind) {
      case 'date': token = '日期'; break;
      case 'weekday': token = '星期'; output.weekday = true; output.simpleWeekdayFormat = candidate.format; break;
      case 'heading': token = '標題'; output.simpleHeadingFormat = candidate.format; break;
      case 'field': {
        const sources = candidate.total?.flatMap(item => fieldIds.get(item) ?? []) ?? [];
        if (sources.length) {
          token = uniqueSimpleToken(candidate.label, [...tokens, ...SIMPLE_ITEM_TOKENS, '標題']);
          header.fields.push({ ...createField('sum', candidate.label), simpleToken: token, unit: candidate.unit === '工' ? '人' : candidate.unit ?? '人',
            sourceIds: sources } as InputField);
          break;
        }
        token = uniqueSimpleToken(SIMPLE_FIELDS[candidate.field].label, tokens);
        const field = { ...createSimpleField(candidate.field, token), label: candidate.label,
          ...(candidate.unit !== undefined && { unit: candidate.unit }) } as InputField;
        const result = withSample(field, candidate.value, useDefaults);
        header.fields.push(result.field);
        fieldIds.set(candidate, result.field.id);
        samples[result.field.id] = result.value;
        break;
      }
      case 'list': {
        token = uniqueSimpleToken(SIMPLE_LISTS[candidate.list], tokens);
        const list = createSimpleList(candidate.list, token);
        const fields = candidate.fields.map(spec => ({ ...createSimpleField(spec.kind, spec.token), label: spec.label,
          ...(spec.unit !== undefined && { unit: spec.unit }), ...(spec.required && { required: true }) }) as InputField);
        sections.push({ ...list, fields, simpleList: { token, pattern: candidate.pattern } });
        listSamples.set(list.id, candidate.rows);
        output.itemNumbering = 'decimal';
        break;
      }
    }
    tokens.add(token);
    for (const span of candidate.spans) placements.push({ ...span, marker: simpleMarker(token) });
  }

  let text = source;
  for (const { start, end, marker } of placements.sort((a, b) => b.start - a.start)) text = text.slice(0, start) + marker + text.slice(end);
  const template: ReportTemplate = { ...base, output, simple: { text }, sections };
  const report = createReport(template, recognized?.date);
  Object.assign(report.entries[header.id].rows[0].values, samples);
  for (const section of sections.slice(1)) report.entries[section.id].rows = (listSamples.get(section.id) ?? []).map(values => {
    const row = createRow(section.fields, report.date);
    for (const field of section.fields) if (field.simpleToken && Object.hasOwn(values, field.simpleToken)) row.values[field.id] = values[field.simpleToken];
    return row;
  });
  return { template, preview: generateDailyReport(report) };
}
