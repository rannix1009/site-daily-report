import re

path = 'c:/Users/USER/site-daily-report/lib/htmlAssets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Get first export line
first_line = code.split('\n')[0]
print(f"First line length: {len(first_line)}")
print(f"First 100 chars: {repr(first_line[:100])}")
print(f"Last 50 chars: {repr(first_line[-50:])}")

# Check for unescaped newlines inside string
raw_newlines = first_line.count('\n')
print(f"Raw newlines in first line: {raw_newlines}")

# Check if it's a valid Python string parse
import json
try:
    val = json.loads('"' + first_line[len('export const inspectionFormPrintHtml = "'):-2] + '"')
    print(f"JSON parse: VALID, length = {len(val)}")
except Exception as e:
    print(f"JSON parse ERROR: {e}")
