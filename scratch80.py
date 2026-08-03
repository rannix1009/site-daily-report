import json
import os

out_dir = r'c:\Users\USER\site-daily-report\assets\html'

files = [
    'inspectionFormPrint.html',
    'measurementPhotoLayout.html',
    'coordElevTableGen.html'
]

ts_content = ""

for f in files:
    path = os.path.join(out_dir, f)
    with open(path, 'r', encoding='utf-8') as file:
        content = file.read()
    
    var_name = f.replace('.html', 'Html')
    # Use JSON.stringify to safely escape the HTML string for JS/TS
    ts_content += f"export const {var_name} = {json.dumps(content)};\n\n"

ts_path = r'c:\Users\USER\site-daily-report\lib\htmlAssets.ts'
with open(ts_path, 'w', encoding='utf-8') as out_f:
    out_f.write(ts_content)

print(f"Generated {ts_path}")
