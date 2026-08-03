import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Remove validation check from handleGenerateElevatorPdf
validation_regex = r"if \(!floor\.trim\(\)\) \{\s*Alert\.alert\([^)]+\);\s*return;\s*\}"
code = re.sub(validation_regex, "", code)

# 2. Replace TextInput with PresetInput in the Elevator form
# We will use regex for the whole block starting from `title="電梯申請表格"` to `</ScrollView>`
elevator_start = code.find('title="電梯申請表格"')
elevator_end = code.find('</ScrollView>', elevator_start)

if elevator_start != -1:
    sub_code = code[elevator_start:elevator_end]

    # company
    sub_code = re.sub(
        r'<Text style=\{styles\.label\}>申請廠商</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{company\}\s*onChangeText=\{setCompany\}\s*/>',
        r'<PresetInput label="申請廠商" placeholder="例如：測試營造有限公司" value={company} onChange={setCompany} presetKey="@preset_elevator_company" />',
        sub_code, flags=re.DOTALL
    )

    # elevatorLocation
    sub_code = re.sub(
        r'<Text style=\{styles\.label\}>電梯位置</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{elevatorLocation\}\s*onChangeText=\{setElevatorLocation\}\s*/>',
        r'<PresetInput label="電梯位置" placeholder="例如：C棟EC-2" value={elevatorLocation} onChange={setElevatorLocation} presetKey="@preset_elevator_location" />',
        sub_code, flags=re.DOTALL
    )

    # floor
    sub_code = re.sub(
        r'<Text style=\{styles\.label\}>載運樓層</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{floor\}\s*onChangeText=\{setFloor\}\s*/>',
        r'<PresetInput label="載運樓層" placeholder="例如：5F 或 5F〜8F" value={floor} onChange={setFloor} presetKey="@preset_elevator_floor" />',
        sub_code, flags=re.DOTALL
    )

    # items (multiline)
    sub_code = re.sub(
        r'<Text style=\{styles\.label\}>載運物品及數量</Text>\s*<TextInput\s*style=\{\[styles\.input, styles\.multilineInput\]\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{items\}\s*onChangeText=\{setItems\}\s*multiline\s*/>',
        r'<PresetInput label="載運物品及數量" placeholder="例如：鋼筋、模板材料，共 3 車次" value={items} onChange={setItems} presetKey="@preset_elevator_items" multiline={true} />',
        sub_code, flags=re.DOTALL
    )

    # applicant
    sub_code = re.sub(
        r'<Text style=\{styles\.label\}>申請人姓名及電話</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{applicant\}\s*onChangeText=\{setApplicant\}\s*/>',
        r'<PresetInput label="申請人姓名及電話" placeholder="例如：王小明 0912-345-678" value={applicant} onChange={setApplicant} presetKey="@preset_applicant" />',
        sub_code, flags=re.DOTALL
    )

    code = code[:elevator_start] + sub_code + code[elevator_end:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
