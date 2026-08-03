path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Check the if blocks for the new views
for view in ['inspectionFormPrint', 'measurementPhotoLayout', 'coordElevTableGen']:
    idx = code.find(f"activeView === '{view}'")
    block = code[idx:idx+200]
    print(f"=== {view} ===")
    print(block)
    print()
