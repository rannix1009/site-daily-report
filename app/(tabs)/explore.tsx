import React, { useState } from 'react';
import { 
  View, Text, TextInput, TouchableOpacity, 
  StyleSheet, Alert, ScrollView, Image 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as ImagePicker from 'expo-image-picker';

const REPORTS_STORAGE_KEY = 'dailyReports';

export default function DailyReportScreen() {
  const [selectedWork, setSelectedWork] = useState('');
  const [workers, setWorkers] = useState('');
  const [description, setDescription] = useState('');
  const [photoUri, setPhotoUri] = useState<string | null>(null);

  const workItems = [
    '基礎開挖', '鋼筋綁紮', '混凝土澆置', 
    '模板組立', '粉刷工程', '水電配管'
  ];

  // 拍照功能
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

  // 儲存回報
  const saveReport = async (report: any) => {
    try {
      const existingReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
      const reportsArray = existingReports ? JSON.parse(existingReports) : [];
      
      const newReport = {
        ...report,
        id: Date.now().toString(),
        date: new Date().toLocaleDateString('zh-TW'),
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
      photoUri: photoUri, // 儲存照片
    };

    await saveReport(reportData);

    Alert.alert(
      '送出成功！',
      `工項：${selectedWork}\n出工人數：${workers} 人\n工作內容：${description}`,
      [
        { 
          text: '確定', 
          onPress: () => {
            setSelectedWork('');
            setWorkers('');
            setDescription('');
            setPhotoUri(null);
          } 
        }
      ]
    );
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>今日出工回報</Text>
      <Text style={styles.subtitle}>請填寫今日工作內容</Text>

      <ScrollView style={styles.content}>
        {/* 選擇工項 */}
        <Text style={styles.label}>選擇工項</Text>
        <View style={styles.workItemContainer}>
          {workItems.map((item) => (
            <TouchableOpacity
              key={item}
              style={[
                styles.workItemButton,
                selectedWork === item && styles.workItemButtonActive
              ]}
              onPress={() => setSelectedWork(item)}
            >
              <Text 
                style={[
                  styles.workItemText,
                  selectedWork === item && styles.workItemTextActive
                ]}
              >
                {item}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 出工人數 */}
        <Text style={styles.label}>出工人數</Text>
        <TextInput
          style={styles.input}
          placeholder="請輸入出工人數"
          value={workers}
          onChangeText={setWorkers}
          keyboardType="numeric"
        />

        {/* 工作內容描述 */}
        <Text style={styles.label}>工作內容描述</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          placeholder="請輸入今日工作內容..."
          value={description}
          onChangeText={setDescription}
          multiline
          numberOfLines={4}
        />

        {/* 拍照區域 */}
        <Text style={styles.label}>現場照片</Text>
        <TouchableOpacity style={styles.photoButton} onPress={takePhoto}>
          <Text style={styles.photoButtonText}>
            {photoUri ? '重新拍照' : '📷 拍攝現場照片'}
          </Text>
        </TouchableOpacity>

        {/* 照片預覽 */}
        {photoUri && (
          <View style={styles.photoPreviewContainer}>
            <Image source={{ uri: photoUri }} style={styles.photoPreview} />
            <TouchableOpacity 
              style={styles.removePhotoButton}
              onPress={() => setPhotoUri(null)}
            >
              <Text style={styles.removePhotoText}>刪除照片</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* 送出按鈕 */}
        <TouchableOpacity style={styles.submitButton} onPress={handleSubmit}>
          <Text style={styles.submitButtonText}>送出回報</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f8fafc',
    padding: 16,
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: '#1e293b',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: '#64748b',
    marginBottom: 24,
  },
  content: {
    flex: 1,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: '#334155',
    marginBottom: 8,
    marginTop: 16,
  },
  workItemContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  workItemButton: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 20,
    marginBottom: 8,
  },
  workItemButtonActive: {
    backgroundColor: '#2563eb',
  },
  workItemText: {
    color: '#0369a1',
    fontWeight: '500',
  },
  workItemTextActive: {
    color: 'white',
  },
  input: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 10,
    padding: 14,
    fontSize: 16,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
  },
  photoButton: {
    backgroundColor: '#fef3c7',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  photoButtonText: {
    color: '#92400e',
    fontWeight: '600',
    fontSize: 16,
  },
  photoPreviewContainer: {
    marginTop: 12,
    alignItems: 'center',
  },
  photoPreview: {
    width: '100%',
    height: 200,
    borderRadius: 12,
    marginBottom: 8,
  },
  removePhotoButton: {
    backgroundColor: '#fee2e2',
    paddingVertical: 8,
    paddingHorizontal: 20,
    borderRadius: 8,
  },
  removePhotoText: {
    color: '#dc2626',
    fontWeight: '600',
  },
  submitButton: {
    backgroundColor: '#2563eb',
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 40,
  },
  submitButtonText: {
    color: 'white',
    fontSize: 18,
    fontWeight: 'bold',
  },
});