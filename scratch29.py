import os

path = 'c:/Users/USER/site-daily-report/app/(tabs)/fast_input.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace <FastInputPanel ... /> to include currentText
code = code.replace(
    'onToggleCategory={handleToggleCategory}',
    'onToggleCategory={handleToggleCategory}\n              currentText={textContent}'
)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

path2 = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path2, 'r', encoding='utf-8') as f2:
    code2 = f2.read()

code2 = code2.replace(
    'onToggleCategory={handleToggleCategory}',
    'onToggleCategory={handleToggleCategory}\n                    currentText={getFocusedInputValue()}'
)

with open(path2, 'w', encoding='utf-8') as f2:
    f2.write(code2)

