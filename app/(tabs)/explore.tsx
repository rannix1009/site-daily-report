import React, { useState } from 'react';
import { 
  View, Text, TextInput, TouchableOpacity, 
  StyleSheet, Alert, ScrollView, Image 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';
import { Picker } from '@react-native-picker/picker';

const REPORTS_STORAGE_KEY = 'dailyReports';

export default function DailyReportScreen() {
  const today = new Date();
  const [reportDate, setReportDate] = useState(today.toISOString().split('T')[0]); // YYYY-MM-DD

  const [workItems, setWorkItems] = useState<string[]>([
    '基礎開挖', '鋼筋綁紮', '混凝土澆置', '模板組立'
  ]);
  const [newWorkItem, setNewWorkItem] = useState('');
  const [selectedWork, setSelectedWork] = useState('');
  const [workers, setWorkers] = useState('');
  const [description, setDescription] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);
  const [editingIndex, setEditingIndex] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');

  const years = Array.from({ length: 12 }, (_, i) => (2024 + i).toString());
  const months = Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0'));

  // 新增工向
  const addWorkItem = () => {
    if (!newWorkItem.trim()) return;
    setWorkItems([...workItems, newWorkItem.trim()]);
    setNewWorkItem('');
  };

  const startEditWorkItem = (index: number) => {
    setEditingIndex(index);
    setEditingText(workItems[index]);
  };

  const saveEditWorkItem = () => {
    if (editingIndex === null) return;
    const updated = [...workItems];
    updated[editingIndex] = editingText.trim();
    setWorkItems(updated);
    setEditingIndex(null);
    setEditingText('');
  };

  const deleteWorkItem = (index: number) => {
    const updated = workItems.filter((_, i) => i !== index);
    setWorkItems(updated);
    if (selectedWork === workItems[index]) setSelectedWork('');
  };

  // 拍照
  const takePhoto = async () => {
    const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
    if (permissionResult.granted === false) {
      Alert.alert('需要相機權限', '請到設定開啟相機權限');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      allowsEditing: true,
      aspect: [4, 3],
      quality: 0.7,
    });
    if (!result.canceled) {
      setPhotoUri(result.assets[0].uri);
    }
  };

  const saveReport = async (report: any) => {
    try {
      const existingReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
      const reportsArray = existingReports ? JSON.parse(existingReports) : [];
      const newReport = {
        ...report,
        id: Date.now().toString(),
        date: report.reportDate, // 使用使用者選擇的日期
      };
      reportsArray.unshift(newReport);
      await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reportsArray));
    } catch (error) {
      console.log('儲存回報失敗', error);
    }
  };

  const handleSubmit = async () => {
    if (!selectedWork || !workers || !description) {
      Alert.alert('請填寫完整', '請選擇工項、輸入出工人數與工作內容');
      return;
    }

    const reportData = {
      workItem: selectedWork,
      workers: workers,
      description: description,
      photoUri: photoUri,
      reportDate: reportDate, // 儲存選擇的日期
    };

    await saveReport(reportData);

    Alert.alert(
      '送出成功！',
      `日期：${reportDate}\n工項：${selectedWork}\n出工人數：${workers} 人`,
      [{ 
        text: '確定', 
        onPress: () => {
          setSelectedWork('');
          setWorkers('');
          setDescription('');
          setPhotoUri(null);
        } 
      }]
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>相機輸入工作內容</Text>
      <Text style={styles.subtitle}>請填寫今日工作內容與現場照片</Text>

      <ScrollView style={styles.content}>
        {/* ========== 日期選擇 ========== */}
        <Text style={styles.label}>回報日期</Text>
        <View style={styles.dateRow}>
          <View style={styles.pickerWrapper}>
            <Picker
              selectedValue={reportDate.split('-')[0]}
              onValueChange={(y) => {
                const parts = reportDate.split('-');
                setReportDate(`${y}-${parts[1]}-${parts[2]}`);
              }}
              style={styles.picker}
            >
              {years.map(y => <Picker.Item key={y} label={y} value={y} color="#f1f5f9" />)}
            </Picker>
          </View>
          <View style={styles.pickerWrapper}>
            <Picker
              selectedValue={reportDate.split('-')[1]}
              onValueChange={(m) => {
                const parts = reportDate.split('-');
                setReportDate(`${parts[0]}-${m}-${parts[2]}`);
              }}
              style={styles.picker}
            >
              {months.map(m => <Picker.Item key={m} label={m} value={m} color="#f1f5f9" />)}
            </Picker>
          </View>
          <View style={styles.pickerWrapper}>
            <Picker
              selectedValue={reportDate.split('-')[2]}
              onValueChange={(d) => {
                const parts = reportDate.split('-');
                setReportDate(`${parts[0]}-${parts[1]}-${d}`);
              }}
              style={styles.picker}
            >
              {days.map(d => <Picker.Item key={d} label={d} value={d} color="#f1f5f9" />)}
            </Picker>
          </View>
        </View>

        {/* ========== 工向管理 ========== */}
        <Text style={styles.label}>工向管理</Text>
        
        <View style={styles.addWorkRow}>
          <TextInput
            style={styles.addWorkInput}
            placeholder="輸入新的工向名稱"
            placeholderTextColor="#64748b"
            value={newWorkItem}
            onChangeText={setNewWorkItem}
          />
          <TouchableOpacity style={styles.addWorkButton} onPress={addWorkItem}>
            <Text style={styles.addWorkButtonText}>新增</Text>
          </TouchableOpacity>
        </View>

        <View style={styles.workItemList}>
          {workItems.map((item, index) => (
            <View key={index} style={styles.workItemRow}>
              {editingIndex === index ? (
                <View style={styles.editWorkRow}>
                  <TextInput
                    style={styles.editWorkInput}
                    value={editingText}
                    onChangeText={setEditingText}
                    autoFocus
                  />
                  <TouchableOpacity onPress={saveEditWorkItem} style={styles.saveWorkBtn}>
                    <Text style={styles.saveWorkText}>儲存</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity
                  style={[
                    styles.workItemButton,
                    selectedWork === item && styles.workItemButtonActive
                  ]}
                  onPress={() => setSelectedWork(item)}
                >
                  <Text style={[
                    styles.workItemText,
                    selectedWork === item && styles.workItemTextActive
                  ]}>
                    {item}
                  </Text>
                </TouchableOpacity>
              )}

              {editingIndex !== index && (
                <View style={styles.workItemActions}>
                  <TouchableOpacity onPress={() => startEditWorkItem(index)}>
                    <Text style={styles.actionText}>✏️</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => deleteWorkItem(index)}>
                    <Text style={styles.actionText}>🗑️</Text>
                  </TouchableOpacity>
                </View>
              )}
            </View>
          ))}
        </View>

        {/* 出工人數 */}
        <Text style={styles.label}>出工人數</Text>
        <TextInput
          style={styles.input}
          placeholder="請輸入出工人數"
          placeholderTextColor="#64748b"
          value={workers}
          onChangeText={setWorkers}
          keyboardType="numeric"
        />

        {/* 工作內容描述 */}
        <Text style={styles.label}>工作內容描述</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="請輸入今日工作內容..."
          placeholderTextColor="#64748b"
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={4}
        />

        {/* 拍照 */}
        <Text style={styles.label}>現場照片</Text>
        <TouchableOpacity style={styles.photoButton} onPress={takePhoto}>
          <Text style={styles.photoButtonText}>
            {photoUri ? '重新拍照' : '📷 拍攝現場照片'}
          </Text>
        </TouchableOpacity>

        {photoUri && (
          <View style={styles.photoPreviewContainer}>
            <Image source={{ uri: photoUri }} style={styles.photoPreview} />
            <TouchableOpacity style={styles.removePhotoButton} onPress={() => setPhotoUri(null)}>
              <Text style={styles.removePhotoText}>刪除照片</Text>
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
          <Text style={styles.submitButtonText}>送出回報</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0f172a', padding: 16 },
  title: { fontSize: 24, fontWeight: 'bold', color: '#f1f5f9', marginBottom: 4 },
  subtitle: { fontSize: 14, color: '#94a3b8', marginBottom: 16 },
  content: { flex: 1 },
  label: { fontSize: 16, fontWeight: '600', color: '#e0f2fe', marginBottom: 8, marginTop: 16 },
  dateRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  pickerWrapper: { flex: 1, backgroundColor: '#334155', borderRadius: 10, overflow: 'hidden' },
  picker: { color: '#f1f5f9', height: 50, backgroundColor: '#1e293b' },
  addWorkRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  addWorkInput: { flex: 1, backgroundColor: '#1e293b', color: '#f1f5f9', borderRadius: 10, padding: 12, fontSize: 16 },
  addWorkButton: { backgroundColor: '#3b82f6', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 20, borderRadius: 10 },
  addWorkButtonText: { color: 'white', fontWeight: 'bold' },
  workItemList: { marginBottom: 8 },
  workItemRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 },
  workItemButton: { flex: 1, backgroundColor: '#334155', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 12 },
  workItemButtonActive: { backgroundColor: '#2563eb' },
  workItemText: { color: '#e0f2fe', fontSize: 16 },
  workItemTextActive: { color: 'white', fontWeight: '600' },
  workItemActions: { flexDirection: 'row', gap: 12 },
  actionText: { fontSize: 18 },
  editWorkRow: { flex: 1, flexDirection: 'row', gap: 8 },
  editWorkInput: { flex: 1, backgroundColor: '#334155', color: '#f1f5f9', borderRadius: 10, padding: 12, fontSize: 16 },
  saveWorkBtn: { backgroundColor: '#22c55e', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10 },
  saveWorkText: { color: 'white', fontWeight: 'bold' },
  input: { backgroundColor: '#1e293b', color: '#f1f5f9', borderRadius: 10, padding: 14, fontSize: 16, marginBottom: 8 },
  textArea: { height: 100, textAlignVertical: 'top' },
  photoButton: { backgroundColor: '#334155', padding: 16, borderRadius: 12, alignItems: 'center' },
  photoButtonText: { color: '#e0f2fe', fontWeight: '600', fontSize: 16 },
  photoPreviewContainer: { marginTop: 12, alignItems: 'center' },
  photoPreview: { width: '100%', height: 200, borderRadius: 12, marginBottom: 8 },
  removePhotoButton: { backgroundColor: '#7f1d1d', paddingVertical: 8, paddingHorizontal: 20, borderRadius: 8 },
  removePhotoText: { color: '#fecaca', fontWeight: '600' },
  submitButton: { backgroundColor: '#2563eb', padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 24, marginBottom: 40 },
  submitButtonText: { color: 'white', fontSize: 18, fontWeight: 'bold' },
});