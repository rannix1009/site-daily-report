import os
import re

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Remove undo stack logic and uiStateRef completely
code = re.sub(r"/\*\* 復原堆疊[\s\S]*?setTextContent\(prev\.textContent\);\n    setCurrentBuilding\(prev\.currentBuilding\);[\s\S]*?  \}, \[\]\);\n\n", "", code)

# We also need to strip out the <IosScreen> and <IosNavBar> and the top <View style={styles.content}> and bottom toolbar.
# Let's find the start of the return statement.
# We want to return ONLY the fragments that belong to the panel, wrapped in a <>
# Specifically:
# <ReportDateStrip ... />
# <View style={styles.content}>
#   <ScrollView ...>
#     ...
#   </ScrollView>
# </View>

# Since regex is tricky for nested tags, we can just find indices.
idx_return = code.find('  return (')
idx_end = code.rfind('  );\n}')

if idx_return != -1 and idx_end != -1:
    return_body = code[idx_return:idx_end+5]
    
    # Inside return_body, extract everything from <ReportDateStrip to </ScrollView>
    idx_report = return_body.find('<ReportDateStrip')
    idx_scroll_end = return_body.find('</ScrollView>')
    
    if idx_report != -1 and idx_scroll_end != -1:
        extracted = return_body[idx_report:idx_scroll_end + 13]
        # We need to wrap it in a <> and return it.
        new_return = "  return (\n    <>\n      " + extracted + "\n      </View>\n    </>\n  );\n}"
        
        code = code[:idx_return] + new_return + code[idx_end+5:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
