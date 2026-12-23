import { formatFloors, parseFloors } from '../floorFormat';
import { formatClock } from '../timeFormat';
import {
  dateParts, isNumericSource, isTime, numberFromInput, NUMBERING, OTHER_OPTION_PREFIX, SIMPLE_HEADING_FORMATS, SIMPLE_WEEKDAY_FORMATS,
  simpleReportShowsTime,
  type CrewLine, type DailyReport, type EntryValue, type InputField, type Numbering,
  type OutputSettings, type RatioValue, type ReportField, type ReportRow, type ReportTemplate, type SimpleHeadingFormat,
} from './model';
import { placedSimpleSections, simplePatternParts, simpleTemplateIssue, simpleTokenBase, simpleTokens } from './simple-template';

const WEEKDAYS = '日一二三四五六';
const DIGITS = '〇一二三四五六七八九';
const pad = (value: number) => String(value).padStart(2, '0');
const quantity = (value: number) => value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 12 });

export function formatReportDate(value: unknown, settings: OutputSettings, short = false, showYear = true) {
  const parts = dateParts(value);
  if (!parts) return '';
  const { year, month, day, weekday } = parts;
  if (short) return pad(month) + '/' + pad(day);
  const calendarYear = settings.calendar === 'western' ? String(year).padStart(4, '0')
    : year > 1911 ? String(year - 1911) : '民前' + (1912 - year);
  const separator = { slash: '/', dash: '-', dot: '.', chinese: '' }[settings.dateFormat];
  const formatted = settings.dateFormat === 'chinese'
    ? (showYear ? calendarYear + '年' : '') + `${month}月${day}日`
    : [...(showYear ? [calendarYear] : []), pad(month), pad(day)].join(separator);
  return formatted + (settings.weekday ? '（' + WEEKDAYS[weekday] + '）' : '');
}

export function formatSimpleWeekday(value: unknown, settings: OutputSettings) {
  const parts = dateParts(value);
  if (!settings.weekday || !parts) return '';
  const format = SIMPLE_WEEKDAY_FORMATS[settings.simpleWeekdayFormat ?? 'full'];
  return format.replace('一', WEEKDAYS[parts.weekday]);
}

export function formatSimpleDate(date: unknown, settings: OutputSettings, time?: string) {
  const text = formatReportDate(date, { ...settings, weekday: false }, false, settings.simpleShowYear !== false);
  return text && settings.simpleShowTime && isTime(time) ? text + ' ' + time : text;
}

export function formatReportPercent(value: number, settings: OutputSettings) {
  if (!Number.isFinite(value) || value < 0 || value > 100) return '';
  const digits = Math.min(4, Math.max(0, Math.floor(settings.percentDigits)));
  const scale = 10 ** digits;
  const scaled = Number((value * scale).toPrecision(15));
  const rounded = settings.percentRounding === 'round' ? Math.round(scaled) : Math.trunc(scaled);
  return (rounded / scale).toFixed(digits) + '%';
}

function formatOrdinal(index: number, sample: string) {
  const han = index < 10 ? DIGITS[index] : index < 100
    ? (index < 20 ? '' : DIGITS[Math.floor(index / 10)]) + '十' + (index % 10 ? DIGITS[index % 10] : '')
    : String(index);
  return sample.replace(/[一1]/, digit => digit === '一' ? han : String(index));
}

export function formatReportNumber(index: number, style: Numbering) {
  return style === 'none' ? '' : formatOrdinal(index, NUMBERING[style]) + (style === 'decimal' ? ' ' : '');
}

/** 卡片模組裡的標題預設比日報標題低一層，照公文的層次：一、→（一）→ 1. →（1） */
const SUB_HEADINGS: Record<SimpleHeadingFormat, SimpleHeadingFormat> = {
  chinese: 'full', hanPlain: 'full', full: 'decimal', half: 'decimal', quotes: 'decimal',
  decimal: 'digitFull', digitComma: 'digitFull', digitPlain: 'digitFull', digitFull: 'digitQuotes', digitQuotes: 'digitFull',
  none: 'none',
};

/** 卡片模組裡的標題用哪一種格式（選「接續日報的編號」時和日報標題一樣） */
export function simpleBlockHeadingStyle(settings: OutputSettings): SimpleHeadingFormat {
  const main = settings.simpleHeadingFormat ?? settings.sectionNumbering;
  const block = settings.simpleBlockHeadingFormat;
  return block === 'continue' ? main : block ?? SUB_HEADINGS[main];
}

/** inBlock：卡片模組裡的標題 */
export function formatSimpleHeading(index: number, settings: OutputSettings, inBlock = false) {
  const style = inBlock ? simpleBlockHeadingStyle(settings) : settings.simpleHeadingFormat ?? settings.sectionNumbering;
  if (Object.hasOwn(NUMBERING, style)) return formatReportNumber(index, style as Numbering);
  return formatOrdinal(index, SIMPLE_HEADING_FORMATS[style]);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function ratioValue(value: EntryValue | undefined): RatioValue {
  if (!record(value)) return { done: '', total: '' };
  return { ...(typeof value.location === 'string' && { location: value.location }), done: typeof value.done === 'string' ? value.done : '', total: typeof value.total === 'string' ? value.total : '' };
}

export function ratioNumbers(value: EntryValue | undefined) {
  const { done, total } = ratioValue(value);
  const completed = numberFromInput(done);
  const planned = numberFromInput(total);
  if (completed === null || planned === null || completed > planned) return null;
  return { completed, planned, percent: planned === 0 ? null : (completed / planned) * 100 };
}

export function rowsValue(value: EntryValue | undefined): ReportRow[] {
  if (!Array.isArray(value)) return [];
  return value.filter((row): row is ReportRow => record(row) && typeof row.id === 'string' && record(row.values));
}

function optionValues(field: InputField & { kind: 'choice' | 'multiple' }, value: unknown) {
  const choices = Array.isArray(value) ? value.filter((option): option is string => typeof option === 'string') : [];
  const labels = new Map(field.options.map(option => [option.id, option.label.trim()]));
  return choices.map(id => labels.get(id) || (field.allowOther && id.startsWith(OTHER_OPTION_PREFIX)
    ? id.slice(OTHER_OPTION_PREFIX.length).trim() : ''));
}

export function sumValue(field: InputField & { kind: 'sum' }, fields: ReportField[], row: ReportRow) {
  const sources = sumSources(field, fields);
  if (!validSumUnits(field.unit, sources)) return null;
  const numbers = sources.map(source => numberFromInput(row.values[source.id])).filter((value): value is number => value !== null);
  const total = numbers.reduce((sum, value) => sum + value, 0);
  return numbers.length && total <= Number.MAX_SAFE_INTEGER ? total : null;
}

function sumSources(field: InputField & { kind: 'sum' }, fields: ReportField[]) {
  const ids = new Set(field.sourceIds);
  return fields.filter(source => ids.has(source.id) && isNumericSource(source));
}

// 「工」是人工，和「人」一起加總（例如 防水 2工 算進合計人數）
const sumUnit = (unit: string) => {
  const normalized = unit.trim().normalize('NFKC');
  return normalized === '工' ? '人' : normalized;
};

function validSumUnits(unit: string, sources: ReportField[]) {
  const units = new Set(sources.map(source => sumUnit(source.unit) || (source.kind === 'percent' ? '%' : '')));
  const target = sumUnit(unit);
  return units.size <= 1 && (!target || units.has('') || units.has(target));
}

export function crewCount(line: CrewLine) {
  if (!line.children.length) return numberFromInput(line.count);
  const entered = line.children.map(child => numberFromInput(child.count)).filter((n): n is number => n !== null);
  const sum = entered.reduce((result, value) => result + value, 0);
  return entered.length && sum <= Number.MAX_SAFE_INTEGER ? sum : null;
}

export function crewTotals(lines: CrewLine[]) {
  const totals = new Map<string, number>();
  for (const line of lines) {
    if (!line.label.trim()) continue;
    const count = crewCount(line);
    const unit = line.unit.trim().normalize('NFKC');
    if (count !== null) totals.set(unit, (totals.get(unit) ?? 0) + count);
  }
  return totals;
}

function applyUnit(value: string, unit: string, settings: OutputSettings) {
  if (!unit || !value) return value;
  const space = settings.unitSpace ? ' ' : '';
  return settings.unitPosition === 'after' ? value + space + unit : unit + space + value;
}

function formatValue(field: InputField, fields: ReportField[], row: ReportRow, date: string, settings: OutputSettings) {
  const value = field.kind === 'date' && field.reportDate ? date : row.values[field.id];
  let text = '';
  let zero = false;
  switch (field.kind) {
    case 'text':
    case 'multiline': text = field.floorFormat ? formatFloors(value, field.floorFormat) : typeof value === 'string' ? value.trim() : ''; break;
    case 'number':
    case 'sum': {
      const number = field.kind === 'sum' ? sumValue(field, fields, row) : numberFromInput(value);
      if (number !== null) text = quantity(number);
      zero = number === 0;
      break;
    }
    case 'percent': {
      const number = numberFromInput(value);
      if (number !== null) text = formatReportPercent(number, settings);
      zero = number === 0;
      break;
    }
    case 'date': text = formatReportDate(value, settings, field.format === 'short'); break;
    case 'time': text = formatClock(value, field.timeFormat); break;
    case 'choice':
    case 'multiple': text = optionValues(field, value).filter(Boolean).join('、'); break;
    case 'checkbox': text = value === true ? '已勾選' : value === false ? '未勾選' : ''; break;
    case 'ratio': {
      const ratio = ratioNumbers(value);
      if (!ratio) break;
      const percent = ratio.percent === null ? '' : formatReportPercent(ratio.percent, settings);
      text = field.ratioMode === 'percent' ? percent
        : quantity(ratio.completed) + '/' + quantity(ratio.planned) + (percent ? '（' + percent + '）' : '');
      zero = ratio.completed === 0;
      break;
    }
  }
  return zero && (field.hideZero || settings.hideZero) ? null : applyUnit(text, field.unit.trim(), settings);
}

function labeled(field: ReportField, value: string, settings: OutputSettings) {
  const name = field.label.trim();
  const show = field.labelMode ? field.labelMode === 'show' : settings.fieldNames;
  return show && name ? name + '：' + value : value;
}

function renderRow(fields: ReportField[], row: ReportRow, date: string, settings: OutputSettings): string {
  const lines: string[] = [];
  for (const field of fields) {
    if (!field.output) continue;
    if (field.kind === 'group') {
      const items = renderRows(field.fields, rowsValue(row.values[field.id]), date, settings, true);
      if (items.length) lines.push(labeled(field, '', settings), ...items.map(item => item.replace(/^/gm, '    ')));
      else if (!field.hideEmpty) lines.push(labeled(field, '未填', settings));
      continue;
    }
    const value = formatValue(field, fields, row, date, settings);
    if (value === null || (!value && field.hideEmpty)) continue;
    const text = labeled(field, value || '未填', settings);
    const placement = field.placement ?? (settings.fieldLayout === 'inline' ? 'inline' : 'line');
    if (placement === 'inline' && lines.length) lines[lines.length - 1] += (field.separator === 'none' ? '' : ' ') + text;
    else lines.push(placement === 'detail' && lines.length ? text.replace(/^/gm, '    ') : text);
  }
  return lines.filter(line => line.trim()).join('\n');
}

function renderRows(fields: ReportField[], rows: ReportRow[], date: string, settings: OutputSettings, repeat: boolean): string[] {
  return rows.map(row => renderRow(fields, row, date, settings)).filter(Boolean)
    .map((row, index) => (repeat ? formatReportNumber(index + 1, settings.itemNumbering) : '') + row);
}

function renderCrew(lines: CrewLine[], settings: OutputSettings, showTotals: boolean) {
  const visible = (value: number | null): value is number => value !== null && (value !== 0 || !settings.hideZero);
  const result = lines.flatMap(line => {
    const value = crewCount(line);
    if (!line.label.trim() || !visible(value)) return [];
    const children = line.children.flatMap(child => {
      const count = numberFromInput(child.count);
      return child.label.trim() && visible(count) ? [child.label.trim() + applyUnit(quantity(count), line.unit.trim(), settings)] : [];
    });
    const annotations = [...children, line.note.trim()].filter(Boolean);
    return [line.label.trim() + '：' + applyUnit(quantity(value), line.unit.trim(), settings)
      + (annotations.length ? '（' + annotations.join('、') + '）' : '')];
  });
  if (showTotals) for (const [unit, value] of crewTotals(lines)) {
    if (visible(value) && value <= Number.MAX_SAFE_INTEGER) result.push('合計：' + applyUnit(quantity(value), unit, settings));
  }
  return result;
}

export type SimpleReportPart = { text: string; example?: boolean };

export function generateSimpleReportParts(report: DailyReport, examples?: ReadonlySet<string>): SimpleReportPart[] {
  const { template, date, entries } = report;
  const settings = template.output;
  const [header, ...lists] = placedSimpleSections(template);
  if (!template.simple || !header) return [];

  const dateCards = new Map([
    ['日期', formatSimpleDate(date, settings, report.time)], ['星期', formatSimpleWeekday(date, settings)],
  ]);
  function renderPattern(text: string, resolve: (token: string) => SimpleReportPart[]) {
    return simplePatternParts(text).flatMap(part => part.kind === 'text' ? [{ text: part.text }] : resolve(part.token));
  }

  function value(section: typeof header, row: ReportRow | undefined, token: string): SimpleReportPart[] {
    const field = section.fields.find(item => item.simpleToken === token);
    if (!field || field.kind === 'group' || !row) return [];
    const text = formatValue(field, section.fields, row, date, settings);
    return text ? [{ text, example: examples?.has(field.id) }] : [];
  }

  let heading = 0;
  // 卡片模組裡的標題自成一套：每個模組從 1 開始（選「接續」才和日報的標題一起編）
  const ownBlockHeadings = settings.simpleBlockHeadingFormat !== 'continue';
  const numberedRowsByList = new Map<string, number>();
  const blocks = template.simple.blocks ?? [];
  return renderPattern(template.simple.text, token => {
    const block = blocks.find(item => item.token === token);
    if (!block) return card(token);
    const counter = { heading: 0 };
    return renderPattern(block.text, inner => card(inner, counter));
  });

  function card(token: string, block?: { heading: number }): SimpleReportPart[] {
    const dateText = dateCards.get(token);
    if (dateText !== undefined) return [{ text: dateText }];
    if (token === '標題') return [{ text: block && ownBlockHeadings
      ? formatSimpleHeading(++block.heading, settings, true) : formatSimpleHeading(++heading, settings) }];
    const list = lists.find(section => section.simpleList?.token === token);
    if (!list?.simpleList) return value(header, entries[header.id]?.rows[0], token);
    const pattern = list.simpleList.pattern;
    const rows = entries[list.id]?.rows ?? [];
    const listType = simpleTokenBase(list.simpleList.token);
    const previousRows = numberedRowsByList.get(listType) ?? 0;
    if (simpleTokens(pattern).includes('項次')) numberedRowsByList.set(listType, previousRows + rows.length);
    return rows.flatMap((row, index) => {
      const parts = renderPattern(pattern, item => {
        if (item === '項次') return [{ text: formatReportNumber(previousRows + index + 1, settings.itemNumbering) }];
        const dateText = dateCards.get(item);
        return dateText !== undefined ? [{ text: dateText }] : value(list, row, item);
      });
      return index === 0 ? parts : [{ text: '\n' }, ...parts];
    });
  }
}

export function generateDailyReportBlocks(report: DailyReport) {
  if (report.template.simple) {
    const text = generateSimpleReportParts(report).map(part => part.text).join('');
    return text.trim() ? [{ id: report.template.sections[0].id, before: '', text }] : [];
  }
  const settings = report.template.output;
  const blank = '\n'.repeat(1 + settings.blankLines);
  const separator = settings.divider ? blank + '──────' + blank : blank;
  const blocks: { id: string; text: string; before: string }[] = [];
  let index = 0;
  let extraLines = '';
  for (const section of report.template.sections) {
    if (!section.visible) continue;
    const append = (text: string) => {
      if (!text) return;
      blocks.push({ id: section.id, text, before: blocks.length ? separator + extraLines : '' });
      extraLines = '';
    };
    if (section.layout?.kind === 'lineBreak') {
      if (blocks.length) extraLines += '\n';
      continue;
    }
    if (section.layout?.kind === 'text') {
      append(section.layout.text.trim());
      continue;
    }
    const entry = report.entries[section.id];
    const lines = renderRows(section.fields, entry?.rows ?? [], report.date, settings, section.mode === 'repeat');
    if (section.crew) lines.push(...renderCrew(entry?.crew ?? [], settings, section.crew.showTotals));
    if (!lines.length && settings.hideEmptySections) continue;
    if (settings.sectionTitles && section.showTitle !== false && section.title.trim()) {
      const format = section.numbering ?? settings.sectionNumbering;
      const number = format === 'none' ? '' : formatReportNumber(++index, format);
      lines.unshift(number + section.title.trim() + (section.colon === false ? '' : '：'));
      if (section.gapAfterTitle && lines.length > 1) lines.splice(1, 0, '');
    }
    append(lines.join('\n').trimEnd());
  }
  return blocks;
}

export function generateDailyReport(report: DailyReport) {
  return generateDailyReportBlocks(report).map(({ before, text }) => before + text).join('').trim();
}

export type ReportIssue = { sectionId?: string; message: string };

function fieldIssue(field: ReportField, value: EntryValue | undefined, fields: ReportField[], row: ReportRow, date: string): string | null {
  if (field.kind === 'group') {
    const rows = rowsValue(value);
    if (field.required && !rows.length) return '至少新增一筆';
    for (const [i, nested] of rows.entries()) {
      for (const child of field.fields) {
        const error = fieldIssue(child, nested.values[child.id], field.fields, nested, date);
        if (error) return `第 ${i + 1} 筆「${child.label}」${error}`;
      }
    }
    return null;
  }
  if (field.kind === 'checkbox') return field.required && value !== true ? '請勾選' : null;
  if (field.kind === 'sum') {
    if (sumValue(field, fields, row) !== null) return null;
    const sources = sumSources(field, fields);
    if (!validSumUnits(field.unit, sources)) return '加總欄位的單位須一致';
    if (sources.some(source => numberFromInput(row.values[source.id]) !== null)) return '加總超出有效範圍';
    return field.required ? '請填寫加總來源' : null;
  }
  if (field.kind === 'ratio') {
    const { done, total } = ratioValue(value);
    if (!done.trim() && !total.trim()) return field.required ? '必填' : null;
    return ratioNumbers(value) ? null : '請填寫有效數量，已完成不得大於總數量';
  }
  if (field.kind === 'choice' || field.kind === 'multiple') {
    const choices = optionValues(field, value);
    if (!choices.length) return field.required ? '請選擇一個選項' : null;
    return choices.some(label => !label) || (field.kind === 'choice' && choices.length !== 1) ? '選項無效' : null;
  }
  const text = field.kind === 'date' && field.reportDate ? date : typeof value === 'string' ? value.trim() : '';
  if (!text) return field.required ? '必填' : null;
  if (field.kind === 'number' && numberFromInput(text) === null) return '請輸入有效的非負數字';
  if (field.kind === 'percent' && (numberFromInput(text) ?? Infinity) > 100) return '請輸入 0 到 100';
  if (field.kind === 'date' && !dateParts(text)) return '請選擇有效的日期';
  if (field.kind === 'time' && !formatClock(text, field.timeFormat))
    return field.timeFormat?.range ? '請選好每一段的開始和結束時間' : '請使用 24 小時制 HH:mm';
  if (field.kind === 'text' && field.floorFormat && !parseFloors(text)?.length) return '請選擇有效的樓層';
  return null;
}

export function validateDailyReport(report: DailyReport): ReportIssue[] {
  const issues: ReportIssue[] = [];
  if (!dateParts(report.date)) issues.push({ message: '請選擇有效的填報日期。' });
  if (simpleReportShowsTime(report.template) && !isTime(report.time)) {
    issues.push({ message: '請輸入有效的填報時間，格式為 24 小時制 HH:mm。' });
  }
  for (const section of placedSimpleSections(report.template)) {
    if (!section.visible || section.layout) continue;
    const entry = report.entries[section.id];
    const rows = entry?.rows ?? [];
    for (const [index, row] of rows.entries()) for (const field of section.fields) {
      const warning = fieldIssue(field, row.values[field.id], section.fields, row, report.date);
      if (warning) issues.push({ sectionId: section.id, message: `${section.title}${section.mode === 'repeat' ? ' 第 ' + (index + 1) + ' 筆' : ''}／${field.label} ${warning}` });
    }
    if (!section.crew) continue;
    const lines = entry?.crew ?? [];
    for (const line of lines) {
      const values = line.children.length ? line.children : [line];
      for (const value of values) {
        if (!value.count.trim()) continue;
        if (!line.label.trim() || !value.label.trim() || !line.unit.trim() || numberFromInput(value.count) === null) {
          issues.push({ sectionId: section.id, message: `${section.title}／請填寫工種、單位與有效的非負數量。` });
          break;
        }
      }
      if (line.children.some(child => numberFromInput(child.count) !== null) && crewCount(line) === null)
        issues.push({ sectionId: section.id, message: `${section.title}／${line.label} 子分類合計超出有效範圍。` });
    }
    if (section.crew.showTotals && [...crewTotals(lines).values()].some(total => total > Number.MAX_SAFE_INTEGER)) {
      issues.push({ sectionId: section.id, message: `${section.title}／同單位總計超出有效範圍。` });
    }
  }
  return issues;
}

export function templateIssue(template: ReportTemplate): string | null {
  if (!template.name.trim()) return '請填寫模板名稱。';
  const { simpleDefaultTime, simpleShowTime } = template.output;
  if (template.simple && simpleShowTime && simpleDefaultTime !== undefined && !isTime(simpleDefaultTime)) {
    return '請設定有效的預設時間（24 小時制 HH:mm）。';
  }
  const simpleIssue = simpleTemplateIssue(template);
  if (simpleIssue) return simpleIssue;
  for (const section of placedSimpleSections(template)) {
    if (!section.title.trim()) return '請填寫所有區塊的名稱。';
    if (section.layout) continue;
    const fields = [...section.fields, ...section.fields.flatMap(field => field.kind === 'group' ? field.fields : [])];
    for (const field of fields) {
      const name = field.label.trim();
      if (!name) return `「${section.title}」有未命名的欄位。`;
      if (field.kind === 'group' && !field.fields.length) return `「${name}」至少需要一個子欄位。`;
      if (field.kind === 'sum') {
        const group = section.fields.find(candidate => candidate.kind === 'group' && candidate.fields.some(child => child.id === field.id));
        const siblings = group?.kind === 'group' ? group.fields : section.fields;
        const sources = sumSources(field, siblings);
        if (!sources.length) return `請為「${name}」選擇加總欄位。`;
        if (!validSumUnits(field.unit, sources)) return `「${name}」的加總欄位須使用相同單位。`;
        continue;
      }
      if (field.kind === 'choice' || field.kind === 'multiple') {
        if ((!field.options.length && !field.allowOther) || field.options.some(option => !option.label.trim()))
          return `請設定「${name}」的選項。`;
      }
      if (field.kind === 'date' && (field.defaultValue === 'today' || field.reportDate)) continue;
      if (field.kind !== 'checkbox' && field.kind !== 'group') {
        const row = { id: 'default', values: { [field.id]: field.defaultValue } };
        const error = fieldIssue({ ...field, required: false }, field.defaultValue, fields, row, '');
        if (error) return `「${name}」的預設值${error}。`;
      }
    }
    for (const line of section.crew?.defaults ?? []) {
      if (!line.label.trim() || !line.unit.trim() || line.children.some(child => !child.label.trim())) return `請填寫「${section.title}」的工種、子分類與單位。`;
      const values = line.children.length ? line.children : [line];
      if (values.some(value => value.count.trim() && numberFromInput(value.count) === null)) return `「${line.label}」的出工預設值無效。`;
    }
  }
  return null;
}
