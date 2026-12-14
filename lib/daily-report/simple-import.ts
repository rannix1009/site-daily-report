import {
  createReport, createRow, dateParts, numberFromInput, OTHER_OPTION_PREFIX, SIMPLE_HEADING_FORMATS, SIMPLE_WEEKDAY_FORMATS,
  type EntryValue, type InputField, type OutputSettings, type ReportTemplate, type SimpleHeadingFormat, type SimpleWeekdayFormat,
} from './model';
import { formatReportPercent, formatSimpleHeading, generateDailyReport, ratioNumbers } from './output';
import {
  createSimpleField, createSimpleList, createSimpleTemplate, simpleMarker, simpleTextLines, uniqueSimpleToken,
  SIMPLE_FIELDS, SIMPLE_LISTS, type SimpleListKind, type SimpleSelection,
} from './simple-template';

export const SIMPLE_IMPORT_MAX_LENGTH = 12_000;
const fieldKinds = ['project', 'people', 'weather', 'text', 'number'] as const;
type ImportFieldKind = (typeof fieldKinds)[number];
type SourceLine = ReturnType<typeof simpleTextLines>[number];
type Placement = SimpleSelection;
type Candidate = { label: string; sample: string; spans: Placement[] } & (
  | { kind: 'field'; field: ImportFieldKind; value: string; unitSpace?: boolean }
  | { kind: 'date'; date: string; calendar: OutputSettings['calendar']; format: OutputSettings['dateFormat'] }
  | { kind: 'weekday'; format: SimpleWeekdayFormat }
  | { kind: 'heading'; format: SimpleHeadingFormat }
  | { kind: 'list'; list: SimpleListKind; pattern: string; rows: Record<string, EntryValue>[]; unitSpace?: boolean }
);

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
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

function detectHeadings(lines: SourceLine[], output: OutputSettings): Candidate | undefined {
  const matches = lines.flatMap(line => {
    const match = /^([ \t]*)([（(][一二三四五六七八九十\d]+[）)]|[一二三四五六七八九十]+、|\d+、|「[一二三四五六七八九十\d]+」)/u.exec(line.text);
    if (!match) return [];
    const start = line.start + match[1].length;
    return [{ text: match[2], span: { start, end: start + match[2].length } }];
  });
  if (!matches.length) return;
  const format = (Object.keys(SIMPLE_HEADING_FORMATS) as SimpleHeadingFormat[])
    .find(simpleHeadingFormat => matches.every((item, index) =>
      formatSimpleHeading(index + 1, { ...output, simpleHeadingFormat }) === item.text));
  if (format) return { kind: 'heading', format, label: '標題編號',
    sample: matches.slice(0, 4).map(item => item.text).join('、'), spans: matches.map(item => item.span) };
}

const peoplePattern = /^([0-9０-９]+)([ \t　]*)人$/u;
const weatherPattern = /[晴陰云雲霧雨雪雷颱風曝凍霾]/u;

function detectField(line: SourceLine, kind: ImportFieldKind, literal: string, name?: string): Candidate | undefined {
  const sample = literal.trim();
  const span = sample && literalSpan(line, sample);
  if (!span || sample.length > 180 || /[〔〕]/u.test(sample)) return;
  const prefix = line.text.slice(0, span.start - line.start);
  const tail = line.text.slice(span.end - line.start);
  const originalLabel = prefix.match(/([^:：\r\n]{1,40})[:：][ \t　]*$/u)?.[1].trim().replace(/^\d+\.\s*/u, '');
  let value = sample;
  let unitSpace: boolean | undefined;
  if (kind === 'people') {
    const people = peoplePattern.exec(sample);
    if (!people || !Number.isSafeInteger(Number(people[1].normalize('NFKC')))
      || (originalLabel === undefined && /[A-Za-z0-9_.\/-]$/u.test(prefix))) return;
    value = people[1].normalize('NFKC');
    unitSpace = !!people[2];
  }
  if (kind === 'number' && (numberFromInput(sample) === null || !originalLabel
    || /[A-Za-z0-9_.\/%％-]/u.test(tail.charAt(0)))) return;
  if (kind === 'weather' && (!/(?:天氣|氣象)[:：][ \t　]*$/u.test(prefix) || !weatherPattern.test(sample) || sample.length > 12)) return;
  if (kind === 'text' && !originalLabel) return;
  if (kind === 'project' && !/工地|案名|專案|工區|工程/u.test(prefix + sample) && !/^\s*[_－-]?\s*工具箱/u.test(tail)) return;
  const label = (kind === 'weather' || kind === 'project' ? SIMPLE_FIELDS[kind].label : originalLabel
    || name?.replace(/[\r\n]/g, '').trim().slice(0, 40) || SIMPLE_FIELDS[kind].label);
  return { kind: 'field', field: kind, label, sample, value, unitSpace, spans: [span] };
}

const itemLine = /^([ \t]*)([1-9]\d{0,2})\. ([^\r\n]+)$/u;
const workerLine = /^([ \t]*(?:施工人員|施作人員|施工人數|出工人數)[ \t]*[:：][ \t]*)([0-9０-９]+)([ \t　]*)人([ \t]*)$/u;
const ratioEnd = /([0-9]+)\/([0-9]+)（([0-9]+(?:\.[0-9]+)?)%）$/u;

function detectList(lines: SourceLine[], list: SimpleListKind, output: OutputSettings): Candidate | undefined {
  if (!lines.length || lines.length > 160) return;
  let pattern: string | undefined;
  let firstName = '';
  let unitSpace: boolean | undefined;
  const rows: Record<string, EntryValue>[] = [];
  for (let index = 0; index < lines.length; index++) {
    const match = itemLine.exec(lines[index].text);
    if (!match || Number(match[2]) !== rows.length + 1 || !match[3].trim()) return;
    const [, indent, , item] = match;
    const nameToken = list === 'tasks' ? '待辦內容' : '施作工項';
    const leading = item.match(/^[ \t　]*/u)![0];
    let name = item.trim();
    let nextPattern = indent + '〔項次〕' + leading + simpleMarker(nameToken);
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
      }
    }
    nextPattern += item.slice(item.trimEnd().length);
    const worker = list === 'work' && lines[index + 1] ? workerLine.exec(lines[index + 1].text) : null;
    if (worker) {
      const count = Number(worker[2].normalize('NFKC'));
      if (!Number.isSafeInteger(count) || (unitSpace !== undefined && unitSpace !== !!worker[3])) return;
      unitSpace = !!worker[3];
      nextPattern += '\n' + worker[1] + '〔施工人員〕' + worker[4];
      values.施工人員 = String(count);
      index++;
    }
    if (pattern !== undefined && pattern !== nextPattern) return;
    pattern = nextPattern;
    values[nameToken] = name;
    if (!firstName) firstName = name;
    rows.push(values);
  }
  if (!pattern) return;
  return { kind: 'list', list, label: SIMPLE_LISTS[list], sample: rows.length + ' 筆 · ' + firstName, rows, pattern, unitSpace,
    spans: [{ start: lines[0].start, end: lines[lines.length - 1].end }] };
}

function headingListKind(text: string): SimpleListKind | undefined {
  const label = text.trim().replace(/^[（(][^）)]{1,4}[）)]\s*/u, '').replace(/[:：]\s*$/u, '');
  if (/^(?:今日工作分配|今日施工|今日施工工項|工項|施作工項|施工內容)$/u.test(label)) return 'work';
  if (/^(?:前日|目前|昨日)?已完成(?:工作|工項)?$/u.test(label)) return 'completed';
  if (/^(?:[\w一二三四五六七八九十]+棟)?待辦(?:事項|清單)?$/u.test(label)) return 'tasks';
}

function localCandidates(source: string, lines: SourceLine[], output: OutputSettings) {
  const candidates: (Candidate | undefined)[] = [];
  const date = detectDate(lines);
  if (date) candidates.push(date, detectWeekday(source, date));
  candidates.push(detectHeadings(lines, output));
  lines.forEach((line, index) => {
    const project = /^(.+?)\s*[_－-]\s*工具箱會議\s*$/u.exec(line.text.trim())
      ?? /^(?:案名|專案名稱|工地名稱)[:：]\s*(.+?)\s*$/u.exec(line.text.trim());
    if (project) candidates.push(detectField(line, 'project', project[1]));
    const weather = /(?:天氣|氣象)[:：]\s*([^\s，,、。；;]+)/u.exec(line.text);
    if (weather) candidates.push(detectField(line, 'weather', weather[1]));
    for (const count of line.text.matchAll(/[0-9０-９]+[ \t　]*人/gu)) {
      candidates.push(detectField(line, 'people', count[0]));
    }
    const type = headingListKind(line.text);
    if (!type) return;
    const following = lines.slice(index + 1);
    const start = following.findIndex(item => !!item.text.trim());
    if (start < 0) return;
    const block: SourceLine[] = [];
    for (const item of following.slice(start)) {
      if (!item.text.trim() || headingListKind(item.text) || /^[ \t]*[（(][一二三四五六七八九十\d]+[）)]/u.test(item.text)) break;
      block.push(item);
    }
    candidates.unshift(detectList(block, type, output));
  });
  return candidates;
}

function suggestedCandidates(result: unknown, lines: SourceLine[], output: OutputSettings) {
  if (!object(result)) throw new Error('AI 回傳格式不正確。');
  if (!Array.isArray(result.cards) || !Array.isArray(result.lists)) throw new Error('AI 回傳格式不正確。');
  const aiLists = result.lists.slice(0, 20).flatMap((item): (Candidate | undefined)[] => {
    if (!object(item) || typeof item.kind !== 'string' || !Object.hasOwn(SIMPLE_LISTS, item.kind)
      || typeof item.firstLine !== 'number' || typeof item.lastLine !== 'number'
      || !Number.isInteger(item.firstLine) || !Number.isInteger(item.lastLine)
      || item.firstLine < 1 || item.lastLine < item.firstLine || item.lastLine > lines.length) return [];
    const ending = lines[item.lastLine]?.text ?? '';
    if (itemLine.test(ending) || workerLine.test(ending)) return [];
    return [detectList(lines.slice(item.firstLine - 1, item.lastLine), item.kind as SimpleListKind, output)];
  });
  return [...aiLists, ...result.cards.slice(0, 60).flatMap((item): (Candidate | undefined)[] => {
    if (!object(item) || typeof item.line !== 'number' || !Number.isInteger(item.line)
      || typeof item.quote !== 'string' || typeof item.kind !== 'string' || !fieldKinds.some(kind => kind === item.kind)) return [];
    const line = lines[item.line - 1];
    return line ? [detectField(line, item.kind as ImportFieldKind, item.quote, typeof item.label === 'string' ? item.label : undefined)] : [];
  })];
}

export function reviewSimpleImport(source: string, output: OutputSettings, ai?: unknown) {
  const lines = simpleTextLines(source);
  const local = localCandidates(source, lines, output);
  const proposed = ai === undefined ? [] : suggestedCandidates(ai, lines, output);
  const accepted: Candidate[] = [];
  const used: Placement[] = [];
  // Whole lists take priority over fields inside the same list. The only text removed is a reviewed span of the source.
  const candidates = [...local, ...proposed].filter((item): item is Candidate => !!item);
  for (const candidate of [...candidates.filter(item => item.kind === 'list'), ...candidates.filter(item => item.kind !== 'list')]) {
    if (candidate.spans.some(span => used.some(other => span.start < other.end && other.start < span.end))) continue;
    accepted.push(candidate);
    used.push(...candidate.spans);
  }
  return accepted.sort((a, b) => a.spans[0].start - b.spans[0].start);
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
        token = uniqueSimpleToken(SIMPLE_FIELDS[candidate.field].label, tokens);
        const result = withSample({ ...createSimpleField(candidate.field, token), label: candidate.label }, candidate.value, useDefaults);
        header.fields.push(result.field);
        samples[result.field.id] = result.value;
        break;
      }
      case 'list': {
        token = uniqueSimpleToken(SIMPLE_LISTS[candidate.list], tokens);
        const list = createSimpleList(candidate.list, token);
        sections.push({ ...list, simpleList: { token, pattern: candidate.pattern } });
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
