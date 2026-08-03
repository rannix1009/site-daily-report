import base64
import os

html_files = {
    'inspectionFormPrintHtml': 'c:/Users/USER/site-daily-report/assets/html/inspectionFormPrint.html',
    'measurementPhotoLayoutHtml': 'c:/Users/USER/site-daily-report/assets/html/measurementPhotoLayout.html',
    'coordElevTableGenHtml': 'c:/Users/USER/site-daily-report/assets/html/coordElevTableGen.html',
}

lines = ['// Auto-generated: HTML assets encoded as base64, decoded at runtime via atob()']
lines.append('')

for var_name, html_path in html_files.items():
    with open(html_path, 'r', encoding='utf-8') as f:
        content = f.read()
    
    b64 = base64.b64encode(content.encode('utf-8')).decode('ascii')
    
    # Export as a function that decodes at runtime - no escaping needed whatsoever
    lines.append(f"const _{var_name}_b64 = '{b64}';")
    lines.append(f"export function get{var_name[0].upper()}{var_name[1:]}(): string {{")
    lines.append(f"  // Decode base64 to UTF-8 string at runtime")
    lines.append(f"  const b64 = _{var_name}_b64;")
    lines.append(f"  try {{")
    lines.append(f"    return decodeURIComponent(")
    lines.append(f"      Array.from(atob(b64), (c) =>")
    lines.append(f"        '%' + c.charCodeAt(0).toString(16).padStart(2, '0')") 
    lines.append(f"      ).join('')")
    lines.append(f"    );")
    lines.append(f"  }} catch (e) {{")
    lines.append(f"    return atob(b64);")
    lines.append(f"  }}")
    lines.append(f"}}")
    lines.append('')

# Also export simple const aliases that call the getters
lines.append('// Lazy-evaluated string exports')
for var_name in html_files.keys():
    getter = f"get{var_name[0].upper()}{var_name[1:]}()"
    lines.append(f"export const {var_name} = {getter};")
lines.append('')

content = '\n'.join(lines)
ts_path = 'c:/Users/USER/site-daily-report/lib/htmlAssets.ts'
with open(ts_path, 'w', encoding='utf-8') as f:
    f.write(content)

print(f"Generated {ts_path} ({len(content)} bytes)")
for var, path in html_files.items():
    size = os.path.getsize(path)
    b64_size = int(size * 4 / 3) + 4
    print(f"  {var}: {size} bytes -> ~{b64_size} bytes base64")
