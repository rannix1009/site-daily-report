path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()
for i in range(740, 746):
    print(lines[i].strip())
