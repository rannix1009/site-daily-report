import AsyncStorage from '@/lib/projectStorage';
import type { SitePresetCategory } from './sitePresets';

export const stampPositions = {
  'top-left': '左上角', 'top-center': '上方', 'top-right': '右上角',
  'bottom-left': '左下角', 'bottom-center': '下方', 'bottom-right': '右下角',
} as const;
/** 一定有的四張卡片 */
export const stampFields = { date: '日期', project: '專案名稱', building: '棟別', caption: '工項說明' } as const;
export type StampPosition = keyof typeof stampPositions;
export type BaseStampField = keyof typeof stampFields;
/** 使用者另外加入的項目卡片：「item:」加上項目的 id，例如 item:floor、item:percent */
export type ItemStampField = `item:${string}`;
export type StampField = BaseStampField | ItemStampField;
export const STAMP_ITEM_PREFIX = 'item:';
export function isItemStampField(field: string): field is ItemStampField {
  return field.startsWith(STAMP_ITEM_PREFIX) && field.length > STAMP_ITEM_PREFIX.length;
}
export const stampItemField = (categoryId: string): ItemStampField => `${STAMP_ITEM_PREFIX}${categoryId}`;
export const stampItemCategoryId = (field: ItemStampField) => field.slice(STAMP_ITEM_PREFIX.length);
function isStampField(value: unknown): value is StampField {
  return typeof value === 'string' && (Object.hasOwn(stampFields, value) || isItemStampField(value));
}
export type StampKind = 'report' | 'time';
export const stampStyles = { light: '淺底', dark: '深底', plain: '純文字', retro: '舊相機' } as const;
export const borderChoices = { none: '無框', solid: '實線', dashed: '虛線', dotted: '點線' } as const;
export type PhotoBorder = keyof typeof borderChoices;
export type StampAppearance = {
  style: keyof typeof stampStyles; size: number;
  /** Background alpha only. Never apply this to the containing view. */
  opacity?: number;
  border?: PhotoBorder;
  ink?: string;
  /** Older plain and date-camera stamps never had a background. */
  backdrop?: boolean;
};
export type StampPreset = { id: string; appearance: StampAppearance };
export type StampLayout = {
  position: StampPosition;
  order: StampField[];
  /** 第 i 張卡片後面要不要換行（長度＝卡片數－1；沒寫的當作換行） */
  lineBreaks?: boolean[];
  inlinePairs?: [boolean, boolean];
  /** 不印在照片上的欄位（卡片仍保留在原位置，可隨時再打開） */
  hidden?: StampField[];
};
/** 拖曳卡片的放置位置：放進某一行的第 index 個位置，或在第 newLine 行之前另起一行 */
export type StampDropTarget = { line: number; index: number } | { newLine: number };
export const stampPositionList = Object.keys(stampPositions) as StampPosition[];

export function stampPositionAt(x: number, y: number): StampPosition {
  'worklet';
  const horizontal = Math.min(2, Math.max(0, Math.floor(x * 3)));
  return stampPositionList[(y < 0.5 ? 0 : 3) + horizontal];
}
export const stampSizeBounds = { min: 0.017, max: 0.092 };
export function normalizeStampOpacity(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
}
export function stampAlpha(value: StampAppearance) {
  if (!value.backdrop && (value.style === 'plain' || value.style === 'retro')) return 0;
  return normalizeStampOpacity(value.opacity);
}
export function stampColors(value: StampAppearance) {
  const light = value.style === 'light';
  const alpha = stampAlpha(value);
  const ink = value.ink ?? (light ? '#202124' : value.style === 'retro' ? '#FFAA42' : '#FFFFFF');
  return { ink, background: light ? `rgba(255,255,255,${alpha})` : `rgba(0,0,0,${alpha})` };
}
export const defaultStampLayout: StampLayout = { position: 'bottom-left', order: ['date', 'project', 'building', 'caption'] };
export const defaultStampAppearance: Record<StampKind, StampAppearance> = {
  report: { style: 'light', size: 0.033, opacity: 0.92 },
  time: { style: 'dark', size: 0.035, opacity: 1 },
};
const layoutKey = 'cameraReportWatermarkLayout';
const appearanceKey = 'photoStampAppearance';
let stampWrites: Promise<unknown> = Promise.resolve();

export function stampDisplayText(text: string, style: StampAppearance['style']) {
  if (style !== 'retro') return text;
  const match = /^(\d{1,4})\.(\d{1,2})\.(\d{1,2}) ([0-2]\d:[0-5]\d)$/.exec(text);
  if (!match) return text;
  const [, year, month, day, time] = match;
  const shortYear = String(Number(year) + 1911).slice(-2);
  return `’${shortYear} ${month.padStart(2, '0')} ${day.padStart(2, '0')}  ${time}`;
}

export function sameStampAppearance(a: StampAppearance, b: StampAppearance) {
  return a.style === b.style && a.size === b.size && stampAlpha(a) === stampAlpha(b)
    && (a.border ?? 'none') === (b.border ?? 'none') && a.ink === b.ink;
}

/** 每張卡片後面要不要換行（長度＝卡片數－1）；舊版只有 inlinePairs 的設定會換算過來 */
export function getStampLineBreaks(layout: Pick<StampLayout, 'lineBreaks' | 'inlinePairs'> & { order?: unknown[] }): boolean[] {
  const count = Math.max(0, (Array.isArray(layout.order) ? layout.order.length : 4) - 1);
  const saved = Array.isArray(layout.lineBreaks) ? layout.lineBreaks.map((value) => value !== false)
    : [layout.inlinePairs?.[0] !== true, true, layout.inlinePairs?.[1] !== true];
  return Array.from({ length: count }, (_, index) => saved[index] ?? true);
}

export async function loadStampLayout(): Promise<StampLayout> {
  const raw = await AsyncStorage.getItem(layoutKey);
  if (!raw) return defaultStampLayout;
  const parsed = JSON.parse(raw);
  const position = Object.hasOwn(stampPositions, parsed?.position) ? parsed.position as StampPosition : defaultStampLayout.position;
  const saved: StampField[] = Array.isArray(parsed?.order) ? [...new Set<StampField>(parsed.order.filter(isStampField))] : [];
  const hidden: StampField[] = Array.isArray(parsed?.hidden) ? [...new Set<StampField>(parsed.hidden.filter(isStampField))] : [];
  const missing = defaultStampLayout.order.filter((key) => !saved.includes(key));
  const order = [...saved, ...missing];
  const breaks = getStampLineBreaks({ ...(parsed ?? {}), order: saved });
  return {
    position,
    order,
    // 補回來的基本卡片各自一行
    lineBreaks: [...breaks, ...(saved.length && missing.length ? [true] : []), ...missing.slice(1).map(() => true)]
      .slice(0, Math.max(0, order.length - 1)),
    ...(hidden.length ? { hidden } : {}),
  };
}

/** 依換行設定把欄位分成一行一行，例如 [[日期, 專案], [棟別, 工項]] */
export function getStampLines(layout: Pick<StampLayout, 'order' | 'lineBreaks' | 'inlinePairs'>): StampField[][] {
  const breaks = getStampLineBreaks(layout);
  const lines: StampField[][] = [[]];
  layout.order.forEach((field, index) => {
    lines[lines.length - 1].push(field);
    if (index < layout.order.length - 1 && breaks[index] !== false) lines.push([]);
  });
  return lines.filter((line) => line.length > 0);
}

/** 把「一行一行」的排列存回原本的欄位順序＋換行設定 */
export function stampLayoutFromLines(layout: StampLayout, lines: StampField[][]): StampLayout {
  const rows = lines.filter((line) => line.length > 0);
  const order = rows.flat();
  const lineEnds = new Set(rows.map((line) => line[line.length - 1]));
  const lineBreaks = order.slice(0, -1).map((field) => lineEnds.has(field));
  const { inlinePairs: _legacy, ...rest } = layout;
  return { ...rest, order, lineBreaks };
}

/** 把一張卡片拖到新位置；index 以「目標行裡其他卡片」計算，newLine 以原本的行號計算 */
export function moveStampField(lines: StampField[][], field: StampField, target: StampDropTarget): StampField[][] {
  const rows = lines.map((line) => line.filter((item) => item !== field));
  if ('newLine' in target) {
    rows.splice(Math.max(0, Math.min(rows.length, target.newLine)), 0, [field]);
  } else {
    const row = rows[target.line];
    if (!row) return lines;
    row.splice(Math.max(0, Math.min(row.length, target.index)), 0, field);
  }
  return rows.filter((line) => line.length > 0);
}

export function toggleStampField(layout: StampLayout, field: StampField): StampLayout {
  const hidden = layout.hidden ?? [];
  const next = hidden.includes(field) ? hidden.filter((item) => item !== field) : [...hidden, field];
  return { ...layout, hidden: next };
}
/** 加入一張項目卡片：放在最後面、自己一行 */
export function addStampItemField(layout: StampLayout, field: ItemStampField): StampLayout {
  if (layout.order.includes(field)) return layout;
  const lines = getStampLines(layout);
  return stampLayoutFromLines(layout, [...lines, [field]]);
}

/** 拿掉一張項目卡片（基本的四張不能拿掉） */
export function removeStampItemField(layout: StampLayout, field: ItemStampField): StampLayout {
  if (!layout.order.includes(field)) return layout;
  const lines = getStampLines(layout).map((line) => line.filter((item) => item !== field));
  const next = stampLayoutFromLines(layout, lines);
  const hidden = (layout.hidden ?? []).filter((item) => item !== field);
  const { hidden: _old, ...rest } = next;
  return hidden.length ? { ...rest, hidden } : rest;
}

/** 拿掉已經不存在的項目卡片（例如項目被刪除了） */
export function pruneStampLayout(layout: StampLayout, exists: (categoryId: string) => boolean): StampLayout {
  return layout.order.reduce((current, field) =>
    isItemStampField(field) && !exists(stampItemCategoryId(field)) ? removeStampItemField(current, field) : current, layout);
}

export const saveStampLayout = (layout: StampLayout) => AsyncStorage.setItem(layoutKey, JSON.stringify(layout));

function parseStampAppearance(kind: StampKind, value: unknown): StampAppearance | undefined {
  const candidate = value as Partial<StampAppearance> | null;
  if (!candidate || typeof candidate.style !== 'string' || !Object.hasOwn(stampStyles, candidate.style)
    || (kind !== 'time' && candidate.style === 'retro') || typeof candidate.size !== 'number' || !Number.isFinite(candidate.size)) return;
  return {
    style: candidate.style,
    size: Math.min(stampSizeBounds.max, Math.max(stampSizeBounds.min, candidate.size)),
    opacity: normalizeStampOpacity(candidate.opacity),
    ...(candidate.border && Object.hasOwn(borderChoices, candidate.border) ? { border: candidate.border } : {}),
    ...(candidate.ink && /^#[\da-f]{6}$/i.test(candidate.ink) ? { ink: candidate.ink } : {}),
    ...(candidate.backdrop === true ? { backdrop: true } : {}),
  };
}

async function readStampPreferences(kind: StampKind) {
  const raw = await AsyncStorage.getItem(appearanceKey + ':' + kind);
  const parsed = raw ? JSON.parse(raw) : null;
  const values = Array.isArray(parsed?.presets) ? parsed.presets : [];
  const presets = values.flatMap((item: Partial<StampPreset> | null): StampPreset[] => {
    const appearance = parseStampAppearance(kind, item?.appearance);
    return typeof item?.id === 'string' && appearance ? [{ id: item.id, appearance }] : [];
  }) as StampPreset[];
  return {
    appearance: parseStampAppearance(kind, parsed) ?? defaultStampAppearance[kind], presets,
  };
}

export async function loadStampPreferences(kind: StampKind) {
  await stampWrites;
  return readStampPreferences(kind);
}

export async function loadStampAppearance(kind: StampKind): Promise<StampAppearance> {
  return (await loadStampPreferences(kind)).appearance;
}

function updateStampPreferences(kind: StampKind, update: (prefs: Awaited<ReturnType<typeof readStampPreferences>>) => Awaited<ReturnType<typeof readStampPreferences>>) {
  const result = stampWrites.then(async () => {
    const prefs = update(await readStampPreferences(kind));
    await AsyncStorage.setItem(appearanceKey + ':' + kind, JSON.stringify({ ...prefs.appearance, presets: prefs.presets }));
    return prefs;
  });
  stampWrites = result.catch(() => undefined);
  return result;
}

export const saveStampAppearance = (kind: StampKind, value: StampAppearance) =>
  updateStampPreferences(kind, prefs => ({ ...prefs, appearance: parseStampAppearance(kind, value) ?? prefs.appearance }));

export function saveStampPreset(kind: StampKind, value: StampAppearance) {
  return updateStampPreferences(kind, prefs => {
    const appearance = parseStampAppearance(kind, value) ?? prefs.appearance;
    if (prefs.presets.some(preset => sameStampAppearance(preset.appearance, appearance))) return { ...prefs, appearance };
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    return { appearance, presets: [...prefs.presets, { id, appearance }] };
  });
}

export const deleteStampPreset = (kind: StampKind, id: string) =>
  updateStampPreferences(kind, prefs => ({ ...prefs, presets: prefs.presets.filter(preset => preset.id !== id) }));

/** fields：每張卡片要印的文字（沒給的卡片當作空白） */
export function buildStampText(layout: StampLayout, fields: Partial<Record<StampField, string>>) {
  const breaks = getStampLineBreaks(layout);
  const hidden = layout.hidden ?? [];
  const lines: string[] = [];
  let line = '';
  layout.order.forEach((field, index) => {
    const value = hidden.includes(field) ? '' : (fields[field] ?? '').trim();
    if (value) line = line ? line + '　' + value : value;
    if (breaks[index] !== false && line) {
      lines.push(line);
      line = '';
    }
  });
  return lines.join('\n');
}

/** 拆浮水印文字時需要知道的項目資料 */
export type StampItemSource = Pick<SitePresetCategory, 'id' | 'kind' | 'items' | 'order'>;

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 各種項目寫進文字的樣子。第 1 組是前面那個字（用來確認是完整的一段），第 2 組才是項目的文字。
 * 完成進度一定最先找（就算沒加卡片也會先佔住），百分比才不會把「3/10完成30%」裡的 30% 拿走。
 */
const PROGRESS_PATTERN = '()(\\d+\\s?\\/\\s?\\d+\\s?完成\\s?\\d+(?:\\.\\d+)?%)';
// 保留時間卡片的外框和整個區間。只在選用四碼格式時辨識單獨的 1700，避開材料編號、日期和數量。
function stampTimePattern(compact: boolean) {
  const clock = '(?:[01][0-9]|2[0-3]):?[0-5][0-9]';
  const interval = clock + ' *[-~～至－] *' + clock;
  const single = compact ? clock : '(?:[01][0-9]|2[0-3]):[0-5][0-9]';
  const span = '(?:' + interval + '|' + clock + ')';
  const wrapped = '【' + span + '】|（' + span + '）|\\[' + span + '\\]';
  const bare = '(?:' + interval + '|' + single + ')(?![A-Za-z0-9:./%]|-[0-9]|年|元|公斤|件|人|台|組)';
  return '(^|(?=[【（\\[])|[^A-Za-z0-9:./-])(' + wrapped + '|' + bare + ')';
}
const KIND_PATTERNS: [SitePresetCategory['kind'], string][] = [
  ['materialCode', '(^|[^A-Za-z0-9])(TC1-[A-Z]{1,2}\\d{1,3}-\\d{2}(?:~TC1-[A-Z]{1,2}\\d{1,3}-\\d{2})?|[ML]\\d{3}(?:~[ML]\\d{3})?)'],
  ['time', stampTimePattern(false)],
  ['floor', '(^|[^A-Za-z0-9-])(\\d{1,3}F(?:~\\d{1,3}F)?)'],
  ['percent', '(^|[^\\d./])(\\d{1,3}(?:\\.\\d{1,2})?%)'],
];

/**
 * 有加入項目卡片時：從工項說明裡找出屬於那個項目的文字，拿出來放到那張卡片。
 * 例如加入「樓層」「百分比」卡片後，「12F 安裝 50%」→ 樓層「12F」、百分比「50%」、工項說明「安裝」。
 * 一般選項的項目（區域、工項類型、自己新增的…）用它的選項文字來找。
 */
export function splitStampItemFields(
  text: string,
  layout: Pick<StampLayout, 'order'>,
  categories: StampItemSource[],
  /** 材料編號的找法（照「預設值設定」裡的編號格式產生）；沒給就用原本的 M001／L001／TC1-N13-05 */
  materialCodePattern?: string,
  compactTime = false,
): { rest: string; values: Partial<Record<StampField, string>> } {
  const wanted = new Map<string, ItemStampField>();
  for (const field of layout.order) if (isItemStampField(field)) wanted.set(stampItemCategoryId(field), field);
  const values: Partial<Record<StampField, string>> = {};
  if (!wanted.size || !text) return { rest: text, values };

  const shown = [...categories].filter((category) => wanted.has(category.id)).sort((a, b) => a.order - b.order);
  const fieldOfKind = (kind: SitePresetCategory['kind']) => {
    const category = shown.find((item) => item.kind === kind);
    return category ? wanted.get(category.id) ?? null : null;
  };
  const matchers: { field: ItemStampField | null; pattern: string }[] = [
    { field: fieldOfKind('progress'), pattern: PROGRESS_PATTERN },
    ...KIND_PATTERNS.flatMap(([kind, pattern]) => {
      const field = fieldOfKind(kind);
      const used = kind === 'materialCode' && materialCodePattern ? materialCodePattern
        : kind === 'time' && compactTime ? stampTimePattern(true) : pattern;
      return field ? [{ field, pattern: used }] : [];
    }),
    ...shown.flatMap((category) => {
      if (category.kind !== 'preset' && category.kind !== 'materialCode') return [];
      const words = [...new Set(category.items.map((item) => item.trim()).filter(Boolean))]
        .sort((a, b) => b.length - a.length).map(escapeRegExp);
      const field = wanted.get(category.id);
      return words.length && field ? [{ field, pattern: `()(${words.join('|')})` }] : [];
    }),
  ];

  const spans: { start: number; end: number; field: ItemStampField | null }[] = [];
  for (const { field, pattern } of matchers) {
    const regex = new RegExp(pattern, 'g');
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text))) {
      const start = match.index + match[1].length;
      const end = start + match[2].length;
      if (!spans.some((span) => start < span.end && end > span.start)) spans.push({ start, end, field });
      if (match[0].length === 0) regex.lastIndex++;
    }
  }
  const taken = spans.filter((span) => span.field).sort((a, b) => a.start - b.start);
  if (!taken.length) return { rest: text, values };

  let rest = '';
  let cursor = 0;
  for (const span of taken) {
    const field = span.field as ItemStampField;
    const piece = text.slice(span.start, span.end);
    values[field] = values[field] ? `${values[field]} ${piece}` : piece;
    rest += text.slice(cursor, span.start) + ' ';
    cursor = span.end;
  }
  rest += text.slice(cursor);
  rest = rest.split('\n').map((line) => line.replace(/[ \t　]+/g, ' ').trim()).filter(Boolean).join('\n');
  return { rest, values };
}
