import re

path = 'c:/Users/USER/site-daily-report/app/(tabs)/forms.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Update PresetInput and GateSelector to use Icon for preset button
preset_input_start = code.find('const PresetInput = ({')
if preset_input_start != -1:
    old_button = """<TouchableOpacity onPress={addPreset} style={{ backgroundColor: '#4a6b5d', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6 }}>
          <Text style={{ color: '#fff', fontSize: 12 }}>加入預設</Text>
        </TouchableOpacity>"""
    new_button = """<TouchableOpacity onPress={addPreset}>
          <Ionicons name="add-circle" size={24} color="#c9955a" />
        </TouchableOpacity>"""
    code = code.replace(old_button, new_button)

# 2. Add TimePickerModal and WheelPicker before DateTimePickerBlock
datetime_picker_idx = code.find('const DateTimePickerBlock =')

time_picker_code = """
const WheelPicker = ({ data, value, onChange }: { data: string[], value: string, onChange: (v: string) => void }) => {
  const itemHeight = 44;
  const listRef = React.useRef<FlatList<string>>(null);
  const paddedData = ['', '', ...data, '', ''];
  
  React.useEffect(() => {
    const idx = data.indexOf(value);
    if (idx !== -1 && listRef.current) {
      setTimeout(() => {
        listRef.current?.scrollToOffset({ offset: idx * itemHeight, animated: false });
      }, 100);
    }
  }, [value, data]);

  const handleScroll = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    const index = Math.round(y / itemHeight);
    if (data[index] && data[index] !== value) {
      onChange(data[index]);
    }
  };
  
  return (
    <View style={{ height: itemHeight * 5, width: 80, overflow: 'hidden', position: 'relative' }}>
      <FlatList
        ref={listRef}
        data={paddedData}
        keyExtractor={(item, index) => String(index)}
        showsVerticalScrollIndicator={false}
        snapToInterval={itemHeight}
        decelerationRate="fast"
        onMomentumScrollEnd={handleScroll}
        getItemLayout={(_, index) => ({ length: itemHeight, offset: itemHeight * index, index })}
        renderItem={({ item }) => (
          <View style={{ height: itemHeight, justifyContent: 'center', alignItems: 'center' }}>
            <Text style={{ fontSize: 22, color: item === value ? '#fff' : '#888', fontWeight: item === value ? 'bold' : 'normal' }}>{item}</Text>
          </View>
        )}
      />
      <View style={{ position: 'absolute', top: itemHeight * 2, width: '100%', height: itemHeight, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#c9955a', zIndex: -1 }} />
    </View>
  );
};

const TimePickerModal = ({
  visible,
  onClose,
  onSelect,
  initialTime = '09:00',
  title = '選擇時間'
}: {
  visible: boolean;
  onClose: () => void;
  onSelect: (time: string) => void;
  initialTime?: string;
  title?: string;
}) => {
  const [tempHour, setTempHour] = React.useState(initialTime.split(':')[0]);
  const [tempMinute, setTempMinute] = React.useState(initialTime.split(':')[1]);
  
  React.useEffect(() => {
    if (visible) {
      setTempHour(initialTime.split(':')[0]);
      setTempMinute(initialTime.split(':')[1]);
    }
  }, [visible, initialTime]);

  const hours = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
  const minutes = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

  return (
    <Modal visible={visible} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>{title}</Text>
          <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 20 }}>
            <WheelPicker data={hours} value={tempHour} onChange={setTempHour} />
            <Text style={{ fontSize: 24, color: '#fff', marginHorizontal: 10, fontWeight: 'bold' }}>:</Text>
            <WheelPicker data={minutes} value={tempMinute} onChange={setTempMinute} />
          </View>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 10 }}>
            <TouchableOpacity onPress={onClose} style={{ flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: '#3d2618', marginRight: 8 }}>
              <Text style={{ color: '#fff', fontSize: 16 }}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { onSelect(`${tempHour}:${tempMinute}`); onClose(); }} style={{ flex: 1, padding: 12, alignItems: 'center', borderRadius: 8, backgroundColor: '#c9955a', marginLeft: 8 }}>
              <Text style={{ color: '#fff', fontSize: 16, fontWeight: 'bold' }}>確定</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};
"""

code = code[:datetime_picker_idx] + time_picker_code + code[datetime_picker_idx:]

# 3. Modify DateTimePickerBlock to use TimePickerModal instead of TextInputs
# Find the rendering block for startTime and endTime
time_inputs_block = """      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>開始時間</Text>
          <TextInput
            style={styles.input}
            placeholder="09:00"
            placeholderTextColor="#9a8778"
            value={startTime}
            onChangeText={setStartTime}
          />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>結束時間</Text>
          <TextInput
            style={styles.input}
            placeholder="11:00"
            placeholderTextColor="#9a8778"
            value={endTime}
            onChangeText={setEndTime}
          />
        </View>
      </View>"""

new_time_inputs = """      <View style={{ flexDirection: 'row', gap: 12, marginTop: 8 }}>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>開始時間</Text>
          <TouchableOpacity style={[styles.input, { justifyContent: 'center' }]} onPress={() => setPickerTarget('start')}>
            <Text style={{ color: '#fff', fontSize: 16 }}>{startTime}</Text>
          </TouchableOpacity>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.label}>結束時間</Text>
          <TouchableOpacity style={[styles.input, { justifyContent: 'center' }]} onPress={() => setPickerTarget('end')}>
            <Text style={{ color: '#fff', fontSize: 16 }}>{endTime}</Text>
          </TouchableOpacity>
        </View>
      </View>"""

code = code.replace(time_inputs_block, new_time_inputs)

# We need to add state for pickerTarget inside DateTimePickerBlock
state_injection = """  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [datePickerWidth, setDatePickerWidth] = useState(SCREEN_W - 40);"""
new_state_injection = """  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());
  const [datePickerWidth, setDatePickerWidth] = useState(SCREEN_W - 40);
  const [pickerTarget, setPickerTarget] = useState<'start' | 'end' | null>(null);"""
code = code.replace(state_injection, new_state_injection)

# And add the TimePickerModal next to CalendarModal
calendar_modal = """      <CalendarModal
        visible={showCalendarModal}"""
time_modal = """      <TimePickerModal
        visible={pickerTarget !== null}
        title={pickerTarget === 'start' ? '選擇開始時間' : '選擇結束時間'}
        initialTime={pickerTarget === 'start' ? startTime : endTime}
        onClose={() => setPickerTarget(null)}
        onSelect={(t) => {
          if (pickerTarget === 'start') setStartTime(t);
          else setEndTime(t);
        }}
      />
      <CalendarModal
        visible={showCalendarModal}"""
code = code.replace(calendar_modal, time_modal)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

print("Modifications done.")
