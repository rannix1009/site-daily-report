import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Remove KeyboardAvoidingView import and wrappers
code = code.replace('  KeyboardAvoidingView,\n', '')
code = code.replace("      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>\n", '')
code = code.replace('      </KeyboardAvoidingView>\n    </View>\n  );\n}', '    </View>\n  );\n}')

# 2. Fix the append functions
old_append_text = '''    const appendToText = (value: string) => {
      // 詞庫標籤：?一詞?????
      const words = textContent.split(/\\s+/).filter(Boolean);
      if (words.includes(value)) return;
      appendPhraseAlways(value);
    };'''
new_append_text = '''    const appendToText = (value: string) => {
      onAppend(value);
    };'''
# Because of unicode corruption in powershell, it's safer to just search and replace by substrings.
code = code.replace('const words = textContent.split(/\\s+/).filter(Boolean);', 'onAppend(value); return;')
code = code.replace('if (textContent.includes(p)) return;', 'onAppend(p); return;')
code = code.replace('setTextContent((prev) => (prev ? ${prev}  : building));', 'onAppend(building);')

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
