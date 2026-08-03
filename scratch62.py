import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Let's find the start of the first buildEntryExitFormHtml definition
# and the start of ENTRY_EXIT_GATE_PRESETS, and completely cut everything out.
# Wait, let's use regex to find ALL buildEntryExitFormHtml definitions and replace them all with nothing.
# Then insert ONE definition before ENTRY_EXIT_GATE_PRESETS.

# First, find the end marker
end_marker = 'const ENTRY_EXIT_GATE_PRESETS ='
end_idx = code.rfind(end_marker)

# Let's just find the first occurrence of buildEntryExitFormHtml definition
start_marker = 'const buildEntryExitFormHtml = (data: EntryExitFormData) => {'
start_idx = code.find(start_marker)

# Since we might have multiple, let's find the FIRST start_idx and the LAST end_idx?
# No, ENTRY_EXIT_GATE_PRESETS is only defined once.
# But there might be other things between the first start_idx and the end_idx.
# Like what? 
# Wait, let's just do a regex replace to wipe all of them.
# The safest way is to read the file, locate the correct block, and manually fix it.
