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

// Remove undo stack logic and uiStateRef completely
code = code.replace(/\/\*\* 復原堆疊[\s\S]*?setTextContent\(prev\.textContent\);\n    setCurrentBuilding\(prev\.currentBuilding\);[\s\S]*?  \}, \[\]\);\n\n/, '');

// Replace the return block
let idx_return = code.indexOf('  return (\n    <IosScreen');
if (idx_return !== -1) {
    let idx_report = code.indexOf('<ReportDateStrip', idx_return);
    let idx_scroll_end = code.indexOf('</ScrollView>', idx_report);
    if (idx_report !== -1 && idx_scroll_end !== -1) {
        let extracted = code.substring(idx_report, idx_scroll_end + 13);
        let new_return = "  return (\n    <View style={{ flex: 1, backgroundColor: '#17110d' }}>\n      " + extracted + "\n      </View>\n    </View>\n  );\n}";
        let idx_func_close = code.indexOf('}', code.lastIndexOf('</IosScreen>'));
        if (idx_func_close !== -1) {
             code = code.substring(0, idx_return) + new_return + code.substring(idx_func_close + 1);
        }
    }
}

fs.writeFileSync(path, code);
