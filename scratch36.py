import re
path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Update siteCategories hooks for embedType
# Find: const embedTypeCat = useMemo(() => getByRole(siteCategories, 'embedType') || siteCategories.find((c) => c.id === 'embedType'), [siteCategories]);
# Find: const embedTypeCodes = useMemo(() => getEmbedTypeCodes(siteCategories), [siteCategories]);

old_hooks = '''  const embedTypeCat = useMemo(
    () => getByRole(siteCategories, 'embedType') || siteCategories.find((c) => c.id === 'embedType'),
    [siteCategories]
  );
  const embedTypeCodes = useMemo(() => getEmbedTypeCodes(siteCategories), [siteCategories]);'''
new_hooks = '''  const embedTypeCat = useMemo(
    () => getByRole(siteCategories, embedForm === 'MJ' ? 'mjType' : 'pmjType') || siteCategories.find((c) => c.id === (embedForm === 'MJ' ? 'mjType' : 'pmjType')),
    [siteCategories, embedForm]
  );
  const embedTypeCodes = useMemo(() => getEmbedTypeCodes(siteCategories, embedForm), [siteCategories, embedForm]);'''
code = code.replace(old_hooks, new_hooks)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
