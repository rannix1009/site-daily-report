from pathlib import Path

path = Path(r"C:\Users\USER\site-daily-report\app\(tabs)\forms.tsx")
code = path.read_text(encoding="utf-8")

old_import = "import InspectionPhotoForm from '../../components/InspectionPhotoForm';\n"
new_import = (
    "import InspectionPhotoForm from '../../components/InspectionPhotoForm';\n"
    "import HtmlWebViewForm from '../../components/HtmlWebViewForm';\n"
    "import {\n"
    "  inspectionFormPrintHtml,\n"
    "  measurementPhotoLayoutHtml,\n"
    "  coordElevTableGenHtml,\n"
    "} from '@/lib/htmlAssets';\n"
)

if "import HtmlWebViewForm" in code:
    print("HtmlWebViewForm import already present")
else:
    if old_import not in code:
        raise SystemExit("InspectionPhotoForm import not found")
    code = code.replace(old_import, new_import, 1)
    print("Added imports")

replacements = [
    (
        'return <HtmlWebViewForm title="各項查驗表格列印" assetModule={require(\'../../assets/html/inspectionFormPrint.html\')} onBack={() => setActiveView(\'list\')} />;',
        'return <HtmlWebViewForm title="各項查驗表格列印" htmlSource={inspectionFormPrintHtml} onBack={() => setActiveView(\'list\')} />;',
    ),
    (
        'return <HtmlWebViewForm title="測量查驗照片排版" assetModule={require(\'../../assets/html/measurementPhotoLayout.html\')} onBack={() => setActiveView(\'list\')} />;',
        'return <HtmlWebViewForm title="測量查驗照片排版" htmlSource={measurementPhotoLayoutHtml} onBack={() => setActiveView(\'list\')} />;',
    ),
    (
        'return <HtmlWebViewForm title="座標/高程表格生成" assetModule={require(\'../../assets/html/coordElevTableGen.html\')} onBack={() => setActiveView(\'list\')} />;',
        'return <HtmlWebViewForm title="座標/高程表格生成" htmlSource={coordElevTableGenHtml} onBack={() => setActiveView(\'list\')} />;',
    ),
]

changed = 0
for old, new in replacements:
    if old in code:
        code = code.replace(old, new)
        changed += 1
        print("Replaced:", new[:60])
    elif new in code:
        print("Already ok:", new[:60])
    else:
        print("NOT FOUND:", old[:80])

path.write_text(code, encoding="utf-8")
print(f"Done replacements={changed}")

code2 = path.read_text(encoding="utf-8")
assert "import HtmlWebViewForm" in code2
assert "htmlSource={inspectionFormPrintHtml}" in code2
assert "htmlSource={measurementPhotoLayoutHtml}" in code2
assert "htmlSource={coordElevTableGenHtml}" in code2
assert "require('../../assets/html/" not in code2
print("Verification OK")
