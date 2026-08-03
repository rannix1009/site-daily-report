import re

path = 'c:/Users/USER/site-daily-report/components/HtmlWebViewForm.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

code = code.replace("import { IosNavBar } from '@/components/IosNavBar';", "import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';")
code = code.replace("import { IosScreen } from '@/components/IosScreen';", "")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
