import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Let's add some padding to the body in media query for entryExit form so it's not flush with the screen edges
old_css = '''          @media screen and (max-width: 768px) {
              body { padding-bottom: 30px; }'''
new_css = '''          @media screen and (max-width: 768px) {
              body { padding: 10mm; padding-bottom: 30px; }'''
code = code.replace(old_css, new_css)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
