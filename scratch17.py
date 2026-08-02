import os

path = 'c:/Users/USER/site-daily-report/app/(tabs)/progress.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Fix the modal container styling so flex children don't collapse
old_modal_overlay = "modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center' }"
new_modal_overlay = "modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' }"
code = code.replace(old_modal_overlay, new_modal_overlay)

old_modal_content = "modalContent: { backgroundColor: '#17110d', margin: 20, borderRadius: 16, maxHeight: '85%' }"
new_modal_content = "modalContent: { backgroundColor: '#17110d', borderTopLeftRadius: 16, borderTopRightRadius: 16, height: '75%' }"
code = code.replace(old_modal_content, new_modal_content)

# We also had an inline override on modalContent:
# <View style={[styles.modalContent, { maxHeight: '65%', marginTop: 'auto', marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }]}>
old_inline = "style={[styles.modalContent, { maxHeight: '65%', marginTop: 'auto', marginBottom: 0, borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }]}"
new_inline = "style={styles.modalContent}"
code = code.replace(old_inline, new_inline)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

