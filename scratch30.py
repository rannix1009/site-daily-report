import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Remove imports of pad2 and pad3
code = code.replace('  pad2,\n', '')
code = code.replace('  pad3,\n', '')
code = code.replace('  pad2,', '')
code = code.replace('  pad3,', '')

# 2. Add definitions of pad2 and pad3 near formatMLRange
old_ml = "const formatMLRange = (prefix: 'M' | 'L', start: number, end: number): string => {"
new_ml = "const pad2 = (n: number) => n.toString().padStart(2, '0');\nconst pad3 = (n: number) => n.toString().padStart(3, '0');\n\nconst formatMLRange = (prefix: 'M' | 'L', start: number, end: number): string => {"
code = code.replace(old_ml, new_ml)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
