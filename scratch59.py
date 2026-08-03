path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

import re

# Replace height: 18px with height: 36px for the logo
code = code.replace('style="height: 18px; width: auto;"', 'style="height: 36px; width: auto;"')

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
