import os

path = 'c:/Users/USER/site-daily-report/components/FastInputPanel.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# Replace state
old_state = "  const [progressNum, setProgressNum] = useState('');\n  const [progressTotal, setProgressTotal] = useState('');"
new_state = "  const [progressNum, setProgressNum] = useState(1);\n  const [progressTotal, setProgressTotal] = useState(152);"
code = code.replace(old_state, new_state)

# Replace the progress UI block
start_idx = code.find('{/* 完成進度 */}')
end_idx = code.find('{quickTagCategories.length === 0 ? (')

if start_idx != -1 and end_idx != -1:
    old_ui = code[start_idx:end_idx]
    
    new_ui = '''{/* 完成進度 */}
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>完成進度</Text>
                <View style={styles.titleRightActions}>
                  {progressBodyShown && (
                    <TouchableOpacity
                      style={styles.titleWriteBtn}
                      onPress={() => {
                        const n = progressNum;
                        const t = progressTotal;
                        if (t === 0) {
                          Alert.alert('進度無效', '總數不可為0');
                          return;
                        }
                        const pct = Math.round((n / t) * 100);
                        appendPhrase(${n}/完成%);
                      }}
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
                <View style={{ marginBottom: 12, paddingHorizontal: 12 }}>
                  <CodeStepper
                    label="數量"
                    value={progressNum}
                    min={1}
                    max={152}
                    formatDisplay={(n) => n.toString()}
                    onDelta={(d) => setProgressNum((v) => Math.min(Math.max(v + d, 1), 152))}
                    onCommit={(v) => setProgressNum(v)}
                  />
                  <View style={{ height: 12 }} />
                  <CodeStepper
                    label="總數"
                    value={progressTotal}
                    min={1}
                    max={152}
                    formatDisplay={(n) => n.toString()}
                    onDelta={(d) => setProgressTotal((v) => Math.min(Math.max(v + d, 1), 152))}
                    onCommit={(v) => setProgressTotal(v)}
                  />
                </View>
              )}
            </View>

            '''
    code = code[:start_idx] + new_ui + code[end_idx:]

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)
