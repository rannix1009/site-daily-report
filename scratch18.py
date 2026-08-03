import os
import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace the undo button
old_btn = '''                <TouchableOpacity 
                  onPress={undoFastInput} 
                  style={{ position: 'absolute', left: 16, opacity: fastInputHistory.length > 0 ? 1 : 0.4 }}
                  disabled={fastInputHistory.length === 0}
                >
                  <Text style={{ color: '#e0b27a', fontWeight: '600', fontSize: 16 }}>上一動</Text>
                </TouchableOpacity>'''

new_btn = '''                <TouchableOpacity 
                  onPress={undoFastInput} 
                  style={{ position: 'absolute', right: 56, top: 14, padding: 4, opacity: fastInputHistory.length > 0 ? 1 : 0.4 }}
                  disabled={fastInputHistory.length === 0}
                  accessibilityLabel="上一動"
                >
                  <Ionicons name="arrow-undo" size={24} color="#e0b27a" />
                </TouchableOpacity>'''

if old_btn in code:
    code = code.replace(old_btn, new_btn)
else:
    # If indentation differs, let's use regex
    match = re.search(r'<\s*TouchableOpacity[^>]*onPress=\{undoFastInput\}[^>]*>.*?<\s*/\s*TouchableOpacity\s*>', code, re.DOTALL)
    if match:
        code = code[:match.start()] + new_btn + code[match.end():]
    else:
        print("COULD NOT FIND UNDO BUTTON")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

