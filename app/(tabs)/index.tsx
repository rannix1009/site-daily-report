import React, { useState, useEffect } from 'react';
import { 
  View, Text, TouchableOpacity, StyleSheet, 
  ScrollView, Alert 
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

type WorkItem = {
  id: string;
  name: string;
  progress: number;
};

const STORAGE_KEY = 'workItemsProgress';

export default function ProgressScreen() {
  const [workItems, setWorkItems] = useState<WorkItem[]>([
    { id: '1', name: '基礎開挖', progress: 100 },
    { id: '2', name: '鋼筋綁紮', progress: 65 },
    { id: '3', name: '混凝土澆置', progress: 30 },
    { id: '4', name: '模板組立', progress: 0 },
  ]);

  // 載入儲存的進度
  useEffect(() => {
    loadProgress();
  }, []);

  const loadProgress = async () => {
    try {
      const savedData = await AsyncStorage.getItem(STORAGE_KEY);
      if (savedData) {
        setWorkItems(JSON.parse(savedData));
      }
    } catch (error) {
      console.log('載入進度失敗', error);
    }
  };

  // 儲存進度
  const saveProgress = async (newItems: WorkItem[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newItems));
    } catch (error) {
      console.log('儲存進度失敗', error);
    }
  };

  // 更新進度
  const updateProgress = (id: string, newProgress: number) => {
    const updatedItems = workItems.map(item =>
      item.id === id ? { ...item, progress: newProgress } : item
    );
    
    setWorkItems(updatedItems);
    saveProgress(updatedItems); // 儲存到手機
  };

  return (
    <View style={styles.container}>
      <Text style={styles.title}>工項進度管理</Text>
      <Text style={styles.subtitle}>點擊下方百分比可更新進度（已自動儲存）</Text>

      <ScrollView style={styles.list}>
        {workItems.map((item) => (
          <View key={item.id} style={styles.card}>
            <Text style={styles.workName}>{item.name}</Text>
            <Text style={styles.progressText}>目前進度：{item.progress}%</Text>

            <View style={styles.progressBarBackground}>
              <View style={[styles.progressBarFill, { width: `${item.progress}%` }]} />
            </View>

            <View style={styles.buttonRow}>
              {[0, 25, 50, 75, 100].map((percent) => (
                <TouchableOpacity
                  key={percent}
                  style={styles.percentButton}
                  onPress={() => updateProgress(item.id, percent)}
                >
                  <Text style={styles.buttonText}>{percent}%</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ))}
      </ScrollView>

      <TouchableOpacity 
        style={styles.resetButton}
        onPress={() => {
          Alert.alert('確定要重置所有進度嗎？', '', [
            { text: '取消', style: 'cancel' },
            { 
              text: '確定重置', 
              onPress: () => {
                const resetItems = workItems.map(item => ({ ...item, progress: 0 }));
                setWorkItems(resetItems);
                saveProgress(resetItems);
              } 
            }
          ]);
        }}
      >
        <Text style={styles.resetButtonText}>重置所有進度</Text>
      </TouchableOpacity>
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
    marginBottom: 20,
  },
  list: {
    flex: 1,
  },
  card: {
    backgroundColor: 'white',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
  },
  workName: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1e293b',
  },
  progressText: {
    fontSize: 16,
    marginTop: 8,
    color: '#334155',
  },
  progressBarBackground: {
    height: 10,
    backgroundColor: '#e2e8f0',
    borderRadius: 5,
    marginTop: 10,
  },
  progressBarFill: {
    height: 10,
    backgroundColor: '#2563eb',
    borderRadius: 5,
  },
  buttonRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 16,
  },
  percentButton: {
    backgroundColor: '#e0f2fe',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  buttonText: {
    color: '#0369a1',
    fontWeight: '600',
  },
  resetButton: {
    backgroundColor: '#fee2e2',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 10,
  },
  resetButtonText: {
    color: '#dc2626',
    fontWeight: '600',
  },
});