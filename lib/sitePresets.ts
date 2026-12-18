/**
 * 全站共用：工地預設詞（preset）資料源
 * - 相機回報 / 快速輸入 / 待辦 共用同一份
 * - 支援：改名、排序、隱藏、系統類不可刪、自訂分類
 * - MJ- / PMJ- 埋件編號已移除（舊資料讀取時會自動拿掉）
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { restoreTagColor, SITE_PRESET_COLORS } from '@/constants/tag-colors';
import { normalizePresetItemSystem, type PresetItemSystem } from './sitePresetItem';

export const SITE_PRESETS_KEY = 'sitePresets_v1';

/** 舊版相機回報 key */
export const LEGACY_CAMERA_KEYS = {
  building: 'buildingPresets',
  area: 'areaPresets',
  material: 'materialPresets',
  workType: 'workTypePresets',
  custom: 'customPresets',
} as const;

/** 舊版快速輸入 */
export const LEGACY_FAST_INPUT_KEY = 'dynamicCategories_v1';
export const LEGACY_PROJECT_KEY = 'projectPresets';

/** 舊版待辦自訂群組 */
export const LEGACY_TODO_GROUPS_KEY = 'todoCustomPresetGroups';

export type PresetRole =
  | 'project'
  | 'building'
  | 'area'
  | 'material'
  | 'workType'
  | 'custom'
  | 'embedType'
  | 'mjType'
  | 'pmjType'
  | 'materialCode'
  | null;

export type SitePresetCategory = {
  id: string;
  title: string;
  items: string[];
  itemSystems?: (PresetItemSystem | null)[];
  order: number;
  /** false = 主畫面暫時隱藏 */
  visible: boolean;
  /** 系統類：不可刪除，可改名／排序／隱藏 */
  system: boolean;
  /**
   * preset = 詞 chips；floor = 快速輸入樓層控件；materialCode = 材料編號控件；progress = 完成進度；
   * time = 時間（時、分）；percent = 百分比（滑桿＋常用 %數，items 存數字，不含 %）
   */
  kind: 'preset' | 'floor' | 'materialCode' | 'progress' | 'time' | 'percent';
  /** 語意角色，供各頁對應（棟別前綴等） */
  role: PresetRole;
  /** 待辦標籤色等 */
  color?: string;
};

export type SitePresetsStore = {
  version: 1;
  categories: SitePresetCategory[];
  updatedAt: number;
};

export function supportsPresetItemSystems(category: Pick<SitePresetCategory, 'kind' | 'role'>) {
  return category.kind === 'preset' &&
    category.role !== 'project' && category.role !== 'building' &&
    category.role !== 'embedType' && category.role !== 'mjType' && category.role !== 'pmjType';
}

const DEFAULT_COLORS = SITE_PRESET_COLORS;

/** 預設的常用詞（新手引導會換成使用者自己的工程） */
export const DEFAULT_ITEMS: Record<string, string[]> = {
  project: ['雙星', '其他專案'],
  building: ['C1', 'D1'],
  area: ['裙樓A區', '裙樓B區', '塔樓T1', '塔樓T2', '回補區'],
  material: ['預埋件', '二次件', '樑下件', '單元'],
  workType: ['放樣', '安裝', '滿銲', '運輸', '到料', '查驗', '打膠', '試水', '一級', '二級'],
  custom: [],
};

/** 百分比的預設常用 %數（存數字，畫面上再加 %） */
export const DEFAULT_PERCENT_ITEMS = ['10', '20', '25', '50', '75', '90', '100'] as const;

/**
 * 整理使用者輸入的 %數：「30」「30%」「 30 ％」都變成「30」；小數最多兩位（12.5）。
 * 不是 0～100 的數字就回傳 null。
 */
export function normalizePercentItem(raw: string): string | null {
  const text = String(raw ?? '').replace(/[%％\s]/g, '');
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < 0 || value > 100) return null;
  return String(value);
}

/** 依數字大小排好常用 %數（10、20、25…），去掉重複與不合法的 */
export function sortPercentItems(items: string[]): string[] {
  const seen = new Set<string>();
  const list: string[] = [];
  for (const item of items) {
    const value = normalizePercentItem(item);
    if (value === null || seen.has(value)) continue;
    seen.add(value);
    list.push(value);
  }
  return list.sort((a, b) => Number(a) - Number(b));
}

export function createDefaultCategories(): SitePresetCategory[] {
  const base: Omit<SitePresetCategory, 'order'>[] = [
    {
      id: 'project',
      title: '專案名稱',
      items: [...DEFAULT_ITEMS.project],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'project',
      color: DEFAULT_COLORS[0],
    },
    {
      id: 'building',
      title: '棟別',
      items: [...DEFAULT_ITEMS.building],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'building',
      color: DEFAULT_COLORS[1],
    },
    {
      id: 'floor',
      title: '樓層',
      items: [],
      visible: true,
      system: true,
      kind: 'floor',
      role: null,
    },
    {
      id: 'materialCode',
      title: '材料編號',
      items: [],
      visible: true,
      system: true,
      kind: 'materialCode',
      role: 'materialCode',
    },
    {
      id: 'area',
      title: '區域',
      items: [...DEFAULT_ITEMS.area],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'area',
      color: DEFAULT_COLORS[2],
    },
    {
      id: 'material',
      title: '常用材料',
      items: [...DEFAULT_ITEMS.material],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'material',
      color: DEFAULT_COLORS[3],
    },
    {
      id: 'workType',
      title: '工項類型',
      items: [...DEFAULT_ITEMS.workType],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'workType',
      color: DEFAULT_COLORS[4],
    },
    {
      id: 'custom',
      title: '我的預設工項',
      items: [...DEFAULT_ITEMS.custom],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'custom',
      color: DEFAULT_COLORS[5],
    },
  ];
  return base.map((c, i) => ({ ...c, order: i }));
}

/** MJ- / PMJ- 埋件編號（含更舊的「埋件類型」）已經不用了：讀取時拿掉。removed 表示有拿掉、需要寫回 */
export function removeEmbedTypeCategories(cats: SitePresetCategory[]): { categories: SitePresetCategory[]; removed: boolean } {
  const kept = sortCategories(cats).filter((c) => !isEmbedTypeCategory(c));
  return { categories: kept.map((category, order) => ({ ...category, order })), removed: kept.length !== cats.length };
}

/** 快速輸入的必要項目：樓層、時間、完成進度、百分比、材料編號（不能刪除，可以收合） */
export const REQUIRED_CATEGORY_KINDS = ['floor', 'time', 'progress', 'percent', 'materialCode'] as const;
export function isRequiredCategory(category: Pick<SitePresetCategory, 'kind'>): boolean {
  return (REQUIRED_CATEGORY_KINDS as readonly string[]).includes(category.kind);
}

/** 舊資料裡的 MJ- / PMJ- 埋件編號（已移除，讀取時會拿掉） */
export function isEmbedTypeCategory(category: Pick<SitePresetCategory, 'id' | 'role'>): boolean {
  return category.role === 'embedType' || category.role === 'mjType' || category.role === 'pmjType' ||
    category.id === 'embedType' || category.id === 'mjType' || category.id === 'pmjType';
}

/**
 * 確保有「時間」「完成進度」「百分比」控件分類（舊資料沒有）。
 * 時間放在樓層前面，完成進度、百分比放最後。回傳 added 表示有補上、需要寫回。
 */
export function ensureControlCategories(cats: SitePresetCategory[]): { categories: SitePresetCategory[]; added: boolean } {
  const list = sortCategories(cats);
  let added = false;
  if (!list.some((c) => c.kind === 'time' || c.id === 'time')) {
    const floorIdx = list.findIndex((c) => c.kind === 'floor' || c.id === 'floor');
    list.splice(floorIdx >= 0 ? floorIdx : list.length, 0, {
      id: 'time', title: '時間', items: [], order: 0, visible: true, system: true, kind: 'time', role: null,
      color: DEFAULT_COLORS[6 % DEFAULT_COLORS.length],
    });
    added = true;
  }
  if (!list.some((c) => c.kind === 'progress' || c.id === 'progress')) {
    list.push({
      id: 'progress', title: '完成進度', items: [], order: 0, visible: true, system: true, kind: 'progress', role: null,
      color: DEFAULT_COLORS[5 % DEFAULT_COLORS.length],
    });
    added = true;
  }
  if (!list.some((c) => c.kind === 'percent' || c.id === 'percent')) {
    list.push({
      id: 'percent', title: '百分比', items: [...DEFAULT_PERCENT_ITEMS], order: 0, visible: true, system: true,
      kind: 'percent', role: null, color: DEFAULT_COLORS[2 % DEFAULT_COLORS.length],
    });
    added = true;
  }
  return { categories: list.map((category, order) => ({ ...category, order })), added };
}

/** 確保舊資料也有系統「材料編號」分類 */
export function ensureMaterialCodeCategory(cats: SitePresetCategory[]): SitePresetCategory[] {
  if (cats.some((c) => c.role === 'materialCode' || c.id === 'materialCode')) {
    return cats;
  }
  const floorIdx = cats.findIndex((c) => c.kind === 'floor' || c.id === 'floor');
  const cat: SitePresetCategory = {
    id: 'materialCode',
    title: '材料編號',
    items: [],
    order: floorIdx >= 0 ? floorIdx + 0.5 : cats.length,
    visible: true,
    system: true,
    kind: 'materialCode',
    role: 'materialCode',
  };
  const next = [...cats];
  if (floorIdx >= 0) next.splice(floorIdx + 1, 0, cat);
  else next.push(cat);
  return reindexOrders(next);
}

export function sortCategories<T extends SitePresetCategory>(cats: T[]): T[] {
  return [...cats].sort((a, b) => a.order - b.order);
}

export function reindexOrders(cats: SitePresetCategory[]): SitePresetCategory[] {
  return sortCategories(cats).map((c, i) => ({ ...c, order: i }));
}

export function getByRole(cats: SitePresetCategory[], role: Exclude<PresetRole, null>): SitePresetCategory | undefined {
  return sortCategories(cats).find((c) => c.role === role);
}

export function getVisiblePresetCategories(cats: SitePresetCategory[]): SitePresetCategory[] {
  return sortCategories(cats).filter((c) => categoryIsShown(c) && c.kind === 'preset');
}

/** 相機／快速輸入「快速標籤」：可見、preset、非專案／棟別／埋件（埋件有專用 UI） */
export function getCameraQuickTagCategories(cats: SitePresetCategory[]): SitePresetCategory[] {
  return sortCategories(cats).filter(
    (c) =>
      categoryIsShown(c) &&
      c.kind === 'preset' &&
      c.role !== 'project' &&
      c.role !== 'building' &&
      c.role !== 'embedType' &&
      c.role !== 'mjType' &&
      c.role !== 'pmjType' &&
      c.id !== 'embedType' &&
      c.id !== 'mjType' &&
      c.id !== 'pmjType'
  );
}

/** 分類是否顯示於主畫面（嚴格：只有明確 false 才隱藏） */
export function categoryIsShown(cat: SitePresetCategory | undefined | null): boolean {
  if (!cat) return false;
  return cat.visible !== false;
}

export function getBuildingItems(cats: SitePresetCategory[]): string[] {
  const cat = getByRole(cats, 'building');
  // 隱藏棟別分類時主畫面不顯示棟別 chips（相機回報等）
  if (!categoryIsShown(cat)) return [];
  return cat?.items ?? [];
}

/** 棟別選項（含已隱藏分類，供快速輸入標題列仍顯示時展開用） */
export function getBuildingItemsAll(cats: SitePresetCategory[]): string[] {
  return getByRole(cats, 'building')?.items ?? [];
}

/** 專案名稱選項（隱藏「專案名稱」分類時回傳空） */
export function getProjectItems(cats: SitePresetCategory[]): string[] {
  const cat = getByRole(cats, 'project');
  if (!categoryIsShown(cat)) return [];
  return cat?.items ?? [];
}

/** 專案選項（含已隱藏，供快速輸入標題常駐） */
export function getProjectItemsAll(cats: SitePresetCategory[]): string[] {
  return getByRole(cats, 'project')?.items ?? [];
}

/** 快速標籤分類（含已隱藏；不含專案／棟別／埋件類型——埋件有專用 UI） */
export function getAllQuickTagCategories(cats: SitePresetCategory[]): SitePresetCategory[] {
  return sortCategories(cats).filter(
    (c) =>
      c.kind === 'preset' &&
      c.role !== 'project' &&
      c.role !== 'building' &&
      c.role !== 'embedType' &&
      c.role !== 'mjType' &&
      c.role !== 'pmjType' &&
      c.id !== 'embedType' &&
      c.id !== 'mjType' &&
      c.id !== 'pmjType'
  );
}

export function isCategoryVisible(cats: SitePresetCategory[], role: Exclude<PresetRole, null>): boolean {
  const cat = getByRole(cats, role);
  return categoryIsShown(cat);
}

/** 樓層控件是否顯示（對應 kind=floor 分類的眼睛開關） */
export function isFloorSectionVisible(cats: SitePresetCategory[]): boolean {
  const cat = sortCategories(cats).find((c) => c.kind === 'floor' || c.id === 'floor');
  // 若沒有樓層分類，預設仍顯示
  if (!cat) return true;
  return categoryIsShown(cat);
}

function parseJsonArray(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v.map(String) : null;
  } catch {
    return null;
  }
}

function normalizeCategory(raw: any, index: number): SitePresetCategory | null {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || `cat_${index}_${Date.now()}`);
  const kind: SitePresetCategory['kind'] =
    raw.kind === 'floor' || raw.type === 'floor'
      ? 'floor'
      : raw.kind === 'materialCode' || raw.id === 'materialCode'
        ? 'materialCode'
        : raw.kind === 'progress' ? 'progress'
          : raw.kind === 'time' ? 'time'
            : raw.kind === 'percent' ? 'percent'
              : 'preset';
  let role: PresetRole = raw.role ?? null;
  if (!role && raw.system !== false) {
    if (
      id === 'project' ||
      id === 'building' ||
      id === 'area' ||
      id === 'material' ||
      id === 'workType' ||
      id === 'custom' ||
      id === 'embedType'
    ) {
      role = id as PresetRole;
    }
    if (id === 'worktype') role = 'workType';
    if (id === 'embedtype' || id === 'embed_type') role = 'embedType';
  }
  if (raw.role === 'embedType') role = 'embedType';
  const system =
    typeof raw.system === 'boolean'
      ? raw.system
      : [
          'project',
          'building',
          'floor',
          'area',
          'material',
          'workType',
          'custom',
          'worktype',
          'embedType',
          'embedtype',
          'materialCode',
          'time',
          'progress',
          'percent',
        ].includes(id);

  const rawItems = Array.isArray(raw.items) ? raw.items.map(String) : Array.isArray(raw.options) ? raw.options.map(String) : [];
  const items = kind === 'percent' ? sortPercentItems(rawItems) : rawItems;
  const itemSystems = Array.isArray(raw.itemSystems) && supportsPresetItemSystems({ kind, role })
    ? items.map((_: string, itemIndex: number) => normalizePresetItemSystem(raw.itemSystems[itemIndex])) : undefined;
  return {
    id,
    title: String(raw.title || '未命名'),
    items,
    itemSystems: itemSystems?.some(Boolean) ? itemSystems : undefined,
    order: typeof raw.order === 'number' ? raw.order : index,
    // 明確布林：避免 JSON／舊資料把 false 弄丟
    visible: raw.visible === false || raw.visible === 'false' || raw.visible === 0 ? false : true,
    system,
    kind,
    role,
    color: restoreTagColor(raw.color, DEFAULT_COLORS[index % DEFAULT_COLORS.length]),
  };
}

async function migrateFromLegacy(): Promise<SitePresetCategory[]> {
  const cats = createDefaultCategories();

  // 1) 相機舊 key
  const cameraEntries = await Promise.all(
    (Object.keys(LEGACY_CAMERA_KEYS) as (keyof typeof LEGACY_CAMERA_KEYS)[]).map(async (role) => {
      const items = parseJsonArray(await AsyncStorage.getItem(LEGACY_CAMERA_KEYS[role]));
      return { role, items };
    })
  );
  for (const { role, items } of cameraEntries) {
    if (!items) continue;
    const target = cats.find((c) => c.role === role);
    if (target) target.items = items;
  }

  const projectItems = parseJsonArray(await AsyncStorage.getItem(LEGACY_PROJECT_KEY));
  if (projectItems) {
    const p = cats.find((c) => c.role === 'project');
    if (p) p.items = projectItems;
  }

  // 2) 快速輸入 dynamicCategories（若有，以它的標題／順序／自訂類為準並合併 items）
  const fastRaw = await AsyncStorage.getItem(LEGACY_FAST_INPUT_KEY);
  if (fastRaw) {
    try {
      const list = JSON.parse(fastRaw);
      if (Array.isArray(list) && list.length > 0) {
        const merged: SitePresetCategory[] = [];
        list.forEach((raw: any, index: number) => {
          const n = normalizeCategory(raw, index);
          if (!n) return;
          // 對齊系統 role
          if (n.id === 'worktype') n.role = 'workType';
          const existing = cats.find(
            (c) => c.id === n.id || (n.role && c.role === n.role) || (n.kind === 'floor' && c.kind === 'floor')
          );
          if (existing) {
            merged.push({
              ...existing,
              title: n.title || existing.title,
              items: n.items.length > 0 ? n.items : existing.items,
              order: index,
              visible: n.visible,
              kind: n.kind === 'floor' ? 'floor' : existing.kind,
            });
          } else {
            // 使用者自訂分類
            merged.push({
              ...n,
              system: false,
              role: null,
              order: index,
              kind: 'preset',
            });
          }
        });
        // 補上 fast 沒有、但預設有的系統類
        for (const sys of cats) {
          if (!merged.some((m) => m.id === sys.id || (sys.role && m.role === sys.role))) {
            merged.push({ ...sys, order: merged.length });
          }
        }
        return reindexOrders(merged);
      }
    } catch (e) {
      console.log('migrate fast_input presets failed', e);
    }
  }

  // 3) 待辦自訂群組：合併進對應 role 或追加自訂
  try {
    const todoRaw = await AsyncStorage.getItem(LEGACY_TODO_GROUPS_KEY);
    if (todoRaw) {
      const groups = JSON.parse(todoRaw);
      if (Array.isArray(groups)) {
        for (const g of groups) {
          const id = String(g.id || '');
          const title = String(g.title || '自訂');
          const options = Array.isArray(g.options) ? g.options.map(String) : [];
          const color = g.color;
          const roleMap: Record<string, PresetRole> = {
            area: 'area',
            material: 'material',
            worktype: 'workType',
            workType: 'workType',
          };
          const role = roleMap[id] || null;
          if (role) {
            const target = cats.find((c) => c.role === role);
            if (target) {
              if (options.length) target.items = options;
              if (title) target.title = title;
              if (color) target.color = color;
            }
          } else if (id && !cats.some((c) => c.id === id)) {
            cats.push({
              id,
              title,
              items: options,
              order: cats.length,
              visible: true,
              system: false,
              kind: 'preset',
              role: null,
              color: restoreTagColor(color, DEFAULT_COLORS[cats.length % DEFAULT_COLORS.length]),
            });
          }
        }
      }
    }
  } catch (e) {
    console.log('migrate todo groups failed', e);
  }

  return reindexOrders(cats);
}

export async function loadSitePresets(): Promise<SitePresetCategory[]> {
  try {
    const raw = await AsyncStorage.getItem(SITE_PRESETS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as SitePresetsStore;
      if (parsed?.version === 1 && Array.isArray(parsed.categories) && parsed.categories.length > 0) {
        const normalized = parsed.categories
          .map((c, i) => normalizeCategory(c, i))
          .filter(Boolean) as SitePresetCategory[];
        const withoutEmbed = removeEmbedTypeCategories(reindexOrders(normalized));
        const controls = ensureControlCategories(ensureMaterialCodeCategory(withoutEmbed.categories));
        const finalCats = controls.categories;
        // 剛拿掉 MJ／PMJ，或剛補上時間、完成進度、百分比：靜默寫回
        if (controls.added || withoutEmbed.removed) {
          saveSitePresets(finalCats).catch(() => {});
        }
        return finalCats;
      }
    }
  } catch (e) {
    console.log('load site presets failed', e);
  }

  const migrated = await migrateFromLegacy();
  const withoutEmbed = removeEmbedTypeCategories(migrated).categories;
  const finalCats = ensureControlCategories(ensureMaterialCodeCategory(withoutEmbed)).categories;
  await saveSitePresets(finalCats);
  return finalCats;
}

/** 寫入共用 store，並 dual-write 舊 key 以相容尚未改完的程式 */
export async function saveSitePresets(categories: SitePresetCategory[]): Promise<void> {
  // 正規化 visible 為嚴格 boolean；百分比的常用 %數依大小排好
  const withVisible = categories.map((c) => {
    const items = Array.isArray(c.items) ? (c.kind === 'percent' ? sortPercentItems(c.items) : [...c.items]) : [];
    return {
      ...c,
      items,
      itemSystems: supportsPresetItemSystems(c) && c.itemSystems?.some(Boolean)
        ? items.map((_, index) => normalizePresetItemSystem(c.itemSystems?.[index])) : undefined,
      visible: c.visible === false || c.visible === ('false' as unknown as boolean) ? false : true,
    };
  });
  const normalized = reindexOrders(withVisible);
  const store: SitePresetsStore = {
    version: 1,
    categories: normalized,
    updatedAt: Date.now(),
  };
  await AsyncStorage.setItem(SITE_PRESETS_KEY, JSON.stringify(store));

  // dual-write 相機舊 key
  const dual: [PresetRole, string][] = [
    ['building', LEGACY_CAMERA_KEYS.building],
    ['area', LEGACY_CAMERA_KEYS.area],
    ['material', LEGACY_CAMERA_KEYS.material],
    ['workType', LEGACY_CAMERA_KEYS.workType],
    ['custom', LEGACY_CAMERA_KEYS.custom],
    ['project', LEGACY_PROJECT_KEY],
  ];
  await Promise.all(
    dual.map(async ([role, key]) => {
      const cat = getByRole(normalized, role as Exclude<PresetRole, null>);
      if (cat) await AsyncStorage.setItem(key, JSON.stringify(cat.items));
    })
  );

  // dual-write 快速輸入格式
  const fastFormat = normalized.map((c) => ({
    id: c.id,
    title: c.title,
    type: c.kind === 'floor' ? 'floor' : 'preset',
    kind: c.kind,
    items: c.items,
    visible: c.visible,
    system: c.system,
    role: c.role,
    order: c.order,
    color: c.color,
  }));
  await AsyncStorage.setItem(LEGACY_FAST_INPUT_KEY, JSON.stringify(fastFormat));

  // dual-write 待辦自訂群組：系統 area/material/workType + 非系統自訂
  const todoGroups = normalized
    .filter((c) => c.kind === 'preset' && (c.role === 'area' || c.role === 'material' || c.role === 'workType' || !c.system))
    .map((c, i) => ({
      id: c.role === 'workType' ? 'worktype' : c.id,
      title: c.title,
      color: c.color || DEFAULT_COLORS[i % DEFAULT_COLORS.length],
      options: c.items,
    }));
  await AsyncStorage.setItem(LEGACY_TODO_GROUPS_KEY, JSON.stringify(todoGroups));
}

/**
 * 依目前顯示順序移動分類。
 * 注意：不可呼叫 reindexOrders（會先 sortCategories 用舊 order 排回原位）。
 */
export function moveCategory(cats: SitePresetCategory[], index: number, dir: -1 | 1): SitePresetCategory[] {
  const sorted = sortCategories(cats);
  const j = index + dir;
  if (j < 0 || j >= sorted.length) return sorted;
  const next = [...sorted];
  const tmp = next[index];
  next[index] = next[j];
  next[j] = tmp;
  // 依交換後的陣列位置重編 order，不要再 sort
  return next.map((c, i) => ({ ...c, order: i }));
}

/** 移動分類內子項目（詞庫選項） */
export function movePresetItem(items: string[], index: number, dir: -1 | 1): string[] {
  const j = index + dir;
  if (j < 0 || j >= items.length) return items;
  const next = [...items];
  const tmp = next[index];
  next[index] = next[j];
  next[j] = tmp;
  return next;
}

export function createCustomCategory(title: string, items: string[] = []): SitePresetCategory {
  return {
    id: `custom_${Date.now()}`,
    title: title.trim() || '新分類',
    items: [...items],
    order: 999,
    visible: true,
    system: false,
    kind: 'preset',
    role: null,
    color: DEFAULT_COLORS[Math.floor(Math.random() * DEFAULT_COLORS.length)],
  };
}

export function nextColor(index: number): string {
  return DEFAULT_COLORS[index % DEFAULT_COLORS.length];
}
