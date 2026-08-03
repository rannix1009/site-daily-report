import re

path = 'c:/Users/USER/site-daily-report/components/HtmlWebViewForm.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

code = code.replace("source={{ html: htmlSource }}", "source={{ html: htmlSource }}\n          originWhitelist={['*']}")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
