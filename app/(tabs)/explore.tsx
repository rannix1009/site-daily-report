
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import { Picker } from '@react-native-picker/picker';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import React, { useState } from 'react';
import {
  Alert,
  Image,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const REPORTS_STORAGE_KEY = 'dailyReports';

export default function DailyReportScreen() {
  const today = new Date();
  const [reportDate, setReportDate] = useState(today.toISOString().split('T')[0]);
  const [floorNumber, setFloorNumber] = useState('');
  const [projectName, setProjectName] = useState('雙星');
  const [presetWorkItems, setPresetWorkItems] = useState<string[]>([]);
  const [floorWorkItem, setFloorWorkItem] = useState('');
  const [submitSuccess, setSubmitSuccess] = useState(false);
  const [photos, setPhotos] = useState<string[]>([]);
  const viewShotRef = React.useRef<any>(null);
  const [floorPresets, setFloorPresets] = useState<string[]>(['1F', '2F', '3F']);

  const years = Array.from({ length: 12 }, (_, i) => (2024 + i).toString());
  const months = Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0'));

  // 拍照（支援多張）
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
      setPhotos((prev) => [...prev, result.assets[0].uri]);
    }
  };

  const saveReport = async (report: any) => {
    try {
      const existingReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
      const reportsArray = existingReports ? JSON.parse(existingReports) : [];
      const newReport = {
        ...report,
        id: Date.now().toString(),
        date: report.reportDate,
      };
      reportsArray.unshift(newReport);
      await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reportsArray));
    } catch (error) {
      console.log('儲存回報失敗', error);
    }
  };

const handleSubmit = async () => {
  if (photos.length === 0 && !floorWorkItem) {
    Alert.alert('請填寫完整', '請至少拍攝一張照片，或輸入工項名稱');
    return;
  }

  try {
    let firstPhotoWithText = null;

    // === 第一張照片：用 ViewShot 做高品質文字合成 ===
    if (photos.length > 0 && viewShotRef.current) {
      try {
        firstPhotoWithText = await viewShotRef.current.capture();
      } catch (captureError) {
        console.log('第一張截圖失敗', captureError);
        firstPhotoWithText = photos[0];
      }
    }

    const reportData = {
      reportDate,
      projectName,
      floorWorkItem,
      floorNumber,
      photos,
      photoUri: firstPhotoWithText || (photos.length > 0 ? photos[0] : null),
    };

    await saveReport(reportData);

    // === 儲存到相簿 ===
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status === 'granted') {
        
        // 1. 先存第一張有文字的照片
        if (firstPhotoWithText) {
          await MediaLibrary.saveToLibraryAsync(firstPhotoWithText);
          console.log('已儲存第一張帶文字照片到相簿');
        }

        // 2. 再把其他原始照片也存到相簿
        for (let i = 1; i < photos.length; i++) {
          await MediaLibrary.saveToLibraryAsync(photos[i]);
          console.log(`已儲存第 ${i + 1} 張原始照片到相簿`);
        }
      }
    } catch (saveError) {
      console.log('儲存到相簿時發生錯誤', saveError);
    }

    setSubmitSuccess(true);

    setTimeout(() => {
      setSubmitSuccess(false);
      setPhotos([]);
      setFloorWorkItem('');
      setFloorNumber('');
    }, 3000);

  } catch (error) {
    console.log('送出發生錯誤：', error);
    Alert.alert('發生錯誤', '送出失敗，請稍後再試');
  }
};

return (
    <View style={styles.container}>
      <Text style={styles.title}>相機輸入工作內容</Text>
      <Text style={styles.subtitle}>請填寫今日工作內容與現場照片</Text>

      <ScrollView style={styles.content}>
        {/* 日期選擇 */}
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
              {years.map((y) => (
                <Picker.Item key={y} label={y} value={y} color="#f1f5f9" />
              ))}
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
              {months.map((m) => (
                <Picker.Item key={m} label={m} value={m} color="#f1f5f9" />
              ))}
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
              {days.map((d) => (
                <Picker.Item key={d} label={d} value={d} color="#f1f5f9" />
              ))}
            </Picker>
          </View>
        </View>

        {/* 專案名稱 */}
        <Text style={styles.label}>專案名稱</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：雙星"
          placeholderTextColor="#64748b"
          value={projectName}
          onChangeText={setProjectName}
        />

        {/* 棟別 */}
        <Text style={styles.label}>棟別</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
          <TouchableOpacity
            style={[
              styles.buildingButton,
              floorWorkItem.startsWith('C1') && styles.buildingButtonActive,
            ]}
            onPress={() => {
              if (!floorWorkItem) {
                setFloorWorkItem('C1-');
              } else if (floorWorkItem.startsWith('D1')) {
                setFloorWorkItem(floorWorkItem.replace('D1', 'C1'));
              } else if (!floorWorkItem.startsWith('C1')) {
                setFloorWorkItem('C1-' + floorWorkItem);
              }
            }}
          >
            <Text style={styles.buildingButtonText}>C1</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={[
              styles.buildingButton,
              floorWorkItem.startsWith('D1') && styles.buildingButtonActive,
            ]}
            onPress={() => {
              if (!floorWorkItem) {
                setFloorWorkItem('D1-');
              } else if (floorWorkItem.startsWith('C1')) {
                setFloorWorkItem(floorWorkItem.replace('C1', 'D1'));
              } else if (!floorWorkItem.startsWith('D1')) {
                setFloorWorkItem('D1-' + floorWorkItem);
              }
            }}
          >
            <Text style={styles.buildingButtonText}>D1</Text>
          </TouchableOpacity>
        </View>

        {/* 樓層 */}
        <Text style={styles.label}>樓層</Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
          <TextInput
            style={[styles.input, { flex: 1, textAlign: 'center' }]}
            placeholder="樓層數字"
            placeholderTextColor="#64748b"
            value={floorNumber}
            onChangeText={setFloorNumber}
            keyboardType="numeric"
          />
          <TouchableOpacity
            style={styles.floorAdjustButton}
            onPress={() => {
              const num = parseInt(floorNumber) || 0;
              if (num > 1) setFloorNumber(String(num - 1));
            }}
          >
            <Text style={styles.floorAdjustButtonText}>-1</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.floorAdjustButton}
            onPress={() => {
              const num = parseInt(floorNumber) || 0;
              if (num < 50) setFloorNumber(String(num + 1));
            }}
          >
            <Text style={styles.floorAdjustButtonText}>+1</Text>
          </TouchableOpacity>
        </View>

        

        <Slider
          style={{ width: '100%', height: 40 }}
          minimumValue={1}
          maximumValue={50}
          step={1}
          value={parseInt(floorNumber) || 1}
          onValueChange={(value) => setFloorNumber(String(Math.round(value)))}
          minimumTrackTintColor="#3b82f6"
          maximumTrackTintColor="#64748b"
          thumbTintColor="#3b82f6"
        />

        {/* 區域 */}
        <Text style={styles.label}>區域</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
          {['裙樓A區', '裙樓B區', '塔樓T1', '塔樓T2', '回補區'].map((area, index) => (
            <TouchableOpacity
              key={index}
              style={styles.areaButton}
              onPress={() => {
                const current = floorWorkItem.trim();
                setFloorWorkItem(current ? current + ' ' + area : area);
              }}
            >
              <Text style={styles.areaButtonText}>{area}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* 常用材料 */}
        <View style={{ marginTop: 12 }}>
          <Text style={[styles.label, { fontSize: 14, marginBottom: 6 }]}>常用材料</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['預埋件', '二次件', '樑下件', '單元'].map((material, index) => (
              <TouchableOpacity
                key={index}
                style={styles.materialButton}
                onPress={() => {
                  const current = floorWorkItem.trim();
                  setFloorWorkItem(current ? current + ' ' + material : material);
                }}
              >
                <Text style={styles.materialButtonText}>{material}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 常用工項類型 */}
        <View style={{ marginTop: 8 }}>
          <Text style={[styles.label, { fontSize: 14, marginBottom: 6 }]}>常用工項類型</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {['放樣', '安裝', '滿銲', '運輸', '到料', '查驗', '打膠', '試水', '一級', '二級'].map((type, index) => (
              <TouchableOpacity
                key={index}
                style={styles.workTypeButton}
                onPress={() => {
                  const current = floorWorkItem.trim();
                  setFloorWorkItem(current ? current + ' ' + type : type);
                }}
              >
                <Text style={styles.workTypeButtonText}>{type}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* 我的預設工項 */}
        {presetWorkItems.length > 0 && (
          <View style={{ marginTop: 8 }}>
            <Text style={[styles.label, { fontSize: 14, marginBottom: 6 }]}>我的預設工項</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
                {presetWorkItems.map((item, index) => (
                  <TouchableOpacity
                    key={index}
                    style={styles.presetButton}
                    onPress={() => setFloorWorkItem(item)}
                  >
                    <Text style={styles.presetButtonText}>{item}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* 工項名稱輸入 + 加入預設 */}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 16 }}>
          <TextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="請輸入工項名稱（例如：15F 單元垂直運輸）"
            placeholderTextColor="#64748b"
            value={floorWorkItem}
            onChangeText={setFloorWorkItem}
          />
          <TouchableOpacity
            style={styles.presetAddButton}
            onPress={() => {
              const trimmed = floorWorkItem.trim();
              if (trimmed && !presetWorkItems.includes(trimmed)) {
                setPresetWorkItems([...presetWorkItems, trimmed]);
              }
            }}
          >
            <Text style={styles.presetAddButtonText}>加入預設</Text>
          </TouchableOpacity>
        </View>

        {/* 拍照按鈕 */}
        <Text style={styles.label}>現場照片</Text>
        <TouchableOpacity style={styles.photoButton} onPress={takePhoto}>
          <Text style={styles.photoButtonText}>
            {photos.length > 0 ? `已拍 ${photos.length} 張（再拍一張）` : '📷 拍攝現場照片'}
          </Text>
        </TouchableOpacity>

        {/* 已拍攝照片列表 */}
        {photos.length > 0 && (
          <View style={{ marginTop: 12 }}>
            <Text style={[styles.label, { fontSize: 14, marginBottom: 6 }]}>
              已拍攝照片（{photos.length}張）
            </Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {photos.map((uri, index) => (
                  <View key={index} style={{ width: 160 }}>
                    <View style={{ position: 'relative' }}>
                      <View style={{ width: 160, height: 120, borderRadius: 10, overflow: 'hidden' }}>
                        <Image 
                          source={{ uri }} 
                          style={{ width: 160, height: 120 }} 
                        />
                        
                        {/* 所有照片都顯示文字疊加（預覽用） */}
                        <View style={{
                          position: 'absolute',
                          bottom: 4,
                          left: 4,
                          backgroundColor: 'rgba(255,255,255,0.92)',
                          paddingHorizontal: 6,
                          paddingVertical: 4,
                          borderRadius: 4,
                        }}>
                          <Text style={{ color: '#1e293b', fontSize: 10, fontWeight: '700' }}>
                            {reportDate} {projectName} {floorNumber ? `${floorNumber}F` : ''}
                          </Text>
                          <Text style={{ color: '#1e293b', fontSize: 10, fontWeight: '700' }}>
                            {floorWorkItem}
                          </Text>
                        </View>
                      </View>

                      {/* 刪除按鈕 */}
                      <TouchableOpacity
                        style={{
                          position: 'absolute',
                          top: 4,
                          right: 4,
                          backgroundColor: 'rgba(0,0,0,0.6)',
                          borderRadius: 12,
                          width: 22,
                          height: 22,
                          justifyContent: 'center',
                          alignItems: 'center',
                        }}
                        onPress={() => {
                          setPhotos(photos.filter((_, i) => i !== index));
                        }}
                      >
                        <Text style={{ color: 'white', fontSize: 12, fontWeight: 'bold' }}>✕</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}
        
                {/* 送出成功訊息 */}
        {submitSuccess && (
          <View
            style={{
              backgroundColor: '#166534',
              padding: 12,
              borderRadius: 10,
              marginBottom: 16,
              alignItems: 'center',
              marginTop: 12,
            }}
          >
            <Text style={{ color: '#bbf7d0', fontSize: 16, fontWeight: '600' }}>
              ✓ 送出成功！
            </Text>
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
  input: { backgroundColor: '#1e293b', color: '#f1f5f9', borderRadius: 10, padding: 14, fontSize: 16, marginBottom: 8 },
  photoButton: { backgroundColor: '#334155', padding: 16, borderRadius: 12, alignItems: 'center' },
  photoButtonText: { color: '#e0f2fe', fontWeight: '600', fontSize: 16 },
  submitButton: { backgroundColor: '#2563eb', padding: 16, borderRadius: 12, alignItems: 'center', marginTop: 24, marginBottom: 40 },
  submitButtonText: { color: 'white', fontSize: 18, fontWeight: 'bold' },

  // 其他按鈕樣式（保留你原本的）
  buildingButton: { backgroundColor: '#334155', paddingHorizontal: 20, paddingVertical: 10, borderRadius: 10, borderWidth: 2, borderColor: '#334155' },
  buildingButtonActive: { backgroundColor: '#1e40af', borderColor: '#3b82f6' },
  buildingButtonText: { color: 'white', fontSize: 16, fontWeight: '700' },
  floorAdjustButton: { backgroundColor: '#334155', width: 50, height: 50, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  floorAdjustButtonText: { color: 'white', fontSize: 20, fontWeight: 'bold' },
  areaButton: { backgroundColor: '#7c3aed', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  areaButtonText: { color: 'white', fontSize: 14, fontWeight: '600' },
  materialButton: { backgroundColor: '#166534', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  materialButtonText: { color: 'white', fontSize: 14, fontWeight: '600' },
  workTypeButton: { backgroundColor: '#1e40af', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  workTypeButtonText: { color: 'white', fontSize: 14, fontWeight: '600' },
  presetButton: { backgroundColor: '#1e40af', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20 },
  presetButtonText: { color: 'white', fontSize: 14, fontWeight: '600' },
  presetAddButton: { backgroundColor: '#334155', justifyContent: 'center', alignItems: 'center', paddingHorizontal: 14, borderRadius: 10 },
  presetAddButtonText: { color: '#e0f2fe', fontWeight: '600', fontSize: 14 },
});