import os
import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/fast_input.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Add handleToggleCategory
toggle_func = '''  const handleToggleCategory = useCallback((catId: string) => {
    setSiteCategories((prev) => {
      const next = prev.map((c) => {
        if (c.id !== catId) return c;
        const currentlyShown = c.visible !== false;
        return { ...c, visible: !currentlyShown };
      });
      saveSitePresets(next).catch((e) => console.log('save fail', e));
      return next;
    });
  }, []);

  const handleAppend = useCallback((phrase: string) => {'''

code = code.replace('  const handleAppend = useCallback((phrase: string) => {', toggle_func)

# Add it to FastInputPanel props
panel_props = '''      <FastInputPanel
        siteCategories={siteCategories}
        onAppend={handleAppend}
        onToggleCategory={handleToggleCategory}'''
code = code.replace('''      <FastInputPanel
        siteCategories={siteCategories}
        onAppend={handleAppend}''', panel_props)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

path2 = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path2, 'r', encoding='utf-8') as f:
    code2 = f.read()

toggle_func2 = '''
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
'''

if 'const handleToggleCategory = useCallback' not in code2:
    code2 = code2.replace('const appendFastInputText = useCallback((text: string) => {', toggle_func2 + '\n  const appendFastInputText = useCallback((text: string) => {')

panel_props2 = '''                <FastInputPanel
                  siteCategories={siteCategories}
                  onAppend={appendFastInputText}
                  onToggleCategory={handleToggleCategory}'''
code2 = code2.replace('''                <FastInputPanel
                  siteCategories={siteCategories}
                  onAppend={appendFastInputText}''', panel_props2)

with open(path2, 'w', encoding='utf-8') as f:
    f.write(code2)

