import re
path = 'c:/Users/USER/site-daily-report/lib/sitePresets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# PresetRole
code = code.replace("  | 'embedType'", "  | 'embedType'\n  | 'mjType'\n  | 'pmjType'")

# DEFAULT_ITEMS
code = code.replace("  embedType: [...DEFAULT_EMBED_TYPE_CODES],", "  mjType: [...DEFAULT_EMBED_TYPE_CODES],\n  pmjType: [...DEFAULT_EMBED_TYPE_CODES],")

# createDefaultCategories
code = code.replace('''    {
      id: 'embedType',
      title: '埋件類型',
      items: [...DEFAULT_ITEMS.embedType],
      visible: true,
      system: true,
      kind: 'preset',
      role: 'embedType',
      color: DEFAULT_COLORS[6],
    },''', '''    {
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
    },''')

# ensureEmbedTypeCategory
code = re.sub(
    r'export function ensureEmbedTypeCategory\(.*?return reindexOrders\(next\);\n}',
    '''export function ensureEmbedTypeCategory(cats: SitePresetCategory[]): SitePresetCategory[] {
  let list = [...cats];
  const oldEmbedIdx = list.findIndex(c => c.role === 'embedType' || c.id === 'embedType');
  let migratedItems: string[] = [];
  
  if (oldEmbedIdx >= 0) {
    const oldCat = list[oldEmbedIdx];
    migratedItems = (oldCat.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
    list.splice(oldEmbedIdx, 1);
  }

  const workIdx = list.findIndex((c) => c.role === 'workType' || c.id === 'workType');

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
}''',
    code,
    flags=re.DOTALL
)

# getEmbedTypeCodes
code = re.sub(
    r'export function getEmbedTypeCodes\(cats: SitePresetCategory\[\]\): string\[\] \{.*?\}',
    '''export function getEmbedTypeCodes(cats: SitePresetCategory[], type: 'MJ' | 'PMJ'): string[] {
  const role = type === 'MJ' ? 'mjType' : 'pmjType';
  const cat = getByRole(cats, role) || cats.find((c) => c.id === role);
  const items = (cat?.items || []).map(normalizeEmbedTypeCode).filter(Boolean);
  if (items.length === 0) return [...DEFAULT_EMBED_TYPE_CODES];
  return items;
}''',
    code,
    flags=re.DOTALL
)

# Fix filter expressions
code = code.replace("c.role !== 'embedType'", "c.role !== 'embedType' && c.role !== 'mjType' && c.role !== 'pmjType'")
code = code.replace("id === 'embedType'", "(id === 'embedType' || id === 'mjType' || id === 'pmjType')")
code = code.replace("id === 'embedtype'", "(id === 'embedtype' || id === 'mjtype' || id === 'pmjtype')")

# Fix string literal replacements
code = code.replace("'embedtype',", "'embedtype',\n            'mjType',\n            'pmjType',")
code = code.replace("if (c.role === 'embedType' || c.id === 'embedType')", "if (c.role === 'embedType' || c.id === 'embedType' || c.role === 'mjType' || c.id === 'mjType' || c.role === 'pmjType' || c.id === 'pmjType')")
code = code.replace("!normalized.some((c) => c.id === 'embedType' || c.role === 'embedType')", "!normalized.some((c) => c.id === 'mjType' || c.role === 'mjType')")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
