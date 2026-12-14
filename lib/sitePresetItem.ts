export type PresetItemKind = 'text' | 'number' | 'quantity';
export type QuantityMode = 'progress' | 'single' | 'range';

export type PresetItemSystem =
  | { kind: 'number'; prefix: string; infix: string; digits: string; suffix: string }
  | { kind: 'quantity'; mode: QuantityMode; first: string; second: string };

export const presetItemKindLabels = { text: '純項目', number: '編號', quantity: '數量' } as const;
export const quantityModeLabels = { progress: '完成百分比', single: '數量', range: '數量區間' } as const;

export function createPresetItemSystem(kind: PresetItemKind): PresetItemSystem | null {
  if (kind === 'number') return { kind, prefix: '', infix: '', digits: '', suffix: '' };
  if (kind === 'quantity') return { kind, mode: 'single', first: '', second: '' };
  return null;
}

export function normalizePresetItemSystem(value: unknown): PresetItemSystem | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  const part = (key: string) => typeof raw[key] === 'string' ? raw[key].slice(0, 24) : '';
  const digits = (key: string) => part(key).replace(/\D/g, '').slice(0, 9);
  if (raw.kind === 'number') return { kind: 'number', prefix: part('prefix'), infix: part('infix'), digits: digits('digits'), suffix: part('suffix') };
  if (raw.kind === 'quantity') return {
    kind: 'quantity', mode: raw.mode === 'range' || raw.mode === 'progress' ? raw.mode : 'single',
    first: digits('first'), second: digits('second'),
  };
  return null;
}

export function formatPresetItem(label: string, system: PresetItemSystem | null): string {
  if (!system) return label.trim();
  if (system.kind === 'number') {
    if (!system.digits) return '';
    return [label, system.prefix + system.infix + system.digits + system.suffix].filter(Boolean).join(' ').trim();
  }
  if (!system.first) return '';
  const first = Number(system.first);
  if (system.mode === 'single') return `${label} ${first}`.trim();
  if (!system.second) return '';
  const second = Number(system.second);
  if (system.mode === 'range') return first <= second ? `${label} ${first}–${second}`.trim() : '';
  if (second <= 0 || first > second) return '';
  return `${label} ${first}/${second} 完成 ${Math.round(first / second * 100)}%`.trim();
}
