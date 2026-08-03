import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Add currentText to FastInputPanelProps
old_props = '''export type FastInputPanelProps = {
  siteCategories: SitePresetCategory[];
  onAppend: (text: string) => void;
  reportDate: string;
  onSelectDate: (iso: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
  onToggleCategory?: (catId: string) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
};'''
new_props = '''export type FastInputPanelProps = {
  siteCategories: SitePresetCategory[];
  onAppend: (text: string) => void;
  reportDate: string;
  onSelectDate: (iso: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
  onToggleCategory?: (catId: string) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
  currentText?: string;
};'''
code = code.replace(old_props, new_props)

# 2. Add currentText to destructured props
old_destruct = '''export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  onToggleCategory,
  defaultFloor = '12',
  rememberLastFloor = true,
}: FastInputPanelProps) {'''
new_destruct = '''export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  onToggleCategory,
  defaultFloor = '12',
  rememberLastFloor = true,
  currentText,
}: FastInputPanelProps) {'''
code = code.replace(old_destruct, new_destruct)

# 3. Add useEffect to watch currentText
old_effect_spot = '''  const lastActionRef = useRef<'date' | 'other'>('other');
  const lastDateYearRef = useRef<string | null>(null);

  const wrappedOnAppend = useCallback((val: string) => {'''
new_effect_spot = '''  const lastActionRef = useRef<'date' | 'other'>('other');
  const lastDateYearRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentText) {
      lastActionRef.current = 'other';
      lastDateYearRef.current = null;
    }
  }, [currentText]);

  const wrappedOnAppend = useCallback((val: string) => {'''
code = code.replace(old_effect_spot, new_effect_spot)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
