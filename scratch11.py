import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Add onToggleCategory to props
code = code.replace(
    "onSelectProject: (name: string) => void;",
    "onSelectProject: (name: string) => void;\n  onToggleCategory?: (catId: string) => void;"
)
code = code.replace(
    "onSelectProject,\n  defaultFloor",
    "onSelectProject,\n  onToggleCategory,\n  defaultFloor"
)

# Fix toggleCategoryBody
old_toggle = '''const toggleCategoryBody = useCallback(
    (catId: string) => {
      setSiteCategories((prev) => {
        const next = prev.map((c) => {
          if (c.id !== catId) return c;
          const currentlyShown = c.visible !== false;
          return { ...c, visible: !currentlyShown };
        });
        // ??步寫檔?不阻?UI
        saveSitePresets(next).catch((e) => console.log('??顯示??失??, e));
        return next;
      });
    },
    []
  );'''
# Note: due to unicode corruption in powershell stdout, let's just use string finding.

idx1 = code.find('const toggleCategoryBody = useCallback(')
idx2 = code.find(');', idx1)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + '''const toggleCategoryBody = useCallback((catId: string) => {
    if (onToggleCategory) onToggleCategory(catId);
  }, [onToggleCategory]);''' + code[idx2+2:]

# Remove hydration
idx_hyd1 = code.find('// Load preferences')
idx_hyd2 = code.find('}, []);', idx_hyd1)
if idx_hyd1 != -1 and idx_hyd2 != -1:
    code = code[:idx_hyd1] + code[idx_hyd2+7:]

# Remove useFocusEffect
idx_foc1 = code.find('useFocusEffect(')
idx_foc2 = code.find(');', idx_foc1)
if idx_foc1 != -1 and idx_foc2 != -1:
    code = code[:idx_foc1] + code[idx_foc2+2:]

# Remove prefsTimerRef and save preferences
idx_pref1 = code.find('const prefsTimerRef = useRef')
idx_pref2 = code.find('}, [projectName, currentBuilding, floorNumber, rememberLastFloor]);', idx_pref1)
if idx_pref1 != -1 and idx_pref2 != -1:
    code = code[:idx_pref1] + code[idx_pref2+67:]

# Remove handleSaveSettings
idx_save1 = code.find('const handleSaveSettings = async')
idx_save2 = code.find('setShowSettingsModal(false);\n  };', idx_save1)
if idx_save1 != -1 and idx_save2 != -1:
    code = code[:idx_save1] + code[idx_save2+33:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
