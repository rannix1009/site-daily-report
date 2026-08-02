import os
import re

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Let's find the start of FastInputPanel body
idx_start = code.find('  const [floorNumber, setFloorNumber] = useState(')
idx_end_hooks = code.find('  const projectPresets = useMemo')

if idx_start != -1 and idx_end_hooks != -1:
    # We want to keep state hooks (floorNumber, codeKind, etc), and remove the garbage useEffects in between.
    # What exactly is in between?
    hooks_part = code[idx_start:idx_end_hooks]
    
    # We only want to KEEP the useState and useRef lines in hooks_part.
    clean_hooks = []
    for line in hooks_part.split('\n'):
        if 'useState' in line or 'useRef' in line or '/**' in line or '*/' in line or 'const hydratedRef' in line or 'const lastPresetLoadRef' in line:
            clean_hooks.append(line)
    
    new_hooks = '\n'.join(clean_hooks) + '\n'
    code = code[:idx_start] + new_hooks + code[idx_end_hooks:]

# Now we need to find if there are any other garbage hooks AFTER projectPresets
idx_pp = code.find('  const projectPresets = useMemo')
idx_return = code.find('  return (\n    <View style={{ flex: 1')

if idx_pp != -1 and idx_return != -1:
    middle_part = code[idx_pp:idx_return]
    # We need to remove any useEffect, useFocusEffect, handleSaveSettings, etc.
    # Keep only useMemo, useState, toggleCategoryBody, selectProject, setFloorStartOnly, etc.
    # Just use regex to strip out the known bad blocks.
    
    middle_part = re.sub(r'  useEffect\(\(\) => \{[\s\S]*?\}, \[\]\);\n', '', middle_part)
    middle_part = re.sub(r'  useFocusEffect\([\s\S]*?\n  \);\n', '', middle_part)
    middle_part = re.sub(r'  // 偏好防抖寫入[\s\S]*?\}, \[projectName, currentBuilding, floorNumber, rememberLastFloor\]\);\n', '', middle_part)
    middle_part = re.sub(r'  const handleCopyToLine = async \(\) => \{[\s\S]*?  \};\n', '', middle_part)
    middle_part = re.sub(r'  const handleSaveSettings = async \([\s\S]*?  \};\n', '', middle_part)
    middle_part = re.sub(r'      if \(now - lastPresetLoadRef[\s\S]*?console\.log\([^)]*\)\);\n    \}, \[\]\)\n  \);\n', '', middle_part)
    # the leftover bits
    middle_part = re.sub(r'    \(\(async \(\) => \{[\s\S]*?    \};', '', middle_part)
    
    code = code[:idx_pp] + middle_part + code[idx_return:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
