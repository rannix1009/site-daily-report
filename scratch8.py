import os
import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Add imports
if "import { FastInputPanel }" not in code:
    code = code.replace("import React, {", "import { FastInputPanel } from '@/components/FastInputPanel';\nimport { getLocalDateString } from '@/lib/dateUtils';\nimport React, {")

# Replace ScrollView inside fast input modal
target = r'<ScrollView style=\{\[styles\.modalBody, \{ paddingTop: 16 \}\]\}>[\s\S]*?</ScrollView>'
replacement = '''<View style={{ flex: 1 }}>
                <FastInputPanel
                  siteCategories={siteCategories}
                  onAppend={appendFastInputText}
                  reportDate={getLocalDateString(new Date())}
                  onSelectDate={() => {}}
                  projectName=""
                  onSelectProject={() => {}}
                  defaultFloor="12"
                  rememberLastFloor={true}
                />
              </View>'''

code = re.sub(target, replacement, code)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
