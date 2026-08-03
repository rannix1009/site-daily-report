import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# For any body block like:
# body {
#   font-family: ...
#   font-size: 12px;
#   color: #111;
#   margin: 0;
# }
# we replace it to have background-color: #fff;

old_body = '''          body {
            font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif;
            font-size: 12px;
            color: #111;
            margin: 0;
          }'''
          
new_body = '''          body {
            font-family: "DFKai-SB", "BiauKai", "標楷體", "Noto Sans CJK TC", "Microsoft JhengHei", sans-serif;
            font-size: 12px;
            color: #111;
            margin: 0;
            background-color: #fff;
          }'''

code = code.replace(old_body, new_body)

# Just in case some had slightly different spacing
code = re.sub(r'(body\s*\{\s*font-family:[^}]+margin:\s*0;\s*)\}', r'\1  background-color: #fff;\n          }', code)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
