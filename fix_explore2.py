import re

with open('app/(tabs)/explore.tsx', 'r', encoding='utf-8') as f:
    content = f.read()

items_code = """
                        {cat.items.length > 0 && (
                          <View style={[styles.chipRow, { marginTop: 12 }]}>
                            {cat.items.map((item: string) => (
                              <TouchableOpacity
                                key={`${cat.id}_${item}`}
                                style={[styles.presetButton, cat.color ? { borderColor: cat.color } : null]}
                                onPress={() => appendToFloorWorkItem(item)}
                              >
                                <Text style={styles.presetButtonText}>{item}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                      </>
"""
content = content.replace("                      </>\n                    )}", items_code + "                    )}")

import sys
input_start = content.find('<View style={styles.dockedInputWrapper}>')
input_end = content.find('</View>', content.find('<TouchableOpacity\n            style={[styles.undoDockBtn'))

old_wrapper = """          <View style={styles.dockedInputWrapper}>
            <TextInput
              style={styles.dockedInput}
              placeholder="輸入工項名稱..."
              placeholderTextColor="#9a8778"
              value={floorWorkItem}
              onChangeText={(t) => {
                if (!typingUndoArmedRef.current && t !== floorWorkItem) {
                  pushUndo();
                  typingUndoArmedRef.current = true;
                }
                setFloorWorkItem(t);
              }}
              onBlur={() => {
                typingUndoArmedRef.current = false;
              }}
              multiline={true}
              editable={!isSubmitting}
            />
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TouchableOpacity
                style={{ padding: 6 }}
                onPress={async () => {
                  const text = await Clipboard.getStringAsync();
                  if (text) {
                    pushUndo();
                    setFloorWorkItem((prev) => prev + text);
                  }
                }}
                accessibilityLabel="貼上"
              >
                <Ionicons name="clipboard-outline" size={22} color="#9a8778" />
              </TouchableOpacity>
              {floorWorkItem.length > 0 && (
                <>
                  <TouchableOpacity
                    style={{ padding: 6 }}
                    onPress={async () => {
                      await Clipboard.setStringAsync(floorWorkItem);
                      Alert.alert('已複製', '已複製工項內容至剪貼簿', [{ text: '確定' }]);
                    }}
                    accessibilityLabel="複製"
                  >
                    <Ionicons name="copy-outline" size={22} color="#e0b27a" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ padding: 6 }}
                    onPress={() => {
                      pushUndo();
                      setFloorWorkItem((prev) => prev.slice(0, -1));
                      typingUndoArmedRef.current = false;
                    }}
                  >
                    <Ionicons name="backspace" size={22} color="#e0b27a" />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={{ padding: 6 }}
                    onPress={() => {
                      pushUndo();
                      setFloorWorkItem('');
                      typingUndoArmedRef.current = false;
                    }}
                  >
                    <Ionicons name="close-circle" size={22} color="#9a8778" />
                  </TouchableOpacity>
                </>
              )}
            </View>
          </View>"""

new_wrapper = """          <View style={styles.dockedInputWrapper}>
            <View style={{ flexDirection: 'row', alignItems: 'center', marginRight: 2, opacity: 0.85 }}>
              <TouchableOpacity
                style={{ padding: 5 }}
                onPress={async () => {
                  const text = await Clipboard.getStringAsync();
                  if (text) {
                    pushUndo();
                    setFloorWorkItem((prev) => prev + text);
                  }
                }}
                accessibilityLabel="貼上"
              >
                <Ionicons name="clipboard-outline" size={20} color="#9a8778" />
              </TouchableOpacity>
              {floorWorkItem.length > 0 && (
                <TouchableOpacity
                  style={{ padding: 5 }}
                  onPress={async () => {
                    await Clipboard.setStringAsync(floorWorkItem);
                    Alert.alert('已複製', '已複製工項內容至剪貼簿', [{ text: '確定' }]);
                  }}
                  accessibilityLabel="複製"
                >
                  <Ionicons name="copy-outline" size={20} color="#e0b27a" />
                </TouchableOpacity>
              )}
            </View>

            <TextInput
              style={styles.dockedInput}
              placeholder="輸入工項名稱..."
              placeholderTextColor="#9a8778"
              value={floorWorkItem}
              onChangeText={(t) => {
                if (!typingUndoArmedRef.current && t !== floorWorkItem) {
                  pushUndo();
                  typingUndoArmedRef.current = true;
                }
                setFloorWorkItem(t);
              }}
              onBlur={() => {
                typingUndoArmedRef.current = false;
              }}
              multiline={true}
              editable={!isSubmitting}
            />

            {floorWorkItem.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'center', marginLeft: 2 }}>
                <TouchableOpacity
                  style={{ padding: 5 }}
                  onPress={() => {
                    pushUndo();
                    setFloorWorkItem((prev) => prev.slice(0, -1));
                    typingUndoArmedRef.current = false;
                  }}
                >
                  <Ionicons name="backspace" size={20} color="#e0b27a" />
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ padding: 5 }}
                  onPress={() => {
                    pushUndo();
                    setFloorWorkItem('');
                    typingUndoArmedRef.current = false;
                  }}
                >
                  <Ionicons name="close-circle" size={20} color="#9a8778" />
                </TouchableOpacity>
              </View>
            )}
          </View>"""

content = content.replace(old_wrapper, new_wrapper)

with open('app/(tabs)/explore.tsx', 'w', encoding='utf-8') as f:
    f.write(content)

print('Success')
