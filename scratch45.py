import re
path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

state_old = "const [generating, setGenerating] = useState(false);"
state_new = "const [generating, setGenerating] = useState(false);\n  const [previewEntryExitVisible, setPreviewEntryExitVisible] = useState(false);"
code = code.replace(state_old, state_new)

date_logic_old = '''    if (activeView === 'inspection') {
      return <InspectionPhotoForm onBack={() => setActiveView('list')} />;
    }'''

date_logic_new = '''    if (activeView === 'inspection') {
      return <InspectionPhotoForm onBack={() => setActiveView('list')} />;
    }

    const [y, m, d] = useDate.split('-').map(Number);
    const [sh, sm] = startTime.split(':').map(Number);
    const [eh, em] = endTime.split(':').map(Number);
    const entryExitDateTimeRange =   月  日 時  分 至  月  日  時  分;'''
code = code.replace(date_logic_old, date_logic_new)

handle_old = '''    const handleGenerateEntryExitPdf = async () => {
      if (!entryVehicleNo.trim()) {
        Alert.alert('請填寫車號', '需要填寫車輛車號');
        return;
      }
      if (!entryItemName.trim()) {
        Alert.alert('請填寫名稱', '需要填寫材料或機具名稱');
        return;
      }
      if (!applicant.trim()) {
        Alert.alert('請填寫申請人簽名', '請填寫申請人姓名（簽名用）');
        return;
      }

      const [y, m, d] = useDate.split('-').map(Number);
      const [sh, sm] = startTime.split(':').map(Number);
      const [eh, em] = endTime.split(':').map(Number);
      const dateTimeRange =   月  日 時  分 至  月  日  時  分;

      const html = buildEntryExitFormHtml({
        unit: entryUnit,
        vehicleNo: entryVehicleNo,
        dateTimeRange,
        itemName: entryItemName,
        inGate: entryInGate,
        outGate: entryOutGate,
        quantity: entryQuantity,
        applicant,
        storageLocation: entryStorageLocation,
      });'''

handle_new = '''    const handleGenerateEntryExitPdf = async () => {
      if (!entryVehicleNo.trim()) {
        Alert.alert('請填寫車號', '需要填寫車輛車號');
        return;
      }
      if (!entryItemName.trim()) {
        Alert.alert('請填寫名稱', '需要填寫材料或機具名稱');
        return;
      }
      if (!applicant.trim()) {
        Alert.alert('請填寫申請人簽名', '請填寫申請人姓名（簽名用）');
        return;
      }

      const html = buildEntryExitFormHtml({
        unit: entryUnit,
        vehicleNo: entryVehicleNo,
        dateTimeRange: entryExitDateTimeRange,
        itemName: entryItemName,
        inGate: entryInGate,
        outGate: entryOutGate,
        quantity: entryQuantity,
        applicant,
        storageLocation: entryStorageLocation,
      });'''
code = code.replace(handle_old, handle_new)

button_old = '''            <TouchableOpacity
              style={[styles.generateButton, generating && { opacity: 0.6 }]}
              onPress={handleGenerateEntryExitPdf}
              disabled={generating}
            >
              <Ionicons name="document-text-outline" size={20} color="#fff" />
              <Text style={styles.generateButtonText}>{generating ? '產生中...' : '產生 PDF（四聯式）'}</Text>
            </TouchableOpacity>
            <Text style={styles.hintText}>
              將產生一頁 A4，內含四份相同表格（申請單 / 警衛室 / 監工 / 安衛部），列印後可沿虛線剪開使用。
            </Text>
          </ScrollView>
        </KeyboardAvoidingView>
        </IosScreen>
      );
    }'''

button_new = '''            <TouchableOpacity
              style={[styles.generateButton, { backgroundColor: '#4a6b5d', marginBottom: 12 }]}
              onPress={() => setPreviewEntryExitVisible(true)}
            >
              <Ionicons name="eye-outline" size={20} color="#fff" />
              <Text style={styles.generateButtonText}>預覽報表</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.generateButton, generating && { opacity: 0.6 }]}
              onPress={handleGenerateEntryExitPdf}
              disabled={generating}
            >
              <Ionicons name="document-text-outline" size={20} color="#fff" />
              <Text style={styles.generateButtonText}>{generating ? '產生中...' : '產生 PDF（四聯式）'}</Text>
            </TouchableOpacity>
            <Text style={styles.hintText}>
              將產生一頁 A4，內含四份相同表格（申請單 / 警衛室 / 監工 / 安衛部），列印後可沿虛線剪開使用。
            </Text>
          </ScrollView>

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
                    dateTimeRange: entryExitDateTimeRange,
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

        </KeyboardAvoidingView>
        </IosScreen>
      );
    }'''
code = code.replace(button_old, button_new)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
