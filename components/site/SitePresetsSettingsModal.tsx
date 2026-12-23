import { SettingGroup } from './TimeOptions';
import { SpacingSwitchRow } from '@/components/site/SpacingSwitchRow';
import { AppSwitch } from '@/components/ui/app-switch';
import { findPresetDropPosition, type DragRowPosition, type DropPosition } from '@/lib/sitePresetOrder';
/**
 * 預設值設定 Modal（相機回報用）：各頁的額外設定（照片浮水印、顯示格式）＋常用偏好（專案、棟別、樓層…）。
 * 項目和選項的新增、修改、刪除、排序都直接在相機回報的畫面上做，這裡不再有「工地詞庫」。
 * 這個檔案也提供共用的 DraggableSettingsRow（長按拖曳排序的列）。
 */
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  type LayoutChangeEvent,
  Modal,
  Platform,
  type StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  Easing,
  LinearTransition,
  measure,
  runOnJS,
  scrollTo,
  type SharedValue,
  useAnimatedRef,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import type { SiteInputPrefs } from '@/lib/siteInputPrefs';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { sortCategories, type SitePresetCategory } from '@/lib/sitePresets';

type SettingsScrollRef = ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
type EditableCategory = SitePresetCategory & { itemKeys: string[] };
type DropIndicator = { index: number; after: boolean } | null;

const rowTransition = LinearTransition.duration(155).easing(Easing.out(Easing.cubic));
const rowSettle = { duration: 120, easing: Easing.out(Easing.cubic) };

function removeEditableItem(category: EditableCategory, index: number): EditableCategory {
  return {
    ...category,
    items: category.items.filter((_, slot) => slot !== index),
    itemKeys: category.itemKeys.filter((_, slot) => slot !== index),
    itemSystems: category.itemSystems?.filter((_, slot) => slot !== index),
  };
}

/**
 * 長按把手才啟動，拖曳座標與邊緣自動捲動皆留在 UI thread。
 * React 只在開始／結束各更新一次，放手時才真正交換陣列位置。
 */

export function DraggableSettingsRow({
  index,
  count,
  estimatedRowHeight,
  positions,
  scrollRef,
  scrollOffset,
  scrollContentHeight,
  onMove,
  onDragActiveChange,
  moveLabel,
  containerStyle,
  rowStyle,
  handleStyle,
  dropIndicator,
  disabled = false,
  accessibleMove = false,
  pressDelay = 180,
  children,
  below,
}: {
  index: number;
  count: number;
  estimatedRowHeight: number;
  positions?: SharedValue<DragRowPosition[]>;
  scrollRef: SettingsScrollRef;
  scrollOffset: SharedValue<number>;
  scrollContentHeight: SharedValue<number>;
  onMove: (from: number, to: number) => void;
  onDragActiveChange: (active: boolean) => void;
  moveLabel: string;
  containerStyle?: StyleProp<ViewStyle>;
  rowStyle?: StyleProp<ViewStyle>;
  handleStyle?: StyleProp<ViewStyle>;
  dropIndicator?: SharedValue<DropIndicator>;
  disabled?: boolean;
  accessibleMove?: boolean;
  pressDelay?: number;
  children: React.ReactNode;
  below?: React.ReactNode;
}) {
  const translateY = useSharedValue(0);
  const dragging = useSharedValue(false);
  const dropPosition = useSharedValue<DropPosition>({ index, shift: 0 });
  const startFingerY = useSharedValue(0);
  const rowPositions = useSharedValue<DragRowPosition[]>([]);
  const [suspendLayout, setSuspendLayout] = useState(false);
  const dragStartScrollOffset = useSharedValue(0);
  const viewportTop = useSharedValue(0);
  const viewportHeight = useSharedValue(0);

  useLayoutEffect(() => {
    translateY.value = 0;
    dragging.value = false;
    setSuspendLayout(false);
  }, [dragging, index, translateY]);

  const notifyDrag = useCallback(
    (active: boolean) => {
      setSuspendLayout(active);
      onDragActiveChange(active);
      if (active) {
        Keyboard.dismiss();
        Haptics.selectionAsync().catch(() => {});
      }
    },
    [onDragActiveChange]
  );

  const commitMove = useCallback(
    (from: number, to: number) => {
      if (from === to) return;
      Haptics.selectionAsync().catch(() => {});
      onMove(from, to);
    },
    [onMove]
  );
  const commitDrop = useCallback((from: number, to: number) => {
    commitMove(from, to);
    onDragActiveChange(false);
  }, [commitMove, onDragActiveChange]);
  const nativeMeasure = Platform.OS !== 'web';

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(count > 1 && !disabled)
        .maxPointers(1)
        .activateAfterLongPress(pressDelay)
        .onBegin((event) => { startFingerY.value = event.absoluteY; })
        .onStart(() => {
          const viewport = nativeMeasure ? measure(scrollRef) : null;
          if (viewport) {
            viewportTop.value = viewport.pageY;
            viewportHeight.value = viewport.height;
          }
          dragStartScrollOffset.value = scrollOffset.value;
          rowPositions.value = positions?.value.slice(0, count) ?? [];
          dropPosition.value = { index, shift: 0 };
          dragging.value = true;
          runOnJS(notifyDrag)(true);
        })
        .onUpdate((event) => {
          let nextScrollOffset = scrollOffset.value;
          const top = viewportTop.value;
          const height = viewportHeight.value;
          const edgeSize = 68;
          const maxScroll = Math.max(0, scrollContentHeight.value - height);

          if (height > 0 && event.absoluteY < top + edgeSize) {
            const strength = Math.max(0, Math.min(1, (top + edgeSize - event.absoluteY) / edgeSize));
            nextScrollOffset = Math.max(0, scrollOffset.value - 14 * strength);
          } else if (height > 0 && event.absoluteY > top + height - edgeSize) {
            const strength = Math.max(
              0,
              Math.min(1, (event.absoluteY - (top + height - edgeSize)) / edgeSize)
            );
            nextScrollOffset = Math.min(maxScroll, scrollOffset.value + 14 * strength);
          }

          if (nextScrollOffset !== scrollOffset.value) {
            scrollOffset.value = nextScrollOffset;
            scrollTo(scrollRef, 0, nextScrollOffset, false);
          }

          const fingerDelta = event.absoluteY - startFingerY.value + (nextScrollOffset - dragStartScrollOffset.value);
          let nextTranslation = fingerDelta;
          const measuredPositions = rowPositions.value;
          const start = measuredPositions?.[index];
          const first = measuredPositions?.[0];
          const last = measuredPositions?.[count - 1];

          if (start && first && last) {
            const minimum = first.y - start.y;
            const maximum = last.y + last.height - (start.y + start.height);
            nextTranslation = Math.max(minimum, Math.min(maximum, nextTranslation));
          } else {
            const minimum = -index * estimatedRowHeight;
            const maximum = (count - index - 1) * estimatedRowHeight;
            nextTranslation = Math.max(minimum, Math.min(maximum, nextTranslation));
          }
          translateY.value = nextTranslation;
          dropPosition.value = findPresetDropPosition(index, count, fingerDelta, estimatedRowHeight, measuredPositions);
          const target = dropPosition.value.index;
          if (dropIndicator) dropIndicator.value = target === index ? null : { index: target, after: target > index };
        })
        .onFinalize((event, success) => {
          if (!dragging.value) return;
          if (dropIndicator) dropIndicator.value = null;
          const target = success ? findPresetDropPosition(index, count,
            event.absoluteY - startFingerY.value + scrollOffset.value - dragStartScrollOffset.value,
            estimatedRowHeight, rowPositions.value) : dropPosition.value;
          const moved = success && target.index !== index;
          translateY.value = withTiming(moved ? target.shift : 0, rowSettle, (finished) => {
            if (!finished) return;
            if (moved) runOnJS(commitDrop)(index, target.index);
            else {
              dragging.value = false;
              runOnJS(notifyDrag)(false);
            }
          });
        }),
    [
      commitDrop,
      count,
      disabled,
      dragStartScrollOffset,
      dragging,
      dropIndicator,
      dropPosition,
      estimatedRowHeight,
      index,
      nativeMeasure,
      notifyDrag,
      positions,
      pressDelay,
      rowPositions,
      scrollContentHeight,
      scrollOffset,
      scrollRef,
      startFingerY,
      translateY,
      viewportHeight,
      viewportTop,
    ]
  );

  const layerStyle = useAnimatedStyle(() => ({ zIndex: dragging.value ? 5 : 0 }));
  const animatedStyle = useAnimatedStyle(() => ({ transform: [{ translateY: translateY.value }] }));
  const beforeMarker = useAnimatedStyle(() => ({
    opacity: dropIndicator?.value?.index === index && !dropIndicator.value.after ? 1 : 0,
  }));
  const afterMarker = useAnimatedStyle(() => ({
    opacity: dropIndicator?.value?.index === index && dropIndicator.value.after ? 1 : 0,
  }));

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      if (!positions) return;
      const { y, height } = event.nativeEvent.layout;
      // 好幾列同時量好時，先讀再寫會互相蓋掉（iPhone 上讀到的是還沒寫進去的舊值），改用 modify 依序寫入
      positions.modify((current) => {
        'worklet';
        current[index] = { y, height };
        return current;
      });
    },
    [index, positions]
  );

  return (
    <Animated.View
      onLayout={handleLayout}
      layout={suspendLayout ? undefined : rowTransition}
      style={layerStyle}
    >
      {dropIndicator && <>
        <Animated.View pointerEvents="none" style={[styles.dropMarker, styles.dropMarkerBefore, beforeMarker]} />
        <Animated.View pointerEvents="none" style={[styles.dropMarker, styles.dropMarkerAfter, afterMarker]} />
      </>}
      <Animated.View style={[containerStyle, animatedStyle]}>
      <View style={rowStyle}>
        <GestureDetector gesture={gesture}>
          <Animated.View
            accessible
            accessibilityRole="button"
            accessibilityLabel={(pressDelay > 0 ? '長按拖曳' : '拖曳') + moveLabel}
            accessibilityHint={pressDelay > 0 ? '長按後上下拖曳以調整順序' : '上下拖曳以調整順序'}
            accessibilityState={accessibleMove ? { disabled: disabled || count < 2 } : undefined}
            accessibilityActions={accessibleMove && !disabled ? [
              ...(index > 0 ? [{ name: 'decrement', label: '上移' }] : []),
              ...(index + 1 < count ? [{ name: 'increment', label: '下移' }] : []),
            ] : undefined}
            onAccessibilityAction={accessibleMove ? ({ nativeEvent }) => {
              if (disabled) return;
              if (nativeEvent.actionName === 'decrement' && index > 0) commitMove(index, index - 1);
              if (nativeEvent.actionName === 'increment' && index + 1 < count) commitMove(index, index + 1);
            } : undefined}
            style={[styles.settingsDragHandle, handleStyle]}
          >
            <Ionicons
              name="reorder-three-outline"
              size={24}
              color={count > 1 ? AppTheme.textMuted : AppTheme.border}
            />
          </Animated.View>
        </GestureDetector>
        {children}
      </View>
        {below}
      </Animated.View>
    </Animated.View>
  );
}

export type SitePresetsSettingsModalProps = {
  visible: boolean;
  onClose: () => void;
  onSave: (payload: {
    autoSaveCompositedPhotos?: boolean;
    categories: SitePresetCategory[];
    prefs: SiteInputPrefs;
    /** 選項之間加空格（有傳 initialSpaced 才會有） */
    spaced?: boolean;
  }) => void | Promise<void>;
  initialCategories: SitePresetCategory[];
  initialPrefs: SiteInputPrefs;
  initialAutoSaveCompositedPhotos?: boolean;
  /** 有傳才顯示「選項之間加空格」開關 */
  initialSpaced?: boolean;
  extraSettings?: (onDragActiveChange: (active: boolean) => void) => React.ReactNode;
};

export function SitePresetsSettingsModal({
  visible,
  onClose,
  onSave,
  initialCategories,
  initialPrefs,
  initialAutoSaveCompositedPhotos,
  initialSpaced,
  extraSettings,
}: SitePresetsSettingsModalProps) {
  const [localCats, setLocalCats] = useState<EditableCategory[]>([]);
  const nextItemKey = useRef(0);
  const [prefs, setPrefs] = useState<SiteInputPrefs>(initialPrefs);
  const [savePhotos, setSavePhotos] = useState(initialAutoSaveCompositedPhotos);
  const [spaced, setSpaced] = useState(initialSpaced);
  const [newBuilding, setNewBuilding] = useState('');
  const [listDragging, setListDragging] = useState(false);
  const settingsScrollRef = useAnimatedRef<Animated.ScrollView>();
  const settingsScrollOffset = useSharedValue(0);

  const settingsScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      settingsScrollOffset.value = event.contentOffset.y;
    },
  });

  const handleDragActiveChange = useCallback((active: boolean) => {
    setListDragging(active);
  }, []);

  /** 聚焦輸入框時把內容捲到鍵盤上方，避免看不到自己打的字 */
  const scrollInputIntoView = useCallback(() => {
    if (Platform.OS === 'web') return;
    requestAnimationFrame(() => {
      const scroll = settingsScrollRef.current;
      const field = TextInput.State.currentlyFocusedInput();
      if (!scroll || !field) return;
      scroll.getNativeScrollRef()?.measureInWindow((_x, top, _w, height) => {
        field.measureInWindow((_fx, y, _fw, fieldHeight) => {
          if (!fieldHeight || !height || field !== TextInput.State.currentlyFocusedInput()) return;
          const overflow = y + fieldHeight - (top + height - 6);
          const delta = y < top ? y - top - 6 : Math.max(0, overflow);
          if (delta) scroll.scrollTo({ y: Math.max(0, settingsScrollOffset.value + delta), animated: false });
        });
      });
    });
  }, [settingsScrollRef, settingsScrollOffset]);

  useEffect(() => {
    if (!visible) return;
    nextItemKey.current = 0;
    setLocalCats(sortCategories(initialCategories).map((c) => ({
      ...c, items: [...c.items], itemKeys: c.items.map(() => String(nextItemKey.current++)),
    })));
    setPrefs({ ...initialPrefs });
    setSavePhotos(initialAutoSaveCompositedPhotos);
    setSpaced(initialSpaced);
    setNewBuilding('');
    setListDragging(false);
    settingsScrollOffset.value = 0;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // 專案名稱、棟別的常用清單就是詞庫裡「專案名稱」「棟別」這兩個分類
  const projectCat = localCats.find((c) => c.role === 'project');
  const buildingCat = localCats.find((c) => c.role === 'building');
  const projectItems = projectCat?.items.filter((item) => item.trim()) ?? [];
  const buildingItems = buildingCat?.items.filter((item) => item.trim()) ?? [];

  /** 在「專案名稱」或「棟別」分類最後面加一個選項 */
  const appendRoleItem = (role: 'project' | 'building', text: string) => {
    const key = String(nextItemKey.current++);
    setLocalCats((prev) => prev.map((c) => {
      if (c.role !== role || c.items.includes(text)) return c;
      return {
        ...c, items: [...c.items, text], itemKeys: [...c.itemKeys, key],
        itemSystems: c.itemSystems ? [...c.items.map((_, i) => c.itemSystems?.[i] ?? null), null] : undefined,
      };
    }));
  };

  const addProjectPreset = () => {
    const name = prefs.projectName.trim();
    if (!name) {
      Alert.alert('請先輸入專案名稱', '在左邊的框框輸入名稱，再按「加入常用」。');
      return;
    }
    if (projectItems.includes(name)) {
      Alert.alert('已經在常用清單', `「${name}」已經是常用專案了。`);
      return;
    }
    Keyboard.dismiss();
    appendRoleItem('project', name);
  };

  const addBuilding = () => {
    const name = newBuilding.trim();
    if (!name) {
      Alert.alert('請先輸入棟別名稱', '例如：A1、C2 棟');
      return;
    }
    if (!buildingItems.includes(name)) appendRoleItem('building', name);
    setPrefs((p) => ({ ...p, preferredBuilding: name }));
    setNewBuilding('');
    Keyboard.dismiss();
  };

  /** 長按常用專案／棟別：確認後從清單刪除（按「取消」關閉設定仍可還原） */
  const confirmRemoveRoleItem = (role: 'project' | 'building', item: string) => {
    const cat = role === 'project' ? projectCat : buildingCat;
    if (!cat) return;
    Alert.alert(role === 'project' ? '刪除常用專案' : '刪除棟別', `確定從清單刪除「${item}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          const index = cat.items.indexOf(item);
          if (index >= 0) removeItem(cat.id, index);
        },
      },
    ]);
  };

  const removeItem = (id: string, idx: number) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const removed = c.items[idx];
        if (c.role === 'building' && removed) {
          setPrefs((p) => (p.preferredBuilding === removed ? { ...p, preferredBuilding: '' } : p));
        }
        return removeEditableItem(c, idx);
      })
    );
  };

  const handleSave = async () => {
    Keyboard.dismiss();
    const projectName = prefs.projectName.trim() || '雙星';
    let preferredBuilding = prefs.preferredBuilding;
    // 儲存時用完整 localCats 取棟別清單（含已隱藏），避免偏好被誤清
    const buildingCat = localCats.find((c) => c.role === 'building');
    const buildingList = buildingCat?.items ?? [];
    if (preferredBuilding && !buildingList.includes(preferredBuilding)) preferredBuilding = '';
    let defaultFloor = (prefs.defaultFloor || '').replace(/\D/g, '');
    if (defaultFloor) {
      defaultFloor = String(Math.min(50, Math.max(1, parseInt(defaultFloor, 10))));
    }
    // 深拷貝並正規化 visible，確保隱藏狀態一定寫入
    const categoriesToSave = sortCategories(localCats).map(({ itemKeys: _itemKeys, ...category }) => ({
      ...category,
      items: [...category.items],
      visible: category.visible !== false,
    }));
    try {
      await Promise.resolve(
        onSave({
          autoSaveCompositedPhotos: savePhotos,
          spaced,
          categories: categoriesToSave,
          prefs: {
            projectName,
            preferredBuilding,
            rememberLastFloor: prefs.rememberLastFloor,
            defaultFloor,
          },
        })
      );
      onClose();
    } catch (e) {
      console.log('設定儲存失敗', e);
      Alert.alert('儲存失敗', '請重試一次');
    }
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <GestureHandlerRootView key={String(visible)} style={styles.settingsKeyboardRoot}>
        <KeyboardAvoidingView
          style={styles.settingsKeyboardRoot}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={styles.modalOverlay}>
            <View style={styles.settingsModalCard}>
            <View style={styles.sheetGrabber} />
            <View style={styles.settingsModalHeader}>
              <Text style={styles.modalTitle}>預設值設定</Text>
              <TouchableOpacity onPress={onClose} style={AppStyles.sheetCloseButton} hitSlop={8} accessibilityLabel="關閉">
                <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>

            <Animated.ScrollView
              ref={settingsScrollRef}
              style={styles.settingsModalBody}
              contentContainerStyle={styles.settingsModalBodyContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              nestedScrollEnabled
              scrollEnabled={!listDragging}
              onLayout={scrollInputIntoView}
              onScroll={settingsScrollHandler}
              scrollEventThrottle={16}
            >
              {extraSettings?.(handleDragActiveChange)}
              <Text style={styles.settingsSectionLabel}>常用偏好</Text>
              <Text style={styles.settingsSectionHint}>開頁時自動帶入</Text>

              <View style={styles.settingsGroupBlock}>
                <Text style={styles.settingsFieldLabel}>預設專案名稱</Text>
                <View style={styles.settingsInlineRow}>
                  <View style={styles.settingsInputBox}>
                    <Ionicons name="create-outline" size={17} color={AppTheme.textMuted} />
                    <TextInput
                      style={styles.settingsInputField}
                      value={prefs.projectName}
                      onChangeText={(v) => setPrefs((p) => ({ ...p, projectName: v }))}
                      placeholder="輸入專案名稱"
                      placeholderTextColor={AppTheme.textMuted}
                      returnKeyType="done"
                      onFocus={scrollInputIntoView}
                      accessibilityLabel="預設專案名稱"
                    />
                  </View>
                  {projectCat && (
                    <TouchableOpacity
                      style={styles.settingsTextAddBtn}
                      onPress={addProjectPreset}
                      accessibilityRole="button"
                      accessibilityLabel="把輸入的專案名稱加入常用清單"
                    >
                      <Ionicons name="add" size={18} color={AppTheme.accent} />
                      <Text style={styles.settingsTextAddText}>加入常用</Text>
                    </TouchableOpacity>
                  )}
                </View>
                {projectItems.length > 0 && (
                  <View style={[styles.settingsChipRow, { marginTop: 8 }]}>
                    {projectItems.map((name) => {
                      const active = prefs.projectName.trim() === name;
                      return (
                        <TouchableOpacity
                          key={name}
                          style={[styles.settingsChip, active && styles.settingsChipActive]}
                          onPress={() => setPrefs((p) => ({ ...p, projectName: name }))}
                          onLongPress={() => confirmRemoveRoleItem('project', name)}
                          accessibilityRole="button"
                          accessibilityState={{ selected: active }}
                          accessibilityHint="點一下設為預設，長按可刪除"
                        >
                          <Text style={[styles.settingsChipText, active && styles.settingsChipTextActive]}>{name}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                )}
                <Text style={styles.settingsFieldHint}>
                  {projectItems.length > 0
                    ? '點常用專案就能切換；長按可刪除。'
                    : '輸入後按「加入常用」，之後點一下就能切換專案。'}
                </Text>
              </View>

              <View style={styles.settingsGroupBlock}>
                <Text style={styles.settingsFieldLabel}>預設棟別</Text>
                <View style={styles.settingsChipRow}>
                  <TouchableOpacity
                    style={[styles.settingsChip, !prefs.preferredBuilding && styles.settingsChipActive]}
                    onPress={() => setPrefs((p) => ({ ...p, preferredBuilding: '' }))}
                    accessibilityRole="button"
                    accessibilityState={{ selected: !prefs.preferredBuilding }}
                  >
                    <Text
                      style={[
                        styles.settingsChipText,
                        !prefs.preferredBuilding && styles.settingsChipTextActive,
                      ]}
                    >
                      不指定
                    </Text>
                  </TouchableOpacity>
                  {buildingItems.map((b) => {
                    const active = prefs.preferredBuilding === b;
                    return (
                      <TouchableOpacity
                        key={b}
                        style={[styles.settingsChip, active && styles.settingsChipActive]}
                        onPress={() => setPrefs((p) => ({ ...p, preferredBuilding: b }))}
                        onLongPress={() => confirmRemoveRoleItem('building', b)}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityHint="點一下設為預設，長按可刪除"
                      >
                        <Text style={[styles.settingsChipText, active && styles.settingsChipTextActive]}>
                          {b}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {buildingCat && (
                  <View style={[styles.settingsInlineRow, { marginTop: 8 }]}>
                    <View style={styles.settingsInputBox}>
                      <Ionicons name="create-outline" size={17} color={AppTheme.textMuted} />
                      <TextInput
                        style={styles.settingsInputField}
                        value={newBuilding}
                        onChangeText={setNewBuilding}
                        placeholder="輸入新的棟別，例如 A1"
                        placeholderTextColor={AppTheme.textMuted}
                        returnKeyType="done"
                        onSubmitEditing={addBuilding}
                        onFocus={scrollInputIntoView}
                        accessibilityLabel="新的棟別名稱"
                      />
                    </View>
                    <TouchableOpacity
                      style={styles.settingsTextAddBtn}
                      onPress={addBuilding}
                      accessibilityRole="button"
                      accessibilityLabel="新增棟別並設為預設"
                    >
                      <Ionicons name="add" size={18} color={AppTheme.accent} />
                      <Text style={styles.settingsTextAddText}>新增</Text>
                    </TouchableOpacity>
                  </View>
                )}
                <Text style={styles.settingsFieldHint}>新增後會自動設為預設；長按棟別可刪除。</Text>
              </View>

              <View style={styles.settingsToggleRow}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingsToggleTitle}>記住上次樓層</Text>
                  <Text style={styles.settingsToggleSub}>
                    {prefs.rememberLastFloor ? '開頁時帶入上次選的樓層' : '開頁時固定帶入下面的樓層'}
                  </Text>
                </View>
                <AppSwitch
                  accessibilityLabel="記住上次樓層"
                  value={prefs.rememberLastFloor}
                  onValueChange={(value) =>
                    setPrefs((current) => ({ ...current, rememberLastFloor: value }))
                  }
                />
              </View>
              {!prefs.rememberLastFloor && (
                <View style={styles.settingsToggleRow}>
                  <Text style={[styles.settingsToggleTitle, { flex: 1 }]}>固定預設樓層</Text>
                  <TextInput
                    style={[styles.settingsInput, styles.settingsFloorInput]}
                    value={prefs.defaultFloor}
                    onChangeText={(v) =>
                      setPrefs((p) => ({ ...p, defaultFloor: v.replace(/\D/g, '') }))
                    }
                    placeholder="12"
                    placeholderTextColor={AppTheme.textMuted}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    maxLength={2}
                    onFocus={scrollInputIntoView}
                    accessibilityLabel="固定預設樓層，1 到 50"
                  />
                  <Text style={styles.settingsToggleTitle}>F</Text>
                </View>
              )}

              {savePhotos !== undefined && (
                <View style={styles.settingsToggleRow}>
                  <Text style={[styles.settingsToggleTitle, { flex: 1 }]}>自動將合成照片存入相簿</Text>
                  <AppSwitch accessibilityLabel="自動將合成照片存入相簿" value={savePhotos} onValueChange={setSavePhotos} />
                </View>
              )}

              {spaced !== undefined && (
                <SettingGroup title="選項之間的空格" icon="resize-outline" summary={spaced ? '加空格' : '不加空格'}>
                  <SpacingSwitchRow value={spaced} onChange={setSpaced} style={styles.settingsSpacingRow} />
                </SettingGroup>
              )}

            </Animated.ScrollView>

            <View style={styles.settingsModalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={onClose}>
                <Text style={styles.modalCancelBtnText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} disabled={listDragging} onPress={handleSave}>
                <Text style={styles.modalSaveBtnText}>完成</Text>
              </TouchableOpacity>
            </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  dropMarker: {
    position: 'absolute', left: 6, right: 6, height: 2,
    borderRadius: 1, backgroundColor: AppTheme.accentSoft, zIndex: 2,
  },
  dropMarkerBefore: { top: 0 },
  dropMarkerAfter: { bottom: 1 },
  settingsKeyboardRoot: {
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
    paddingTop: Platform.OS === 'ios' ? 56 : 40,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: AppTheme.text },

  settingsModalCard: {
    backgroundColor: AppTheme.surface,
    borderRadius: AppTheme.radius.sheet,
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
    boxShadow: AppTheme.shadow.floating,
  },
  sheetGrabber: {
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: AppTheme.borderMuted,
    alignSelf: 'center',
    marginTop: 8,
  },
  settingsModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  settingsModalBody: {
    paddingHorizontal: 18,
    paddingTop: 8,
    flexGrow: 0,
    flexShrink: 1,
  },
  settingsModalBodyContent: {
    paddingBottom: 8,
    flexGrow: 1,
  },
  settingsModalFooter: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  settingsSectionLabel: {
    ...AppStyles.sectionTitle,
    marginTop: 14,
    marginBottom: 4,
  },
  settingsSectionHint: {
    fontSize: 12,
    color: AppTheme.textMuted,
    marginBottom: 10,
    lineHeight: 17,
  },
  settingsFieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
    marginTop: 2,
    marginBottom: 6,
  },
  // 輸入框用較深的底色加外框，一眼就看得出可以輸入
  settingsInput: {
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  settingsFloorInput: { width: 64, paddingVertical: 6, textAlign: 'center' },
  settingsInlineRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  settingsInputBox: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 42,
    paddingLeft: 10,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
    backgroundColor: AppTheme.inset,
  },
  settingsInputField: { flex: 1, minWidth: 0, color: AppTheme.text, fontSize: 15, paddingVertical: 9, paddingRight: 10 },
  settingsTextAddBtn: {
    ...AppStyles.secondaryButton,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 42,
    paddingHorizontal: 10,
    borderRadius: AppTheme.radius.md,
  },
  settingsTextAddText: { ...AppStyles.secondaryButtonText, fontSize: 15, fontWeight: '700' },
  settingsFieldHint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginTop: 6 },
  settingsChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  settingsChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: AppTheme.radius.pill,
    ...AppStyles.chip,
  },
  settingsChipActive: AppStyles.chipSelected,
  settingsChipText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600' },
  settingsChipTextActive: AppStyles.chipSelectedText,
  settingsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  settingsToggleTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  settingsSpacingRow: { backgroundColor: AppTheme.card, borderWidth: 0, borderRadius: AppTheme.radius.lg, paddingVertical: 9 },
  settingsToggleSub: { color: AppTheme.textMuted, fontSize: 12, marginTop: 1 },
  settingsGroupBlock: { backgroundColor: AppTheme.card, padding: 10, borderRadius: AppTheme.radius.lg, marginBottom: 8 },
  settingsDragHandle: {
    width: 38,
    minHeight: 44,
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
    borderRadius: AppTheme.radius.md,
  },

  modalCancelBtn: {
    flex: 1,
    ...AppStyles.cancelButton,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelBtnText: { ...AppStyles.cancelButtonText, fontSize: 17, fontWeight: '700' },
  modalSaveBtn: {
    flex: 1,
    ...AppStyles.primaryButton,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveBtnText: { ...AppStyles.primaryButtonText, fontSize: 17, fontWeight: '700' },
});
