path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# The inspection card's closing tag and position
old = "onPress={() => setActiveView('inspection')}\n          />\n"
new = """onPress={() => setActiveView('inspection')}
          />

          <FormListCard
            icon="print"
            title="各項查驗表格列印"
            subtitle="產生表單供列印"
            onPress={() => setActiveView('inspectionFormPrint')}
          />
          <FormListCard
            icon="images-outline"
            title="測量查驗照片排版"
            subtitle="查驗照片快速排版生成"
            onPress={() => setActiveView('measurementPhotoLayout')}
          />
          <FormListCard
            icon="grid-outline"
            title="座標/高程表格生成"
            subtitle="座標與高程查驗表生成"
            onPress={() => setActiveView('coordElevTableGen')}
          />
"""

if old in code:
    code = code.replace(old, new)
    with open(path, 'w', encoding='utf-8') as f:
        f.write(code)
    print("Inserted 3 new FormListCards successfully.")
else:
    print("ERROR: Target string not found.")
    # Try to find it
    idx = code.find("setActiveView('inspection')")
    print("Closest match at:", idx)
    print(repr(code[idx-30:idx+60]))
