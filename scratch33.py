import os

path = 'c:/Users/USER/site-daily-report/lib/sitePresets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace PresetRole
old_role = '''  | 'custom'
  | 'embedType'
  | 'materialCode'
  | null;'''
new_role = '''  | 'custom'
  | 'embedType'
  | 'mjType'
  | 'pmjType'
  | 'materialCode'
  | null;'''
code = code.replace(old_role, new_role)

# Replace DEFAULT_ITEMS
old_default_items = '''  /** ???代碼?介面?? MJ- / PMJ- ?綴 */
  embedType: [...DEFAULT_EMBED_TYPE_CODES],
};'''
new_default_items = '''  /** 埋件代碼，介面切換 MJ- / PMJ- 前綴 */
  mjType: [...DEFAULT_EMBED_TYPE_CODES],
  pmjType: [...DEFAULT_EMBED_TYPE_CODES],
};'''
code = code.replace(old_default_items, new_default_items)

# Update createDefaultCategories
old_create = '''    {
      id: 'embedType',
      title: '埋件類型',
      items: [...DEFAULT_ITEMS.embedType],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'embedType',
      color: DEFAULT_COLORS[6],
    },'''
new_create = '''    {
      id: 'mjType',
      title: 'MJ- 埋件編號',
      items: [...DEFAULT_ITEMS.mjType],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'mjType',
      color: DEFAULT_COLORS[6],
    },
    {
      id: 'pmjType',
      title: 'PMJ- 埋件編號',
      items: [...DEFAULT_ITEMS.pmjType],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'pmjType',
      color: DEFAULT_COLORS[6],
    },'''
code = code.replace(old_create, new_create)

# Replace ensureEmbedTypeCategory
old_ensure = '''/** 確保舊有資料有系統「埋件類型」分類，且將舊有值轉為不含前綴 */
export function ensureEmbedTypeCategory(cats: SitePresetCategory[]): SitePresetCategory[] {
  const list = cats.map((c) => {
    if (c.id !== 'embedType' && c.role !== 'embedType') return c;
    const items = (c.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
    // 去重並保持順序
    const seen = new Set<string>();
    const uniq: string[] = [];
    for (const it of items) {
      if (seen.has(it)) continue;
      seen.add(it);
      uniq.push(it);
    }
    // 若舊資料清空，則補回預設值
    const finalItems = uniq.length > 0 ? uniq : [...DEFAULT_EMBED_TYPE_CODES];
    return {
      ...c,
      id: 'embedType',
      title: c.title || '埋件類型',
      role: 'embedType' as PresetRole,
      system: true,
      kind: 'preset' as const,
      items: finalItems,
    };
  });

  if (list.some((c) => c.role === 'embedType' || c.id === 'embedType')) {
    return reindexOrders(list);
  }

  // 插入在工項類型之後
  const workIdx = list.findIndex((c) => c.role === 'workType' || c.id === 'workType');
  const embed: SitePresetCategory = {
    id: 'embedType',
    title: '埋件類型',
    items: [...DEFAULT_EMBED_TYPE_CODES],
    order: workIdx >= 0 ? workIdx + 0.5 : list.length,
    visible: true,
    system: true,
    kind: 'preset',
    role: 'embedType',
    color: DEFAULT_COLORS[6],
  };
  const next = [...list];
  if (workIdx >= 0) next.splice(workIdx + 1, 0, embed);
  else next.push(embed);
  return reindexOrders(next);
}'''

new_ensure = '''/** 確保系統有 mjType 和 pmjType，並能將舊有 embedType 移轉 */
export function ensureEmbedTypeCategory(cats: SitePresetCategory[]): SitePresetCategory[] {
  let list = [...cats];
  const oldEmbedIdx = list.findIndex(c => c.role === 'embedType' || c.id === 'embedType');
  let migratedItems: string[] = [];
  
  if (oldEmbedIdx >= 0) {
    const oldCat = list[oldEmbedIdx];
    migratedItems = (oldCat.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
    // 移除舊的 embedType
    list.splice(oldEmbedIdx, 1);
  }

  const workIdx = list.findIndex((c) => c.role === 'workType' || c.id === 'workType');

  // 檢查 mjType
  const mjIdx = list.findIndex(c => c.role === 'mjType' || c.id === 'mjType');
  if (mjIdx === -1) {
    list.splice(workIdx >= 0 ? workIdx + 1 : list.length, 0, {
      id: 'mjType',
      title: 'MJ- 埋件編號',
      items: migratedItems.length > 0 ? [...migratedItems] : [...DEFAULT_EMBED_TYPE_CODES],
      order: 0,
      visible: true,
      system: true,
      kind: 'preset',
      role: 'mjType',
      color: DEFAULT_COLORS[6],
    });
  } else {
    list[mjIdx] = { ...list[mjIdx], system: true, role: 'mjType', items: list[mjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean) };
  }

  // 檢查 pmjType
  const pmjIdx = list.findIndex(c => c.role === 'pmjType' || c.id === 'pmjType');
  if (pmjIdx === -1) {
    list.splice(workIdx >= 0 ? workIdx + 2 : list.length, 0, {
      id: 'pmjType',
      title: 'PMJ- 埋件編號',
      items: migratedItems.length > 0 ? [...migratedItems] : [...DEFAULT_EMBED_TYPE_CODES],
      order: 0,
      visible: true,
      system: true,
      kind: 'preset',
      role: 'pmjType',
      color: DEFAULT_COLORS[6],
    });
  } else {
    list[pmjIdx] = { ...list[pmjIdx], system: true, role: 'pmjType', items: list[pmjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean) };
  }

  return reindexOrders(list);
}'''

# Note: The existing TS code might have unicode characters that were mangled to '?' when read by Powershell, but since python is reading it natively with utf-8, it shouldn't mangle it unless I used replace with mangled strings.
# So I should use regex or careful replace.
code = code.replace(old_create, new_create)
code = code.replace(old_role, new_role)
code = code.replace(old_default_items, new_default_items)
code = code.replace(old_ensure, new_ensure)

# Remove getEmbedTypeCodes
old_get_embed = '''/** 埋件類型代碼列表（不含前綴） */
export function getEmbedTypeCodes(cats: SitePresetCategory[]): string[] {
  const cat = getByRole(cats, 'embedType') || cats.find((c) => c.id === 'embedType');
  const items = (cat?.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
  if (items.length === 0) return [...DEFAULT_EMBED_TYPE_CODES];
  return items;
}'''
new_get_embed = '''/** 取得特定埋件類型代碼列表（不含前綴） */
export function getEmbedTypeCodes(cats: SitePresetCategory[], type: 'MJ' | 'PMJ'): string[] {
  const role = type === 'MJ' ? 'mjType' : 'pmjType';
  const cat = getByRole(cats, role) || cats.find((c) => c.id === role);
  const items = (cat?.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
  if (items.length === 0) return [...DEFAULT_EMBED_TYPE_CODES];
  return items;
}'''
code = code.replace(old_get_embed, new_get_embed)

# filter logic replacements
code = code.replace("c.role !== 'embedType'", "c.role !== 'embedType' && c.role !== 'mjType' && c.role !== 'pmjType'")
code = code.replace("id === 'embedType'", "id === 'embedType' || id === 'mjType' || id === 'pmjType'")
code = code.replace("'embedtype',", "'embedtype',\n            'mjType',\n            'pmjType',")
code = code.replace("if (c.role === 'embedType' || c.id === 'embedType') {", "if (c.role === 'embedType' || c.id === 'embedType' || c.role === 'mjType' || c.id === 'mjType' || c.role === 'pmjType' || c.id === 'pmjType') {")

# fix loadSitePresets embedType check
code = code.replace("!normalized.some((c) => c.id === 'embedType' || c.role === 'embedType')", "!normalized.some((c) => c.id === 'mjType' || c.role === 'mjType')")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
