path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

for i, line in enumerate(lines):
    if 'div style="letter-spacing: 1px;' in line:
        if 'C1/D1' in line:
            lines[i] = '          <div style="letter-spacing: 1px;">C1/D1(東半街廓)土地開發案新建工程</div>\n'
        else:
            lines[i] = '          <div style="letter-spacing: 1px;">臺北市西區門戶計畫臺北車站特定專用區</div>\n'

with open(path, 'w', encoding='utf-8') as f:
    f.writelines(lines)
