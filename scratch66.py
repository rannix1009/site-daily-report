import os

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Make CSS tighter to fit A4 page
code = code.replace('@page { size: A4; margin: 10mm; }', '@page { size: A4; margin: 8mm; }')
code = code.replace('.copy { padding: 0 0 5px; page-break-inside: avoid; }', '.copy { padding: 0 0 2px; page-break-inside: avoid; }')
code = code.replace('padding: 4px 6px;', 'padding: 2px 4px;')
code = code.replace('.sign-cell { height: 32px; }', '.sign-cell { height: 26px; }')
code = code.replace('margin: 8px 0;', 'margin: 5px 0;')
code = code.replace('margin-top: 20px;', 'margin-top: 10px;')
# Reduce notice cell padding
code = code.replace('padding: 4px 8px;', 'padding: 2px 4px;')

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Adjusted CSS for 1-page fit.")
