import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import {
  requestPhotoLibraryWritePermissionAsync,
  savePhotoToLibraryAsync,
} from '@/lib/photoLibrary';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  FlatList,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  GestureHandlerRootView,
  PinchGestureHandler,
  State,
} from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FastInputPanel } from '@/components/FastInputPanel';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AppTheme, AppThemeHex, colorWithAlpha } from '@/constants/app-theme';
import { getLocalDateString } from '@/lib/dateUtils';
import { cleanupUnreferencedManagedMediaFiles, currentMediaUri } from '@/lib/persistentFiles';
import { loadSitePresets, type SitePresetCategory } from '@/lib/sitePresets';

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
  /** 使用者後續補充的備註 */
  note?: string;
};

const CATEGORIES = ['未分類', '缺失', '現場狀況', '材料到料', '其他'];

const CATEGORY_COLORS: Record<string, { bg: string, text: string, border: string }> = {
  '未分類': { bg: AppThemeHex.inset, text: AppThemeHex.textSecondary, border: AppThemeHex.borderMuted },
  '安全': { bg: AppTheme.successSoft, text: AppTheme.success, border: AppTheme.success },
  '缺失': { bg: AppTheme.dangerSoft, text: AppTheme.danger, border: AppTheme.danger },
  '現場狀況': { bg: AppTheme.accentMuted, text: AppTheme.accent, border: AppTheme.accent },
  '材料到料': { bg: colorWithAlpha(AppTheme.tagPalette[1], 0.14), text: AppTheme.tagPalette[1], border: AppTheme.tagPalette[1] },
  '其他': { bg: AppThemeHex.inset, text: AppThemeHex.textMuted, border: AppThemeHex.borderMuted },
  '全部': { bg: AppTheme.primaryFill, text: AppTheme.textOnPrimary, border: AppTheme.accent }
};

/** 組成可搜尋文字（日期、專案、描述、工項、樓層、分類、備註、照片說明等） */
function buildReportSearchBlob(r: Report): string {
  const photoTexts = (r.photoItems || []).map((p) => p.text || '').join(' ');
  return [
    r.date,
    r.projectName,
    r.description,
    r.workItem,
    r.floorWorkItem,
    r.floorNumber,
    r.workers,
    r.category,
    r.note,
    photoTexts,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function getCategoryColors(category?: string) {
  return CATEGORY_COLORS[category || '未分類'] || CATEGORY_COLORS['其他'];
}

function getReportSummary(r: Report): string {
  const textParts = [r.floorWorkItem, r.workItem, r.description]
    .map((value) => value?.trim())
    .filter((value): value is string => Boolean(value));

  return [...new Set(textParts)].join(' ');
}

/** 詳細模式：編輯歷史紀錄 */
function EditReportModal({
  visible,
  report,
  onClose,
  onSave,
}: {
  visible: boolean;
  report: Report | null;
  onClose: () => void;
  onSave: (updated: Report) => void;
}) {
  const [date, setDate] = useState('');
  const [floorNumber, setFloorNumber] = useState('');
  const [titleText, setTitleText] = useState('');
  const [workers, setWorkers] = useState('');
  const [note, setNote] = useState('');
  const [category, setCategory] = useState('未分類');

  useEffect(() => {
    if (!visible || !report) return;
    setDate(report.date || getLocalDateString(new Date()));
    setFloorNumber(report.floorNumber || '');
    setTitleText(report.floorWorkItem || report.workItem || '');
    setWorkers(report.workers || '');
    setNote(report.note || '');
    setCategory(report.category || '未分類');
  }, [visible, report]);

  const handleSave = () => {
    if (!report) return;
    const trimmedDate = date.trim();
    if (!trimmedDate) {
      Alert.alert('請填寫日期', '日期不能是空白');
      return;
    }

    onSave({
      ...report,
      date: trimmedDate,
      // 專案／標題、說明、照片說明不在此編輯，保留原值
      floorNumber: floorNumber.trim(),
      floorWorkItem: titleText.trim(),
      workItem: titleText.trim() || report.workItem,
      workers: workers.trim(),
      note: note.trim(),
      category: category || '未分類',
    });
  };

  return (
    <Modal
      visible={visible && !!report}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.editModalRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.editModalSheet}>
          <View style={styles.editModalHeader}>
            <Text style={styles.editModalTitle}>編輯紀錄</Text>
            <TouchableOpacity onPress={onClose} style={styles.editModalCloseBtn} accessibilityLabel="關閉">
              <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.editModalBody}
            contentContainerStyle={{ paddingBottom: 16 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.editFieldLabel}>日期</Text>
            <TextInput
              style={styles.editInput}
              value={date}
              onChangeText={setDate}
              placeholder="例如：2026-08-06"
              placeholderTextColor={AppTheme.textMuted}
              autoCapitalize="none"
            />
            <Text style={styles.editFieldHint}>建議格式 YYYY-MM-DD，與相機回報一致</Text>

            <Text style={styles.editFieldLabel}>樓層</Text>
            <TextInput
              style={styles.editInput}
              value={floorNumber}
              onChangeText={setFloorNumber}
              placeholder="例如：12 或 12F、B1"
              placeholderTextColor={AppTheme.textMuted}
            />

            <Text style={styles.editFieldLabel}>工項／標題文字</Text>
            <TextInput
              style={[styles.editInput, styles.editTextArea]}
              value={titleText}
              onChangeText={setTitleText}
              placeholder="例如：C1-18F 預埋件安裝"
              placeholderTextColor={AppTheme.textMuted}
              multiline
            />

            <Text style={styles.editFieldLabel}>出工人數</Text>
            <TextInput
              style={styles.editInput}
              value={workers}
              onChangeText={setWorkers}
              placeholder="例如：3"
              placeholderTextColor={AppTheme.textMuted}
              keyboardType="default"
            />

            <Text style={styles.editFieldLabel}>備註</Text>
            <TextInput
              style={[styles.editInput, styles.editNoteArea]}
              value={note}
              onChangeText={setNote}
              placeholder="寫下後續追蹤、注意事項…"
              placeholderTextColor={AppTheme.textMuted}
              multiline
              maxLength={1000}
            />

            <Text style={styles.editFieldLabel}>分類</Text>
            <View style={styles.editCatRow}>
              {CATEGORIES.map((cat) => {
                const active = category === cat;
                const categoryColors = getCategoryColors(cat);
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.cardCatChip,
                      active && {
                        backgroundColor: categoryColors.bg,
                        borderColor: categoryColors.border,
                      },
                    ]}
                    onPress={() => setCategory(cat)}
                  >
                    <Text style={[styles.cardCatChipText, active && { color: categoryColors.text }]}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>

          <View style={styles.editModalFooter}>
            <TouchableOpacity style={styles.editCancelBtn} onPress={onClose}>
              <Text style={styles.editCancelBtnText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.editSaveBtn} onPress={handleSave}>
              <Text style={styles.editSaveBtnText}>儲存</Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

export default function HistoryScreen() {
  const insets = useSafeAreaInsets();
  const bottomInset = useIosBottomInset(16);
  const [reports, setReports] = useState<Report[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<string | null>(null);
  const [selectedFilter, setSelectedFilter] = useState<string>('全部');
  const [viewMode, setViewMode] = useState<'detail' | 'list'>('detail');
  const [expandedListIds, setExpandedListIds] = useState<Set<string>>(new Set());
  /** 關鍵字搜尋（空白分隔＝同時符合多個詞） */
  const [searchQuery, setSearchQuery] = useState('');
  const [editingReport, setEditingReport] = useState<Report | null>(null);
  const [showSearchFastInput, setShowSearchFastInput] = useState(false);
  const [searchFastHistory, setSearchFastHistory] = useState<string[]>([]);
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);

  const filteredReports = useMemo(() => {
    let list = reports;

    // 1) 分類篩選
    if (selectedFilter === '未分類') {
      list = list.filter((r) => !r.category || r.category === '未分類');
    } else if (selectedFilter !== '全部') {
      list = list.filter((r) => r.category === selectedFilter);
    }

    // 2) 關鍵字：空白分隔視為 AND（皆須出現）
    const q = searchQuery.trim().toLowerCase();
    if (q) {
      const tokens = q.split(/\s+/).filter(Boolean);
      list = list.filter((r) => {
        const hay = buildReportSearchBlob(r);
        return tokens.every((t) => hay.includes(t));
      });
    }

    return list;
  }, [reports, selectedFilter, searchQuery]);

  const searchActive = searchQuery.trim().length > 0;

  const scale = useRef(new Animated.Value(1)).current;
  const baseScale = useRef(1);
  const lastScale = useRef(1);

  const loadReports = useCallback(async () => {
    try {
      const savedReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
      if (savedReports) {
        const stored: Report[] = JSON.parse(savedReports);
        setReports(stored.map(report => ({
          ...report,
          photoUri: report.photoUri && currentMediaUri(report.photoUri),
          photoItems: report.photoItems?.map(photo => ({ ...photo, uri: currentMediaUri(photo.uri) })),
        })));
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
      loadSitePresets()
        .then(setSiteCategories)
        .catch((e) => console.log('載入快速輸入詞庫失敗', e));
    }, [loadReports])
  );

  const appendSearchFastInput = (text: string) => {
    setSearchFastHistory((prev) => [...prev, searchQuery]);
    setSearchQuery((cur) => {
      const t = String(text || '').trim();
      if (!t) return cur;
      const base = cur.trim();
      return base ? `${base} ${t}` : t;
    });
  };

  const undoSearchFastInput = () => {
    if (searchFastHistory.length === 0) return;
    const prev = [...searchFastHistory];
    const last = prev.pop() ?? '';
    setSearchFastHistory(prev);
    setSearchQuery(last);
  };

  const openSearchFastInput = () => {
    Keyboard.dismiss();
    setSearchFastHistory([]);
    setShowSearchFastInput(true);
  };

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadReports();
    setRefreshing(false);
  }, [loadReports]);

  const toggleListItemExpanded = useCallback((id: string) => {
    setExpandedListIds((currentIds) => {
      const nextIds = new Set(currentIds);
      if (nextIds.has(id)) {
        nextIds.delete(id);
      } else {
        nextIds.add(id);
      }
      return nextIds;
    });
  }, []);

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
        ? `確定刪除這筆回報及其中 ${photoCount} 張照片的連結嗎？其他紀錄共用的照片會保留。`
        : '確定要刪除這筆出工回報紀錄嗎？此動作無法復原。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '刪除',
          style: 'destructive',
          onPress: async () => {
            try {
              const updatedReports = reports.filter((report) => report.id !== id);
              await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updatedReports));
              setReports(updatedReports);

              // A report may share photos with a voice memo. Only reclaim files
              // that are no longer referenced anywhere in persisted app data.
              try {
                await cleanupUnreferencedManagedMediaFiles(urisToDelete);
              } catch (fileErr) {
                console.log('清理未使用回報照片失敗', fileErr);
              }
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

  const updateReport = async (updated: Report) => {
    try {
      const updatedReports = reports.map((r) => (r.id === updated.id ? updated : r));
      setReports(updatedReports);
      await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(updatedReports));
      setEditingReport(null);
    } catch (error) {
      console.log('更新紀錄失敗', error);
      Alert.alert('儲存失敗', '無法更新這筆歷史紀錄，請再試一次');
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
      const writePermissionGranted = await requestPhotoLibraryWritePermissionAsync();
      if (!writePermissionGranted) {
        Alert.alert('需要權限', '請允許存取相簿權限才能儲存照片');
        return;
      }

      for (const uri of urisToSave) {
        await savePhotoToLibraryAsync(uri);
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

  const renderReportContent = (item: Report) => {
    const titleLine = item.floorWorkItem || item.workItem || '';

    return (
      <>
        {titleLine ? (
          <Text style={styles.workContent}>{titleLine}</Text>
        ) : null}

        {item.description ? (
          <Text style={styles.descriptionText}>{item.description}</Text>
        ) : null}

        {item.workers ? (
          <Text style={styles.metaLine}>人員：{item.workers}</Text>
        ) : null}

        {item.note ? (
          <View style={styles.noteBox}>
            <View style={styles.noteHeader}>
              <Ionicons name="document-text-outline" size={14} color={AppTheme.accentSoft} />
              <Text style={styles.noteLabel}>備註</Text>
            </View>
            <Text style={styles.noteText}>{item.note}</Text>
          </View>
        ) : null}

        {item.photoItems && item.photoItems.length > 0 ? (
          <View style={styles.photoContainer}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: 'row', gap: 12 }}>
                {item.photoItems.map((photo, index) => (
                  <View key={index} style={styles.photoWithCaption}>
                    <TouchableOpacity onPress={() => setSelectedPhoto(photo.uri)}>
                      <Image source={{ uri: photo.uri }} style={styles.multiPhoto} />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        ) : item.photoUri ? (
          <TouchableOpacity
            onPress={() => setSelectedPhoto(item.photoUri!)}
            style={styles.photoContainer}
          >
            <Image source={{ uri: item.photoUri }} style={styles.singlePhoto} />
          </TouchableOpacity>
        ) : null}

        <View style={styles.categoryRow}>
          <Text style={styles.categoryLabel}>分類：</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {CATEGORIES.map(cat => {
                const isActive = (item.category === cat) || (!item.category && cat === '未分類');
                const categoryColors = getCategoryColors(cat);
                return (
                  <TouchableOpacity
                    key={cat}
                    style={[
                      styles.cardCatChip,
                      isActive && {
                        backgroundColor: categoryColors.bg,
                        borderColor: categoryColors.border,
                      },
                    ]}
                    onPress={() => updateReportCategory(item.id, cat)}
                  >
                    <Text style={[styles.cardCatChipText, isActive && { color: categoryColors.text }]}>{cat}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </ScrollView>
        </View>

        <View style={styles.actionRow}>
          <TouchableOpacity style={styles.editButton} onPress={() => setEditingReport(item)}>
            <Ionicons name="create-outline" size={14} color={AppTheme.white} />
            <Text style={styles.editButtonText}>編輯</Text>
          </TouchableOpacity>

          {(item.photoItems?.length || item.photoUri) ? (
            <TouchableOpacity style={styles.saveButton} onPress={() => saveAllPhotosToAlbum(item)}>
              <Text style={styles.saveButtonText}>儲存照片</Text>
            </TouchableOpacity>
          ) : null}

          <TouchableOpacity style={styles.deleteButton} onPress={() => deleteReport(item.id)}>
            <Text style={styles.deleteButtonText}>刪除</Text>
          </TouchableOpacity>
        </View>
      </>
    );
  };

  if (reports.length === 0) {
    return (
      <IosScreen>
        <IosNavBar
          title="歷史紀錄"



        />
        <AppEmptyState
          icon="time-outline"
          title="目前還沒有出工回報紀錄"
          message="請到「相機回報」送出第一筆紀錄"
          style={{ flex: 1 }}
        />
      </IosScreen>
    );
  }

  const navSubtitle = searchActive
    ? `搜尋到 ${filteredReports.length} / ${reports.length} 筆`
    : selectedFilter !== '全部'
    ? `${selectedFilter} · ${filteredReports.length} 筆`
    : `共 ${filteredReports.length} 筆`;

  return (
    <IosScreen>
      <IosNavBar
        title="歷史紀錄"
        subtitle={navSubtitle}
      />

      {/* 關鍵字搜尋 + 快速輸入 */}
      <View style={styles.searchBarWrap}>
        <View style={styles.searchRow}>
          <View style={styles.searchBar}>
            <Ionicons name="search-outline" size={18} color={AppTheme.textMuted} />
            <TextInput
              style={styles.searchInput}
              value={searchQuery}
              onChangeText={setSearchQuery}
              placeholder="搜尋關鍵字（專案、描述、樓層、日期…）"
              placeholderTextColor={AppTheme.textDim}
              returnKeyType="search"
              autoCorrect={false}
              autoCapitalize="none"
              clearButtonMode="never"
            />
            {searchActive ? (
              <TouchableOpacity
                onPress={() => setSearchQuery('')}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                accessibilityLabel="清除搜尋"
              >
                <Ionicons name="close-circle" size={18} color={AppTheme.textMuted} />
              </TouchableOpacity>
            ) : null}
          </View>
          <TouchableOpacity
            style={styles.searchFastBtn}
            onPress={openSearchFastInput}
            accessibilityLabel="快速輸入"
          >
            <Ionicons name="flash" size={18} color={AppTheme.accentSoft} />
          </TouchableOpacity>
        </View>
        {searchActive ? (
          <Text style={styles.searchHint}>
            多個詞以空白分隔（須同時符合）· 可搭配下方分類篩選
          </Text>
        ) : null}
      </View>
      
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
            <Ionicons name="list-outline" size={16} color={viewMode === 'list' ? AppTheme.text : AppTheme.textMuted} />
            <Text style={[styles.viewModeToggleText, viewMode === 'list' && styles.viewModeToggleTextActive]}>清單</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.viewModeToggleBtn, viewMode === 'detail' && styles.viewModeToggleBtnActive]}
            onPress={() => setViewMode('detail')}
          >
            <Ionicons name="albums-outline" size={16} color={viewMode === 'detail' ? AppTheme.text : AppTheme.textMuted} />
            <Text style={[styles.viewModeToggleText, viewMode === 'detail' && styles.viewModeToggleTextActive]}>詳細</Text>
          </TouchableOpacity>
        </View>
      </View>

      <FlatList
        data={filteredReports}
        keyExtractor={(item) => item.id}
        contentContainerStyle={{ padding: 16, paddingBottom: bottomInset, flexGrow: 1 }}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={AppTheme.warning} />
        }
        ListEmptyComponent={
          <View style={styles.searchEmpty}>
            <Ionicons name="search-outline" size={40} color={AppTheme.textDim} style={{ marginBottom: 10 }} />
            <Text style={styles.searchEmptyTitle}>
              {searchActive ? '沒有符合關鍵字的紀錄' : '此分類目前沒有紀錄'}
            </Text>
            <Text style={styles.searchEmptySub}>
              {searchActive
                ? `關鍵字「${searchQuery.trim()}」· 可改詞或清除搜尋`
                : '試試切換其他分類，或用上方搜尋'}
            </Text>
            {searchActive ? (
              <TouchableOpacity style={styles.clearSearchBtn} onPress={() => setSearchQuery('')}>
                <Text style={styles.clearSearchBtnText}>清除搜尋</Text>
              </TouchableOpacity>
            ) : null}
          </View>
        }
        renderItem={({ item }) => {
          if (viewMode === 'list') {
            const expanded = expandedListIds.has(item.id);
            const categoryColors = getCategoryColors(item.category);
            const summary = getReportSummary(item);
            return (
              <View style={styles.listCard}>
                <TouchableOpacity
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ expanded }}
                onPress={() => toggleListItemExpanded(item.id)}
              >
                <View style={styles.listCardHeader}>
                  <View style={[styles.listCardStatusBadge, { backgroundColor: categoryColors.bg }]}>
                    <Text style={[styles.listCardStatusText, { color: categoryColors.text }]}>{item.category || '未分類'}</Text>
                  </View>
                  <Text style={styles.listCardDate}>{item.date || ''}</Text>
                  <Ionicons
                    name={expanded ? 'chevron-up-outline' : 'chevron-down-outline'}
                    size={18}
                    color={AppTheme.textMuted}
                    style={styles.listCardChevron}
                  />
                </View>
                {summary && !expanded ? (
                  <Text style={styles.listCardDesc} numberOfLines={3}>
                    {summary}
                  </Text>
                ) : null}
                </TouchableOpacity>
                {expanded ? (
                  <View style={styles.listCardExpanded}>
                    {renderReportContent(item)}
                  </View>
                ) : null}
              </View>
            );
          }
          const titleLine = item.floorWorkItem || item.workItem || '';
          return (
          <View style={styles.card}>
            <View style={styles.topInfo}>
              <Text style={styles.dateText}>{item.date || ''}</Text>
            </View>

            {titleLine ? (
              <Text style={styles.workContent}>{titleLine}</Text>
            ) : null}

            {item.description ? (
              <Text style={styles.descriptionText}>{item.description}</Text>
            ) : null}

            {item.workers ? (
              <Text style={styles.metaLine}>出工：{item.workers}</Text>
            ) : null}

            {item.note ? (
              <View style={styles.noteBox}>
                <View style={styles.noteHeader}>
                  <Ionicons name="document-text-outline" size={14} color={AppTheme.accentSoft} />
                  <Text style={styles.noteLabel}>備註</Text>
                </View>
                <Text style={styles.noteText}>{item.note}</Text>
              </View>
            ) : null}

            {item.photoItems && item.photoItems.length > 0 ? (
              <View style={styles.photoContainer}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                  <View style={{ flexDirection: 'row', gap: 12 }}>
                    {item.photoItems.map((photo, index) => (
                      <View key={index} style={styles.photoWithCaption}>
                        <TouchableOpacity onPress={() => setSelectedPhoto(photo.uri)}>
                          <Image source={{ uri: photo.uri }} style={styles.multiPhoto} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                </ScrollView>
              </View>
            ) : item.photoUri ? (
              <TouchableOpacity
                onPress={() => setSelectedPhoto(item.photoUri!)}
                style={styles.photoContainer}
              >
                <Image source={{ uri: item.photoUri }} style={styles.singlePhoto} />
              </TouchableOpacity>
            ) : null}

            <View style={styles.categoryRow}>
              <Text style={styles.categoryLabel}>分類：</Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  {CATEGORIES.map(cat => {
                    const isActive = (item.category === cat) || (!item.category && cat === '未分類');
                    const categoryColors = getCategoryColors(cat);
                    return (
                      <TouchableOpacity
                        key={cat}
                        style={[
                          styles.cardCatChip,
                          isActive && {
                            backgroundColor: categoryColors.bg,
                            borderColor: categoryColors.border,
                          },
                        ]}
                        onPress={() => updateReportCategory(item.id, cat)}
                      >
                        <Text style={[styles.cardCatChipText, isActive && { color: categoryColors.text }]}>{cat}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </ScrollView>
            </View>

            <View style={styles.actionRow}>
              <TouchableOpacity
                style={styles.editButton}
                onPress={() => setEditingReport(item)}
              >
                <Ionicons name="create-outline" size={14} color={AppTheme.white} />
                <Text style={styles.editButtonText}>編輯</Text>
              </TouchableOpacity>

              {(item.photoItems?.length || item.photoUri) ? (
                <TouchableOpacity
                  style={styles.saveButton}
                  onPress={() => saveAllPhotosToAlbum(item)}
                >
                  <Text style={styles.saveButtonText}>儲存照片</Text>
                </TouchableOpacity>
              ) : null}

              <TouchableOpacity
                style={styles.deleteButton}
                onPress={() => deleteReport(item.id)}
              >
                <Text style={styles.deleteButtonText}>刪除</Text>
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

      <EditReportModal
        visible={!!editingReport}
        report={editingReport}
        onClose={() => setEditingReport(null)}
        onSave={updateReport}
      />

      {/* 搜尋列：快速輸入 */}
      <Modal
        visible={showSearchFastInput}
        animationType="slide"
        transparent
        onRequestClose={() => setShowSearchFastInput(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.fastModalOverlay}
        >
          <View style={styles.fastModalContent}>
            <View style={styles.fastModalHeader}>
              <TouchableOpacity
                onPress={undoSearchFastInput}
                style={[
                  styles.fastModalUndo,
                  { opacity: searchFastHistory.length > 0 ? 1 : 0.4 },
                ]}
                disabled={searchFastHistory.length === 0}
                accessibilityLabel="上一動"
              >
                <Ionicons name="arrow-undo" size={22} color={AppTheme.accentSoft} />
              </TouchableOpacity>
              <Text style={styles.fastModalTitle}>快速輸入搜尋</Text>
              <TouchableOpacity
                onPress={() => setShowSearchFastInput(false)}
                style={styles.fastModalClose}
                accessibilityLabel="關閉"
              >
                <Ionicons name="close" size={24} color={AppTheme.text} />
              </TouchableOpacity>
            </View>
            <View style={styles.fastModalPreview}>
              <TextInput
                style={styles.fastModalPreviewInput}
                value={searchQuery}
                onChangeText={setSearchQuery}
                multiline
                placeholder="點選下方標籤加入搜尋關鍵字…"
                placeholderTextColor={AppTheme.textMuted}
              />
            </View>
            <View style={{ flex: 1 }}>
              <FastInputPanel
                siteCategories={siteCategories}
                onAppend={appendSearchFastInput}
                onToggleCategory={(catId) => {
                  setSiteCategories((prev) =>
                    prev.map((c) =>
                      c.id === catId ? { ...c, visible: c.visible === false } : c
                    )
                  );
                }}
                onUpdateCategories={setSiteCategories}
                currentText={searchQuery}
                projectName=""
                onSelectProject={() => {}}
                defaultFloor="12"
                rememberLastFloor
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: AppTheme.card,
    padding: 12,
    borderRadius: 10,
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colorWithAlpha(AppTheme.border, 0.35),
  },
  topInfo: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 4,
  },
  dateText: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    marginBottom: 0,
  },
  projectName: {
    fontSize: 18,
    fontWeight: '700',
    color: AppTheme.text,
  },
  cardTopRight: {
    alignItems: 'flex-end',
    gap: 6,
    marginLeft: 8,
  },
  floorInfo: {
    fontSize: 15,
    fontWeight: '600',
    color: AppTheme.accentSoft,
  },
  editIconBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 18,
    backgroundColor: AppTheme.panelDeep,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  workContent: {
    fontSize: 15,
    color: AppTheme.text,
    lineHeight: 21,
    marginBottom: 4,
    fontWeight: '600',
  },
  descriptionText: {
    fontSize: 13,
    color: AppTheme.textSecondary,
    lineHeight: 18,
    marginBottom: 4,
  },
  metaLine: {
    fontSize: 13,
    color: AppTheme.textMuted,
    marginBottom: 4,
    fontWeight: '500',
  },
  noteBox: {
    backgroundColor: AppTheme.panelDeep,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
    padding: 8,
    marginBottom: 6,
  },
  noteHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  noteLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: AppTheme.accentSoft,
  },
  noteText: {
    fontSize: 13,
    color: AppTheme.text,
    lineHeight: 18,
  },
  photoWithCaption: {
    width: 180,
  },
  photoCaption: {
    marginTop: 6,
    fontSize: 12,
    color: AppTheme.textSecondary,
    lineHeight: 16,
  },
  photoContainer: {
    marginTop: 4,
    marginBottom: 6,
  },
  editButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: AppTheme.accentDeep,
    paddingVertical: 7,
    borderRadius: 7,
  },
  editButtonText: {
    color: AppTheme.white,
    fontSize: 13,
    fontWeight: '600',
  },
  editModalRoot: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
  },
  editModalSheet: {
    backgroundColor: AppTheme.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '92%',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  editModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  editModalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: AppTheme.text,
  },
  editModalCloseBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editModalBody: {
    paddingHorizontal: 16,
    paddingTop: 8,
  },
  editFieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.textSecondary,
    marginTop: 14,
    marginBottom: 8,
  },
  editFieldHint: {
    fontSize: 11,
    color: AppTheme.textMuted,
    marginTop: 4,
  },
  editInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 14,
    minHeight: 44,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '500',
  },
  editTextArea: {
    minHeight: 72,
    textAlignVertical: 'top',
    paddingTop: 12,
    paddingBottom: 12,
  },
  editNoteArea: {
    minHeight: 72,
    textAlignVertical: 'top',
    paddingTop: 12,
    paddingBottom: 12,
  },
  editCatRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  editPhotoRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 10,
  },
  editPhotoThumb: {
    width: 56,
    height: 56,
    borderRadius: 8,
    backgroundColor: AppTheme.border,
  },
  editPhotoCaption: {
    flex: 1,
    minHeight: 56,
    textAlignVertical: 'top',
    paddingTop: 10,
  },
  editModalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: Platform.OS === 'ios' ? 20 : 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  editCancelBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  editCancelBtnText: {
    color: AppTheme.textSecondary,
    fontSize: 15,
    fontWeight: '700',
  },
  editSaveBtn: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentDeep,
  },
  editSaveBtnText: {
    color: AppTheme.white,
    fontSize: 15,
    fontWeight: '700',
  },

  singlePhoto: {
    width: '100%',
    height: 150,
    borderRadius: 10,
  },
  multiPhoto: {
    width: 180,
    height: 130,
    borderRadius: 10,
  },
  photoHint: {
    color: AppTheme.textMuted,
    fontSize: 12,
    marginTop: 8,
  },
  searchBarWrap: {
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 4,
  },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: AppTheme.panelDeep,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
    borderRadius: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  searchInput: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 15,
    paddingVertical: 10,
  },
  searchFastBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.panelDeep,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
  },
  searchHint: {
    marginTop: 6,
    fontSize: 11,
    color: AppTheme.textMuted,
    lineHeight: 15,
  },
  fastModalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
  },
  fastModalContent: {
    backgroundColor: AppTheme.bg,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: '78%',
  },
  fastModalHeader: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
    position: 'relative',
  },
  fastModalTitle: {
    color: AppTheme.text,
    fontSize: 17,
    fontWeight: '700',
  },
  fastModalUndo: {
    position: 'absolute',
    left: 16,
    top: 14,
    padding: 4,
  },
  fastModalClose: {
    position: 'absolute',
    right: 16,
    top: 14,
    padding: 4,
  },
  fastModalPreview: {
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  fastModalPreviewInput: {
    minHeight: 72,
    textAlignVertical: 'top',
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderColor: AppTheme.border,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
  },
  searchEmpty: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 48,
    paddingHorizontal: 24,
  },
  searchEmptyTitle: {
    color: AppTheme.textSecondary,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    marginBottom: 6,
  },
  searchEmptySub: {
    color: AppTheme.textMuted,
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 20,
  },
  clearSearchBtn: {
    marginTop: 16,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: AppTheme.accentDeep,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
  },
  clearSearchBtnText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '700',
  },
  filterContainer: {
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: AppTheme.card,
  },
  filterScroll: {
    paddingHorizontal: 16,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: AppTheme.panelDeep,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
  },
  filterChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentStrong,
  },
  filterChipText: {
    color: AppTheme.textMuted,
    fontSize: 14,
    fontWeight: '600',
  },
  filterChipTextActive: {
    color: AppTheme.white,
  },
  categoryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    marginBottom: 4,
  },
  categoryLabel: {
    color: AppTheme.textMuted,
    fontSize: 13,
    fontWeight: '600',
    marginRight: 8,
  },
  cardCatChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 16,
    backgroundColor: AppTheme.panelDeep,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
  },
  cardCatChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentBorder,
  },
  cardCatChipText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  cardCatChipTextActive: {
    color: AppTheme.textOnAccent,
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginTop: 4,
  },
  saveButton: {
    flex: 1,
    backgroundColor: AppTheme.accentStrong,
    paddingVertical: 7,
    borderRadius: 7,
    alignItems: 'center',
  },
  saveButtonText: {
    color: 'white',
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButton: {
    flex: 1,
    backgroundColor: 'transparent',
    borderWidth: 1,
    borderColor: AppTheme.danger,
    paddingVertical: 7,
    borderRadius: 7,
    alignItems: 'center',
  },
  deleteButtonText: {
    color: AppTheme.danger,
    fontSize: 13,
    fontWeight: '600',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
    backgroundColor: AppTheme.bg,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: AppTheme.textSecondary,
    marginBottom: 8,
  },
  emptySubText: {
    fontSize: 14,
    color: AppTheme.textMuted,
    textAlign: 'center',
  },
  photoModal: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.95),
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
    color: AppTheme.textSecondary,
    marginTop: 16,
    fontSize: 15,
    position: 'absolute',
    bottom: 40,
  },
  closeButton: {
    position: 'absolute',
    top: 50,
    right: 20,
    width: 44,
    height: 44,
    borderRadius: 20,
    backgroundColor: 'rgba(255, 255, 255, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 10,
  },
  closeButtonText: {
    color: AppTheme.text,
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
    color: AppTheme.text,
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
    backgroundColor: AppTheme.panelDeep,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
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
    backgroundColor: AppTheme.borderMuted,
  },
  viewModeToggleText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  viewModeToggleTextActive: {
    color: AppTheme.text,
  },
  listCard: {
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    padding: 12,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  listCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  listCardChevron: {
    marginLeft: 'auto',
  },
  listCardStatusBadge: {
    backgroundColor: AppTheme.border,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    marginRight: 8,
  },
  listCardStatusText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
  },
  listCardDate: {
    color: AppTheme.textMuted,
    fontSize: 12,
  },
  listCardDesc: {
    color: AppTheme.text,
    fontSize: 14,
    lineHeight: 20,
  },
  listCardExpanded: {
    borderTopWidth: 1,
    borderTopColor: AppTheme.borderMuted,
    marginTop: 12,
    paddingTop: 12,
    gap: 6,
  },
  listCardMeta: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    lineHeight: 18,
  },
  listCardNote: {
    color: AppTheme.text,
    fontSize: 13,
    lineHeight: 19,
  },
});
