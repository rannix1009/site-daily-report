import os
import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/fast_input.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

if 'ClearableTextInput' not in code:
    code = code.replace("import {\n  FastInputPanel\n} from '@/components/FastInputPanel';", "import {\n  FastInputPanel\n} from '@/components/FastInputPanel';\nimport { ClearableTextInput } from '@/components/ClearableTextInput';")

    code = re.sub(r'<\s*TextInput([^>]*)\s*/>', r'<ClearableTextInput\1 />', code)

    with open(path, 'w', encoding='utf-8') as f:
        f.write(code)
    print("Updated fast_input.tsx")
