import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Update AsyncStorage saving/loading for all fields
# Find the load block:
load_start = code.find('const load = async () => {')
load_end = code.find('} catch (e) {', load_start)

# The block inside load:
# if (parsed.entryUnit) setEntryUnit(parsed.entryUnit);
# if (parsed.entryInGate) setEntryInGate(parsed.entryInGate);
# if (parsed.entryOutGate) setEntryOutGate(parsed.entryOutGate);
# Let's add the missing ones.
added_load = """
          if (parsed.entryVehicleNo) setEntryVehicleNo(parsed.entryVehicleNo);
          if (parsed.entryItemName) setEntryItemName(parsed.entryItemName);
          if (parsed.entryQuantity) setEntryQuantity(parsed.entryQuantity);
          if (parsed.entryStorageLocation) setEntryStorageLocation(parsed.entryStorageLocation);
"""
# Insert before the `}` of the if(parsed) block. Or just replace the block.
# Actually, I can just use a regex for `if (parsed.entryOutGate) setEntryOutGate(parsed.entryOutGate);`
code = code.replace(
    'if (parsed.entryOutGate) setEntryOutGate(parsed.entryOutGate);',
    'if (parsed.entryOutGate) setEntryOutGate(parsed.entryOutGate);' + added_load
)

# Find the save block:
# AsyncStorage.setItem(
#   '@forms_state',
#   JSON.stringify({ ... })
# )
save_block = """
        entryUnit,
        entryInGate,
        entryOutGate,
"""
save_replace = """
        entryUnit,
        entryInGate,
        entryOutGate,
        entryVehicleNo,
        entryItemName,
        entryQuantity,
        entryStorageLocation,
"""
code = code.replace(save_block, save_replace)

# Also need to update the useEffect dependency array:
# [company, elevatorLocation, applicant, entryUnit, entryInGate, entryOutGate]
dep_array = '[company, elevatorLocation, applicant, entryUnit, entryInGate, entryOutGate]'
dep_array_new = '[company, elevatorLocation, applicant, entryUnit, entryInGate, entryOutGate, entryVehicleNo, entryItemName, entryQuantity, entryStorageLocation]'
code = code.replace(dep_array, dep_array_new)

# 2. Add PresetInput and refactor GateSelector
# We will define PresetInput right before GateSelector.
gate_selector_idx = code.find('const GateSelector = ({')

preset_input_code = """
const PresetInput = ({
  label,
  value,
  onChange,
  placeholder,
  presetKey,
  multiline = false,
  keyboardType = 'default'
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  presetKey: string;
  multiline?: boolean;
  keyboardType?: any;
}) => {
  const [presets, setPresets] = React.useState<string[]>([]);
  
  React.useEffect(() => {
    AsyncStorage.getItem(presetKey).then(str => {
      if (str) setPresets(JSON.parse(str));
    });
  }, [presetKey]);

  const addPreset = async () => {
    if (!value.trim()) return;
    const newPresets = Array.from(new Set([value.trim(), ...presets])).slice(0, 10);
    setPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  const removePreset = async (pt: string) => {
    const newPresets = presets.filter(p => p !== pt);
    setPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 }}>
        <Text style={styles.label}>{label}</Text>
        <TouchableOpacity onPress={addPreset} style={{ backgroundColor: '#4a6b5d', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
          <Text style={{ color: '#fff', fontSize: 12 }}>加入預設</Text>
        </TouchableOpacity>
      </View>
      {presets.length > 0 && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          {presets.map(p => (
            <TouchableOpacity 
              key={p} 
              onPress={() => onChange(p)} 
              onLongPress={() => removePreset(p)} 
              style={{ backgroundColor: '#2a201a', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#4a6b5d' }}
            >
              <Text style={{ color: '#f7f0e8', fontSize: 12 }}>{p}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      <TextInput
        style={[styles.input, multiline && styles.multilineInput]}
        placeholder={placeholder}
        placeholderTextColor="#9a8778"
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={keyboardType}
      />
    </View>
  );
};
"""

# Modify GateSelector
# We will replace the entire GateSelector with a new one that merges presets.
gate_selector_end = code.find('};', code.find('</View>', gate_selector_idx)) + 2
# Wait, this might be tricky to find exactly.
# Let's use regex to find GateSelector
gate_selector_match = re.search(r'const GateSelector = \(\{.*?^\s*};\n', code, re.MULTILINE | re.DOTALL)
if gate_selector_match:
    new_gate_selector = """
const GateSelector = ({
  label,
  value,
  onChange,
  presetKey,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  presetKey: string;
}) => {
  const [customPresets, setCustomPresets] = React.useState<string[]>([]);
  
  React.useEffect(() => {
    AsyncStorage.getItem(presetKey).then(str => {
      if (str) setCustomPresets(JSON.parse(str));
    });
  }, [presetKey]);

  const addPreset = async () => {
    if (!value.trim() || ENTRY_EXIT_GATE_PRESETS.includes(value.trim())) return;
    const newPresets = Array.from(new Set([value.trim(), ...customPresets])).slice(0, 10);
    setCustomPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };
  
  const removePreset = async (pt: string) => {
    const newPresets = customPresets.filter(p => p !== pt);
    setCustomPresets(newPresets);
    await AsyncStorage.setItem(presetKey, JSON.stringify(newPresets));
  };

  const allPresets = [...ENTRY_EXIT_GATE_PRESETS, ...customPresets];
  const isPreset = allPresets.includes(value);

  return (
    <View style={{ marginTop: 12 }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 4 }}>
        <Text style={styles.label}>{label}</Text>
        <TouchableOpacity onPress={addPreset} style={{ backgroundColor: '#4a6b5d', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
          <Text style={{ color: '#fff', fontSize: 12 }}>加入預設</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.gateChipRow}>
        {allPresets.map((opt) => {
          const active = value === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={[styles.gateChip, active && styles.gateChipActive]}
              onPress={() => onChange(opt)}
              onLongPress={() => {
                if (!ENTRY_EXIT_GATE_PRESETS.includes(opt)) removePreset(opt);
              }}
            >
              <Text style={[styles.gateChipText, active && styles.gateChipTextActive]}>{opt}</Text>
            </TouchableOpacity>
          );
        })}
        {!isPreset && value ? (
          <View style={[styles.gateChip, styles.gateChipActive]}>
            <Text style={[styles.gateChipText, styles.gateChipTextActive]}>{value}</Text>
          </View>
        ) : null}
      </View>
      <TextInput
        style={[styles.input, { marginTop: 8 }]}
        placeholder="或輸入自訂大門（如：A2）"
        placeholderTextColor="#9a8778"
        value={isPreset ? '' : value}
        onChangeText={onChange}
      />
    </View>
  );
};
"""
    code = code[:gate_selector_match.start()] + preset_input_code + '\n' + new_gate_selector + code[gate_selector_match.end():]
else:
    print("GateSelector not found!")

# 3. Remove validation blocks inside handleGenerateEntryExitPdf
handle_generate_idx = code.find('const handleGenerateEntryExitPdf = async () => {')
# Replace the blocks:
validation_regex = r'if \(!entryVehicleNo\.trim\(\)\) \{.*?return;\s*\}\s*if \(!entryItemName\.trim\(\)\) \{.*?return;\s*\}\s*if \(!applicant\.trim\(\)\) \{.*?return;\s*\}'
code = re.sub(validation_regex, '', code, flags=re.DOTALL)


# 4. Replace manual inputs with PresetInput in the EntryExitForm rendering block.
# We will do a generic replacement for the block inside `activeView === 'entryExit'`
# Let's find that block.
block_start = code.find("activeView === 'entryExit' ? (")
block_end = code.find("</ScrollView>", block_start)

# We need to replace individual inputs.
# unit
code = code.replace("""
            <Text style={styles.label}>申請單位</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：思源營造"
              placeholderTextColor="#9a8778"
              value={entryUnit}
              onChangeText={setEntryUnit}
            />""", """
            <PresetInput
              label="申請單位"
              placeholder="例如：思源營造"
              value={entryUnit}
              onChange={setEntryUnit}
              presetKey="@preset_entry_unit"
            />""")

# vehicleNo
code = code.replace("""
            <Text style={styles.label}>車號</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：ABC-1234"
              placeholderTextColor="#9a8778"
              value={entryVehicleNo}
              onChangeText={setEntryVehicleNo}
            />""", """
            <PresetInput
              label="車號"
              placeholder="例如：ABC-1234"
              value={entryVehicleNo}
              onChange={setEntryVehicleNo}
              presetKey="@preset_entry_vehicle"
            />""")

# itemName
code = code.replace("""
            <Text style={styles.label}>名稱（材料/機具）</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：保養高空車、鋼筋、模板"
              placeholderTextColor="#9a8778"
              value={entryItemName}
              onChangeText={setEntryItemName}
            />""", """
            <PresetInput
              label="名稱（材料/機具）"
              placeholder="例如：保養高空車、鋼筋、模板"
              value={entryItemName}
              onChange={setEntryItemName}
              presetKey="@preset_entry_item"
            />""")

# inGate / outGate
code = code.replace('<GateSelector label="進場大門" value={entryInGate} onChange={setEntryInGate} />', '<GateSelector label="進場大門" value={entryInGate} onChange={setEntryInGate} presetKey="@preset_entry_gate" />')
code = code.replace('<GateSelector label="出場大門" value={entryOutGate} onChange={setEntryOutGate} />', '<GateSelector label="出場大門" value={entryOutGate} onChange={setEntryOutGate} presetKey="@preset_entry_gate" />')

# quantity
code = code.replace("""
            <Text style={styles.label}>數量</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：3"
              placeholderTextColor="#9a8778"
              value={entryQuantity}
              onChangeText={setEntryQuantity}
              keyboardType="number-pad"
            />""", """
            <PresetInput
              label="數量"
              placeholder="例如：3 車次"
              value={entryQuantity}
              onChange={setEntryQuantity}
              presetKey="@preset_entry_quantity"
            />""")

# applicant
# Wait, applicant is also used by Elevator Form. If I change it here, it applies to both?
# Actually, the user wants "每個輸入格子旁邊都新增【加入預設】" in EntryExitForm.
# I'll replace applicant's rendering in EntryExitForm.
code = code.replace("""
            <Text style={styles.label}>申請人簽名（姓名）</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：陳小明"
              placeholderTextColor="#9a8778"
              value={applicant}
              onChangeText={setApplicant}
            />""", """
            <PresetInput
              label="申請人簽名（姓名）"
              placeholder="例如：陳小明"
              value={applicant}
              onChange={setApplicant}
              presetKey="@preset_applicant"
            />""")

# storageLocation
code = code.replace("""
            <Text style={styles.label}>存放位置</Text>
            <TextInput
              style={styles.input}
              placeholder="例如：3F、B2F 鋼筋置放區"
              placeholderTextColor="#9a8778"
              value={entryStorageLocation}
              onChangeText={setEntryStorageLocation}
            />""", """
            <PresetInput
              label="存放位置"
              placeholder="例如：3F、B2F 鋼筋置放區"
              value={entryStorageLocation}
              onChange={setEntryStorageLocation}
              presetKey="@preset_entry_storage"
            />""")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
