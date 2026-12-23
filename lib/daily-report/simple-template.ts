import { FLOOR_DEFAULT } from '../floorFormat';
import {
  createField, createSection, createTemplate, duplicateSection, newReportId, simpleFlatText, type InputField, type OutputSettings,
  type ReportField, type ReportSection, type ReportTemplate, type SimplePeopleRange, type SimpleText,
} from './model';

export const SIMPLE_FIELDS = {
  project: { label: '工地專案名稱', kind: 'text' },
  weather: { label: '天氣', kind: 'choice' },
  time: { label: '時間', kind: 'time' },
  // 樓層：複選樓層（3F、5F）或選區間（5F~7F），存成文字「3,5-7」，輸出時再套用格式
  floor: { label: '樓層', kind: 'text' },
  people: { label: '人數', kind: 'number' },
  text: { label: '文字', kind: 'text' },
  number: { label: '數字', kind: 'number' },
  work: { label: '施作工項', kind: 'text' },
  workers: { label: '施工人員', kind: 'number' },
  quantity: { label: '完成數量', kind: 'ratio' },
  // 人名：從常用名單多選（也可自訂），多個人名用「、」連接
  name: { label: '人名', kind: 'multiple' },
  // 備註事項：多行文字，插入時會連同自動標題一起放入
  remarks: { label: '備註事項', kind: 'multiline' },
} as const;
export type SimpleFieldKind = keyof typeof SIMPLE_FIELDS;
type SimpleField<K extends SimpleFieldKind> = InputField & { kind: (typeof SIMPLE_FIELDS)[K]['kind']; simpleToken: string };

export const SIMPLE_LISTS = {
  work: '工項清單', completed: '已完成工作', tasks: '待辦清單',
} as const;
export type SimpleListKind = keyof typeof SIMPLE_LISTS;

const TOKENS = /〔([^〔〕\r\n]+)〕/g;
export const SIMPLE_HEADER_TOKENS = ['日期', '星期', '標題'] as const;
export const SIMPLE_ITEM_TOKENS = ['項次', '日期', '星期'] as const;
export const simpleMarker = (token: string) => '〔' + token + '〕';
export type SimpleSelection = { start: number; end: number };
export type SimplePatternPart =
  | (SimpleSelection & { kind: 'text'; text: string })
  | (SimpleSelection & { kind: 'card'; token: string });

const graphemeSegmenter = typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : undefined;
const fallbackGraphemes = /\p{Regional_Indicator}{1,2}|\P{M}[\p{M}\p{Emoji_Modifier}]*(?:\u200d\P{M}[\p{M}\p{Emoji_Modifier}]*)*|\p{M}+/gu;

export function simpleTextCharacters(text: string, offset = 0) {
  const characters = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), item => ({ text: item.segment, index: item.index }))
    : Array.from(text.matchAll(fallbackGraphemes), item => ({ text: item[0], index: item.index }));
  return characters.map(character => ({
    text: character.text, start: offset + character.index, end: offset + character.index + character.text.length,
  }));
}

export function simplePatternParts(text: string, offset = 0): SimplePatternPart[] {
  const parts: SimplePatternPart[] = [];
  let cursor = 0;
  for (const match of text.matchAll(TOKENS)) {
    const start = match.index;
    if (start > cursor) parts.push({ kind: 'text', text: text.slice(cursor, start), start: cursor + offset, end: start + offset });
    cursor = start + match[0].length;
    parts.push({ kind: 'card', token: match[1], start: start + offset, end: cursor + offset });
  }
  if (cursor < text.length) parts.push({ kind: 'text', text: text.slice(cursor), start: cursor + offset, end: text.length + offset });
  return parts;
}

export function simpleCardCaretStops(parts: SimplePatternPart[], caret: number, hasCard: (token: string) => boolean) {
  let before: number | undefined;
  for (const part of parts) {
    if (part.kind !== 'card' || !hasCard(part.token)) continue;
    if (part.end > caret) return { before, after: part.end };
    before = part.start;
  }
  return { before, after: undefined };
}

export function simpleTextLines(text: string, offset = 0) {
  let start = 0;
  return [...text.matchAll(/\r\n|[\n\r]/g), { index: text.length, 0: '' }].map(breakpoint => {
    const end = breakpoint.index;
    const line = { text: text.slice(start, end), start: offset + start, end: offset + end };
    start = end + breakpoint[0].length;
    return line;
  });
}

export function minimumSimpleTextHeight(text: string, lineHeight: number, verticalInsets = 0) {
  return Math.ceil(simpleTextLines(text).length * lineHeight + verticalInsets);
}

const wideCharacter = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{1f000}-\u{1faff}\u{20000}-\u{3fffd}]/u;

// 不靠畫面量測，直接估算一行文字有多寬：中文字和全形符號算一個字寬，英數字算約三分之二，空白算三成。
// iPhone 上量文字寬度有時會量到 0，輸入框就窄到一字一行；用這個估算當最小寬度就不會發生。
export function estimateSimpleTextWidth(text: string, fontSize: number) {
  let units = 0;
  for (const character of text) {
    if (character === '\t') units += 1.2;
    else if (character === ' ' || character === '\u00a0') units += 0.3;
    else if (wideCharacter.test(character)) units += 1;
    else units += 0.66;
  }
  return Math.ceil(units * fontSize);
}

export function simpleEditLine(before: string, after: string, offset: number, selection: SimpleSelection) {
  const line = simpleTextLines(after, offset).at(-1)!;
  const prefix = before.slice(0, selection.start);
  const suffix = before.slice(selection.end);
  let unchanged = 0;
  if (line.text.endsWith(suffix) && after.startsWith(prefix)) {
    unchanged = suffix.length;
  } else {
    while (unchanged < line.text.length && unchanged < before.length
      && line.text.at(-unchanged - 1) === before.at(-unchanged - 1)) unchanged++;
  }
  return { start: line.start, end: line.end, caret: line.end - unchanged };
}

export function simpleTokens(text: string) {
  return [...new Set(Array.from(text.matchAll(TOKENS), match => match[1]))];
}

export function fillSimpleText(text: string, value: (token: string) => string) {
  return text.replace(TOKENS, (_, token: string) => value(token));
}

export function replaceSimpleSelection(text: string, insertion: string, selection?: SimpleSelection | null) {
  const start = Math.max(0, Math.min(selection?.start ?? text.length, text.length));
  const end = Math.max(start, Math.min(selection?.end ?? start, text.length));
  const caret = start + insertion.length;
  return { text: text.slice(0, start) + insertion + text.slice(end), selection: { start: caret, end: caret } };
}

export function insertSimpleCard(text: string, marker: string, selection?: SimpleSelection | null, ownLine = false) {
  if (!ownLine || !selection) return replaceSimpleSelection(text, marker, selection);
  const { start, end } = selection;
  const before = start > 0 && !/[\r\n]/.test(text[start - 1]) ? '\n' : '';
  const after = end < text.length && !/[\r\n]/.test(text[end]) ? '\n' : '';
  const result = replaceSimpleSelection(text, before + marker + after, selection);
  const caret = result.selection.start - after.length;
  return { text: result.text, selection: { start: caret, end: caret } };
}

export function moveSimpleCard(text: string, card: SimpleSelection, offset: number, ownLine = false) {
  const samePlace = offset >= card.start && offset <= card.end;
  if (samePlace && !ownLine) return;
  const marker = text.slice(card.start, card.end);
  const remaining = replaceSimpleSelection(text, '', card).text;
  const destination = samePlace ? card.start : offset > card.end ? offset - marker.length : offset;
  return insertSimpleCard(remaining, marker, { start: destination, end: destination }, ownLine);
}

export const simpleTokenBase = (token: string) => token.replace(/ [1-9]\d*$/, '');

export function simpleCardNumbers(text: string, groupFor = simpleTokenBase) {
  const groups = new Map<string, number[]>();
  for (const part of simplePatternParts(text)) {
    if (part.kind !== 'card') continue;
    const base = groupFor(part.token);
    const group = groups.get(base) ?? [];
    group.push(part.start);
    groups.set(base, group);
  }
  return new Map([...groups.values()].flatMap(positions =>
    positions.length < 2 ? [] : positions.map((start, index) => [start, index + 1] as const)));
}

const defaultPeopleRange: SimplePeopleRange = { min: 0, max: 100 };
export const MAX_SIMPLE_PEOPLE_SLIDER = 1_000_000;

export function isSimplePeopleRange(value: unknown): value is SimplePeopleRange {
  if (!value || typeof value !== 'object') return false;
  const { min, max } = value as Partial<SimplePeopleRange>;
  return typeof min === 'number' && Number.isInteger(min) && min >= 0
    && typeof max === 'number' && Number.isInteger(max) && max > min && max <= MAX_SIMPLE_PEOPLE_SLIDER;
}

export function simplePeopleRange(settings: OutputSettings): SimplePeopleRange {
  return settings.simplePeopleRange ?? defaultPeopleRange;
}

// 單位是「人」或「工」（人工）的數字，填寫時都用人數加減按鈕
export function isSimplePeopleField(field: ReportField) {
  return field.kind === 'number' && !!field.simpleToken
    && (field.unit === '人' || field.unit === '工' || ['人數', '施工人員'].includes(simpleTokenBase(field.simpleToken)));
}

/** 樓層卡片：文字欄位加上樓層格式 */
export function isSimpleFloorField(field: ReportField): field is InputField & { kind: 'text' } {
  return field.kind === 'text' && !!field.floorFormat;
}

export function uniqueSimpleToken(label: string, existing: Iterable<string>) {
  const occupied = new Set(existing);
  let token = label;
  for (let index = 2; occupied.has(token); index += 1) token = label + ' ' + index;
  return token;
}

export function createSimpleField<K extends SimpleFieldKind>(kind: K, token: string = SIMPLE_FIELDS[kind].label): SimpleField<K> {
  const preset = SIMPLE_FIELDS[kind];
  const field = createField(preset.kind, preset.label) as InputField;
  const base = { ...field, simpleToken: token };
  const configured = kind === 'weather' && base.kind === 'choice'
    ? { ...base, allowOther: true, options: ['晴', '多雲', '陰', '雨', '雷陣雨'].map(label => ({ id: newReportId(), label })) }
    : kind === 'name' && base.kind === 'multiple' ? { ...base, allowOther: true }
    : kind === 'remarks' && base.kind === 'multiline' ? { ...base, defaultValue: '無' }
    : kind === 'floor' ? { ...base, floorFormat: { ...FLOOR_DEFAULT } }
    : kind === 'people' || kind === 'workers' ? { ...base, unit: '人' } : base;
  return configured as SimpleField<K>;
}

// 「備註事項」卡片插入的內容：自動標題＋「備註事項：」，下一行是可填寫的備註
export function simpleRemarksBlock(token: string) {
  return simpleMarker('標題') + SIMPLE_FIELDS.remarks.label + '：\n' + simpleMarker(token);
}

export function createSimpleList(kind: SimpleListKind, token: string = SIMPLE_LISTS[kind]): ReportSection {
  const item = { ...createSimpleField(kind === 'tasks' ? 'text' : 'work', kind === 'tasks' ? '待辦內容' : '施作工項'),
    label: kind === 'tasks' ? '待辦內容' : '施作工項', required: true };
  const fields: InputField[] = [item];
  let pattern = '〔項次〕' + simpleMarker(item.simpleToken);
  if (kind === 'work') {
    fields.push(createSimpleField('workers'));
    pattern += '\n    施工人員：〔施工人員〕';
  }
  if (kind === 'completed') {
    fields.push(createSimpleField('quantity'));
    pattern += '〔完成數量〕';
  }
  return {
    ...createSection(SIMPLE_LISTS[kind]), mode: 'repeat', fields,
    simpleList: { token, pattern },
  };
}

export function createSimpleTemplate() {
  return { ...createTemplate('新簡易模板'), simple: { text: '' }, sections: [createSection('基本資料')] };
}

export type SimpleCardModule = ReportTemplate & { simple: { text: string } };

/** 模板裡已經用掉的卡片名稱（欄位、清單、模組卡片、模組裡面的卡片、日期等自動卡片） */
export function usedSimpleTokens(template: ReportTemplate) {
  const [header, ...lists] = template.sections;
  const occupied = new Set<string>([...SIMPLE_HEADER_TOKENS, ...SIMPLE_ITEM_TOKENS]);
  for (const token of simpleTokens(simpleFlatText(template.simple))) occupied.add(token);
  for (const block of template.simple?.blocks ?? []) occupied.add(block.token);
  for (const field of header?.fields ?? []) if (field.simpleToken) occupied.add(field.simpleToken);
  for (const list of lists) if (list.simpleList) occupied.add(list.simpleList.token);
  return occupied;
}

/**
 * 展開模組卡片後的文字，以及每張卡片在展開後的位置（算卡片編號用）：
 * top：日報文字裡每張卡片（不含模組卡片）→ 展開後的位置；blockStart：模組卡片的內容從哪裡開始。
 */
export function simpleFlatPositions(simple: SimpleText) {
  const top = new Map<number, number>();
  const blockStart = new Map<string, number>();
  let flat = '';
  for (const part of simplePatternParts(simple.text)) {
    if (part.kind === 'text') { flat += part.text; continue; }
    const block = simple.blocks?.find(item => item.token === part.token);
    if (block) {
      if (!blockStart.has(block.token)) blockStart.set(block.token, flat.length);
      flat += block.text;
      continue;
    }
    top.set(part.start, flat.length);
    flat += simpleMarker(part.token);
  }
  return { flat, top, blockStart };
}

/**
 * 〔標題〕卡片是第幾個（和輸出一樣）：日報文字裡的標題一套，每張卡片模組裡的標題各自從 1 開始。
 * 選「接續日報的編號」時，模組裡的標題和日報的標題照輸出順序一起往下編。
 * block 是模組卡片的 token：算這個模組裡的標題；沒給就是日報文字裡的標題。
 * ordinals：文字裡〔標題〕的位置 → 第幾個；total：這一套共有幾個（兩個以上才在卡片上顯示編號）。
 */
export function simpleHeadingOrdinals(simple: SimpleText, settings: OutputSettings, block?: string) {
  const ordinals = new Map<number, number>();
  const blocks = simple.blocks ?? [];
  const headings = (text: string) => simplePatternParts(text)
    .flatMap(part => part.kind === 'card' && part.token === '標題' ? [part.start] : []);
  if (settings.simpleBlockHeadingFormat !== 'continue') {
    const own = headings(block === undefined ? simple.text : blocks.find(item => item.token === block)?.text ?? '');
    own.forEach((start, index) => ordinals.set(start, index + 1));
    return { ordinals, total: own.length };
  }
  let total = 0;
  for (const part of simplePatternParts(simple.text)) {
    if (part.kind !== 'card') continue;
    const inner = blocks.find(item => item.token === part.token);
    if (inner) for (const start of headings(inner.text)) {
      total += 1;
      if (block === inner.token && !ordinals.has(start)) ordinals.set(start, total);
    } else if (part.token === '標題') {
      total += 1;
      if (block === undefined) ordinals.set(part.start, total);
    }
  }
  return { ordinals, total };
}

/** 只留下日報文字裡還有用到的模組卡片 */
export function placedSimpleBlocks(simple: SimpleText): SimpleText {
  if (!simple.blocks) return simple;
  const tokens = new Set(simpleTokens(simple.text));
  const blocks = simple.blocks.filter(block => tokens.has(block.token));
  return blocks.length ? { text: simple.text, blocks } : { text: simple.text };
}

/**
 * 放進卡片模組：日報文字裡只會出現一張模組卡片，
 * 模組裡的欄位、清單複製一份（名稱重複時自動加編號），內容存在 simple.blocks。
 */
export function insertSimpleModule(template: ReportTemplate, module: SimpleCardModule, put: (text: string) => string) {
  const [header, ...lists] = template.sections;
  if (!header) return template;

  const occupied = usedSimpleTokens(template);
  const replacements = new Map<string, string>();
  function copyToken(old: string) {
    const token = uniqueSimpleToken(simpleTokenBase(old), occupied);
    occupied.add(token);
    replacements.set(old, token);
    return token;
  }

  const [moduleHeader, ...moduleLists] = placedSimpleSections(module).map(duplicateSection);
  const fields = (moduleHeader?.fields ?? []).map(field => field.simpleToken
    ? { ...field, simpleToken: copyToken(field.simpleToken) } : field);
  const copies = moduleLists.map(list => list.simpleList
    ? { ...list, simpleList: { ...list.simpleList, token: copyToken(list.simpleList.token) } } : list);

  const pattern = fillSimpleText(simpleFlatText(module.simple), token => simpleMarker(replacements.get(token) ?? token));
  const name = module.name.trim() || '卡片模組';
  const token = uniqueSimpleToken(name, occupied);
  const blocks = [...(template.simple?.blocks ?? []), { token, name, text: pattern }];
  return { ...template, sections: [{ ...header, fields: [...header.fields, ...fields] }, ...lists, ...copies],
    simple: { text: put(simpleMarker(token)), blocks } };
}

export function createToolboxExample(template: ReportTemplate) {
  const header = template.sections[0] ?? createSection('基本資料');
  const project = createSimpleField('project');
  const manager = createSimpleField('people', '管理人數');
  const crew = createSimpleField('people', '出工人數');
  return {
    ...template,
    name: template.name === '新簡易模板' ? '工具箱會議' : template.name,
    simple: { text: [
      '〔工地專案名稱〕_工具箱會議',
      '日期：〔日期〕〔星期〕 天氣：〔天氣〕',
      '', '〔標題〕出工人數', 'C棟管理人員：〔管理人數〕', 'C1棟帷幕實際出工數：〔出工人數〕',
      '', '〔標題〕工項：', '〔工項清單〕',
      '', '〔標題〕已完成工作：', '〔已完成工作〕',
      '', '〔標題〕待辦事項：', '〔待辦清單〕',
    ].join('\n') },
    sections: [
      { ...header, fields: [
        { ...project, defaultValue: 'C1棟帷幕工程', required: true },
        { ...createSimpleField('weather'), required: true },
        { ...manager, label: 'C棟管理人員', required: true },
        { ...crew, label: 'C1棟帷幕實際出工數', required: true },
      ] },
      createSimpleList('work'), createSimpleList('completed'), createSimpleList('tasks'),
    ],
  } satisfies ReportTemplate;
}

function placedFields(fields: ReportField[], tokens: string[]) {
  return tokens.flatMap(token => {
    const field = fields.find(candidate => candidate.simpleToken === token);
    return field ? [field] : [];
  });
}

export function placedSimpleSections(template: ReportTemplate): ReportSection[] {
  if (!template.simple) return template.sections;
  const [header, ...lists] = template.sections;
  if (!header) return [];
  const tokens = simpleTokens(simpleFlatText(template.simple));
  const usedLists = tokens.flatMap(token => {
    const list = lists.find(candidate => candidate.simpleList?.token === token);
    return list?.simpleList ? [{ ...list, fields: placedFields(list.fields, simpleTokens(list.simpleList.pattern)) }] : [];
  });
  return [{ ...header, fields: placedFields(header.fields, tokens) }, ...usedLists];
}

export function simpleTemplateIssue(template: ReportTemplate) {
  if (!template.simple) return null;
  if (!template.simple.text.trim()) return '請輸入日報的固定文字，或加入可填寫欄位。';
  const placedTokens = new Set(simpleTokens(template.simple.text));
  const emptyBlock = template.simple.blocks?.find(block => placedTokens.has(block.token) && !block.text.trim());
  if (emptyBlock) return '「' + emptyBlock.name + '」裡面還沒有內容，請點它加入卡片或文字。';
  const [header, ...lists] = placedSimpleSections(template);
  if (!header) return '簡易模板缺少基本資料。';
  const allowed = new Set<string>(SIMPLE_HEADER_TOKENS);
  for (const field of header.fields) if (field.simpleToken) allowed.add(field.simpleToken);
  for (const list of lists) if (list.simpleList) {
    const { token, pattern } = list.simpleList;
    allowed.add(token);
    const listAllowed = new Set<string>(SIMPLE_ITEM_TOKENS);
    for (const field of list.fields) if (field.simpleToken) listAllowed.add(field.simpleToken);
    const unknown = simpleTokens(pattern).find(item => !listAllowed.has(item));
    if (unknown) return '「' + list.title + '」找不到欄位 ' + simpleMarker(unknown) + '。';
    if (!list.fields.length) return '請在「' + list.title + '」的單筆格式加入至少一個可填寫欄位。';
  }
  const unknown = simpleTokens(simpleFlatText(template.simple)).find(token => !allowed.has(token));
  return unknown ? '找不到欄位 ' + simpleMarker(unknown) + '，請從欄位列加入或修改文字。' : null;
}
