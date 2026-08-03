import sys
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    lines = f.readlines()

# 1. We need to add the Modal after </ScrollView> around line 1396.
# Let's find </ScrollView> in the bottom area.
scroll_view_idx = -1
for i in range(1370, 1400):
    if '</ScrollView>' in lines[i]:
        scroll_view_idx = i
        break

if scroll_view_idx != -1:
    modal_code = '''
        <Modal visible={previewEntryExitVisible} animationType="slide" onRequestClose={() => setPreviewEntryExitVisible(false)}>
          <IosScreen>
            <IosNavBar
              title="預覽報表"
              leftExtra={
                <IosNavIconButton accessibilityLabel="關閉預覽" onPress={() => setPreviewEntryExitVisible(false)}>
                  <Ionicons name="close" size={28} color="#f7f0e8" />
                </IosNavIconButton>
              }
            />
            <View style={{ flex: 1 }}>
              <WebView
                originWhitelist={['*']}
                source={{ html: buildEntryExitFormHtml({
                  unit: entryUnit,
                  vehicleNo: entryVehicleNo,
                  dateTimeRange:   月  日 時  分 至  月  日  時  分,
                  itemName: entryItemName,
                  inGate: entryInGate,
                  outGate: entryOutGate,
                  quantity: entryQuantity,
                  applicant,
                  storageLocation: entryStorageLocation,
                }) }}
                scalesPageToFit={true}
                style={{ flex: 1, backgroundColor: '#1e130c' }}
              />
            </View>
          </IosScreen>
        </Modal>
'''
    lines.insert(scroll_view_idx + 1, modal_code)

# 2. Add the Preview button right before the Generate button
gen_btn_idx = -1
for i in range(1370, 1400):
    if 'handleGenerateEntryExitPdf' in lines[i]:
        # We know the button starts a couple of lines above
        gen_btn_idx = i - 2
        break

if gen_btn_idx != -1:
    btn_code = '''          <TouchableOpacity
            style={[styles.generateButton, { backgroundColor: '#4a6b5d', marginBottom: 12 }]}
            onPress={() => setPreviewEntryExitVisible(true)}
          >
            <Ionicons name="eye-outline" size={20} color="#fff" />
            <Text style={styles.generateButtonText}>預覽報表</Text>
          </TouchableOpacity>\n'''
    lines.insert(gen_btn_idx, btn_code)

with open(path, 'w', encoding='utf-8') as f:
    f.writelines(lines)
