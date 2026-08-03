import os

html_files = {
    'inspectionFormPrintHtml': 'c:/Users/USER/site-daily-report/assets/html/inspectionFormPrint.html',
    'measurementPhotoLayoutHtml': 'c:/Users/USER/site-daily-report/assets/html/measurementPhotoLayout.html',
    'coordElevTableGenHtml': 'c:/Users/USER/site-daily-report/assets/html/coordElevTableGen.html',
}

lines = []

for var_name, html_path in html_files.items():
    with open(html_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    # Use JSON-style escaping via repr but with double-quotes:
    # The safest way: use a JS template literal with backtick.
    # BUT backtick is dangerous in TS string. 
    # Use double-quoted string with proper escaping:
    # - escape backslashes first
    # - escape double-quotes
    # - escape newlines as \n
    escaped = content.replace('\\', '\\\\').replace('"', '\\"').replace('\r\n', '\\n').replace('\n', '\\n').replace('\r', '\\n')
    
    lines.append(f'export const {var_name} = "{escaped}";')
    lines.append('')

ts_content = '\n'.join(lines)
ts_path = 'c:/Users/USER/site-daily-report/lib/htmlAssets.ts'
with open(ts_path, 'w', encoding='utf-8') as f:
    f.write(ts_content)

print(f"Generated {ts_path} ({len(ts_content)} bytes)")
for var, path in html_files.items():
    size = os.path.getsize(path)
    print(f"  {var}: {size} bytes -> escaped string")
