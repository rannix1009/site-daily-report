import { siteOptionControl } from '@/components/site/siteOptionBorders';
import { PresetItemKindPicker, SitePresetItemFields } from '@/components/site/SitePresetItemFields';
import { SpacingSwitchRow } from '@/components/site/SpacingSwitchRow';
import { AppSwitch } from '@/components/ui/app-switch';
import { createPresetItemSystem, presetItemKindLabels, type PresetItemSystem } from '@/lib/sitePresetItem';
import { findPresetDropPosition, type DragRowPosition, type DropPosition } from '@/lib/sitePresetOrder';
/**
 * 預設值設定 Modal（相機回報／快速輸入共用）
 * A 常用偏好｜B 詞庫（改名／排序／隱藏／自訂分類）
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
import {
  createCustomCategory,
  normalizeEmbedTypeCode,
  sortCategories,
  supportsPresetItemSystems,
  type SitePresetCategory,
} from '@/lib/sitePresets';

type SettingsScrollRef = ReturnType<typeof useAnimatedRef<Animated.ScrollView>>;
type EditableCategory = SitePresetCategory & { itemKeys: string[] };
type DropIndicator = { index: number; after: boolean } | null;

const CATEGORY_ROW_ESTIMATED_HEIGHT = 52;
const PRESET_ITEM_ROW_HEIGHT = 42;
const rowTransition = LinearTransition.duration(155).easing(Easing.out(Easing.cubic));
const rowSettle = { duration: 120, easing: Easing.out(Easing.cubic) };

function moveArrayItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

function moveCategoryTo(
  categories: EditableCategory[],
  from: number,
  to: number
): EditableCategory[] {
  return moveArrayItem(sortCategories(categories), from, to).map((category, index) => ({
    ...category,
    order: index,
  }));
}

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
/** 不是選項清單的系統項目（只能改名、排序） */
const CONTROL_LABELS: Record<string, string> = {
  floor: '樓層控件', materialCode: '材料編號控件', time: '時間控件', progress: '完成進度控件',
};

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
      const next = [...positions.value];
      next[index] = { y, height };
      positions.value = next;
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
              color={count > 1 ? AppTheme.accentSoft : AppTheme.border}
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

function isEmbedTypeCat(c: SitePresetCategory): boolean {
  return (
    c.role === 'embedType' ||
    c.role === 'mjType' ||
    c.role === 'pmjType' ||
    c.id === 'embedType' ||
    c.id === 'mjType' ||
    c.id === 'pmjType'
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
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newItems, setNewItems] = useState<Record<string, string>>({});
  const [newItemSystems, setNewItemSystems] = useState<Record<string, PresetItemSystem | null>>({});
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);
  const [newCatTitle, setNewCatTitle] = useState('');
  const [newBuilding, setNewBuilding] = useState('');
  /** 工地詞庫區塊是否展開（每次打開設定都先展開） */
  const [libraryOpen, setLibraryOpen] = useState(true);
  const [listDragging, setListDragging] = useState(false);
  const settingsScrollRef = useAnimatedRef<Animated.ScrollView>();
  const settingsScrollOffset = useSharedValue(0);
  const settingsContentHeight = useSharedValue(0);
  const itemPositions = useSharedValue<DragRowPosition[]>([]);
  const categoryPositions = useSharedValue<DragRowPosition[]>([]);
  const categoryDropIndicator = useSharedValue<DropIndicator>(null);
  const itemDropIndicator = useSharedValue<DropIndicator>(null);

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
    setExpandedId(null);
    setNewItems({});
    setNewItemSystems({});
    setEditingItemKey(null);
    setNewCatTitle('');
    setNewBuilding('');
    setLibraryOpen(true);
    setListDragging(false);
    settingsScrollOffset.value = 0;
    settingsContentHeight.value = 0;
    itemPositions.value = [];
    categoryPositions.value = [];
    categoryDropIndicator.value = null;
    itemDropIndicator.value = null;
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

  const updateCat =(id: string, patch: Partial<SitePresetCategory>) => {
    setLocalCats((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addItem = (id: string) => {
    const raw = (newItems[id] || '').trim();
    if (!raw) return;
    const category = localCats.find((entry) => entry.id === id);
    if (!category) return;
    const text = isEmbedTypeCat(category) ? normalizeEmbedTypeCode(raw) : raw;
    if (!text) return;
    if (category.items.includes(text)) {
      Alert.alert('已經有同名項目', '請改用其他名稱。');
      return;
    }
    const system = supportsPresetItemSystems(category) ? newItemSystems[id] ?? null : null;
    const key = String(nextItemKey.current++);
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        if (c.items.includes(text)) return c;
        return { ...c, items: [...c.items, text], itemKeys: [...c.itemKeys, key],
          itemSystems: system || c.itemSystems ? [...c.items.map((_, i) => c.itemSystems?.[i] ?? null), system] : undefined };
      })
    );
    setNewItems((prev) => ({ ...prev, [id]: '' }));
    setNewItemSystems((prev) => ({ ...prev, [id]: null }));
  };

  const updateItemSystem = (id: string, key: string, system: PresetItemSystem | null) => {
    setLocalCats((previous) => previous.map((category) => category.id === id ? {
      ...category,
      itemSystems: category.itemKeys.map((itemKey, index) => itemKey === key ? system : category.itemSystems?.[index] ?? null),
    } : category));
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

  /** 編輯子項目文字（即時寫入列表） */
  const updateItem = (catId: string, idx: number, text: string) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== catId) return c;
        if (c.items[idx] === text) return c;
        return { ...c, items: c.items.map((it, i) => (i === idx ? text : it)) };
      })
    );
  };

  /** 埋件分類 placeholder 提示獨立清單 */
  const itemPlaceholderFor = (cat: SitePresetCategory) => {
    if (cat.role === 'mjType' || cat.id === 'mjType') return '代碼（如 01、80A，勿含 MJ-）';
    if (cat.role === 'pmjType' || cat.id === 'pmjType') return '代碼（如 01、80A，勿含 PMJ-）';
    return '選項名稱';
  };

  /**
   * 失焦／完成編輯時：
   * - 去掉前後空白
   * - 空白則刪除該選項
   * - 與同分類其他選項重複則刪除此列（保留較早那筆）
   * - 若改到目前預設棟別名稱則同步 prefs
   */
  const commitItemEdit = (catId: string, idx: number) => {
    const cat = localCats.find((c) => c.id === catId);
    if (!cat || idx < 0 || idx >= cat.items.length) return;
    const oldVal = cat.items[idx];
    let raw = (oldVal || '').trim();
    if (isEmbedTypeCat(cat)) {
      raw = normalizeEmbedTypeCode(raw);
    }

    if (!raw) {
      if (cat.role === 'building' && prefs.preferredBuilding === oldVal) {
        setPrefs((p) => ({ ...p, preferredBuilding: '' }));
      }
      setLocalCats((prev) =>
        prev.map((c) => (c.id === catId ? removeEditableItem(c, idx) : c))
      );
      return;
    }

    const dupIdx = cat.items.findIndex((it, i) => i !== idx && it.trim() === raw);
    if (dupIdx >= 0) {
      if (cat.role === 'building' && (prefs.preferredBuilding === oldVal || prefs.preferredBuilding === raw)) {
        setPrefs((p) => ({ ...p, preferredBuilding: raw }));
      }
      setLocalCats((prev) =>
        prev.map((c) => (c.id === catId ? removeEditableItem(c, idx) : c))
      );
      return;
    }

    if (raw !== oldVal) {
      if (cat.role === 'building' && prefs.preferredBuilding === oldVal) {
        setPrefs((p) => ({ ...p, preferredBuilding: raw }));
      }
      setLocalCats((prev) =>
        prev.map((c) =>
          c.id === catId ? { ...c, items: c.items.map((it, i) => (i === idx ? raw : it)) } : c
        )
      );
    }
  };

  const handleMove = useCallback((from: number, to: number) => {
    setLocalCats((previous) => moveCategoryTo(previous, from, to));
  }, []);

  const handleMoveItem = useCallback((catId: string, from: number, to: number) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== catId) return c;
        return {
          ...c, items: moveArrayItem(c.items, from, to), itemKeys: moveArrayItem(c.itemKeys, from, to),
          itemSystems: c.itemSystems ? moveArrayItem(c.itemSystems, from, to) : undefined,
        };
      })
    );
  }, []);

  const handleDeleteCat = (cat: SitePresetCategory) => {
    if (cat.system) {
      Alert.alert('系統分類', '系統分類不可刪除。顯示／收合請在「快速輸入」或「相機回報」各標題右側操作。');
      return;
    }
    Alert.alert('刪除分類', `確定刪除「${cat.title}」與其中所有選項？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => setLocalCats((prev) => prev.filter((c) => c.id !== cat.id)),
      },
    ]);
  };

  const handleAddCustom = () => {
    const title = newCatTitle.trim();
    if (!title) {
      Alert.alert('請輸入分類名稱', '例如：施工方法、方位');
      return;
    }
    const cat = { ...createCustomCategory(title), itemKeys: [] };
    setLocalCats((prev) => sortCategories([...prev, cat]));
    setNewCatTitle('');
    expandCategory(cat.id);
  };

  const expandCategory = (id: string | null) => {
    if (id === expandedId) return;
    itemPositions.value = [];
    setEditingItemKey(null);
    setExpandedId(id);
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

  const sorted = sortCategories(localCats);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <GestureHandlerRootView style={styles.settingsKeyboardRoot}>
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
              onContentSizeChange={(_, height) => {
                settingsContentHeight.value = height;
              }}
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
                <SpacingSwitchRow value={spaced} onChange={setSpaced} style={styles.settingsSpacingRow} />
              )}

              <TouchableOpacity
                style={styles.settingsSectionHeader}
                onPress={() => {
                  categoryPositions.value = [];
                  itemPositions.value = [];
                  setLibraryOpen((open) => !open);
                }}
                accessibilityRole="button"
                accessibilityState={{ expanded: libraryOpen }}
                accessibilityLabel={(libraryOpen ? '收起' : '展開') + '工地詞庫'}
              >
                <Text style={[styles.settingsSectionLabel, styles.settingsSectionHeaderText]}>工地詞庫（全站共用）</Text>
                <Text style={styles.settingsCollapseText}>{libraryOpen ? '收起' : '展開'}</Text>
                <Ionicons name={libraryOpen ? 'chevron-up' : 'chevron-down'} size={18} color={AppTheme.accentSoft} />
              </TouchableOpacity>
              {libraryOpen && <>
              <Text style={styles.settingsSectionHint}>
                長按左側把手，再上下拖曳。展開分類後，也能排列其中的選項。
              </Text>

              {sorted.map((cat, index) => {
                if (cat.kind !== 'preset') {
                  return (
                    <DraggableSettingsRow
                      key={cat.id}
                      index={index}
                      count={sorted.length}
                      estimatedRowHeight={CATEGORY_ROW_ESTIMATED_HEIGHT}
                      positions={categoryPositions}
                      dropIndicator={categoryDropIndicator}
                      scrollRef={settingsScrollRef}
                      scrollOffset={settingsScrollOffset}
                      scrollContentHeight={settingsContentHeight}
                      onMove={handleMove}
                      onDragActiveChange={handleDragActiveChange}
                      moveLabel={`分類 ${cat.title}`}
                      containerStyle={styles.categoryBlock}
                      rowStyle={styles.settingsGroupRow}
                      handleStyle={styles.categoryDragHandle}
                    >
                      <View style={{ flex: 1 }}>
                        <TextInput
                          style={styles.settingsTitleInput}
                          value={cat.title}
                          onChangeText={(t) => updateCat(cat.id, { title: t })}
                          placeholder="分類名稱"
                          placeholderTextColor={AppTheme.textMuted}
                          onFocus={scrollInputIntoView}
                        />
                        <Text style={styles.settingsGroupCount} numberOfLines={1}>
                          {CONTROL_LABELS[cat.kind] ?? '控件'} · 系統
                        </Text>
                      </View>
                    </DraggableSettingsRow>
                  );
                }

                const isExpanded = expandedId === cat.id;
                const newSystem = newItemSystems[cat.id];
                return (
                  <DraggableSettingsRow
                    key={cat.id}
                    index={index}
                    count={sorted.length}
                    estimatedRowHeight={CATEGORY_ROW_ESTIMATED_HEIGHT}
                    positions={categoryPositions}
                    dropIndicator={categoryDropIndicator}
                    scrollRef={settingsScrollRef}
                    scrollOffset={settingsScrollOffset}
                    scrollContentHeight={settingsContentHeight}
                    onMove={handleMove}
                    onDragActiveChange={handleDragActiveChange}
                    moveLabel={`分類 ${cat.title}`}
                    containerStyle={styles.categoryBlock}
                    rowStyle={styles.settingsGroupRow}
                    handleStyle={styles.categoryDragHandle}
                    below={
                      isExpanded ? (
                        <View style={styles.settingsGroupBody}>
                          <Text style={styles.settingsDragHint}>長按把手可調整選項順序</Text>
                          {cat.items.map((item, idx) => {
                            const itemKey = cat.itemKeys[idx];
                            const system = cat.itemSystems?.[idx] ?? null;
                            const editSystem = (next: PresetItemSystem | null) => updateItemSystem(cat.id, itemKey, next);
                            return (
                            <DraggableSettingsRow
                              key={cat.itemKeys[idx]}
                              index={idx}
                              count={cat.items.length}
                              estimatedRowHeight={PRESET_ITEM_ROW_HEIGHT}
                              positions={itemPositions}
                              dropIndicator={itemDropIndicator}
                              scrollRef={settingsScrollRef}
                              scrollOffset={settingsScrollOffset}
                              scrollContentHeight={settingsContentHeight}
                              onMove={(from, to) => handleMoveItem(cat.id, from, to)}
                              onDragActiveChange={handleDragActiveChange}
                              moveLabel={`選項 ${item || idx + 1}`}
                              rowStyle={styles.settingsItemRow}
                              handleStyle={styles.settingsItemDragHandle}
                              below={editingItemKey === itemKey ? <View style={styles.itemSystemFields}>
                                <PresetItemKindPicker value={system?.kind ?? 'text'} onChange={(kind) => {
                                  if (kind !== (system?.kind ?? 'text')) editSystem(createPresetItemSystem(kind));
                                }} />
                                {system && <SitePresetItemFields value={system} onChange={editSystem} onFocus={scrollInputIntoView} />}
                              </View> : undefined}
                            >
                              <TextInput
                                style={styles.settingsItemInput}
                                value={item}
                                onChangeText={(t) => updateItem(cat.id, idx, t)}
                                onBlur={() => commitItemEdit(cat.id, idx)}
                                onSubmitEditing={() => {
                                  Keyboard.dismiss();
                                  commitItemEdit(cat.id, idx);
                                }}
                                placeholder={itemPlaceholderFor(cat)}
                                placeholderTextColor={AppTheme.textMuted}
                                returnKeyType="done"
                                onFocus={scrollInputIntoView}
                                accessibilityLabel={`編輯選項 ${item || ''}`}
                                autoCapitalize={isEmbedTypeCat(cat) ? 'characters' : 'sentences'}
                              />
                              {supportsPresetItemSystems(cat) && <TouchableOpacity
                                accessibilityRole="button" accessibilityLabel={`設定 ${item} 的類型`}
                                accessibilityState={{ expanded: editingItemKey === itemKey }}
                                onPress={() => setEditingItemKey(editingItemKey === itemKey ? null : itemKey)}
                                style={styles.settingsIconBtn}>
                                <Text style={styles.itemKindLabel}>{presetItemKindLabels[system?.kind ?? 'text']}</Text>
                              </TouchableOpacity>}
                              <TouchableOpacity
                                onPress={() => removeItem(cat.id, idx)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={styles.settingsIconBtn}
                                accessibilityLabel={`刪除 ${item || '選項'}`}
                              >
                                <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                              </TouchableOpacity>
                            </DraggableSettingsRow>
                            );
                          })}
                          {cat.items.length === 0 && (
                            <Text style={styles.settingsEmptyHint}>還沒有選項，新增一個吧</Text>
                          )}
                          {supportsPresetItemSystems(cat) && <View style={styles.itemSystemFields}>
                            <Text style={styles.settingsFieldLabel}>新增項目的類型</Text>
                            <PresetItemKindPicker value={newSystem?.kind ?? 'text'} onChange={(kind) => {
                              if (kind !== (newSystem?.kind ?? 'text')) {
                                setNewItemSystems((previous) => ({ ...previous, [cat.id]: createPresetItemSystem(kind) }));
                              }
                            }} />
                            {newSystem && <>
                              <Text style={styles.settingsDragHint}>預設值可留空，使用時再填。</Text>
                              <SitePresetItemFields value={newSystem} onFocus={scrollInputIntoView}
                                onChange={(value) => setNewItemSystems((previous) => ({ ...previous, [cat.id]: value }))} />
                            </>}
                          </View>}
                          <View style={styles.settingsAddRow}>
                            <TextInput
                              style={[styles.settingsInput, { flex: 1, marginBottom: 0 }]}
                              value={newItems[cat.id] || ''}
                              onChangeText={(val) =>
                                setNewItems((prev) => ({ ...prev, [cat.id]: val }))
                              }
                              placeholder={
                                isEmbedTypeCat(cat)
                                  ? `新增${cat.title.replace(/\s*埋件編號\s*$/, '')}代碼`
                                  : `新增${cat.title}選項`
                              }
                              placeholderTextColor={AppTheme.textMuted}
                              onSubmitEditing={() => addItem(cat.id)}
                              returnKeyType="done"
                              onFocus={scrollInputIntoView}
                              autoCapitalize={isEmbedTypeCat(cat) ? 'characters' : 'sentences'}
                            />
                            <TouchableOpacity
                              style={styles.settingsAddBtn}
                              accessibilityRole="button" accessibilityLabel={`新增${cat.title}項目`}
                              onPress={() => addItem(cat.id)}
                            >
                              <Ionicons name="add" size={22} color={AppTheme.accent} />
                            </TouchableOpacity>
                          </View>
                        </View>
                      ) : null
                    }
                  >
                      <View style={{ flex: 1 }}>
                        <TextInput
                          style={styles.settingsTitleInput}
                          value={cat.title}
                          onChangeText={(t) => updateCat(cat.id, { title: t })}
                          placeholder="分類名稱"
                          placeholderTextColor={AppTheme.textMuted}
                          onFocus={() => {
                            expandCategory(cat.id);
                            scrollInputIntoView();
                          }}
                        />
                        <Text style={styles.settingsGroupCount} numberOfLines={1}>
                          {cat.items.length} 個選項
                          {cat.system ? ' · 系統' : ' · 自訂'}
                          {cat.visible === false ? ' · 主畫面已收合' : ''}
                        </Text>
                      </View>
                      {!cat.system && (
                        <TouchableOpacity
                          onPress={() => handleDeleteCat(cat)}
                          style={styles.settingsIconBtn}
                        >
                          <Ionicons name="trash-outline" size={20} color={AppTheme.danger} />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel={(isExpanded ? '收合' : '展開') + cat.title + '選項'}
                        onPress={() => expandCategory(isExpanded ? null : cat.id)}
                        style={styles.settingsIconBtn}
                      >
                        <Ionicons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={AppTheme.textMuted}
                        />
                      </TouchableOpacity>
                  </DraggableSettingsRow>
                );
              })}

              <View style={styles.settingsAddCatBox}>
                <Text style={styles.settingsFieldLabel}>新增自訂分類</Text>
                <View style={styles.settingsAddRow}>
                  <TextInput
                    style={[styles.settingsInput, { flex: 1, marginBottom: 0 }]}
                    value={newCatTitle}
                    onChangeText={setNewCatTitle}
                    placeholder="例如：方位、施工方法"
                    placeholderTextColor={AppTheme.textMuted}
                    returnKeyType="done"
                    onSubmitEditing={handleAddCustom}
                    onFocus={scrollInputIntoView}
                  />
                  <TouchableOpacity style={styles.settingsAddBtn} onPress={handleAddCustom}
                    accessibilityRole="button" accessibilityLabel="新增自訂分類">
                    <Ionicons name="add" size={22} color={AppTheme.accent} />
                  </TouchableOpacity>
                </View>
              </View>
              </>}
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
  modalTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text },

  settingsModalCard: {
    backgroundColor: AppTheme.surface,
    borderRadius: 24,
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
    borderRadius: 10,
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
    borderRadius: 10,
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
    borderRadius: 10,
  },
  settingsTextAddText: { ...AppStyles.secondaryButtonText, fontSize: 14, fontWeight: '700' },
  settingsFieldHint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginTop: 6 },
  settingsSectionHeader: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40, marginTop: 14 },
  settingsSectionHeaderText: { flex: 1, marginTop: 0, marginBottom: 0 },
  settingsCollapseText: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '600' },
  settingsChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  settingsChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    ...AppStyles.chip,
  },
  settingsChipActive: AppStyles.chipSelected,
  settingsChipText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  settingsChipTextActive: AppStyles.chipSelectedText,
  settingsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 8,
  },
  settingsToggleTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  settingsSpacingRow: { backgroundColor: AppTheme.card, borderWidth: 0, borderRadius: 12, paddingVertical: 9 },
  settingsToggleSub: { color: AppTheme.textMuted, fontSize: 12, marginTop: 1 },
  settingsGroupBlock: { backgroundColor: AppTheme.card, padding: 10, borderRadius: 12, marginBottom: 8 },
  // 工地詞庫的分類列：縮小上下留白，一列約 46 高
  categoryBlock: { backgroundColor: AppTheme.card, paddingHorizontal: 6, paddingVertical: 4, borderRadius: 10, marginBottom: 6 },
  categoryDragHandle: { width: 32, minHeight: 36, marginRight: 4 },
  settingsGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  settingsGroupCount: { color: AppTheme.textMuted, fontSize: 12, paddingHorizontal: 6 },
  settingsDragHandle: {
    width: 38,
    minHeight: 44,
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
    borderRadius: 10,
  },
  settingsTitleInput: {
    borderRadius: 6,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 2,
    paddingHorizontal: 6,
  },
  settingsIconBtn: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 5 },
  settingsAddCatBox: {
    marginTop: 10,
    padding: 10,
    borderRadius: 12,
    backgroundColor: AppTheme.card,
  },
  settingsGroupBody: { paddingTop: 2, paddingBottom: 6, paddingLeft: 2 },
  settingsDragHint: {
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingTop: 2,
    paddingBottom: 4,
    paddingLeft: 4,
  },
  settingsItemRow: {
    ...siteOptionControl,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 4,
  },
  settingsItemDragHandle: {
    width: 30,
    minHeight: 32,
    marginRight: 2,
    backgroundColor: AppTheme.accentMuted,
  },
  settingsItemInput: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginRight: 4,
    borderRadius: 8,
  },
  settingsEmptyHint: { color: AppTheme.textMuted, fontSize: 13, paddingVertical: 8 },
  itemSystemFields: { gap: 6, paddingHorizontal: 5, paddingVertical: 6 },
  itemKindLabel: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  settingsAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 8 },
  settingsAddBtn: {
    ...AppStyles.secondaryButton,
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalCancelBtn: {
    flex: 1,
    ...AppStyles.cancelButton,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelBtnText: { ...AppStyles.cancelButtonText, fontSize: 16, fontWeight: '700' },
  modalSaveBtn: {
    flex: 1,
    ...AppStyles.primaryButton,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveBtnText: { ...AppStyles.primaryButtonText, fontSize: 16, fontWeight: '700' },
});
