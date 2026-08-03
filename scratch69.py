import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Add Slider import
if 'import Slider' not in code:
    code = code.replace("import { WebView } from 'react-native-webview';", "import { WebView } from 'react-native-webview';\nimport Slider from '@react-native-community/slider';")

# 2. Add QuantitySlider component
if 'const QuantitySlider =' not in code:
    quantity_slider_code = """
const QuantitySlider = ({ value, onChange }: { value: string, onChange: (v: string) => void }) => {
  const numValue = parseInt(value, 10) || 1;
  const updateValue = (newVal: number) => {
    let v = Math.max(1, Math.min(30, newVal));
    onChange(String(v));
  };
  return (
    <View style={{ marginTop: 12 }}>
      <Text style={styles.label}>數量</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: '#2a1f18', borderRadius: 8, padding: 12, marginTop: 8 }}>
        <TouchableOpacity onPress={() => updateValue(numValue - 1)} style={{ backgroundColor: '#3d2618', width: 40, height: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 20 }}>
          <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', lineHeight: 28 }}>-</Text>
        </TouchableOpacity>
        <Slider
          style={{ flex: 1, height: 40, marginHorizontal: 10 }}
          minimumValue={1}
          maximumValue={30}
          step={1}
          value={numValue}
          onValueChange={updateValue}
          minimumTrackTintColor="#c9955a"
          maximumTrackTintColor="#3d2618"
          thumbTintColor="#e0b27a"
        />
        <TouchableOpacity onPress={() => updateValue(numValue + 1)} style={{ backgroundColor: '#3d2618', width: 40, height: 40, justifyContent: 'center', alignItems: 'center', borderRadius: 20 }}>
          <Text style={{ color: '#fff', fontSize: 24, fontWeight: 'bold', lineHeight: 28 }}>+</Text>
        </TouchableOpacity>
      </View>
      <View style={{ alignItems: 'center', marginTop: 4 }}>
        <Text style={{ color: '#c9955a', fontSize: 18, fontWeight: 'bold' }}>{numValue}</Text>
      </View>
    </View>
  );
};
"""
    preset_input_idx = code.find('const PresetInput =')
    code = code[:preset_input_idx] + quantity_slider_code + code[preset_input_idx:]


# 3. Replace text inputs with PresetInput in the EntryExitForm render block.
# We'll isolate the block for `activeView === 'entryExit'` to avoid touching Elevator form inputs by accident.

entry_exit_start = code.find("activeView === 'entryExit'")
entry_exit_end = code.find("</ScrollView>", entry_exit_start)

sub_code = code[entry_exit_start:entry_exit_end]

# Replacements:
# entryUnit
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>申請單位</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{entryUnit\}\s*onChangeText=\{setEntryUnit\}\s*/>',
    r'<PresetInput label="申請單位" placeholder="例如：思源營造" value={entryUnit} onChange={setEntryUnit} presetKey="@preset_entry_unit" />',
    sub_code, flags=re.DOTALL
)

# entryVehicleNo
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>車號</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{entryVehicleNo\}\s*onChangeText=\{setEntryVehicleNo\}\s*/>',
    r'<PresetInput label="車號" placeholder="例如：ABC-1234" value={entryVehicleNo} onChange={setEntryVehicleNo} presetKey="@preset_entry_vehicle" />',
    sub_code, flags=re.DOTALL
)

# entryItemName
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>名稱（材料/機具）</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{entryItemName\}\s*onChangeText=\{setEntryItemName\}\s*/>',
    r'<PresetInput label="名稱（材料/機具）" placeholder="例如：保養高空車、鋼筋、模板" value={entryItemName} onChange={setEntryItemName} presetKey="@preset_entry_item" />',
    sub_code, flags=re.DOTALL
)

# entryQuantity
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>數量</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{entryQuantity\}\s*onChangeText=\{setEntryQuantity\}\s*keyboardType="number-pad"\s*/>',
    r'<QuantitySlider value={entryQuantity} onChange={setEntryQuantity} />',
    sub_code, flags=re.DOTALL
)

# applicant
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>申請人簽名（姓名）</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{applicant\}\s*onChangeText=\{setApplicant\}\s*/>',
    r'<PresetInput label="申請人簽名（姓名）" placeholder="例如：陳小明" value={applicant} onChange={setApplicant} presetKey="@preset_applicant" />',
    sub_code, flags=re.DOTALL
)

# entryStorageLocation
sub_code = re.sub(
    r'<Text style=\{styles\.label\}>存放位置</Text>\s*<TextInput\s*style=\{styles\.input\}\s*placeholder="[^"]*"\s*placeholderTextColor="[^"]*"\s*value=\{entryStorageLocation\}\s*onChangeText=\{setEntryStorageLocation\}\s*/>',
    r'<PresetInput label="存放位置" placeholder="例如：3F、B2F 鋼筋置放區" value={entryStorageLocation} onChange={setEntryStorageLocation} presetKey="@preset_entry_storage" />',
    sub_code, flags=re.DOTALL
)

code = code[:entry_exit_start] + sub_code + code[entry_exit_end:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
