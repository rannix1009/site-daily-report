path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Remove htmlAssets import (if present)
import re
code = re.sub(r"import \{[^}]*\} from '@/lib/htmlAssets';\n?", '', code)
code = re.sub(r"import \{ inspectionFormPrintHtml.*?\} from '@/lib/htmlAssets';\n?", '', code, flags=re.DOTALL)

# 2. Replace the three render blocks
replacements = [
    (
        "return <HtmlWebViewForm title=\"各項查驗表格列印\" htmlSource={inspectionFormPrintHtml} onBack={() => setActiveView('list')} />;",
        "return <HtmlWebViewForm title=\"各項查驗表格列印\" assetModule={require('../../assets/html/inspectionFormPrint.html')} onBack={() => setActiveView('list')} />;"
    ),
    (
        "return <HtmlWebViewForm title=\"測量查驗照片排版\" htmlSource={measurementPhotoLayoutHtml} onBack={() => setActiveView('list')} />;",
        "return <HtmlWebViewForm title=\"測量查驗照片排版\" assetModule={require('../../assets/html/measurementPhotoLayout.html')} onBack={() => setActiveView('list')} />;"
    ),
    (
        "return <HtmlWebViewForm title=\"座標/高程表格生成\" htmlSource={coordElevTableGenHtml} onBack={() => setActiveView('list')} />;",
        "return <HtmlWebViewForm title=\"座標/高程表格生成\" assetModule={require('../../assets/html/coordElevTableGen.html')} onBack={() => setActiveView('list')} />;"
    ),
]

changed = 0
for old, new in replacements:
    if old in code:
        code = code.replace(old, new)
        changed += 1
        print(f"Replaced: {old[:60]}...")
    else:
        print(f"NOT FOUND: {old[:60]}...")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print(f"\nDone: {changed}/3 replacements made.")
