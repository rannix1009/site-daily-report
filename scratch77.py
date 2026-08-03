import json
import base64
import re
import os

path = r'C:\Users\USER\.gemini\antigravity\brain\8b6f5524-539e-45db-bf3f-eb52e270bf9f\.system_generated\logs\transcript_full.jsonl'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

last_user_input = ''
for line in reversed(lines):
    if not line.strip(): continue
    try:
        data = json.loads(line)
        if data.get('type') == 'USER_INPUT':
            last_user_input = data.get('content', '')
            break
    except:
        pass

# The base64 starts with PCFET0... (which is <!DOCT...)
matches = re.findall(r'(PCFET0[a-zA-Z0-9+/=]+)', last_user_input)
for i, b64 in enumerate(matches):
    try:
        decoded = base64.b64decode(b64).decode('utf-8')
        out_path = f'c:/Users/USER/site-daily-report/decoded_{i}.html'
        with open(out_path, 'w', encoding='utf-8') as out_f:
            out_f.write(decoded)
        print(f"Saved {out_path}, length: {len(decoded)}")
    except Exception as e:
        print(f"Failed to decode match {i}: {e}")
    
if not matches:
    print("No matches found.")
