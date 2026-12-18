/**
 * 「材料編號」項目可以選的材料，和每種材料的編號長什麼樣子（相機回報、快速輸入共用）。
 *
 * 編號格式用三個記號代表「會換掉的地方」：
 *   {編號} → 選的號碼（依「編號位數」補零）
 *   {樓層} → 選好的樓層數字（例如 12）
 *   {方位} → N／E／S／W
 * 例如：M{編號} → M001；TC1-{方位}{樓層}-{編號} → TC1-N13-05
 *
 * 這個檔案不碰手機的儲存空間，方便測試。
 */

export type CodeMaterial = {
  id: string;
  /** 材料名稱，例如「預埋件」 */
  name: string;
  /** 編號格式，例如「M{編號}」 */
  format: string;
  /** 編號補零到幾位：3 → 001 */
  digits: number;
  /** 最大的號碼 */
  max: number;
};

export const CODE_TOKENS = {
  number: '{編號}',
  floor: '{樓層}',
  dir: '{方位}',
} as const;
export const CODE_DIRS = ['N', 'E', 'S', 'W'] as const;
export type CodeDir = (typeof CODE_DIRS)[number];
export const CODE_DIR_LABEL: Record<CodeDir, string> = { N: '北 N', E: '東 E', S: '南 S', W: '西 W' };
export const CODE_DIGIT_OPTIONS = [1, 2, 3, 4] as const;
export const CODE_MAX_LIMIT = 999;
export const CODE_NAME_MAX_LENGTH = 12;
export const CODE_FORMAT_MAX_LENGTH = 30;

/** 原本的三種材料（舊版寫死的樣子） */
export const DEFAULT_CODE_MATERIALS: readonly CodeMaterial[] = [
  { id: 'embed', name: '預埋件', format: 'M{編號}', digits: 3, max: 144 },
  { id: 'secondary', name: '二次件', format: 'L{編號}', digits: 3, max: 144 },
  { id: 'unit', name: '單元', format: 'TC1-{方位}{樓層}-{編號}', digits: 2, max: 50 },
];

/** 設定畫面「常用格式」：點一下套用 */
export const CODE_FORMAT_PRESETS: readonly { format: string; digits: number }[] = [
  { format: 'M{編號}', digits: 3 },
  { format: 'TC1-{方位}{樓層}-{編號}', digits: 2 },
  { format: '{樓層}F-{編號}', digits: 3 },
];

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const toInt = (value: unknown, fallback: number) => {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n) : fallback;
};
const cleanText = (value: string) => value.normalize('NFKC').replace(/\s+/g, ' ').trim();

export const codeUsesFloor = (format: string) => format.includes(CODE_TOKENS.floor);
export const codeUsesDir = (format: string) => format.includes(CODE_TOKENS.dir);

export function cloneDefaultCodeMaterials(): CodeMaterial[] {
  return DEFAULT_CODE_MATERIALS.map((item) => ({ ...item }));
}

/** 檢查格式：一定要有 {編號}，只能用 {編號}{樓層}{方位} 三種記號 */
export function checkCodeFormat(format: string): { format: string; error?: string } {
  // 全形大括號也當成記號（中文輸入法常打出全形）
  const value = format.replace(/｛/g, '{').replace(/｝/g, '}').trim();
  if (!value) return { format: value, error: '請輸入編號格式，例如 M{編號}。' };
  if (value.length > CODE_FORMAT_MAX_LENGTH) return { format: value, error: `編號格式最多 ${CODE_FORMAT_MAX_LENGTH} 個字。` };
  if (!value.includes(CODE_TOKENS.number)) return { format: value, error: '格式裡一定要有「{編號}」，才知道號碼要放哪裡。' };
  const known: string[] = Object.values(CODE_TOKENS);
  const unknown = (value.match(/\{[^{}]*\}/g) ?? []).find((token) => !known.includes(token));
  if (unknown) return { format: value, error: `看不懂「${unknown}」。大括號裡只能寫 編號、樓層 或 方位。` };
  if (/[{}]/.test(value.replace(/\{(編號|樓層|方位)\}/g, ''))) {
    return { format: value, error: '大括號要成對，例如 {編號}。' };
  }
  return { format: value };
}

/** 檢查名稱：不能空白、不能太長、不能和其他材料一樣 */
export function checkCodeMaterialName(name: string, others: readonly CodeMaterial[]): { name: string; error?: string } {
  const value = cleanText(name);
  if (!value) return { name: value, error: '請輸入材料名稱。' };
  if (value.length > CODE_NAME_MAX_LENGTH) return { name: value, error: `材料名稱最多 ${CODE_NAME_MAX_LENGTH} 個字。` };
  if (others.some((item) => cleanText(item.name) === value)) return { name: value, error: `已經有「${value}」了，請換一個名稱。` };
  return { name: value };
}

/** 存起來的設定：壞掉的資料略過，全部壞掉就回到原本的三種 */
export function normalizeCodeMaterials(raw: unknown): CodeMaterial[] {
  if (!Array.isArray(raw)) return cloneDefaultCodeMaterials();
  const list: CodeMaterial[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const value = item as Partial<CodeMaterial>;
    if (typeof value.id !== 'string' || !value.id || list.some((other) => other.id === value.id)) continue;
    const name = checkCodeMaterialName(typeof value.name === 'string' ? value.name : '', list);
    const format = checkCodeFormat(typeof value.format === 'string' ? value.format : '');
    if (name.error || format.error) continue;
    list.push({
      id: value.id,
      name: name.name,
      format: format.format,
      digits: clamp(toInt(value.digits, 3), 1, 4),
      max: clamp(toInt(value.max, 100), 1, CODE_MAX_LIMIT),
    });
  }
  return list.length ? list : cloneDefaultCodeMaterials();
}

export type CodeContext = { floor?: number | null; dir?: CodeDir };

/** 一個編號，例如 M001；格式要樓層但還沒選樓層時回傳空字串 */
export function materialCodeText(material: CodeMaterial, n: number, context: CodeContext = {}) {
  const floor = context.floor && context.floor > 0 ? Math.round(context.floor) : null;
  if (codeUsesFloor(material.format) && !floor) return '';
  const number = String(Math.max(0, Math.round(n))).padStart(material.digits, '0');
  return material.format
    .split(CODE_TOKENS.number).join(number)
    .split(CODE_TOKENS.floor).join(floor ? String(floor) : '')
    .split(CODE_TOKENS.dir).join(context.dir ?? 'N');
}

/** 單號 M001；區間 M001~M005（小的號碼在前面） */
export function materialCodeRange(material: CodeMaterial, start: number, end: number, context: CodeContext = {}) {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  const first = materialCodeText(material, a, context);
  if (!first || a === b) return first;
  return `${first}~${materialCodeText(material, b, context)}`;
}

/** 設定畫面的例子：樓層用 12、方位用 N */
export function materialCodeExamples(material: CodeMaterial) {
  const context: CodeContext = { floor: 12, dir: 'N' };
  return {
    single: materialCodeText(material, 1, context),
    range: materialCodeRange(material, 1, Math.min(5, Math.max(2, material.max)), context),
  };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 照片浮水印把「材料編號」從文字裡拿出來時用的規則（照每種材料的格式產生）。
 * 只有數字、沒有其他字的格式不放進來，免得把一般的數字當成編號。
 */
export function materialCodeStampPattern(materials: readonly CodeMaterial[]): string | undefined {
  const parts = materials.flatMap((material) => {
    const pieces = material.format.split(/(\{編號\}|\{樓層\}|\{方位\})/).filter(Boolean);
    const literal = pieces.filter((piece) => !/^\{(編號|樓層|方位)\}$/.test(piece)).join('');
    if (!literal && !codeUsesDir(material.format)) return [];
    const one = pieces.map((piece) => {
      if (piece === CODE_TOKENS.number) return `\\d{${material.digits},}`;
      if (piece === CODE_TOKENS.floor) return '\\d{1,3}';
      if (piece === CODE_TOKENS.dir) return '[NESW]';
      return escapeRegExp(piece);
    }).join('');
    return [{ length: material.format.length, pattern: `${one}(?:~${one})?` }];
  });
  if (!parts.length) return undefined;
  const alternatives = parts.sort((a, b) => b.length - a.length).map((part) => part.pattern);
  return `(^|[^A-Za-z0-9])(${alternatives.join('|')})`;
}
