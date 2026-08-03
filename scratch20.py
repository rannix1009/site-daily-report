import os
import re

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace handleSelectDate
old_handle_select_date = '''  const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    appendPhraseAlways(formatRocDate(iso));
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

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

