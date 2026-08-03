import json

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

with open('c:/Users/USER/site-daily-report/scratch_dump.txt', 'w', encoding='utf-8') as f:
    f.write(last_user_input)
