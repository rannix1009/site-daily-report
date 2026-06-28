import React, { useState, useEffect } from 'react';
import { 
  View, Text, StyleSheet, FlatList, 
  RefreshControl, Image, TouchableOpacity 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

const REPORTS_STORAGE_KEY = 'dailyReports';

type Report = {
  id: string;
  workItem: string;
  workers: string;
  description: string;
  date: string;
  photoUri?: string;
};

export default function HistoryScreen() {
  const [reports, setReports] = useState<Report[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);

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
            <View style={styles.header}>
              <Text style={styles.workItem}>{item.workItem}</Text>
              <Text style={styles.date}>{item.date}</Text>
            </View>
            
            <Text style={styles.workers}>出工人數：{item.workers} 人</Text>
            <Text style={styles.description}>{item.description}</Text>

            {/* 顯示照片 */}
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
    backgroundColor: '#f8fafc',
    padding: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    marginBottom: 16,
    color: '#1e293b',
  },
  card: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  workItem: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1e293b',
  },
  date: {
    fontSize: 14,
    color: '#64748b',
  },
  workers: {
    fontSize: 15,
    color: '#334155',
    marginBottom: 6,
  },
  description: {
    fontSize: 15,
    color: '#475569',
    lineHeight: 22,
  },
  photoContainer: {
    marginTop: 12,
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
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#64748b',
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: '#94a3b8',
    textAlign: 'center',
  },
  photoModal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.9)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 100,
  },
  fullPhoto: {
    width: '90%',
    height: '70%',
    resizeMode: 'contain',
  },
  closeHint: {
    color: 'white',
    marginTop: 20,
    fontSize: 16,
  },
});