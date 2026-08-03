import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { File } from 'expo-file-system';
import * as MediaLibrary from 'expo-media-library';
import React, { useCallback, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Image,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View
} from 'react-native';
import {
  GestureHandlerRootView,
  PinchGestureHandler,
  State,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';

const REPORTS_STORAGE_KEY = 'dailyReports';

type PhotoItem = {
  uri: string;
  text: string;
};

type Report = {
  id: string;
  workItem?: string;
  workers?: string;
  description?: string;
  date: string;
  photoUri?: string;
  photoItems?: PhotoItem[];
  floorNumber?: string;
  projectName?: string;
  floorWorkItem?: string;
  category?: string;
};

const CATEGORIES = ['未分類', '缺失', '現場狀況', '材料到料', '其他'];

const CATEGORY_COLORS: Record<string, { bg: string, text: string, border: string }> = {
  '未分類': { bg: '#2b3626', text: '#8bc371', border: '#405238' },
  '安全': { bg: '#2b3626', text: '#8bc371', border: '#405238' },
  '缺失': { bg: '#3d2626', text: '#e67373', border: '#5c3838' },
  '現場狀況': { bg: '#4a382c', text: '#e0b27a', border: '#a8733d' },
  '材料到料': { bg: '#26333d', text: '#73a7e6', border: '#384d5c' },
  '其他': { bg: '#302d2b', text: '#a39991', border: '#474340' },
  '全部': { bg: '#a8733d', text: '#fff', border: '#a8733d' }
};

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const bottomInset = useIosBottomInset(16);
  const [reports, setReports] = useState<Report[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<string>('全部');
  const [viewMode, setViewMode] = useState<'detail' | 'list'>('detail');

  const filteredReports = reports.filter(r => {
    if (selectedFilter === '全部') return true;
    if (selectedFilter === '未分類') return !r.category || r.category === '未分類';
    return r.category === selectedFilter;
  });

  const scale = useRef(new Animated.Value(1)).current;
  const baseScale = useRef(1);
  const lastScale = useRef(1);

  const loadReports = useCallback(async () => {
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
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadReports();
    }, [loadReports])
  );

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadReports();
    setRefreshing(false);
  }, [loadReports]);

  const deleteReport = (id: string) => {
    const target = reports.find((r) => r.id === id);
    const urisToDelete =
      target?.photoItems && target.photoItems.length > 0
        ? target.photoItems.map((p) => p.uri)
        : target?.photoUri
        ? [target.photoUri]
        : [];
    const photoCount = urisToDelete.length;

    Alert.alert(
      '刪除確認',
      photoCount > 0
        ? `確定要刪除這筆出工回報紀錄嗎？\n將同時刪除 ${photoCount} 張照片檔案，此動作無法復原。`
        : '確定要刪除這筆出工回報紀錄嗎？此動作無法復原。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '刪除',
          style: 'destructive',
          onPress: async () => {
            try {
              for (const uri of urisToDelete) {
                try {
                  const f = new File(uri);
                  if (f.exists) {
                    f.delete();
                  }
                } catch (fileErr) {
                  console.log(`刪除照片檔案失敗: ${uri}`, fileErr);
                }
              }

              const updatedReports = reports.filter((report) => report.id !== id);
              setReports(updatedReports);
              await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updatedReports));
            } catch (error) {
              console.log('刪除紀錄失敗', error);
              Alert.alert('錯誤', '無法刪除紀錄');
            }
          },
        },
      ]
    );
  };

  const updateReportCategory = async (id: string, newCategory: string) => {
    try {
      const updatedReports = reports.map(r => r.id === id ? { ...r, category: newCategory } : r);
      setReports(updatedReports);
      await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updatedReports));
    } catch (error) {
      console.log('更新分類失敗', error);
    }
  };

  const saveAllPhotosToAlbum = async (report: Report) => {
    const urisToSave = report.photoItems && report.photoItems.length > 0 
      ? report.photoItems.map(p => p.uri) 
      : (report.photoUri ? [report.photoUri] : []);

    if (urisToSave.length === 0) {
      Alert.alert('沒有照片', '此筆紀錄沒有照片可以儲存');
      return;
    }

    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('需要權限', '請允許存取相簿權限才能儲存照片');
        return;
      }

      for (const uri of urisToSave) {
        await MediaLibrary.saveToLibraryAsync(uri);
      }
      
      Alert.alert('儲存成功', `已成功將 ${urisToSave.length} 張照片儲存到相簿！`);
    } catch (error) {
      console.log('儲存照片失敗', error);
      Alert.alert('儲存失敗', '無法儲存照片到相簿');
    }
  };

  const closePhotoModal = () => {
    setSelectedPhoto(null);
    scale.setValue(1);
    baseScale.current = 1;
    lastScale.current = 1;
  };

  const onPinchEvent = Animated.event(
    [{ nativeEvent: { scale: scale } }],
    { useNativeDriver: true }
  );

  const onPinchStateChange = (event: any) => {
    if (event.nativeEvent.state === State.ACTIVE) {
      baseScale.current = lastScale.current;
    } else if (event.nativeEvent.state === State.END) {
      const finalScale = Math.max(1, Math.min(4, lastScale.current * event.nativeEvent.scale));
      lastScale.current = finalScale;
      scale.setValue(finalScale);
    }
  };

  if (reports.length === 0) {
    return (
      <IosScreen>
        <IosNavBar
          title="歷史紀錄"



        />
        <View style={styles.emptyContainer}>
          <Ionicons name="time-outline" size={48} color="#6b5744" style={{ marginBottom: 12 }} />
          <Text style={styles.emptyText}>目前還沒有出工回報紀錄</Text>
          <Text style={styles.emptySubText}>請到「相機回報」分頁送出第一筆紀錄</Text>
        </View>
      </IosScreen>
    );
  }

  return (
    <IosScreen>
      <IosNavBar
        title="歷史紀錄"
        subtitle={`共 ${filteredReports.length} 筆`}
      />
      
      <View style={styles.filterContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterScroll}>
          {['全部', ...CATEGORIES].map(cat => {
            const isActive = selectedFilter === cat;
            const catColors = CATEGORY_COLORS[cat] || CATEGORY_COLORS['其他'];
            return (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.filterChip, 
                  isActive && { backgroundColor: catColors.bg, borderColor: catColors.border }
                ]}
                onPress={() => setSelectedFilter(cat)}
              >
                <Text style={[
                  styles.filterChipText, 
                  isActive && { color: catColors.text }
                ]}>{cat}</Text>
              </TouchableOpacity>
            )
          })}
        </ScrollView>
      </View>

      <View style={styles.viewModeRow}>
        <View style={{ flex: 1 }} />
        <View style={styles.viewModeToggleGroup}>
          <TouchableOpacity
            style={[styles.viewModeToggleBtn, viewMode === 'list' && styles.viewModeToggleBtnActive]}
            onPress={() => setViewMode('list')}
          >
            <Ionicons name="list-outline" size={16} color={viewMode === 'list' ? '#f7f0e8' : '#9a8778'} />
            <Text style={[styles.viewModeToggleText, viewMode === 'list' && styles.viewModeToggleTextActive]}>清單</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewModeToggleBtn, viewMode === 'detail' && styles.viewModeToggleBtnActive]}
            onPress={() => setViewMode('detail')}
          >
            <Ionicons name="albums-outline" size={16} color={viewMode === 'detail' ? '#f7f0e8' : '#9a8778'} />
            <Text style={[styles.viewModeToggleText, viewMode === 'detail' && styles.viewModeToggleTextActive]}>詳細</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={filteredReports}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }}
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor="#d4a25a" />
        }
        renderItem={({ item }) => {
          if (viewMode === 'list') {
            return (
              <View style={styles.listCard}>
                <View style={styles.listCardHeader}>
                  <View style={[styles.listCardStatusBadge, { backgroundColor: (CATEGORY_COLORS[item.category || '安全'] || CATEGORY_COLORS['其他']).bg }]}>
                    <Text style={[styles.listCardStatusText, { color: (CATEGORY_COLORS[item.category || '安全'] || CATEGORY_COLORS['其他']).text }]}>{item.category || '未分類'}</Text>
                  </View>
                  <Text style={styles.listCardDate}>{item.date || ''}</Text>
                </View>
                {(item.floorWorkItem || item.workItem || item.description) && (
                  <Text style={styles.listCardDesc} numberOfLines={3}>
                    {[item.floorWorkItem, item.workItem, item.description].filter(Boolean).join(' ')}
                  </Text>
                )}
              </View>
            );
          }
          return (
          <View style={styles.card}>
            <View style={styles.topInfo}>
              <View style={{ flex: 1 }}>
                <Text style={styles.dateText}>{item.date || ''}</Text>
                <Text style={styles.projectName}>
                  {item.projectName || '未填寫專案'}
                </Text>
              </View>
              {(item.floorNumber || item.floorWorkItem) && (() => {
                const firstSegment = item.floorWorkItem?.split(' ')[0] || '';
                const hasFloorInSegment = /\d+\s*F/i.test(firstSegment);
                const floorNumberText = item.floorNumber && !hasFloorInSegment
                  ? `${item.floorNumber}F`
                  : '';
                return (
                  <Text style={styles.floorInfo}>
                    {firstSegment} {floorNumberText}
                  </Text>
                );
              })()}
            </View>

            {(item.floorWorkItem || item.workItem) && (
              <Text style={styles.workContent}>
                {item.floorWorkItem || item.workItem}
              </Text>
            )}

            {item.photoItems && item.photoItems.length > 0 ? (
              <View style={styles.photoContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    {item.photoItems.map((photo, index) => (
                      <TouchableOpacity 
                        key={index}
                        onPress={() => setSelectedPhoto(photo.uri)}
                      >
                        <Image source={{ uri: photo.uri }} style={styles.multiPhoto} />
                      </TouchableOpacity>
                    ))}
                  </View>
                </ScrollView>
                <Text style={styles.photoHint}>左右滑動可查看 {item.photoItems.length} 張照片，點擊可放大</Text>
              </View>
            ) : item.photoUri ? (
              <TouchableOpacity 
                onPress={() => setSelectedPhoto(item.photoUri!)}
                style={styles.photoContainer}
              >
                <Image source={{ uri: item.photoUri }} style={styles.singlePhoto} />
                <Text style={styles.photoHint}>點擊查看大圖</Text>
              </TouchableOpacity>
            ) : null}

            <View style={styles.categoryRow}>
              <Text style={styles.categoryLabel}>分類：</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {CATEGORIES.map(cat => {
                    const isActive = (item.category === cat) || (!item.category && cat === '未分類');
                    return (
                      <TouchableOpacity
                        key={cat}
                        style={[styles.cardCatChip, isActive && styles.cardCatChipActive]}
                        onPress={() => updateReportCategory(item.id, cat)}
                      >
                        <Text style={[styles.cardCatChipText, isActive && styles.cardCatChipTextActive]}>{cat}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>

            <View style={styles.actionRow}>
              {(item.photoItems?.length || item.photoUri) ? (
                <TouchableOpacity 
                  style={styles.saveButton}
                  onPress={() => saveAllPhotosToAlbum(item)}
                >
                  <Text style={styles.saveButtonText}>儲存照片</Text>
                </TouchableOpacity>
              ) : <View style={{ flex: 1 }} />}

              <TouchableOpacity 
                style={styles.deleteButton}
                onPress={() => deleteReport(item.id)}
              >
                <Text style={styles.deleteButtonText}>刪除紀錄</Text>
              </TouchableOpacity>
            </View>
          </View>
          );
        }}
      />

      {selectedPhoto && (
        <GestureHandlerRootView style={StyleSheet.absoluteFill} pointerEvents="box-none">
          <View style={styles.photoModal}>
            <PinchGestureHandler
              onGestureEvent={onPinchEvent}
              onHandlerStateChange={onPinchStateChange}
            >
              <Animated.View
                style={styles.photoModalInner}
                collapsable={false}
              >
                <Animated.Image
                  source={{ uri: selectedPhoto }}
                  style={[
                    styles.fullPhoto,
                    { transform: [{ scale: scale }] },
                  ]}
                  resizeMode="contain"
                />
              </Animated.View>
            </PinchGestureHandler>

            {lastScale.current !== 1 && (
              <TouchableOpacity
                style={styles.resetZoomButton}
                onPress={() => {
                  Animated.spring(scale, {
                    toValue: 1,
                    useNativeDriver: true,
                  }).start();
                  lastScale.current = 1;
                  baseScale.current = 1;
                }}
              >
                <Text style={styles.resetZoomText}>重置縮放</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              style={[styles.closeButton, { top: insets.top + 12 }]}
              onPress={closePhotoModal}
            >
              <Text style={styles.closeButtonText}>✕</Text>
            </TouchableOpacity>

            <Text style={[styles.closeHint, { bottom: Math.max(insets.bottom, 16) }]}>雙指可縮放 · 點擊 ✕ 關閉</Text>
          </View>
        </GestureHandlerRootView>
      )}
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#2a1f18',
    padding: 16,
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(84, 84, 88, 0.35)',
  },
  topInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 8,
  },
  dateText: {
    color: '#c4b0a0',
    fontSize: 13,
    marginBottom: 4,
  },
  projectName: {
    fontSize: 18,
    fontWeight: '700',
    color: '#f7f0e8',
  },
  floorInfo: {
    fontSize: 15,
    fontWeight: '600',
    color: '#e0b27a',
    marginLeft: 8,
  },
  workContent: {
    fontSize: 16,
    color: '#f7f0e8',
    lineHeight: 24,
    marginBottom: 12,
  },
  photoContainer: {
    marginTop: 8,
    marginBottom: 12,
  },
  singlePhoto: {
    width: '100%',
    height: 180,
    borderRadius: 10,
  },
  multiPhoto: {
    width: 220,
    height: 160,
    borderRadius: 10,
  },
  photoHint: {
    color: '#9a8778',
    fontSize: 12,
    marginTop: 8,
  },
  filterContainer: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#2a1f18',
  },
  filterScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#1c140f',
    borderWidth: 1,
    borderColor: '#3a2b21',
  },
  filterChipActive: {
    backgroundColor: '#a8733d',
    borderColor: '#a8733d',
  },
  filterChipText: {
    color: '#9a8778',
    fontSize: 14,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: '#fff',
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 8,
  },
  categoryLabel: {
    color: '#9a8778',
    fontSize: 14,
    fontWeight: '600',
    marginRight: 8,
  },
  cardCatChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: '#1c140f',
    borderWidth: 1,
    borderColor: '#3a2b21',
  },
  cardCatChipActive: {
    backgroundColor: '#e0b27a',
    borderColor: '#e0b27a',
  },
  cardCatChipText: {
    color: '#9a8778',
    fontSize: 13,
    fontWeight: '600',
  },
  cardCatChipTextActive: {
    color: '#2a1f18',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 12,
    marginTop: 8,
  },
  saveButton: {
    flex: 1,
    backgroundColor: '#a8733d',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 15,
    fontWeight: '600',
  },
  deleteButton: {
    flex: 1,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: '#ef4444',
    paddingVertical: 10,
    borderRadius: 8,
    alignItems: 'center',
  },
  deleteButtonText: {
    color: '#ef4444',
    fontSize: 15,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: '#17110d',
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#c4b0a0',
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: '#9a8778',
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
  photoModalInner: {
    width: '100%',
    height: '100%',
    justifyContent: 'center',
    alignItems: 'center',
  },
  fullPhoto: {
    width: '96%',
    height: '80%',
  },
  closeHint: {
    color: '#c4b0a0',
    marginTop: 16,
    fontSize: 15,
    position: 'absolute',
    bottom: 40,
  },
  closeButton: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  closeButtonText: {
    color: '#f7f0e8',
    fontSize: 22,
    fontWeight: '700',
    lineHeight: 24,
  },
  resetZoomButton: {
    position: 'absolute',
    bottom: 80,
    alignSelf: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    zIndex: 10,
  },
  resetZoomText: {
    color: '#f7f0e8',
    fontSize: 14,
    fontWeight: '600',
  },
  viewModeRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginBottom: 8,
    marginTop: 8,
  },
  viewModeToggleGroup: {
    flexDirection: 'row',
    backgroundColor: '#1c140f',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#3a2b21',
    overflow: 'hidden',
  },
  viewModeToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 4,
  },
  viewModeToggleBtnActive: {
    backgroundColor: '#3a2b21',
  },
  viewModeToggleText: {
    color: '#9a8778',
    fontSize: 12,
    fontWeight: '600',
  },
  viewModeToggleTextActive: {
    color: '#f7f0e8',
  },
  listCard: {
    backgroundColor: '#2a1f18',
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  listCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  listCardStatusBadge: {
    backgroundColor: '#4a382c',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 8,
  },
  listCardStatusText: {
    color: '#e0b27a',
    fontSize: 12,
    fontWeight: '700',
  },
  listCardDate: {
    color: '#a39281',
    fontSize: 12,
  },
  listCardDesc: {
    color: '#f7f0e8',
    fontSize: 14,
    lineHeight: 20,
  },
});