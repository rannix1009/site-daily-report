import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Add refs to FastInputPanel function body
old_body_start = '''export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  onToggleCategory,
  defaultFloor = '12',
  rememberLastFloor = true,
}: FastInputPanelProps) {
  const bottomInset = useIosBottomInset(8);'''

new_body_start = '''export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  onToggleCategory,
  defaultFloor = '12',
  rememberLastFloor = true,
}: FastInputPanelProps) {
  const bottomInset = useIosBottomInset(8);
  
  const lastActionRef = useRef<'date' | 'other'>('other');
  const lastDateYearRef = useRef<string | null>(null);

  const wrappedOnAppend = useCallback((val: string) => {
    lastActionRef.current = 'other';
    onAppend(val);
  }, [onAppend]);
'''
code = code.replace(old_body_start, new_body_start)

# 2. Update handleSelectDate
old_handle_select_date = '''  const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    onAppend(formatRocDate(iso));
  };'''

new_handle_select_date = '''  const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    const roc = formatRocDate(iso);
    const parts = roc.split('.');
    
    if (lastActionRef.current === 'date' && parts.length === 3 && parts[0] === lastDateYearRef.current) {
      onAppend(${parts[1]}.);
    } else {
      onAppend(roc);
    }
    
    lastActionRef.current = 'date';
    if (parts.length === 3) {
      lastDateYearRef.current = parts[0];
    } else {
      lastDateYearRef.current = null;
    }
  };'''
code = code.replace(old_handle_select_date, new_handle_select_date)

# 3. Replace all other onAppend( calls with wrappedOnAppend(
# To do this safely, we will temporarily hide handleSelectDate's onAppend(
code = code.replace('onAppend(${parts[1]}.);', 'ON_APPEND_MAGIC_1')
code = code.replace('onAppend(roc);', 'ON_APPEND_MAGIC_2')
code = code.replace('onAppend(val);', 'ON_APPEND_MAGIC_3')

code = code.replace('onAppend(', 'wrappedOnAppend(')

code = code.replace('ON_APPEND_MAGIC_1', 'onAppend(${parts[1]}.);')
code = code.replace('ON_APPEND_MAGIC_2', 'onAppend(roc);')
code = code.replace('ON_APPEND_MAGIC_3', 'onAppend(val);')

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

