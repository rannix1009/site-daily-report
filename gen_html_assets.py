import base64
import os

html_files = {
    'inspectionFormPrint': 'c:/Users/USER/site-daily-report/assets/html/inspectionFormPrint.html',
    'measurementPhotoLayout': 'c:/Users/USER/site-daily-report/assets/html/measurementPhotoLayout.html',
    'coordElevTableGen': 'c:/Users/USER/site-daily-report/assets/html/coordElevTableGen.html',
}

out_lines = []

for var_name, html_path in html_files.items():
    with open(html_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    b64 = base64.b64encode(content.encode('utf-8')).decode('ascii')
    # Emit as a data URI string - no escaping issues whatsoever
    out_lines.append(f"export const {var_name}Html = 'data:text/html;base64,{b64}';")
    out_lines.append('')

ts_content = '\n'.join(out_lines)

ts_path = 'c:/Users/USER/site-daily-report/lib/htmlAssets.ts'
with open(ts_path, 'w', encoding='utf-8') as f:
    f.write(ts_content)

print(f"Generated {ts_path} ({len(ts_content)} bytes)")
for var, path in html_files.items():
    size = os.path.getsize(path)
    print(f"  {var}: {size} bytes -> base64 encoded")
