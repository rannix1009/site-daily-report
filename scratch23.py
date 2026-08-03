import os
import re

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace the broken line
code = re.sub(r'onAppend\([^)]*\);', 'onAppend(`${parts[1]}.${parts[2]}`);', code, count=1)
# Wait, replacing the FIRST onAppend will break something else.
# Let's target the exact context.
old_broken = "if (lastActionRef.current === 'date' && parts.length === 3 && parts[0] === lastDateYearRef.current) {"
idx = code.find(old_broken)
if idx != -1:
    idx2 = code.find('} else {', idx)
    if idx2 != -1:
        code = code[:idx] + old_broken + '\n      onAppend(`${parts[1]}.${parts[2]}`);\n    ' + code[idx2:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

