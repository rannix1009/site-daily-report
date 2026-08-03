import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Modify PresetInput
# Find the TextInput block inside PresetInput
preset_textinput = """      <TextInput
        style={[styles.input, multiline && styles.multilineInput]}
        placeholder={placeholder}
        placeholderTextColor="#9a8778"
        value={value}
        onChangeText={onChange}
        multiline={multiline}
        keyboardType={keyboardType}
      />"""

preset_textinput_replacement = """      <View style={{ position: 'relative', justifyContent: 'center' }}>
        <TextInput
          style={[styles.input, multiline && styles.multilineInput, { paddingRight: 40 }]}
          placeholder={placeholder}
          placeholderTextColor="#9a8778"
          value={value}
          onChangeText={onChange}
          multiline={multiline}
          keyboardType={keyboardType}
        />
        {value ? (
          <TouchableOpacity onPress={() => onChange('')} style={{ position: 'absolute', right: 12 }}>
            <Ionicons name="close-circle" size={20} color="#9a8778" />
          </TouchableOpacity>
        ) : null}
      </View>"""

code = code.replace(preset_textinput, preset_textinput_replacement)

# 2. Modify GateSelector
# Find the TextInput block inside GateSelector
gate_textinput = """      <TextInput
        style={[styles.input, { marginTop: 8 }]}
        placeholder="或輸入自訂大門（如：A2）"
        placeholderTextColor="#9a8778"
        value={isPreset ? '' : value}
        onChangeText={onChange}
      />"""

gate_textinput_replacement = """      <View style={{ position: 'relative', justifyContent: 'center', marginTop: 8 }}>
        <TextInput
          style={[styles.input, { paddingRight: 40 }]}
          placeholder="或輸入自訂大門（如：A2）"
          placeholderTextColor="#9a8778"
          value={isPreset ? '' : value}
          onChangeText={onChange}
        />
        {(!isPreset && value) ? (
          <TouchableOpacity onPress={() => onChange('')} style={{ position: 'absolute', right: 12 }}>
            <Ionicons name="close-circle" size={20} color="#9a8778" />
          </TouchableOpacity>
        ) : null}
      </View>"""

code = code.replace(gate_textinput, gate_textinput_replacement)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
