const fs = require('fs');
const path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx';
let code = fs.readFileSync(path, 'utf8');

// Replace signature
code = code.replace(/export default function FastInputScreen\(\) \{/, 
export type FastInputPanelProps = {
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
}: FastInputPanelProps) {);

// Remove state that is now props
code = code.replace(/const \[reportDate, setReportDate\] = useState\(todayStr\);\n/, '');
code = code.replace(/const \[projectName, setProjectName\] = useState\('.*?'\);\n/, '');
code = code.replace(/const \[textContent, setTextContent\] = useState\(''\);\n/, '');
code = code.replace(/const \[defaultFloor, setDefaultFloor\] = useState\('12'\);\n/, '');
code = code.replace(/const \[rememberLastFloor, setRememberLastFloor\] = useState\(true\);\n/, '');
code = code.replace(/const \[showSettingsModal, setShowSettingsModal\] = useState\(false\);\n/, '');
code = code.replace(/const \[siteCategories, setSiteCategories\] = useState<SitePresetCategory\[\]>\(\[\]\);\n/, '');

// Replace appendPhraseAlways
code = code.replace(/const appendPhraseAlways = useCallback\([\s\S]*?setTextContent[\s\S]*?\[pushUndo\]\n  \);/g, 
const appendPhraseAlways = useCallback(
    (phrase: string) => {
      const p = phrase.trim();
      if (!p) return;
      onAppend(p);
    },
    [onAppend]
  ););

// Replace handleSelectDate
code = code.replace(/const handleSelectDate = \(iso: string\) => \{[\s\S]*?\};/g, 
const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    appendPhraseAlways(formatRocDate(iso));
  };);

// Replace selectProject
code = code.replace(/const selectProject = \(name: string\) => \{[\s\S]*?\};/g, 
const selectProject = (name: string) => {
    onSelectProject(name);
  };);

fs.writeFileSync(path, code);
