import os

path = 'c:/Users/USER/site-daily-report/components/ClearableTextInput.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

old_block = '''  if (wrapperStyle.width === undefined && wrapperStyle.flex === undefined) {
    wrapperStyle.flex = 1;
  }'''
code = code.replace(old_block, "")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
