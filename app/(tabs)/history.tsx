import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import React, { useEffect, useState } from 'react';
import {
  Alert,
  FlatList,
  Image,
  RefreshControl,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';

const REPORTS_STORAGE_KEY = 'dailyReports';

type Report = {
  id: string;
  workItem?: string;
  workers?: string;
  description?: string;
  date: string;
  photoUri?: string;
  floorNumber?: string;
  projectName?: string;
  floorWorkItem?: string;
};

export default function HistoryScreen() {
  const [reports, setReports] = useState<Report[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);

  const savePhotoToAlbum = async (photoUri: string) => {
    if (!photoUri) {
      Alert.alert('沒有照片', '此筆紀錄沒有照片可以儲存');
      return;
    }

    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('需要權限', '請允許存取相簿權限才能儲存照片');
        return;
      }

      await MediaLibrary.saveToLibraryAsync(photoUri);
      Alert.alert('儲存成功', '照片已儲存到相簿');
    } catch (error) {
      console.log('儲存照片失敗', error);
      Alert.alert('儲存失敗', '無法儲存照片到相簿');
    }
  };

  const loadReports = async () => {
    try {
      const savedReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
      if (savedReports) {
        setReports(JSON.parse(savedReports));
      } else {
        setReports([]);
      }
    } catch (error) {
      console.log('載入歷史紀錄失敗', error);
    }
  };

  useEffect(() => {
    loadReports();
  }, []);

  const onRefresh = async () => {
    setRefreshing(true);
    await loadReports();
    setRefreshing(false);
  };

  if (reports.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Text style={styles.emptyText}>目前還沒有出工回報紀錄</Text>
        <Text style={styles.emptySubText}>請到「今日回報」分頁送出第一筆紀錄</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <Text style={styles.title}>出工歷史紀錄</Text>
      
      <FlatList
        data={reports}
        keyExtractor={(item) => item.id}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} />
        }
        renderItem={({ item }) => (
          <View style={styles.card}>
            {/* 頂部：專案 + 棟別 + 樓層 */}
            <View style={styles.topInfo}>
              <Text style={styles.projectName}>
                {item.projectName || '未填寫專案'}
              </Text>
              {(item.floorNumber || item.floorWorkItem) && (
                <Text style={styles.floorInfo}>
                  {item.floorWorkItem?.split(' ')[0] || ''}　{item.floorNumber ? `${item.floorNumber}F` : ''}
                </Text>
              )}
            </View>

            {/* 工項內容 */}
            {(item.floorWorkItem || item.workItem) && (
              <Text style={styles.workContent}>
                {item.floorWorkItem || item.workItem}
              </Text>
            )}

            {/* 照片 */}
            {item.photoUri && (
              <TouchableOpacity 
                onPress={() => setSelectedPhoto(item.photoUri!)}
                style={styles.photoContainer}
              >
                <Image 
                  source={{ uri: item.photoUri }} 
                  style={styles.photo} 
                />
                <Text style={styles.photoHint}>點擊查看大圖</Text>
              </TouchableOpacity>
            )}

            {/* 儲存到相簿按鈕 */}
            {item.photoUri && (
              <TouchableOpacity 
                style={styles.saveButton}
                onPress={() => savePhotoToAlbum(item.photoUri!)}
              >
                <Text style={styles.saveButtonText}>儲存到相簿</Text>
              </TouchableOpacity>
            )}
          </View>
        )}
      />

      {/* 照片放大預覽 */}
      {selectedPhoto && (
        <TouchableOpacity 
          style={styles.photoModal} 
          onPress={() => setSelectedPhoto(null)}
        >
          <Image 
            source={{ uri: selectedPhoto }} 
            style={styles.fullPhoto} 
          />
          <Text style={styles.closeHint}>點擊關閉</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f172a',      // 深色背景（跟 explore 一樣）
    padding: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#f1f5f9',                // 淺色文字
    marginBottom: 16,
  },
  card: {
    backgroundColor: '#1e293b',      // 深色卡片
    padding: 16,
    borderRadius: 12,
    marginBottom: 14,
  },
  topInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  projectName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f1f5f9',
    flex: 1,
  },
  floorInfo: {
    fontSize: 15,
    fontWeight: '600',
    color: '#60a5fa',                // 藍色強調樓層
    marginLeft: 8,
  },
  workContent: {
    fontSize: 16,
    color: '#e0f2fe',
    lineHeight: 24,
    marginBottom: 12,
  },
  photoContainer: {
    marginTop: 8,
    marginBottom: 8,
  },
  photo: {
    width: '100%',
    height: 180,
    borderRadius: 10,
  },
  photoHint: {
    textAlign: 'center',
    color: '#64748b',
    fontSize: 12,
    marginTop: 4,
  },
  saveButton: {
    backgroundColor: '#2563eb',
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 8,
    alignItems: 'center',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#0f172a',
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#94a3b8',
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: '#64748b',
    textAlign: 'center',
  },
  photoModal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.95)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  fullPhoto: {
    width: '92%',
    height: '72%',
    resizeMode: 'contain',
  },
  closeHint: {
    color: '#94a3b8',
    marginTop: 24,
    fontSize: 15,
  },
});