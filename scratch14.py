import os

path = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

toggle_func = '''
  const handleToggleCategory = useCallback((catId: string) => {
    setSiteCategories((prev) => {
      const next = prev.map((c) => {
        if (c.id !== catId) return c;
        const currentlyShown = c.visible !== false;
        return { ...c, visible: !currentlyShown };
      });
      import('@/lib/sitePresets').then(({ saveSitePresets }) => {
        saveSitePresets(next).catch(() => {});
      });
      return next;
    });
  }, []);

  const appendFastInputText = (text: string) => {'''

code = code.replace('  const appendFastInputText = (text: string) => {', toggle_func)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

