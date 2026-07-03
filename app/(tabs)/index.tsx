import React, { useState, useEffect } from 'react';
import { 
  View, Text, TouchableOpacity, StyleSheet, 
  ScrollView, TextInput, Alert 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import Slider from '@react-native-community/slider';
import * as Clipboard from 'expo-clipboard';

type QuantityProgress = {
  completed: string;
  total: string;
  unit: string;
};

type CustomField = {
  key: string;
  value: string;
};

type WorkItem = {
  id: string;
  name: string;
  progress: number;
  expectedDate: string;
  completedDate: string;
  todayWorkers: number;
  quantityProgress: QuantityProgress[];
  customFields: CustomField[];
  labelTodayWorkers: string;
  labelExpectedDate: string;
  labelCompletedDate: string;
  labelProgress: string;
  labelQuantityProgress: string;
  delayDays: string;
  countermeasure: string;
  actualProgressDesc: string;
};

const STORAGE_KEY = 'workItemsProgress';

const DEFAULT_LABELS = {
  todayWorkers: '1.出工人數',
  expectedDate: '2.預定進度',
  completedDate: '3.實際進度日期',
  progress: '進度',
  quantityProgress: '4.數量進度',
};

export default function ProgressScreen() {
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [newWorkItemName, setNewWorkItemName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [editingLabelField, setEditingLabelField] = useState<string>('');
  const [editingLabelValue, setEditingLabelValue] = useState('');

  const [reportTitle, setReportTitle] = useState('【C1棟帷幕工程】');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState('');

  const [notes, setNotes] = useState('');
  const [todoItems, setTodoItems] = useState('');

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    try {
      const saved = await AsyncStorage.getItem(STORAGE_KEY);
      if (saved) {
        setWorkItems(JSON.parse(saved));
      } else {
        const today = new Date().toISOString().split('T')[0];
        const defaultItem: WorkItem = {
          id: Date.now().toString(),
          name: '基礎開挖',
          progress: 0,
          expectedDate: today,
          completedDate: today,
          todayWorkers: 0,
          quantityProgress: [{ completed: '', total: '', unit: '' }],
          customFields: [],
          labelTodayWorkers: DEFAULT_LABELS.todayWorkers,
          labelExpectedDate: DEFAULT_LABELS.expectedDate,
          labelCompletedDate: DEFAULT_LABELS.completedDate,
          labelProgress: DEFAULT_LABELS.progress,
          labelQuantityProgress: DEFAULT_LABELS.quantityProgress,
          delayDays: '',
          countermeasure: '',
          actualProgressDesc: '',
        };
        setWorkItems([defaultItem]);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([defaultItem]));
      }
    } catch (e) {}
  };

  const saveWorkItems = async (items: WorkItem[]) => {
    setWorkItems(items);
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
  };

  // 工項名稱編輯
  const startEditing = (item: WorkItem) => {
    setEditingId(item.id);
    setEditingName(item.name);
  };

  const saveEditing = async (id: string) => {
    if (!editingName.trim()) return Alert.alert('名稱不能為空');
    const updated = workItems.map(item =>
      item.id === id ? { ...item, name: editingName.trim() } : item
    );
    await saveWorkItems(updated);
    setEditingId(null);
    setEditingName('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingName('');
  };

  // 區塊標題編輯
  const startEditingLabel = (id: string, field: string, currentValue: string) => {
    setEditingLabelId(id);
    setEditingLabelField(field);
    setEditingLabelValue(currentValue);
  };

  const saveLabelEditing = async () => {
    if (!editingLabelId || !editingLabelField) return;

    const updated = workItems.map(item => {
      if (item.id === editingLabelId) {
        return { 
          ...item, 
          [editingLabelField]: editingLabelValue.trim() || DEFAULT_LABELS[editingLabelField.replace('label', '').toLowerCase()] 
        };
      }
      return item;
    });
    await saveWorkItems(updated);
    setEditingLabelId(null);
    setEditingLabelField('');
    setEditingLabelValue('');
  };

  const cancelLabelEditing = () => {
    setEditingLabelId(null);
    setEditingLabelField('');
    setEditingLabelValue('');
  };

  // 今日出工數
  const updateTodayWorkers = async (id: string, newValue: number) => {
    const clamped = Math.max(0, newValue);
    const updated = workItems.map(item =>
      item.id === id ? { ...item, todayWorkers: clamped } : item
    );
    await saveWorkItems(updated);
  };

  const adjustTodayWorkers = (id: string, amount: number) => {
    const item = workItems.find(i => i.id === id);
    if (!item) return;
    updateTodayWorkers(id, item.todayWorkers + amount);
  };

  // 進度
  const updateProgress = async (id: string, newProgress: number) => {
    const clamped = Math.max(0, Math.min(100, Math.round(newProgress)));
    const updated = workItems.map(item =>
      item.id === id ? { ...item, progress: clamped } : item
    );
    await saveWorkItems(updated);
  };

  const updateProgressByInput = (id: string, text: string) => {
    const num = parseInt(text);
    if (!isNaN(num)) updateProgress(id, num);
  };

  const adjustProgress = (id: string, amount: number) => {
    const item = workItems.find(i => i.id === id);
    if (!item) return;
    updateProgress(id, item.progress + amount);
  };

  // 日期更新
  const updateDate = async (id: string, field: 'expectedDate' | 'completedDate', value: string) => {
    const updated = workItems.map(item =>
      item.id === id ? { ...item, [field]: value } : item
    );
    await saveWorkItems(updated);
  };

  // 數量進度
  const updateQuantityProgress = async (id: string, index: number, field: 'completed' | 'total' | 'unit', value: string) => {
    const updated = workItems.map(item => {
      if (item.id === id) {
        const newList = [...item.quantityProgress];
        newList[index] = { ...newList[index], [field]: value };
        return { ...item, quantityProgress: newList };
      }
      return item;
    });
    await saveWorkItems(updated);
  };

  const addQuantityProgress = async (id: string) => {
    const updated = workItems.map(item =>
      item.id === id 
        ? { ...item, quantityProgress: [...item.quantityProgress, { completed: '', total: '', unit: '' }] }
        : item
    );
    await saveWorkItems(updated);
  };

  const deleteQuantityProgress = async (id: string, index: number) => {
    const updated = workItems.map(item => {
      if (item.id === id && item.quantityProgress.length > 1) {
        return { ...item, quantityProgress: item.quantityProgress.filter((_, i) => i !== index) };
      }
      return item;
    });
    await saveWorkItems(updated);
  };

  // 自訂項目
  const addCustomField = async (id: string) => {
    const updated = workItems.map(item =>
      item.id === id 
        ? { ...item, customFields: [...item.customFields, { key: '', value: '' }] }
        : item
    );
    await saveWorkItems(updated);
  };

  const updateCustomField = async (id: string, index: number, field: 'key' | 'value', text: string) => {
    const updated = workItems.map(item => {
      if (item.id === id) {
        const newFields = [...item.customFields];
        newFields[index] = { ...newFields[index], [field]: text };
        return { ...item, customFields: newFields };
      }
      return item;
    });
    await saveWorkItems(updated);
  };

  const deleteCustomField = async (id: string, index: number) => {
    const updated = workItems.map(item => {
      if (item.id === id) {
        return { ...item, customFields: item.customFields.filter((_, i) => i !== index) };
      }
      return item;
    });
    await saveWorkItems(updated);
  };

  // 落後天數
  const updateDelayDays = async (id: string, value: string) => {
    const updated = workItems.map(item =>
      item.id === id ? { ...item, delayDays: value } : item
    );
    await saveWorkItems(updated);
  };

  // 落後因應對策
  const updateCountermeasure = async (id: string, value: string) => {
    const updated = workItems.map(item =>
      item.id === id ? { ...item, countermeasure: value } : item
    );
    await saveWorkItems(updated);
  };

  // 實際進度描述
  const updateActualProgressDesc = async (id: string, value: string) => {
    const updated = workItems.map(item =>
      item.id === id ? { ...item, actualProgressDesc: value } : item
    );
    await saveWorkItems(updated);
  };

  // 新增工項
  const addNewWorkItem = async () => {
    if (!newWorkItemName.trim()) return Alert.alert('請輸入工項名稱');
    const today = new Date().toISOString().split('T')[0];

    const newItem: WorkItem = {
      id: Date.now().toString(),
      name: newWorkItemName.trim(),
      progress: 0,
      expectedDate: today,
      completedDate: today,
      todayWorkers: 0,
      quantityProgress: [{ completed: '', total: '', unit: '' }],
      customFields: [],
      labelTodayWorkers: DEFAULT_LABELS.todayWorkers,
      labelExpectedDate: DEFAULT_LABELS.expectedDate,
      labelCompletedDate: DEFAULT_LABELS.completedDate,
      labelProgress: DEFAULT_LABELS.progress,
      labelQuantityProgress: DEFAULT_LABELS.quantityProgress,
      delayDays: '',
      countermeasure: '',
      actualProgressDesc: '',
    };
    const updated = [...workItems, newItem];
    await saveWorkItems(updated);
    setNewWorkItemName('');
  };

  const deleteWorkItem = async (id: string) => {
    const updated = workItems.filter(item => item.id !== id);
    await saveWorkItems(updated);
  };

  // 複製到 LINE
  const copyToLINE = async () => {
    let text = `${reportTitle}（實際現場出工）\n`;
    text += `日期: ${new Date().toLocaleDateString('zh-TW')}\n\n`;

    text += `(一)出工人數:\n`;
    text += `實際總出工: ${workItems.reduce((sum, item) => sum + item.todayWorkers, 0)}人\n\n`;

    text += `(二)\n`;

    workItems.forEach((item) => {
      text += `工項: ${item.name}\n`;
      text += `1.出工人數: ${item.todayWorkers}人\n`;
      text += `2.預定進度: ${item.expectedDate}\n`;
      text += `3.實際進度: ${item.completedDate}（${item.actualProgressDesc}）\n`;
      text += `4.落後天數: ${item.delayDays || ''}\n`;
      text += `5.落後因應對策: ${item.countermeasure || ''}\n\n`;
    });

    if (notes.trim()) text += `備註:\n${notes}\n\n`;
    if (todoItems.trim()) text += `待辦事項:\n${todoItems}\n`;

    try {
      await Clipboard.setStringAsync(text);
      Alert.alert('已複製到剪貼簿', '請直接貼上到 LINE');
    } catch (error) {
      Alert.alert('複製失敗', '請稍後再試');
    }
  };

  const years = Array.from({ length: 12 }, (_, i) => (2024 + i).toString());
  const months = Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0'));

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          {isEditingTitle ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <TextInput
                style={[styles.title, { flex: 1, backgroundColor: '#334155', paddingHorizontal: 8, borderRadius: 6 }]}
                value={tempTitle}
                onChangeText={setTempTitle}
                autoFocus
              />
              <TouchableOpacity onPress={() => {
                if (tempTitle.trim()) setReportTitle(tempTitle.trim());
                setIsEditingTitle(false);
              }} style={{ marginLeft: 8 }}>
                <Text style={{ color: '#22c55e', fontWeight: 'bold' }}>儲存</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={styles.title}>{reportTitle}</Text>
              <TouchableOpacity onPress={() => {
                setTempTitle(reportTitle);
                setIsEditingTitle(true);
              }} style={{ marginLeft: 8 }}>
                <Text style={{ fontSize: 18 }}>✏️</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <TouchableOpacity style={styles.copyButton} onPress={copyToLINE}>
          <Text style={styles.copyButtonText}>複製到 LINE</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.addContainer}>
        <TextInput
          style={styles.input}
          placeholder="輸入新的工項名稱"
          placeholderTextColor="#94a3b8"
          value={newWorkItemName}
          onChangeText={setNewWorkItemName}
        />
        <TouchableOpacity style={styles.addButton} onPress={addNewWorkItem}>
          <Text style={styles.addButtonText}>新增</Text>
        </TouchableOpacity>
      </View>

      <ScrollView>
        {workItems.map((item) => (
          <View key={item.id} style={styles.card}>
            {/* 工項名稱 */}
            <View style={styles.cardHeader}>
              {editingId === item.id ? (
                <View style={styles.editContainer}>
                  <TextInput style={styles.editInput} value={editingName} onChangeText={setEditingName} autoFocus />
                  <TouchableOpacity onPress={() => saveEditing(item.id)} style={styles.saveBtn}>
                    <Text style={styles.saveText}>儲存</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={cancelEditing} style={styles.cancelBtn}>
                    <Text style={styles.cancelText}>取消</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.nameRow}>
                  <Text style={styles.workName}>{item.name}</Text>
                  <TouchableOpacity onPress={() => startEditing(item)}>
                    <Text style={styles.editIcon}>✏️</Text>
                  </TouchableOpacity>
                </View>
              )}
              <TouchableOpacity onPress={() => deleteWorkItem(item.id)}>
                <Text style={styles.deleteText}>刪除</Text>
              </TouchableOpacity>
            </View>

            {/* 今日出工數 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>{item.labelTodayWorkers}</Text>
            </View>
            <View style={styles.workersContainer}>
              <TextInput
                style={[styles.progressInput, { width: 100 }]}
                keyboardType="numeric"
                value={item.todayWorkers.toString()}
                onChangeText={(text) => updateTodayWorkers(item.id, parseInt(text) || 0)}
              />
              <View style={styles.workersAdjustRow}>
                {[-10, -5, -1, 1, 5, 10].map(amount => (
                  <TouchableOpacity key={amount} style={styles.workersAdjustButton} onPress={() => adjustTodayWorkers(item.id, amount)}>
                    <Text style={styles.workersAdjustText}>{amount > 0 ? `+${amount}` : amount}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {/* 預定進度日期 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>{item.labelExpectedDate}</Text>
            </View>
            <View style={styles.dateRow}>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.expectedDate.split('-')[0] || ''} onValueChange={(y) => updateDate(item.id, 'expectedDate', `${y}-${item.expectedDate.split('-')[1] || '01'}-${item.expectedDate.split('-')[2] || '01'}`)} style={styles.picker}>
                  <Picker.Item label="年" value="" color="#f1f5f9" />
                  {years.map(y => <Picker.Item key={y} label={y} value={y} color="#f1f5f9" />)}
                </Picker>
              </View>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.expectedDate.split('-')[1] || ''} onValueChange={(m) => updateDate(item.id, 'expectedDate', `${item.expectedDate.split('-')[0] || '2026'}-${m}-${item.expectedDate.split('-')[2] || '01'}`)} style={styles.picker}>
                  <Picker.Item label="月" value="" color="#f1f5f9" />
                  {months.map(m => <Picker.Item key={m} label={m} value={m} color="#f1f5f9" />)}
                </Picker>
              </View>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.expectedDate.split('-')[2] || ''} onValueChange={(d) => updateDate(item.id, 'expectedDate', `${item.expectedDate.split('-')[0] || '2026'}-${item.expectedDate.split('-')[1] || '01'}-${d}`)} style={styles.picker}>
                  <Picker.Item label="日" value="" color="#f1f5f9" />
                  {days.map(d => <Picker.Item key={d} label={d} value={d} color="#f1f5f9" />)}
                </Picker>
              </View>
            </View>

            {/* 實際進度日期 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>3.實際進度日期</Text>
            </View>
            <View style={styles.dateRow}>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.completedDate.split('-')[0] || ''} onValueChange={(y) => updateDate(item.id, 'completedDate', `${y}-${item.completedDate.split('-')[1] || '01'}-${item.completedDate.split('-')[2] || '01'}`)} style={styles.picker}>
                  <Picker.Item label="年" value="" color="#f1f5f9" />
                  {years.map(y => <Picker.Item key={y} label={y} value={y} color="#f1f5f9" />)}
                </Picker>
              </View>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.completedDate.split('-')[1] || ''} onValueChange={(m) => updateDate(item.id, 'completedDate', `${item.completedDate.split('-')[0] || '2026'}-${m}-${item.completedDate.split('-')[2] || '01'}`)} style={styles.picker}>
                  <Picker.Item label="月" value="" color="#f1f5f9" />
                  {months.map(m => <Picker.Item key={m} label={m} value={m} color="#f1f5f9" />)}
                </Picker>
              </View>
              <View style={styles.pickerWrapper}>
                <Picker selectedValue={item.completedDate.split('-')[2] || ''} onValueChange={(d) => updateDate(item.id, 'completedDate', `${item.completedDate.split('-')[0] || '2026'}-${item.completedDate.split('-')[1] || '01'}-${d}`)} style={styles.picker}>
                  <Picker.Item label="日" value="" color="#f1f5f9" />
                  {days.map(d => <Picker.Item key={d} label={d} value={d} color="#f1f5f9" />)}
                </Picker>
              </View>
            </View>

            {/* 實際進度描述 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>實際進度描述</Text>
            </View>
            <TextInput
              style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
              placeholder="例如：安裝：1/2，滿焊：1/2"
              placeholderTextColor="#64748b"
              value={item.actualProgressDesc}
              onChangeText={(text) => updateActualProgressDesc(item.id, text)}
              multiline
            />

            {/* 落後天數 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>4.落後天數</Text>
            </View>
            <TextInput
              style={styles.input}
              placeholder="請輸入落後天數"
              placeholderTextColor="#64748b"
              value={item.delayDays}
              onChangeText={(text) => updateDelayDays(item.id, text)}
            />

            {/* 落後因應對策 */}
            <View style={styles.labelRow}>
              <Text style={styles.sectionTitle}>5.落後因應對策</Text>
            </View>
            <TextInput
              style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
              placeholder="請輸入落後因應對策"
              placeholderTextColor="#64748b"
              value={item.countermeasure}
              onChangeText={(text) => updateCountermeasure(item.id, text)}
              multiline
            />

            {/* 自訂項目 */}
            <Text style={styles.sectionTitle}>自訂項目</Text>
            {item.customFields.map((field, index) => (
              <View key={index} style={styles.customFieldRow}>
                <TextInput style={styles.customKeyInput} placeholder="項目名稱" placeholderTextColor="#64748b" value={field.key} onChangeText={(text) => updateCustomField(item.id, index, 'key', text)} />
                <TextInput style={styles.customValueInput} placeholder="內容" placeholderTextColor="#64748b" value={field.value} onChangeText={(text) => updateCustomField(item.id, index, 'value', text)} />
                <TouchableOpacity onPress={() => deleteCustomField(item.id, index)}>
                  <Text style={styles.deleteFieldText}>刪除</Text>
                </TouchableOpacity>
              </View>
            ))}
            <TouchableOpacity style={styles.addFieldButton} onPress={() => addCustomField(item.id)}>
              <Text style={styles.addFieldText}>＋ 新增項目</Text>
            </TouchableOpacity>
          </View>
        ))}
      </ScrollView>

      {/* 全域備註與待辦事項 */}
      <View style={{ padding: 16, backgroundColor: '#1e293b', marginTop: 8 }}>
        <Text style={styles.sectionTitle}>備註</Text>
        <TextInput
          style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
          placeholder="輸入備註..."
          placeholderTextColor="#64748b"
          value={notes}
          onChangeText={setNotes}
          multiline
        />

        <Text style={[styles.sectionTitle, { marginTop: 12 }]}>待辦事項</Text>
        <TextInput
          style={[styles.input, { height: 70, textAlignVertical: 'top' }]}
          placeholder="輸入待辦事項..."
          placeholderTextColor="#64748b"
          value={todoItems}
          onChangeText={setTodoItems}
          multiline
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 16 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  title: { fontSize: 22, fontWeight: 'bold', color: '#f1f5f9' },
  copyButton: { backgroundColor: '#22c55e', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 8 },
  copyButtonText: { color: 'white', fontWeight: 'bold' },
  addContainer: { flexDirection: 'row', marginBottom: 16 },
  input: { flex: 1, backgroundColor: '#1e293b', color: '#f1f5f9', borderRadius: 8, padding: 12, fontSize: 16 },
  addButton: { backgroundColor: '#3b82f6', paddingHorizontal: 18, justifyContent: 'center', borderRadius: 8, marginLeft: 8 },
  addButtonText: { color: 'white', fontWeight: 'bold' },
  card: { backgroundColor: '#1e293b', padding: 16, borderRadius: 12, marginBottom: 16 },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  workName: { fontSize: 18, fontWeight: '600', color: '#f1f5f9' },
  editIcon: { fontSize: 16 },
  editContainer: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 },
  editInput: { flex: 1, backgroundColor: '#334155', color: '#f1f5f9', borderRadius: 6, padding: 8 },
  saveBtn: { backgroundColor: '#22c55e', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  saveText: { color: 'white', fontWeight: '600' },
  cancelBtn: { backgroundColor: '#64748b', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  cancelText: { color: 'white', fontWeight: '600' },
  deleteText: { color: '#f87171', fontWeight: '600' },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 },
  sectionTitle: { fontSize: 15, fontWeight: '600', color: '#94a3b8' },
  editIconSmall: { fontSize: 14 },
  workersContainer: { marginBottom: 12 },
  workersAdjustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  workersAdjustButton: { backgroundColor: '#475569', paddingVertical: 6, paddingHorizontal: 14, borderRadius: 6 },
  workersAdjustText: { color: '#e0f2fe', fontWeight: '600' },
  dateRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  pickerWrapper: { flex: 1, backgroundColor: '#334155', borderRadius: 8, overflow: 'hidden' },
  picker: { color: '#f1f5f9', height: 50, backgroundColor: '#1e293b' },
  progressContainer: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  progressInput: { backgroundColor: '#334155', color: '#f1f5f9', borderRadius: 8, padding: 10, fontSize: 18, width: 80, textAlign: 'center' },
  progressUnit: { color: '#e2e8f0', fontSize: 18, marginLeft: 8 },
  adjustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  adjustButton: { backgroundColor: '#475569', paddingVertical: 6, paddingHorizontal: 12, borderRadius: 6 },
  adjustText: { color: '#e0f2fe', fontWeight: '600' },
  customFieldRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 },
  customKeyInput: { flex: 1, backgroundColor: '#334155', color: '#f1f5f9', borderRadius: 8, padding: 10 },
  customValueInput: { flex: 2, backgroundColor: '#334155', color: '#f1f5f9', borderRadius: 8, padding: 10 },
  deleteFieldText: { color: '#f87171', fontWeight: '600', paddingHorizontal: 8 },
  addFieldButton: { backgroundColor: '#334155', padding: 10, borderRadius: 8, alignItems: 'center', marginTop: 4 },
  addFieldText: { color: '#60a5fa', fontWeight: '600' },
});