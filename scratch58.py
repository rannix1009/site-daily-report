import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

with open('c:/Users/USER/site-daily-report/new_logo_base64.txt', 'r', encoding='utf-8') as f:
    new_logo = f.read().strip()

# Replace the existing ENTRY_EXIT_LOGO_BASE64
# We use regex to match the old constant definition
code = re.sub(r"const ENTRY_EXIT_LOGO_BASE64 = 'data:image/png;base64,[A-Za-z0-9+/=]+';", f"const ENTRY_EXIT_LOGO_BASE64 = '{new_logo}';", code)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
