import re
path = 'c:/Users/USER/site-daily-report/lib/sitePresets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Pattern for ensureEmbedTypeCategory
pattern = re.compile(r'export function ensureEmbedTypeCategory\(.*?reindexOrders\(next\);\n}', re.DOTALL)

replacement = '''export function ensureEmbedTypeCategory(cats: SitePresetCategory[]): SitePresetCategory[] {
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
    const uniq = [...new Set(list[mjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean))];
    list[mjIdx] = { ...list[mjIdx], system: true, role: 'mjType', items: uniq };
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
    const uniq = [...new Set(list[pmjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean))];
    list[pmjIdx] = { ...list[pmjIdx], system: true, role: 'pmjType', items: uniq };
  }

  return reindexOrders(list);
}'''

code = pattern.sub(replacement, code)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
