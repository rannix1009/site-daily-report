import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace the gateChipRow in GateSelector
old_gate_chips_start = code.find('<View style={styles.gateChipRow}>')
old_gate_chips_end = code.find('</View>', code.find(') : null}', old_gate_chips_start)) + 7

new_gate_chips = """      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
        {allPresets.map((opt) => {
          const active = value === opt;
          return (
            <TouchableOpacity
              key={opt}
              style={{ backgroundColor: active ? '#4a6b5d' : '#2a201a', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#4a6b5d' }}
              onPress={() => onChange(opt)}
              onLongPress={() => {
                if (!ENTRY_EXIT_GATE_PRESETS.includes(opt)) removePreset(opt);
              }}
            >
              <Text style={{ color: active ? '#fff' : '#f7f0e8', fontSize: 12 }}>{opt}</Text>
            </TouchableOpacity>
          );
        })}
        {!isPreset && value ? (
          <View style={{ backgroundColor: '#4a6b5d', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: '#4a6b5d' }}>
            <Text style={{ color: '#fff', fontSize: 12 }}>{value}</Text>
          </View>
        ) : null}
      </View>"""

code = code[:old_gate_chips_start] + new_gate_chips + code[old_gate_chips_end:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
