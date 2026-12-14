export const MATERIAL_CODE_LIMIT = 1000;
export const MATERIAL_CODE_LENGTH = 80;

export type CodeContextField = 'floor' | 'building' | 'material';
export type CodeContext = Record<CodeContextField, string>;
export type CodeSegment =
  | { kind: 'text' | 'separator' | 'options' | 'list'; value: string }
  | { kind: 'context'; source: CodeContextField }
  | { kind: 'sequence'; first: string; last: string; digits: string; step: string; exclude: string };

type NumberingResult = { codes: string[]; error: string };
type Interval = { first: number; last: number; digits: number; alphabet: 'upper' | 'lower' | null };

export function materialCodeKey(code: string) {
  return code.trim().normalize('NFKC').toUpperCase();
}

function interval(first: string, last: string): Interval | undefined {
  const a = first.normalize('NFKC').trim();
  const b = last.normalize('NFKC').trim();
  if (/^\d{1,9}$/.test(a) && /^\d{1,9}$/.test(b)) {
    const padded = /^0\d/.test(a) || /^0\d/.test(b);
    return { first: Number(a), last: Number(b), digits: padded ? Math.max(a.length, b.length) : 1, alphabet: null };
  }
  const alphabet = /^[A-Z]$/.test(a) && /^[A-Z]$/.test(b) ? 'upper'
    : /^[a-z]$/.test(a) && /^[a-z]$/.test(b) ? 'lower' : null;
  if (alphabet) return { first: a.charCodeAt(0), last: b.charCodeAt(0), digits: 1, alphabet };
  return undefined;
}

function boundedInteger(value: string, min: number, max: number, label: string) {
  const normalized = value.normalize('NFKC').trim();
  if (!/^\d+$/.test(normalized) || Number(normalized) < min || Number(normalized) > max) {
    throw new Error(`${label}請輸入 ${min} 至 ${max} 的整數。`);
  }
  return Number(normalized);
}

function intervalValues(range: Interval, step: number, excluded: ReadonlySet<string>, digits = range.digits) {
  const direction = range.last < range.first ? -1 : 1;
  const count = Math.floor(Math.abs(range.last - range.first) / step) + 1;
  if (count > MATERIAL_CODE_LIMIT + excluded.size) throw new Error('一次最多生成 1,000 筆。請縮小範圍或加大間隔。');
  const values: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const value = range.first + i * step * direction;
    const token = range.alphabet ? String.fromCharCode(value) : String(value);
    if (excluded.has(token.toUpperCase())) continue;
    values.push(range.alphabet ? token : token.padStart(digits, '0'));
  }
  return values;
}

function listValues(value: string, expand: boolean) {
  const values: string[] = [];
  for (const item of value.split(/[,，、;；\n]+/).map(part => part.trim()).filter(Boolean)) {
    const parts = expand && /^(\d{1,9}|[A-Za-z])\s*[~～至–—-]\s*(\d{1,9}|[A-Za-z])$/.exec(item.normalize('NFKC'));
    if (parts) {
      const range = interval(parts[1], parts[2]);
      if (!range) throw new Error(`無法辨識「${item}」的區間。請使用相同類型的起點和終點。`);
      values.push(...intervalValues(range, 1, new Set()));
    } else values.push(item);
    if (values.length > MATERIAL_CODE_LIMIT) throw new Error('一次最多輸入 1,000 項。');
  }
  return values;
}

function segmentValues(segment: CodeSegment, context: CodeContext): string[] {
  switch (segment.kind) {
    case 'text': return segment.value ? [segment.value] : [];
    case 'separator': return [segment.value];
    case 'options': return listValues(segment.value, false);
    case 'list': return listValues(segment.value, true);
    case 'context': return context[segment.source] ? [context[segment.source]] : [];
    case 'sequence': {
      const range = interval(segment.first, segment.last);
      if (!range) throw new Error('流水編號請輸入數字範圍（例如 01 到 30）或單一字母範圍（例如 A 到 E）。');
      const step = boundedInteger(segment.step, 1, 999999999, '間隔');
      const digits = range.alphabet || !segment.digits.trim() ? range.digits : boundedInteger(segment.digits, 1, 9, '位數');
      const excluded = new Set(listValues(segment.exclude, true).map(item => {
        const key = item.normalize('NFKC').trim().toUpperCase();
        if (range.alphabet ? !/^[A-Z]$/.test(key) : !/^\d{1,9}$/.test(key)) {
          throw new Error('排除項目須與流水編號同為數字或字母。');
        }
        return range.alphabet ? key : String(Number(key));
      }));
      const values = intervalValues(range, step, excluded, digits);
      if (!values.length) throw new Error('這段流水編號的所有項目都被排除了。');
      return values;
    }
  }
}

function validateCodes(codes: string[]) {
  const trimmed = codes.map(code => code.trim()).filter(Boolean);
  if (trimmed.length > MATERIAL_CODE_LIMIT) throw new Error('一次最多生成 1,000 筆。');
  if (trimmed.some(code => code.length > MATERIAL_CODE_LENGTH)) throw new Error('每筆編號最多 80 個字。');
  return trimmed;
}

export function buildMaterialCodes(segments: CodeSegment[], context: CodeContext): NumberingResult {
  try {
    if (!segments.length) return { codes: [], error: '' };
    let codes = [''];
    for (const [index, segment] of segments.entries()) {
      const values = segmentValues(segment, context);
      if (!values.length) throw new Error(`請完成第 ${index + 1} 個編號元件的設定。`);
      if (codes.length * values.length > MATERIAL_CODE_LIMIT) throw new Error('組合超過 1,000 筆。請縮小範圍或減少選項。');
      codes = codes.flatMap(prefix => values.map(value => prefix + value));
    }
    return { codes: validateCodes(codes), error: '' };
  } catch (error) {
    return { codes: [], error: error instanceof Error ? error.message : '無法生成這組編號。' };
  }
}

export function parseMaterialCodeExamples(first: string, last: string): { segments: CodeSegment[]; error: string } {
  const start = first.trim();
  const end = last.trim();
  if (!start || !end) return { segments: [], error: '' };
  if (start === end) return { segments: [{ kind: 'text', value: start }], error: '' };
  const left = start.match(/\d+|\D+/g) ?? [];
  const right = end.match(/\d+|\D+/g) ?? [];
  const changed = left.flatMap((part, i) => part === right[i] ? [] : [i]);
  const position = changed[0];
  if (left.length !== right.length || changed.length !== 1 || !/^\d+$/.test(left[position]) || !/^\d+$/.test(right[position]) ||
      !interval(left[position], right[position])) {
    return { segments: [], error: '請讓首尾範例只有同一段數字不同。多段變化可用「自訂組合」。' };
  }
  const prefix = left.slice(0, position).join('');
  const suffix = left.slice(position + 1).join('');
  return { segments: [
    ...(prefix ? [{ kind: 'text' as const, value: prefix }] : []),
    { kind: 'sequence', first: left[position], last: right[position], digits: '', step: '1', exclude: '' },
    ...(suffix ? [{ kind: 'text' as const, value: suffix }] : []),
  ], error: '' };
}

export function readPastedMaterialCodes(value: string): NumberingResult {
  try { return { codes: validateCodes(value.split(/\r\n?|\n/)), error: '' }; }
  catch (error) { return { codes: [], error: error instanceof Error ? error.message : '無法讀取編號清單。' }; }
}

export function partitionMaterialCodes(codes: string[], existing: Iterable<string>) {
  const seen = new Set(Array.from(existing, materialCodeKey));
  const additions: string[] = [];
  for (const code of codes) {
    const key = materialCodeKey(code);
    if (seen.has(key)) continue;
    seen.add(key);
    additions.push(code);
  }
  return { additions, duplicateCount: codes.length - additions.length };
}
