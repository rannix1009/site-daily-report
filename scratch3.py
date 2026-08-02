import os
import re

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace signature
code = re.sub(
    r'export default function FastInputScreen\(\) \{',
    '''export type FastInputPanelProps = {
  siteCategories: SitePresetCategory[];
  onAppend: (text: string) => void;
  reportDate: string;
  onSelectDate: (iso: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
};

export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  defaultFloor = '12',
  rememberLastFloor = true,
}: FastInputPanelProps) {''',
    code
)

# Remove state that is now props
code = re.sub(r"const \[reportDate, setReportDate\] = useState\(todayStr\);\n", "", code)
code = re.sub(r"const \[projectName, setProjectName\] = useState\('.*?'\);\n", "", code)
code = re.sub(r"const \[textContent, setTextContent\] = useState\(''\);\n", "", code)
code = re.sub(r"const \[defaultFloor, setDefaultFloor\] = useState\('12'\);\n", "", code)
code = re.sub(r"const \[rememberLastFloor, setRememberLastFloor\] = useState\(true\);\n", "", code)
code = re.sub(r"const \[showSettingsModal, setShowSettingsModal\] = useState\(false\);\n", "", code)
code = re.sub(r"const \[siteCategories, setSiteCategories\] = useState<SitePresetCategory\[\]>\(\[\]\);\n", "", code)

# Replace appendPhraseAlways
code = re.sub(
    r"const appendPhraseAlways = useCallback\([\s\S]*?setTextContent[\s\S]*?\[pushUndo\]\n  \);",
    '''const appendPhraseAlways = useCallback(
    (phrase: string) => {
      const p = phrase.trim();
      if (!p) return;
      onAppend(p);
    },
    [onAppend]
  );''',
    code
)

# Replace handleSelectDate
code = re.sub(
    r"const handleSelectDate = \(iso: string\) => \{[\s\S]*?\};",
    '''const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    appendPhraseAlways(formatRocDate(iso));
  };''',
    code
)

# Replace selectProject
code = re.sub(
    r"const selectProject = \(name: string\) => \{[\s\S]*?\};",
    '''const selectProject = (name: string) => {
    onSelectProject(name);
  };''',
    code
)

# Remove undo stack logic and uiStateRef completely
code = re.sub(r"/\*\* 復原堆疊[\s\S]*?setTextContent\(prev\.textContent\);\n    setCurrentBuilding\(prev\.currentBuilding\);[\s\S]*?  \}, \[\]\);\n\n", "", code)

# We want to replace the eturn ( <IosScreen ...> with just returning the inner ScrollView and ReportDateStrip
# To do this safely, let's find the start of   return (\n    <IosScreen
# Note: It might be   return (\n    <IosScreen
idx_return = code.find('  return (\n    <IosScreen')
if idx_return != -1:
    # Find the matching closing tag     </IosScreen>\n  );
    idx_end = code.rfind('    </IosScreen>\n  );')
    if idx_end != -1:
        # We replace from idx_return to idx_end + len('    </IosScreen>\n  );')
        
        # We need to preserve from <ReportDateStrip to </ScrollView>
        # Let's extract that from the original string.
        idx_report = code.find('<ReportDateStrip', idx_return)
        idx_scroll_end = code.find('</ScrollView>', idx_report)
        
        if idx_report != -1 and idx_scroll_end != -1:
            extracted = code[idx_report:idx_scroll_end + 13]
            new_return = "  return (\n    <View style={{ flex: 1, backgroundColor: '#17110d' }}>\n      " + extracted + "\n      </View>\n    </View>\n  );\n}"
            
            # Find where } closes the FastInputPanel
            idx_func_close = code.find('}', idx_end)
            code = code[:idx_return] + new_return + code[idx_func_close+1:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
