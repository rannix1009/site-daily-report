import re
path = 'c:/Users/USER/site-daily-report/lib/sitePresets.ts'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

code = code.replace("[...new Set(list[mjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean))]", "Array.from(new Set(list[mjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean)))")
code = code.replace("[...new Set(list[pmjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean))]", "Array.from(new Set(list[pmjIdx].items.map(normalizeEmbedTypeCode).filter(Boolean)))")

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
