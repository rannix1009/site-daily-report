import AsyncStorage from '@react-native-async-storage/async-storage';

export const stampPositions = {
  'top-left': '左上角', 'top-center': '上方', 'top-right': '右上角',
  'bottom-left': '左下角', 'bottom-center': '下方', 'bottom-right': '右下角',
} as const;
export const stampFields = { date: '日期', project: '專案名稱', building: '棟別', caption: '工項說明' } as const;
export type StampPosition = keyof typeof stampPositions;
export type StampField = keyof typeof stampFields;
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
  lineBreaks?: [boolean, boolean, boolean];
  inlinePairs?: [boolean, boolean];
};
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

export function getStampLineBreaks(layout: Pick<StampLayout, 'lineBreaks' | 'inlinePairs'>): [boolean, boolean, boolean] {
  if (Array.isArray(layout.lineBreaks) && layout.lineBreaks.length === 3) {
    return [layout.lineBreaks[0] !== false, layout.lineBreaks[1] !== false, layout.lineBreaks[2] !== false];
  }
  return [layout.inlinePairs?.[0] !== true, true, layout.inlinePairs?.[1] !== true];
}

export async function loadStampLayout(): Promise<StampLayout> {
  const raw = await AsyncStorage.getItem(layoutKey);
  if (!raw) return defaultStampLayout;
  const parsed = JSON.parse(raw);
  const position = Object.hasOwn(stampPositions, parsed?.position) ? parsed.position as StampPosition : defaultStampLayout.position;
  const order: StampField[] = Array.isArray(parsed?.order)
    ? [...new Set<StampField>(parsed.order.filter((key: string) => Object.hasOwn(stampFields, key)))] : [];
  return {
    position,
    order: [...order, ...defaultStampLayout.order.filter(key => !order.includes(key))],
    lineBreaks: getStampLineBreaks(parsed ?? {}),
  };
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

export function buildStampText(layout: StampLayout, fields: Record<StampField, string>) {
  const breaks = getStampLineBreaks(layout);
  const lines: string[] = [];
  let line = '';
  layout.order.forEach((field, index) => {
    const value = fields[field].trim();
    if (value) line = line ? line + '　' + value : value;
    if (breaks[index] !== false && line) {
      lines.push(line);
      line = '';
    }
  });
  return lines.join('\n');
}
