path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# The mangled text is:
# O_ϪpeO_SwMΰ
# C1/D1(Fb)ga}o׷sؤu{
import re

code = re.sub(r'<div style="letter-spacing: 1px;">.*?</div', r'<div style="letter-spacing: 1px;">臺北市西區門戶計畫臺北車站特定專用區</div', code, count=1)
code = re.sub(r'<div style="letter-spacing: 1px;">C1/D1.*?</div', r'<div style="letter-spacing: 1px;">C1/D1(東半街廓)土地開發案新建工程</div', code, count=1)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
