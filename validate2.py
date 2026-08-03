import re

path = 'c:/Users/USER/site-daily-report/lib/htmlAssets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

line = code.split('\n')[0]
prefix = 'export const inspectionFormPrintHtml = "'
val_escaped = line[len(prefix):-2]  # strip prefix and trailing ";

print(f"Line length: {len(line)}")
print(f"Val start: {repr(val_escaped[:100])}")

# Count literal \\n sequences (escaped newlines) vs actual newlines
import re

# In Python, the string was written with .replace('\n', '\\n')
# So the TS file should contain literal \n (two chars: backslash + n)
# When TypeScript sees "...\n..." in a double-quoted string, it interprets as actual newline

backslash_n_count = val_escaped.count('\\n')  # actual two chars \n
actual_newline_count = val_escaped.count('\n')  # actual newline character
print(f"Literal \\n sequences: {backslash_n_count}")
print(f"Actual newlines: {actual_newline_count}")

# Verify by trying to eval as a JSON string
import json
try:
    decoded = json.loads('"' + val_escaped[:200].replace("'", "\\'") + '"')
    print(f"First 100 of decoded HTML: {repr(decoded[:100])}")
except Exception as e:
    print(f"JSON parse error: {e}")
