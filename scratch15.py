import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Remove KeyboardAvoidingView import and wrappers
code = code.replace('  KeyboardAvoidingView,\n', '')
code = code.replace('      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === \\'ios\\' ? \\'padding\\' : undefined}>\n', '')
code = code.replace('      </KeyboardAvoidingView>\n    </View>\n  );\n}', '    </View>\n  );\n}')

# 2. Fix the append functions
old_append_text = '''    const appendToText = (value: string) => {
      // 詞庫標籤：?一詞?????
      const words = textContent.split(/\s+/).filter(Boolean);
      if (words.includes(value)) return;
      appendPhraseAlways(value);
    };'''
new_append_text = '''    const appendToText = (value: string) => {
      onAppend(value);
    };'''
code = code.replace(old_append_text, new_append_text)

old_append_phrase = '''    const appendPhrase = (phrase: string) => {
      const p = phrase.trim();
      if (!p) return;
      if (textContent.includes(p)) return;
      appendPhraseAlways(p);
    };'''
new_append_phrase = '''    const appendPhrase = (phrase: string) => {
      const p = phrase.trim();
      if (!p) return;
      onAppend(p);
    };'''
code = code.replace(old_append_phrase, new_append_phrase)

old_select_building = '''    const selectBuilding = (building: string) => {
      setCurrentBuilding(building);
      pushUndo();
      setTextContent((prev) => (prev ? ${prev}  : building));
      typingUndoArmedRef.current = false;
    };'''
new_select_building = '''    const selectBuilding = (building: string) => {
      setCurrentBuilding(building);
      onAppend(building);
    };'''
code = code.replace(old_select_building, new_select_building)

# Also fix appendPhraseAlways uses
code = code.replace('appendPhraseAlways(projectPreview)', 'onAppend(projectPreview)')
code = code.replace('appendPhraseAlways(materialCodePreview)', 'onAppend(materialCodePreview)')
code = code.replace('appendPhraseAlways(full)', 'onAppend(full)')
code = code.replace('appendPhraseAlways(item)', 'onAppend(item)')

# We can completely remove appendPhraseAlways definition
idx1 = code.find('  const appendPhraseAlways = useCallback(')
idx2 = code.find('    []\n  );', idx1)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + code[idx2+11:]

# 3. Remove bottomDockedContainer JSX
idx_dock1 = code.find('        <View style={[styles.bottomDockedContainer')
idx_dock2 = code.find('        </View>\n      </KeyboardAvoidingView>', idx_dock1)
if idx_dock1 != -1 and idx_dock2 != -1:
    code = code[:idx_dock1] + code[idx_dock2:]

# Now replace the remaining KeyboardAvoidingView close tag that we missed in step 1 if any
code = code.replace('      </KeyboardAvoidingView>\n', '')

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
