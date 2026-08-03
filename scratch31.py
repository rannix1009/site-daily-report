import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

old_state = "  const [materialBodyShown, setMaterialBodyShown] = useState(true);"
new_state = "  const [materialBodyShown, setMaterialBodyShown] = useState(true);\n  const [progressNum, setProgressNum] = useState('');\n  const [progressTotal, setProgressTotal] = useState('');\n  const [progressBodyShown, setProgressBodyShown] = useState(true);"
code = code.replace(old_state, new_state)


old_jsx = '''          <View style={styles.flowDivider} />

          <View style={styles.flowBlock}>
            {quickTagCategories.length === 0 ? ('''

new_jsx = '''          <View style={styles.flowDivider} />

          <View style={styles.flowBlock}>
            {/* 完成進度 */}
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>完成進度</Text>
                <View style={styles.titleRightActions}>
                  {progressBodyShown && (
                    <TouchableOpacity
                      style={[
                        styles.titleWriteBtn,
                        (!progressNum || !progressTotal || isNaN(parseFloat(progressNum)) || isNaN(parseFloat(progressTotal))) && styles.titleWriteBtnDisabled,
                      ]}
                      onPress={() => {
                        const n = parseFloat(progressNum);
                        const t = parseFloat(progressTotal);
                        if (isNaN(n) || isNaN(t) || t === 0) {
                          Alert.alert('進度無效', '請輸入正確的數量與總數');
                          return;
                        }
                        const pct = Math.round((n / t) * 100);
                        appendPhrase(${n}/完成%);
                      }}
                      disabled={!progressNum || !progressTotal || isNaN(parseFloat(progressNum)) || isNaN(parseFloat(progressTotal))}
                    >
                      <Text style={styles.titleWriteBtnText}>寫入</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => setProgressBodyShown((v) => !v)}
                  >
                    <Ionicons
                      name={progressBodyShown ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={progressBodyShown ? '#e0b27a' : '#6b5744'}
                    />
                  </TouchableOpacity>
                </View>
              </View>
              {progressBodyShown && (
                <View style={[styles.codeModeRow, { marginBottom: 12, paddingHorizontal: 12 }]}>
                  <View style={{ flex: 1, marginRight: 8 }}>
                    <Text style={[styles.codeMiniLabel, { marginBottom: 4, width: 'auto' }]}>數量</Text>
                    <TextInput
                      style={{
                        backgroundColor: '#2a1f18',
                        color: '#f7f0e8',
                        borderColor: '#4a382c',
                        borderWidth: 1,
                        borderRadius: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        fontSize: 14,
                      }}
                      keyboardType="numeric"
                      value={progressNum}
                      onChangeText={(val) => setProgressNum(val.replace(/[^0-9.]/g, ''))}
                      placeholder="已完成..."
                      placeholderTextColor="#6b5744"
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={[styles.codeMiniLabel, { marginBottom: 4, width: 'auto' }]}>總數</Text>
                    <TextInput
                      style={{
                        backgroundColor: '#2a1f18',
                        color: '#f7f0e8',
                        borderColor: '#4a382c',
                        borderWidth: 1,
                        borderRadius: 8,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        fontSize: 14,
                      }}
                      keyboardType="numeric"
                      value={progressTotal}
                      onChangeText={(val) => setProgressTotal(val.replace(/[^0-9.]/g, ''))}
                      placeholder="總數量..."
                      placeholderTextColor="#6b5744"
                    />
                  </View>
                </View>
              )}
            </View>

            {quickTagCategories.length === 0 ? ('''
code = code.replace(old_jsx, new_jsx)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
