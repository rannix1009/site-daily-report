import re
import base64

html_path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.user_uploaded\media_1785766599463.html'
out_dir = r'c:\Users\USER\site-daily-report\assets\html'

import os
os.makedirs(out_dir, exist_ok=True)

with open(html_path, 'r', encoding='utf-8') as f:
    content = f.read()

matches = re.findall(r'<iframe[^>]*src="data:text/html;base64,([^"]+)"[^>]*></iframe>', content)
names = ['inspectionFormPrint.html', 'measurementPhotoLayout.html', 'coordElevTableGen.html']

for i, b64 in enumerate(matches):
    decoded = base64.b64decode(b64).decode('utf-8')
    name = names[i] if i < len(names) else f'decoded_{i}.html'
    out_path = os.path.join(out_dir, name)
    with open(out_path, 'w', encoding='utf-8') as out_f:
        out_f.write(decoded)
    print(f"Saved {out_path}, length: {len(decoded)}")

if not matches:
    print("No matches found.")
