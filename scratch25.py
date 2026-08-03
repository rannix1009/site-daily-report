import os
import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/fast_input.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

if 'ClearableTextInput' not in code:
    code = code.replace("import { FastInputPanel } from '@/components/FastInputPanel';", "import { FastInputPanel } from '@/components/FastInputPanel';\nimport { ClearableTextInput } from '@/components/ClearableTextInput';")

    # Replace self-closing TextInput
    code = re.sub(r'<\s*TextInput([^>]*)\s*/>', r'<ClearableTextInput\1 />', code)
    
    # Replace non-self-closing TextInput if any (rare)
    code = re.sub(r'<\s*TextInput([^>]*)>', r'<ClearableTextInput\1>', code)
    code = re.sub(r'</\s*TextInput\s*>', r'</ClearableTextInput>', code)

    with open(path, 'w', encoding='utf-8') as f:
        f.write(code)
    print("Updated fast_input.tsx")
