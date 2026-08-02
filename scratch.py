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

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
