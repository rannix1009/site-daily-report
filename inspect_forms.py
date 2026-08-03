import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Find the list view rendering
start = code.find("mode=\"large\"")
end = code.find("</IosScreen>", start) + len("</IosScreen>")
print("=== LIST VIEW RENDER BLOCK ===")
print(code[start:end])
print("=== END ===")
