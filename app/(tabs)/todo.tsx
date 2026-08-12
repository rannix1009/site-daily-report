import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import { useFocusEffect } from '@react-navigation/native';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { FastInputPanel } from '@/components/FastInputPanel';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { fetchAiChat, fetchAiTranscription } from '@/lib/aiProxy';
// ====== 新增：用來接收首頁傳過來的參數 ======
import {
  IosNavBar,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import {
  loadSitePresets,
  saveSitePresets,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

const SCREEN_W = Dimensions.get('window').width;

const TODO_STORAGE_KEY = 'constructionTodos';
const DEFAULT_SETTINGS_KEY = 'todoDefaultSettings';
const FLOOR_PRESETS_KEY = 'todoFloorPresets';
const CUSTOM_GROUPS_KEY = 'todoCustomPresetGroups';

type Priority = 'high' | 'medium' | 'low';
type CategoryKey = 'progress' | 'safety' | 'material' | 'manpower' | 'other';
type TodoFastInputTarget = 'todo' | 'note';

type Todo = {
  id: string;
  text: string;
  priority: Priority;
  category: CategoryKey;
  dueDate: string | null; // YYYY-MM-DD
  floor: string;
  customValues: { [groupId: string]: string }; // 自訂類別 → 選中的選項
  /** 輔助說明照片（本機 URI） */
  photoUris?: string[];
  /** 可複製回報的補充備註 */
  note?: string;
  completed: boolean;
  createdAt: number;
};

/** 新增表單區塊 id：固定欄位 + cg:{groupId} */
type FormSectionId = string;

type DefaultSettings = {
  priority: Priority;
  category: CategoryKey;
  /** 新增表單區塊順序（可在預設值設定調整） */
  formSectionOrder?: FormSectionId[];
  /** 在新增／編輯表單中隱藏的自訂類別 id（仍可在設定中管理） */
  hiddenGroupIds?: string[];
};

const MAX_TODO_PHOTOS = 5;
const REORDER_ROW_H = 48;

const FIXED_FORM_SECTIONS: { id: FormSectionId; label: string }[] = [
  // 「待辦內容」使用建立卡片內的單一主要輸入框，不在額外欄位中重複顯示
  { id: 'photos', label: '照片說明' },
  { id: 'note', label: '備註' },
  { id: 'floor', label: '樓層' },
  { id: 'priority', label: '優先度' },
  { id: 'category', label: '類別' },
];

const DEFAULT_FORM_SECTION_ORDER: FormSectionId[] = FIXED_FORM_SECTIONS.map((s) => s.id);

// 自訂類別：使用者可以自己建立像「區域」「常用材料」這樣的類別，每個類別有自己的一組選項
type CustomPresetGroup = {
  id: string;
  title: string;
  color: string;
  options: string[];
};

function customSectionId(groupId: string) {
  return `cg:${groupId}`;
}

function reorderArray<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/** 合併固定欄位 + 可見自訂類別，並保留使用者排序 */
function buildFormSectionOrder(
  saved: FormSectionId[] | undefined,
  groups: CustomPresetGroup[],
  hiddenGroupIds: string[] = []
): FormSectionId[] {
  const hidden = new Set(hiddenGroupIds);
  const fixedIds = FIXED_FORM_SECTIONS.map((s) => s.id);
  const groupIds = groups
    .filter((g) => !hidden.has(g.id))
    .map((g) => customSectionId(g.id));
  const allowed = new Set([...fixedIds, ...groupIds]);
  const base = (saved || DEFAULT_FORM_SECTION_ORDER).filter((id) => allowed.has(id));
  for (const id of fixedIds) {
    if (!base.includes(id)) base.push(id);
  }
  for (const id of groupIds) {
    if (!base.includes(id)) base.push(id);
  }
  return base;
}

function formSectionLabel(id: FormSectionId, groups: CustomPresetGroup[]): string {
  const fixed = FIXED_FORM_SECTIONS.find((s) => s.id === id);
  if (fixed) return fixed.label;
  if (id.startsWith('cg:')) {
    const gid = id.slice(3);
    return groups.find((g) => g.id === gid)?.title || '自訂類別';
  }
  return id;
}

/** 長按拖拉排序列（子項目） */
function ReorderableRow({
  index,
  count,
  rowHeight = REORDER_ROW_H,
  onMove,
  onDragActiveChange,
  children,
  trailing,
  disabled,
}: {
  index: number;
  count: number;
  rowHeight?: number;
  onMove: (from: number, to: number) => void;
  onDragActiveChange?: (active: boolean) => void;
  children: React.ReactNode;
  trailing?: React.ReactNode;
  disabled?: boolean;
}) {
  const translateY = useSharedValue(0);
  const zIndex = useSharedValue(0);
  const scale = useSharedValue(1);
  const dragging = useSharedValue(false);

  const notifyDrag = useCallback(
    (active: boolean) => {
      onDragActiveChange?.(active);
      if (active) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
      }
    },
    [onDragActiveChange]
  );

  const commitMove = useCallback(
    (from: number, to: number) => {
      if (from !== to) {
        Haptics.selectionAsync().catch(() => {});
        onMove(from, to);
      }
    },
    [onMove]
  );

  const gesture = useMemo(() => {
    if (disabled || count < 2) {
      return Gesture.Pan().enabled(false);
    }
    return Gesture.Pan()
      .activateAfterLongPress(280)
      .onStart(() => {
        dragging.value = true;
        zIndex.value = 20;
        scale.value = withSpring(1.03);
        runOnJS(notifyDrag)(true);
      })
      .onUpdate((e) => {
        translateY.value = e.translationY;
      })
      .onEnd((e) => {
        const delta = Math.round(e.translationY / rowHeight);
        let to = index + delta;
        if (to < 0) to = 0;
        if (to > count - 1) to = count - 1;
        translateY.value = withSpring(0);
        scale.value = withSpring(1);
        zIndex.value = 0;
        dragging.value = false;
        runOnJS(notifyDrag)(false);
        runOnJS(commitMove)(index, to);
      })
      .onFinalize(() => {
        translateY.value = withSpring(0);
        scale.value = withSpring(1);
        zIndex.value = 0;
        if (dragging.value) {
          dragging.value = false;
          runOnJS(notifyDrag)(false);
        }
      });
  }, [disabled, count, index, rowHeight, notifyDrag, commitMove, translateY, zIndex, scale, dragging]);

  const animStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
    zIndex: zIndex.value,
    elevation: zIndex.value > 0 ? 10 : 0,
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        style={[
          styles.reorderRow,
          { minHeight: rowHeight },
          disabled || count < 2 ? null : styles.reorderRowDraggable,
          animStyle,
        ]}
      >
        <View style={styles.reorderHandle}>
          <Ionicons
            name="menu"
            size={18}
            color={disabled || count < 2 ? AppTheme.border : AppTheme.textMuted}
          />
        </View>
        <View style={styles.reorderBody}>{children}</View>
        {trailing ? <View style={styles.reorderTrailing}>{trailing}</View> : null}
      </Animated.View>
    </GestureDetector>
  );
}

// 新增自訂類別時依序輪流套用的顏色
const CUSTOM_GROUP_COLOR_PALETTE = [AppTheme.accentStrong, AppTheme.modules.fast_input, AppTheme.textDim, AppTheme.accent, AppTheme.textMuted, AppTheme.success, AppTheme.modules.fast_input, AppTheme.danger];

// 預先建立「區域」「常用材料」「常用工項類型」三個類別，跟相機回報目前的預設值一致
const DEFAULT_CUSTOM_GROUPS: CustomPresetGroup[] = [
  { id: 'area', title: '區域', color: AppTheme.accentStrong, options: ['裙樓A區', '裙樓B區', '塔樓T1', '塔樓T2', '回補區'] },
  { id: 'material', title: '常用材料', color: AppTheme.modules.fast_input, options: ['預埋件', '二次件', '樑下件', '單元'] },
  { id: 'worktype', title: '常用工項類型', color: AppTheme.success, options: ['放樣', '安裝', '滿銲', '運輸', '到料', '查驗', '打膠', '試水', '一級', '二級'] },
];

/** 全站 preset → 待辦自訂類別 */
function siteCatsToTodoGroups(cats: SitePresetCategory[]): CustomPresetGroup[] {
  return sortCategories(cats)
    .filter(
      (c) =>
        c.kind === 'preset' &&
        c.visible &&
        (c.role === 'area' || c.role === 'material' || c.role === 'workType' || !c.system)
    )
    .map((c, i) => ({
      id: c.role === 'workType' ? 'worktype' : c.id,
      title: c.title,
      color: c.color || CUSTOM_GROUP_COLOR_PALETTE[i % CUSTOM_GROUP_COLOR_PALETTE.length],
      options: [...c.items],
    }));
}

/** 待辦自訂類別寫回全站 preset */
async function syncTodoGroupsToSite(groups: CustomPresetGroup[]) {
  const cats = await loadSitePresets();
  let next = [...cats];

  for (const g of groups) {
    const role =
      g.id === 'worktype' || g.id === 'workType'
        ? 'workType'
        : g.id === 'area'
          ? 'area'
          : g.id === 'material'
            ? 'material'
            : null;

    if (role) {
      next = next.map((c) =>
        c.role === role
          ? { ...c, title: g.title, items: [...g.options], color: g.color, visible: true }
          : c
      );
    } else {
      const idx = next.findIndex((c) => c.id === g.id);
      if (idx >= 0) {
        next[idx] = {
          ...next[idx],
          title: g.title,
          items: [...g.options],
          color: g.color,
          visible: true,
          system: false,
          kind: 'preset',
          role: null,
        };
      } else {
        next.push({
          id: g.id,
          title: g.title,
          items: [...g.options],
          order: next.length,
          visible: true,
          system: false,
          kind: 'preset',
          role: null,
          color: g.color,
        });
      }
    }
  }

  // 移除待辦已刪掉的自訂分類（保留系統類）
  const keepIds = new Set(
    groups.map((g) => (g.id === 'worktype' ? 'workType' : g.id))
  );
  next = next.filter((c) => {
    if (c.system) return true;
    if (c.role === 'area' || c.role === 'material' || c.role === 'workType') return true;
    return keepIds.has(c.id);
  });

  await saveSitePresets(next);
}

// --- 日期與時間工具函數 ---
const getLocalDateString = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMondayOfWeek = (d: Date): Date => {
  const date = new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
};

const getWeekDays = (monday: Date): Date[] => {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
};

const getMonthGrid = (year: number, month: number): Date[] => {
  const firstDay = new Date(year, month, 1);
  const firstDayOfWeek = firstDay.getDay();
  const startOffset = firstDayOfWeek === 0 ? -6 : 1 - firstDayOfWeek;
  const start = new Date(year, month, 1 + startOffset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
};

const addDays = (d: Date, n: number): Date => {
  const result = new Date(d);
  result.setDate(result.getDate() + n);
  return result;
};

const formatWeekRange = (monday: Date): string => {
  const sunday = addDays(monday, 6);
  return `${monday.getMonth() + 1}/${monday.getDate()} ~ ${sunday.getMonth() + 1}/${sunday.getDate()}`;
};

const formatShortDate = (dateStr: string) => {
  const [, m, d] = dateStr.split('-');
  return `${Number(m)}/${Number(d)}`;
};

const getDayOfWeekStr = (date: Date) => {
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return days[date.getDay()];
};

// --- 配置常數 ---
const PRIORITY_CONFIG: Record<Priority, { label: string; color: string }> = {
  high: { label: '高', color: AppTheme.danger },
  medium: { label: '中', color: AppTheme.warning },
  low: { label: '低', color: AppTheme.textMuted },
};

const CATEGORY_CONFIG: Record<CategoryKey, { label: string; icon: any; color: string }> = {
  progress: { label: '進度', icon: 'trending-up', color: AppTheme.accent },
  safety: { label: '安全', icon: 'shield-checkmark', color: AppTheme.danger },
  material: { label: '材料', icon: 'cube', color: AppTheme.modules.fast_input },
  manpower: { label: '人力', icon: 'people', color: AppTheme.accentStrong },
  other: { label: '其他', icon: 'ellipsis-horizontal', color: AppTheme.textMuted },
};

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const FLOOR_PRESETS = ['B3', 'B2', 'B1', '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F', '10F', 'RF'];

type AiTodoDraft = {
  text: string;
  note?: string;
  priority?: Priority;
  category?: CategoryKey;
  floor?: string;
  dueDate?: string | null;
};

const formatTodoForCopy = (
  todo: Todo,
  customGroups: CustomPresetGroup[],
  index?: number
) => {
  const priority = PRIORITY_CONFIG[todo.priority]?.label || '低';
  const category = CATEGORY_CONFIG[todo.category]?.label || '其他';
  const customLabels = customGroups
    .map((group) => todo.customValues?.[group.id] ? `${group.title}：${todo.customValues[group.id]}` : '')
    .filter(Boolean);
  const lines = [
    `${index ? `${index}. ` : ''}${todo.completed ? '✅' : '⬜️'} ${todo.text}`,
    `   優先度：${priority}｜類別：${category}`,
  ];
  if (todo.dueDate) lines.push(`   期限：${todo.dueDate}`);
  if (todo.floor) lines.push(`   樓層：${todo.floor}`);
  if (customLabels.length > 0) lines.push(`   ${customLabels.join('｜')}`);
  if (todo.note?.trim()) lines.push(`   備註：${todo.note.trim()}`);
  if ((todo.photoUris?.length || 0) > 0) lines.push(`   照片：${todo.photoUris?.length} 張（照片保留於 App 內）`);
  return lines.join('\n');
};

const parseAiTodoDraft = (raw: string): AiTodoDraft => {
  const cleaned = raw.replace(/```(?:json)?/gi, '').replace(/```/g, '').trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('AI 回傳格式不完整，請再試一次。');
  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as AiTodoDraft;
  if (!parsed.text?.trim()) throw new Error('AI 沒有辨識出待辦內容，請換個方式描述。');
  return parsed;
};

const getDueBadge = (dueDate: string | null, completed: boolean) => {
  if (!dueDate) return null;
  const todayStr = getLocalDateString(new Date());
  if (completed) return { label: formatShortDate(dueDate), color: AppTheme.textMuted };
  if (dueDate < todayStr) return { label: '已逾期', color: AppTheme.danger };
  if (dueDate === todayStr) return { label: '今天到期', color: AppTheme.warning };
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dueDate === getLocalDateString(tomorrow)) return { label: '明天到期', color: AppTheme.accentStrong };
  return { label: formatShortDate(dueDate), color: AppTheme.textMuted };
};

/** 相機／相簿挑選照片，回傳 URI 列表（不超過上限） */
function pickTodoPhotoUris(currentCount: number, onPicked: (uris: string[]) => void) {
  const remain = MAX_TODO_PHOTOS - currentCount;
  if (remain <= 0) {
    Alert.alert('已達上限', `每筆待辦最多 ${MAX_TODO_PHOTOS} 張照片`);
    return;
  }
  Alert.alert('新增照片', '選擇來源', [
    {
      text: '相機',
      onPress: async () => {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('需要相機權限', '請允許使用相機拍攝輔助說明照片');
          return;
        }
        const result = await ImagePicker.launchCameraAsync({
          allowsEditing: false,
          quality: 0.7,
        });
        if (result.canceled || !result.assets?.length) return;
        onPicked(result.assets.map((a) => a.uri).slice(0, remain));
      },
    },
    {
      text: '相簿',
      onPress: async () => {
        const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!perm.granted) {
          Alert.alert('需要相簿權限', '請允許讀取相簿以加入輔助說明照片');
          return;
        }
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ImagePicker.MediaTypeOptions.Images,
          allowsMultipleSelection: true,
          selectionLimit: remain,
          quality: 0.7,
        });
        if (result.canceled || !result.assets?.length) return;
        onPicked(result.assets.map((a) => a.uri).slice(0, remain));
      },
    },
    { text: '取消', style: 'cancel' },
  ]);
}

// --- 元件：TodoCard ---
const TodoCard = ({
  todo,
  customGroups,
  onToggle,
  onEdit,
  onDelete,
  onCopy,
  onOpenPhoto,
}: {
  todo: Todo;
  customGroups: CustomPresetGroup[];
  onToggle: (id: string) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onCopy: (todo: Todo) => void;
  onOpenPhoto?: (uri: string) => void;
}) => {
  const priorityCfg = PRIORITY_CONFIG[todo.priority] || PRIORITY_CONFIG['low'];
  const categoryCfg = CATEGORY_CONFIG[todo.category] || CATEGORY_CONFIG['other'];
  const dueBadge = getDueBadge(todo.dueDate, todo.completed);
  const photos = todo.photoUris || [];

  return (
    <View style={[styles.todoCard, todo.completed && styles.todoCardCompleted]}>
      <TouchableOpacity style={styles.checkbox} onPress={() => onToggle(todo.id)}>
        {todo.completed ? (
          <View style={styles.checkboxFilled}>
            <Ionicons name="checkmark" size={16} color={AppTheme.white} />
          </View>
        ) : (
          <View style={[styles.checkboxEmpty, { borderColor: priorityCfg.color }]} />
        )}
      </TouchableOpacity>

      <TouchableOpacity style={{ flex: 1 }} onPress={() => onEdit(todo)} activeOpacity={0.7}>
        <Text selectable style={[styles.todoText, todo.completed && styles.todoTextCompleted]}>{todo.text}</Text>
        <View style={styles.todoTagRow}>
          <View style={[styles.tagPill, { backgroundColor: `${categoryCfg.color}26` }]}>
            <Ionicons name={categoryCfg.icon} size={11} color={categoryCfg.color} />
            <Text style={[styles.tagPillText, { color: categoryCfg.color }]}>{categoryCfg.label}</Text>
          </View>
          {!todo.completed && (
            <View style={[styles.tagPill, { backgroundColor: `${priorityCfg.color}26` }]}>
              <View style={[styles.tagDot, { backgroundColor: priorityCfg.color }]} />
              <Text style={[styles.tagPillText, { color: priorityCfg.color }]}>{priorityCfg.label}</Text>
            </View>
          )}
          {dueBadge && (
            <View style={[styles.tagPill, { backgroundColor: `${dueBadge.color}26` }]}>
              <Ionicons name="calendar-outline" size={11} color={dueBadge.color} />
              <Text style={[styles.tagPillText, { color: dueBadge.color }]}>{dueBadge.label}</Text>
            </View>
          )}
          {todo.floor && (
            <View style={[styles.tagPill, { backgroundColor: 'rgba(201, 149, 90, 0.18)' }]}>
              <Ionicons name="layers-outline" size={11} color={AppTheme.accent} />
              <Text style={[styles.tagPillText, { color: AppTheme.accent }]}>{todo.floor}</Text>
            </View>
          )}
          {photos.length > 0 && (
            <View style={[styles.tagPill, { backgroundColor: 'rgba(201, 149, 90, 0.18)' }]}>
              <Ionicons name="image-outline" size={11} color={AppTheme.accent} />
              <Text style={[styles.tagPillText, { color: AppTheme.accent }]}>{photos.length} 張照片</Text>
            </View>
          )}
          {customGroups.map((group) => {
            const value = todo.customValues?.[group.id];
            if (!value) return null;
            return (
              <View key={group.id} style={[styles.tagPill, { backgroundColor: `${group.color}26` }]}>
                <View style={[styles.tagDot, { backgroundColor: group.color }]} />
                <Text style={[styles.tagPillText, { color: group.color }]}>{value}</Text>
              </View>
            );
          })}
        </View>
        {!!todo.note?.trim() && (
          <View style={styles.todoNoteBox}>
            <Ionicons name="document-text-outline" size={14} color={AppTheme.textMuted} />
            <Text selectable style={styles.todoNoteText}>{todo.note.trim()}</Text>
          </View>
        )}
        {photos.length > 0 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.todoPhotoRow}
          >
            {photos.map((uri) => (
              <TouchableOpacity
                key={uri}
                onPress={() => onOpenPhoto?.(uri)}
                activeOpacity={0.85}
              >
                <Image source={{ uri }} style={styles.todoPhotoThumb} />
              </TouchableOpacity>
            ))}
          </ScrollView>
        )}
        <Text style={styles.todoEditHint}>點擊編輯</Text>
      </TouchableOpacity>

      <View style={styles.todoCardActions}>
        <TouchableOpacity
          style={styles.cardIconButton}
          onPress={() => onCopy(todo)}
          accessibilityLabel="複製待辦資訊"
        >
          <Ionicons name="copy-outline" size={18} color={AppTheme.textSecondary} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.cardIconButton}
          onPress={() => onDelete(todo.id)}
          accessibilityLabel="刪除待辦"
        >
          <Ionicons name="trash-outline" size={18} color={AppTheme.danger} />
        </TouchableOpacity>
      </View>
    </View>
  );
};

// --- 元件：編輯待辦 Modal ---
const EditTodoModal = ({
  visible,
  todo,
  customGroups,
  floorPresets,
  onSave,
  onClose,
  onPreviewPhoto,
}: {
  visible: boolean;
  todo: Todo | null;
  customGroups: CustomPresetGroup[];
  floorPresets: string[];
  onSave: (updated: Todo) => void;
  onClose: () => void;
  onPreviewPhoto: (uri: string) => void;
}) => {
  const [text, setText] = useState('');
  const [note, setNote] = useState('');
  const [priority, setPriority] = useState<Priority>('medium');
  const [category, setCategory] = useState<CategoryKey>('other');
  const [floor, setFloor] = useState('');
  const [dueDate, setDueDate] = useState<string | null>(null);
  const [customValues, setCustomValues] = useState<{ [groupId: string]: string }>({});
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [showCalendar, setShowCalendar] = useState(false);
  const [calYear, setCalYear] = useState(new Date().getFullYear());
  const [calMonth, setCalMonth] = useState(new Date().getMonth());

  useEffect(() => {
    if (!visible || !todo) return;
    setText(todo.text || '');
    setNote(todo.note || '');
    setPriority(todo.priority || 'medium');
    setCategory(todo.category || 'other');
    setFloor(todo.floor || '');
    setDueDate(todo.dueDate ?? null);
    setCustomValues({ ...(todo.customValues || {}) });
    setPhotoUris([...(todo.photoUris || [])]);
    setShowCalendar(false);
    if (todo.dueDate) {
      const [y, m] = todo.dueDate.split('-').map(Number);
      if (y && m) {
        setCalYear(y);
        setCalMonth(m - 1);
      }
    } else {
      const t = new Date();
      setCalYear(t.getFullYear());
      setCalMonth(t.getMonth());
    }
  }, [visible, todo]);

  const todayStr = getLocalDateString(new Date());
  const tomorrow = addDays(new Date(), 1);
  const tomorrowStr = getLocalDateString(tomorrow);

  const handleSave = () => {
    if (!todo) return;
    const trimmed = text.trim();
    if (!trimmed) {
      Alert.alert('請輸入內容', '待辦內容不能是空白');
      return;
    }
    onSave({
      ...todo,
      text: trimmed,
      note: note.trim(),
      priority,
      category,
      floor: floor.trim(),
      dueDate,
      customValues: { ...customValues },
      photoUris: [...photoUris],
    });
  };

  const pickPhotos = () => {
    pickTodoPhotoUris(photoUris.length, (uris) => {
      setPhotoUris((prev) => [...prev, ...uris].slice(0, MAX_TODO_PHOTOS));
    });
  };

  const removePhoto = (uri: string) => {
    setPhotoUris((prev) => prev.filter((u) => u !== uri));
  };

  return (
    <Modal
      visible={visible && !!todo}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        style={styles.editModalRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.editModalSheet}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>編輯待辦</Text>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseButton} accessibilityLabel="關閉">
              <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.modalBody}
            contentContainerStyle={{ paddingBottom: 12 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            <Text style={styles.modalSectionLabel}>待辦內容</Text>
            <TextInput
              style={[styles.fieldInput, styles.editTextArea]}
              placeholder="例如：訂購鋼筋、12F 放樣…"
              placeholderTextColor={AppTheme.textMuted}
              value={text}
              onChangeText={setText}
              multiline
              maxLength={500}
            />

            <Text style={styles.modalSectionLabel}>備註</Text>
            <TextInput
              style={[styles.fieldInput, styles.noteTextArea]}
              placeholder="補充聯絡人、數量、注意事項或回報內容…"
              placeholderTextColor={AppTheme.textMuted}
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={1000}
            />

            <View style={styles.sectionHeaderRow}>
              <Text style={styles.addSectionLabel}>
                照片說明（{photoUris.length}/{MAX_TODO_PHOTOS}）
              </Text>
              <TouchableOpacity onPress={pickPhotos} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                <Text style={styles.manageLabel}>新增照片</Text>
              </TouchableOpacity>
            </View>
            {photoUris.length === 0 ? (
              <TouchableOpacity style={styles.photoAddDashed} onPress={pickPhotos}>
                <Ionicons name="camera-outline" size={22} color={AppTheme.accentSoft} />
                <Text style={styles.photoAddDashedText}>相機／相簿加入輔助說明照片</Text>
              </TouchableOpacity>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.todoPhotoRow}
              >
                {photoUris.map((uri) => (
                  <View key={uri} style={styles.photoThumbWrap}>
                    <TouchableOpacity onPress={() => onPreviewPhoto(uri)}>
                      <Image source={{ uri }} style={styles.todoPhotoThumb} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.photoRemoveBtn}
                      onPress={() => removePhoto(uri)}
                      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    >
                      <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                    </TouchableOpacity>
                  </View>
                ))}
                {photoUris.length < MAX_TODO_PHOTOS && (
                  <TouchableOpacity style={styles.photoAddMore} onPress={pickPhotos}>
                    <Ionicons name="add" size={22} color={AppTheme.accentSoft} />
                  </TouchableOpacity>
                )}
              </ScrollView>
            )}

            <Text style={styles.modalSectionLabel}>期限</Text>
            <View style={styles.chipRow}>
              <TouchableOpacity
                style={[styles.choiceChip, dueDate === todayStr && styles.choiceChipActive]}
                onPress={() => setDueDate(todayStr)}
              >
                <Text style={[styles.choiceChipText, dueDate === todayStr && styles.choiceChipTextActive]}>
                  今天
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.choiceChip, dueDate === tomorrowStr && styles.choiceChipActive]}
                onPress={() => setDueDate(tomorrowStr)}
              >
                <Text
                  style={[styles.choiceChipText, dueDate === tomorrowStr && styles.choiceChipTextActive]}
                >
                  明天
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.choiceChip}
                onPress={() => {
                  const t = new Date();
                  setCalYear(t.getFullYear());
                  setCalMonth(t.getMonth());
                  setShowCalendar(true);
                }}
              >
                <Ionicons name="calendar-outline" size={14} color={AppTheme.accentSoft} />
                <Text style={styles.choiceChipText}>
                  {dueDate && dueDate !== todayStr && dueDate !== tomorrowStr
                    ? formatShortDate(dueDate)
                    : '選日期'}
                </Text>
              </TouchableOpacity>
              {dueDate && (
                <TouchableOpacity style={styles.choiceChip} onPress={() => setDueDate(null)}>
                  <Text style={styles.choiceChipText}>清除</Text>
                </TouchableOpacity>
              )}
            </View>

            <Text style={styles.modalSectionLabel}>樓層</Text>
            <View style={styles.floorInputRow}>
              <TextInput
                style={[styles.fieldInput, styles.floorInputFlex]}
                placeholder="樓層（數字或名稱）"
                placeholderTextColor={AppTheme.textMuted}
                value={floor}
                onChangeText={setFloor}
              />
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => {
                  const num = parseInt(floor, 10) || 0;
                  if (num > 1) setFloor(String(num - 1));
                }}
              >
                <Text style={styles.stepBtnText}>−1</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.stepBtn}
                onPress={() => {
                  const num = parseInt(floor, 10) || 0;
                  if (num < 100) setFloor(String(num + 1));
                }}
              >
                <Text style={styles.stepBtnText}>+1</Text>
              </TouchableOpacity>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.chipScroll}
            >
              {floorPresets.map((f) => {
                const active = floor === f;
                return (
                  <TouchableOpacity
                    key={f}
                    style={[styles.choiceChip, active && styles.choiceChipActive]}
                    onPress={() => setFloor(f)}
                  >
                    <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>{f}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <Text style={styles.modalSectionLabel}>優先度</Text>
            <View style={styles.chipRow}>
              {(Object.keys(PRIORITY_CONFIG) as Priority[]).map((p) => {
                const active = priority === p;
                const cfg = PRIORITY_CONFIG[p];
                return (
                  <TouchableOpacity
                    key={p}
                    onPress={() => setPriority(p)}
                    style={[
                      styles.choiceChip,
                      { borderColor: cfg.color },
                      active && { backgroundColor: cfg.color, borderColor: cfg.color },
                    ]}
                  >
                    <View
                      style={[
                        styles.priorityDot,
                        { backgroundColor: active ? AppTheme.white : cfg.color },
                      ]}
                    />
                    <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                      {cfg.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.modalSectionLabel}>類別</Text>
            <View style={styles.chipRow}>
              {(Object.keys(CATEGORY_CONFIG) as CategoryKey[]).map((key) => {
                const cfg = CATEGORY_CONFIG[key];
                const active = category === key;
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => setCategory(key)}
                    style={[
                      styles.choiceChip,
                      active && { backgroundColor: cfg.color, borderColor: cfg.color },
                    ]}
                  >
                    <Ionicons name={cfg.icon} size={15} color={active ? AppTheme.white : cfg.color} />
                    <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                      {cfg.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {customGroups.map((group) => (
              <View key={group.id}>
                <Text style={styles.modalSectionLabel}>{group.title}</Text>
                <View style={styles.chipRow}>
                  {group.options.map((opt) => {
                    const active = customValues[group.id] === opt;
                    return (
                      <TouchableOpacity
                        key={opt}
                        onPress={() =>
                          setCustomValues((prev) => ({
                            ...prev,
                            [group.id]: active ? '' : opt,
                          }))
                        }
                        style={[
                          styles.choiceChip,
                          active && { backgroundColor: group.color, borderColor: group.color },
                        ]}
                      >
                        <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                          {opt}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                  {group.options.length === 0 && (
                    <Text style={styles.presetEmptyText}>尚無選項</Text>
                  )}
                </View>
              </View>
            ))}
          </ScrollView>


          <View style={styles.modalFooter}>
            <TouchableOpacity style={styles.modalCancelButton} onPress={onClose}>
              <Text style={styles.modalCancelButtonText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.modalSaveButton, !text.trim() && { opacity: 0.5 }]}
              disabled={!text.trim()}
              onPress={handleSave}
            >
              <Text style={styles.modalSaveButtonText}>儲存</Text>
            </TouchableOpacity>
          </View>
        </View>

        <CalendarModal
          visible={showCalendar}
          year={calYear}
          month={calMonth}
          selectedDate={dueDate || todayStr}
          onSelect={(dateStr: string) => {
            setDueDate(dateStr);
            setShowCalendar(false);
          }}
          onClose={() => setShowCalendar(false)}
          onChangeMonth={(delta: number) => {
            let m = calMonth + delta;
            let y = calYear;
            if (m < 0) {
              m = 11;
              y -= 1;
            } else if (m > 11) {
              m = 0;
              y += 1;
            }
            setCalMonth(m);
            setCalYear(y);
          }}
        />
      </KeyboardAvoidingView>
    </Modal>
  );
};

// --- 元件：全月曆 Modal ---
const CalendarModal = ({ visible, year, month, selectedDate, onSelect, onClose, onChangeMonth }: any) => {
  const today = new Date();
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  const grid = getMonthGrid(year, month);

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { maxWidth: 380 }]}>
          <Text style={styles.modalTitle}>選擇日期</Text>

          <View style={styles.monthNavRow}>
            <TouchableOpacity onPress={() => onChangeMonth(-1)}>
              <Text style={styles.monthNavButton}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthTitle}>{year} 年 {month + 1} 月</Text>
            <TouchableOpacity onPress={() => onChangeMonth(1)}>
              <Text style={styles.monthNavButton}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.weekdayHeaderRow}>
            {weekdays.map((w) => (
              <Text key={w} style={styles.weekdayHeaderText}>{w}</Text>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {grid.map((d, i) => {
              const dateStr = getLocalDateString(d);
              const isCurrentMonth = d.getMonth() === month;
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === getLocalDateString(today);
              return (
                <TouchableOpacity
                  key={i}
                  style={[styles.calendarDay, isSelected && styles.calendarDaySelected]}
                  onPress={() => onSelect(dateStr)}
                >
                  <Text style={[
                    styles.calendarDayText,
                    !isCurrentMonth && { color: AppTheme.textDim },
                    isToday && !isSelected && { color: AppTheme.accentStrong, fontWeight: '700' },
                    isSelected && { color: AppTheme.textOnAccent, fontWeight: '700' },
                  ]}>
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity style={styles.modalCloseButton} onPress={onClose}>
            <Text style={styles.modalCloseButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// --- 元件：預設值管理 Modal ---
// --- 元件：單一自訂類別的選項管理 Modal ---
const PresetManagerModal = ({
  visible,
  title,
  presets,
  placeholder,
  onAdd,
  onRemove,
  onClose,
}: {
  visible: boolean;
  title: string;
  presets: string[];
  placeholder: string;
  onAdd: (value: string) => void;
  onRemove: (index: number) => void;
  onClose: () => void;
}) => {
  const [inputText, setInputText] = useState('');

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { padding: 20 }]}>
          <Text style={styles.modalTitle}>{title}</Text>

          <ScrollView style={{ maxHeight: 260, marginTop: 12 }}>
            {presets.map((p, idx) => (
              <View key={idx} style={styles.presetListRow}>
                <Text style={styles.presetListText}>{p}</Text>
                <TouchableOpacity onPress={() => onRemove(idx)}>
                  <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                </TouchableOpacity>
              </View>
            ))}
            {presets.length === 0 && (
              <Text style={styles.presetEmptyText}>目前沒有項目，新增一個吧</Text>
            )}
          </ScrollView>

          <View style={styles.presetAddRow}>
            <TextInput
              style={[styles.presetModalInput, { flex: 1 }]}
              value={inputText}
              onChangeText={setInputText}
              placeholder={placeholder}
              placeholderTextColor={AppTheme.textMuted}
            />
            <TouchableOpacity
              style={styles.presetAddButton}
              onPress={() => {
                if (inputText.trim()) {
                  onAdd(inputText.trim());
                  setInputText('');
                }
              }}
            >
              <Ionicons name="add" size={20} color={AppTheme.white} />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.presetModalDoneButton} onPress={onClose}>
            <Text style={styles.presetModalDoneButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// --- 元件：建立全新的自訂類別（標題＋選項） ---
const CreateCustomGroupModal = ({
  visible,
  onCreate,
  onClose,
}: {
  visible: boolean;
  onCreate: (title: string, options: string[]) => void;
  onClose: () => void;
}) => {
  const [title, setTitle] = useState('');
  const [optionInput, setOptionInput] = useState('');
  const [options, setOptions] = useState<string[]>([]);

  const reset = () => {
    setTitle('');
    setOptionInput('');
    setOptions([]);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={() => {
        reset();
        onClose();
      }}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { padding: 20 }]}>
          <Text style={styles.modalTitle}>新增自訂類別</Text>

          <Text style={styles.modalSectionLabel}>類別標題</Text>
          <TextInput
            style={styles.presetModalInput}
            value={title}
            onChangeText={setTitle}
            placeholder="例如：施工方法"
            placeholderTextColor={AppTheme.textMuted}
          />

          <Text style={[styles.modalSectionLabel, { marginTop: 16 }]}>選項</Text>
          <ScrollView style={{ maxHeight: 180 }}>
            {options.map((opt, idx) => (
              <View key={idx} style={styles.presetListRow}>
                <Text style={styles.presetListText}>{opt}</Text>
                <TouchableOpacity onPress={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}>
                  <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                </TouchableOpacity>
              </View>
            ))}
            {options.length === 0 && (
              <Text style={styles.presetEmptyText}>至少新增一個選項</Text>
            )}
          </ScrollView>

          <View style={styles.presetAddRow}>
            <TextInput
              style={[styles.presetModalInput, { flex: 1 }]}
              value={optionInput}
              onChangeText={setOptionInput}
              placeholder="新增選項，例如：現場澆置"
              placeholderTextColor={AppTheme.textMuted}
            />
            <TouchableOpacity
              style={styles.presetAddButton}
              onPress={() => {
                if (optionInput.trim()) {
                  setOptions((prev) => [...prev, optionInput.trim()]);
                  setOptionInput('');
                }
              }}
            >
              <Ionicons name="add" size={20} color={AppTheme.white} />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <TouchableOpacity
              style={[styles.presetModalDoneButton, { flex: 1, backgroundColor: AppTheme.border }]}
              onPress={() => {
                reset();
                onClose();
              }}
            >
              <Text style={styles.presetModalDoneButtonText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.presetModalDoneButton, { flex: 1 }]}
              onPress={() => {
                if (!title.trim()) {
                  Alert.alert('請輸入類別標題', '例如：施工方法');
                  return;
                }
                if (options.length === 0) {
                  Alert.alert('請至少新增一個選項', '沒有選項的類別無法選擇任何東西');
                  return;
                }
                onCreate(title.trim(), options);
                reset();
              }}
            >
              <Text style={styles.presetModalDoneButtonText}>建立</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const DefaultSettingsModal = ({
  visible,
  onClose,
  settings,
  floorPresets,
  customGroups,
  onSave,
  onSaveFloorPresets,
  onDeleteGroup,
  onOpenCreateGroup,
  onAddGroupOption,
  onRemoveGroupOption,
  onReorderGroupOptions,
}: {
  visible: boolean;
  onClose: () => void;
  settings: DefaultSettings;
  floorPresets: string[];
  customGroups: CustomPresetGroup[];
  onSave: (settings: DefaultSettings) => void;
  onSaveFloorPresets: (presets: string[]) => void;
  onDeleteGroup: (id: string) => void;
  onOpenCreateGroup: () => void;
  onAddGroupOption: (groupId: string, value: string) => void;
  onRemoveGroupOption: (groupId: string, index: number) => void;
  onReorderGroupOptions: (groupId: string, options: string[]) => void;
}) => {
  const [tempSettings, setTempSettings] = useState<DefaultSettings>(settings);
  const [tempFloorPresets, setTempFloorPresets] = useState<string[]>(floorPresets);
  const [tempHiddenGroupIds, setTempHiddenGroupIds] = useState<string[]>(
    () => settings.hiddenGroupIds || []
  );
  const [tempFormOrder, setTempFormOrder] = useState<FormSectionId[]>(() =>
    buildFormSectionOrder(settings.formSectionOrder, customGroups, settings.hiddenGroupIds)
  );
  const [newFloorPreset, setNewFloorPreset] = useState('');
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');
  const [listDragging, setListDragging] = useState(false);

  const toggleExpandGroup = (groupId: string) => {
    setExpandedGroupId((prev) => (prev === groupId ? null : groupId));
    setNewOptionText('');
  };

  useEffect(() => {
    if (!visible) return;
    setTempSettings(settings);
    setTempFloorPresets(floorPresets || []);
    setTempHiddenGroupIds(settings.hiddenGroupIds || []);
    setTempFormOrder(
      buildFormSectionOrder(settings.formSectionOrder, customGroups, settings.hiddenGroupIds)
    );
    setListDragging(false);
  }, [settings, floorPresets, customGroups, visible]);

  // 隱藏狀態變更時，同步刷新表單區塊順序（去掉已隱藏類別）
  useEffect(() => {
    if (!visible) return;
    setTempFormOrder((prev) => buildFormSectionOrder(prev, customGroups, tempHiddenGroupIds));
  }, [tempHiddenGroupIds, customGroups, visible]);

  const handleSave = () => {
    onSave({
      ...tempSettings,
      hiddenGroupIds: [...tempHiddenGroupIds],
      formSectionOrder: buildFormSectionOrder(tempFormOrder, customGroups, tempHiddenGroupIds),
    });
    if (onSaveFloorPresets) onSaveFloorPresets(tempFloorPresets);
    onClose();
  };

  const addFloorPreset = () => {
    const trimmed = newFloorPreset.trim().toUpperCase();
    if (trimmed && !tempFloorPresets.includes(trimmed)) {
      setTempFloorPresets([...tempFloorPresets, trimmed]);
      setNewFloorPreset('');
    }
  };

  const removeFloorPreset = (index: number) => {
    setTempFloorPresets(tempFloorPresets.filter((_, i) => i !== index));
  };

  const toggleHiddenGroup = (groupId: string) => {
    setTempHiddenGroupIds((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>預設值設定</Text>
              <TouchableOpacity onPress={onClose} style={styles.modalCloseButton}>
                <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              style={styles.modalBody}
              scrollEnabled={!listDragging}
              keyboardShouldPersistTaps="handled"
              nestedScrollEnabled
            >
              <Text style={styles.modalSectionLabel}>新增表單排版順序</Text>
              <Text style={styles.orderHint}>
                長按左側 ≡ 拖拉調整「新增選項」各區塊順序（內容輸入固定在底部）
              </Text>
              <View style={styles.reorderList}>
                {tempFormOrder.map((secId, index) => (
                  <ReorderableRow
                    key={secId}
                    index={index}
                    count={tempFormOrder.length}
                    onDragActiveChange={setListDragging}
                    onMove={(from, to) => setTempFormOrder((prev) => reorderArray(prev, from, to))}
                  >
                    <Text style={styles.orderIndex}>{index + 1}</Text>
                    <Text style={styles.orderLabel} numberOfLines={1}>
                      {formSectionLabel(secId, customGroups)}
                    </Text>
                  </ReorderableRow>
                ))}
              </View>

              <Text style={styles.modalSectionLabel}>預設優先度</Text>
              <View style={styles.chipRow}>
                {(Object.keys(PRIORITY_CONFIG) as Priority[]).map((p) => {
                  const active = tempSettings.priority === p;
                  const cfg = PRIORITY_CONFIG[p];
                  return (
                    <TouchableOpacity
                      key={p}
                      onPress={() => setTempSettings({ ...tempSettings, priority: p })}
                      style={[
                        styles.priorityChip,
                        { borderColor: cfg.color },
                        active && { backgroundColor: cfg.color },
                      ]}
                    >
                      <View
                        style={[
                          styles.priorityDot,
                          { backgroundColor: active ? AppTheme.white : cfg.color },
                        ]}
                      />
                      <Text style={[styles.priorityChipText, active && { color: AppTheme.white }]}>
                        {cfg.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.modalSectionLabel}>預設類別</Text>
              <View style={styles.chipRow}>
                {(Object.keys(CATEGORY_CONFIG) as CategoryKey[]).map((key) => {
                  const cfg = CATEGORY_CONFIG[key];
                  const active = tempSettings.category === key;
                  return (
                    <TouchableOpacity
                      key={key}
                      onPress={() => setTempSettings({ ...tempSettings, category: key })}
                      style={[
                        styles.categoryChip,
                        active && { backgroundColor: cfg.color, borderColor: cfg.color },
                      ]}
                    >
                      <Ionicons
                        name={cfg.icon}
                        size={14}
                        color={active ? AppTheme.white : cfg.color}
                      />
                      <Text style={[styles.categoryChipText, active && { color: AppTheme.white }]}>
                        {cfg.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text style={styles.modalSectionLabel}>樓層預設選項</Text>
              <Text style={styles.orderHint}>長按 ≡ 拖拉調整順序；右側可刪除</Text>
              <View style={styles.reorderList}>
                {tempFloorPresets.map((floor, index) => (
                  <ReorderableRow
                    key={`${floor}_${index}`}
                    index={index}
                    count={tempFloorPresets.length}
                    onDragActiveChange={setListDragging}
                    onMove={(from, to) =>
                      setTempFloorPresets((prev) => reorderArray(prev, from, to))
                    }
                    trailing={
                      <TouchableOpacity
                        onPress={() => removeFloorPreset(index)}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                      </TouchableOpacity>
                    }
                  >
                    <Text style={styles.presetListText}>{floor}</Text>
                  </ReorderableRow>
                ))}
              </View>
              {tempFloorPresets.length === 0 && (
                <Text style={styles.presetEmptyText}>尚未設定樓層預設</Text>
              )}
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
                <TextInput
                  style={[styles.floorPresetInput, { flex: 1 }]}
                  placeholder="新增樓層預設 (例: 3F, B1)"
                  placeholderTextColor={AppTheme.textMuted}
                  value={newFloorPreset}
                  onChangeText={setNewFloorPreset}
                  autoCapitalize="characters"
                />
                <TouchableOpacity style={styles.floorPresetAddButton} onPress={addFloorPreset}>
                  <Text style={styles.floorPresetAddButtonText}>新增</Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.modalSectionLabel, { marginTop: 20 }]}>自訂類別（子標題）</Text>
              <Text style={styles.orderHint}>
                點眼睛可隱藏不常用的類別；展開後長按 ≡ 拖拉調整子項目順序
              </Text>
              {customGroups.map((group) => {
                const isExpanded = expandedGroupId === group.id;
                const isHidden = tempHiddenGroupIds.includes(group.id);
                return (
                  <View
                    key={group.id}
                    style={[styles.customGroupBlock, isHidden && styles.customGroupHidden]}
                  >
                    <View style={styles.presetListRow}>
                      <TouchableOpacity
                        style={styles.customGroupTitleHit}
                        onPress={() => toggleExpandGroup(group.id)}
                      >
                        <View style={[styles.tagDot, { backgroundColor: group.color, marginRight: 8 }]} />
                        <View style={{ flex: 1 }}>
                          <Text
                            style={[styles.presetListText, isHidden && styles.hiddenGroupTitle]}
                            numberOfLines={1}
                          >
                            {group.title}（{group.options.length}）
                          </Text>
                          {isHidden ? (
                            <Text style={styles.hiddenBadgeText}>已隱藏 · 新增表單不顯示</Text>
                          ) : null}
                        </View>
                        <Ionicons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={18}
                          color={AppTheme.textMuted}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.groupActionBtn}
                        onPress={() => toggleHiddenGroup(group.id)}
                        accessibilityLabel={isHidden ? '顯示類別' : '隱藏類別'}
                      >
                        <Ionicons
                          name={isHidden ? 'eye-off-outline' : 'eye-outline'}
                          size={20}
                          color={isHidden ? AppTheme.textMuted : AppTheme.accentSoft}
                        />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.groupActionBtn}
                        onPress={() => onDeleteGroup(group.id)}
                        accessibilityLabel="刪除類別"
                      >
                        <Ionicons name="trash-outline" size={18} color={AppTheme.danger} />
                      </TouchableOpacity>
                    </View>

                    {isExpanded && (
                      <View style={styles.customGroupExpanded}>
                        {group.options.length > 0 ? (
                          <View style={styles.reorderList}>
                            {group.options.map((opt, idx) => (
                              <ReorderableRow
                                key={`${group.id}_${opt}_${idx}`}
                                index={idx}
                                count={group.options.length}
                                onDragActiveChange={setListDragging}
                                onMove={(from, to) => {
                                  onReorderGroupOptions(
                                    group.id,
                                    reorderArray(group.options, from, to)
                                  );
                                }}
                                trailing={
                                  <TouchableOpacity
                                    onPress={() => onRemoveGroupOption(group.id, idx)}
                                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                  >
                                    <Ionicons name="close-circle" size={18} color={AppTheme.danger} />
                                  </TouchableOpacity>
                                }
                              >
                                <Text style={styles.presetListText} numberOfLines={1}>
                                  {opt}
                                </Text>
                              </ReorderableRow>
                            ))}
                          </View>
                        ) : (
                          <Text style={styles.presetEmptyText}>還沒有選項</Text>
                        )}
                        <View style={styles.presetAddRow}>
                          <TextInput
                            style={[styles.presetModalInput, { flex: 1 }]}
                            value={newOptionText}
                            onChangeText={setNewOptionText}
                            placeholder={`新增${group.title}選項`}
                            placeholderTextColor={AppTheme.textMuted}
                          />
                          <TouchableOpacity
                            style={styles.presetAddButton}
                            onPress={() => {
                              if (newOptionText.trim()) {
                                onAddGroupOption(group.id, newOptionText.trim());
                                setNewOptionText('');
                              }
                            }}
                          >
                            <Ionicons name="add" size={20} color={AppTheme.white} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}
              {customGroups.length === 0 && (
                <Text style={styles.presetEmptyText}>還沒有任何自訂類別</Text>
              )}
              <TouchableOpacity style={styles.createGroupButton} onPress={onOpenCreateGroup}>
                <Ionicons name="add-circle-outline" size={18} color={AppTheme.accentSoft} />
                <Text style={styles.createGroupButtonText}>新增自訂類別</Text>
              </TouchableOpacity>
            </ScrollView>

            <View style={styles.modalFooter}>
              <TouchableOpacity style={styles.modalCancelButton} onPress={onClose}>
                <Text style={styles.modalCancelButtonText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveButton} onPress={handleSave}>
                <Text style={styles.modalSaveButtonText}>儲存</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
};

// --- 主畫面 ---
export default function TodoScreen() {
  const { selectedModel, userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(8);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [newText, setNewText] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newPriority, setNewPriority] = useState<Priority>('medium');
  const [newCategory, setNewCategory] = useState<CategoryKey>('other');
  const [newFloor, setNewFloor] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);
  const [showCreateOptions, setShowCreateOptions] = useState(false);
  const [aiProcessingLabel, setAiProcessingLabel] = useState<string | null>(null);
  const [aiResultMessage, setAiResultMessage] = useState('');
  const [showFastInputModal, setShowFastInputModal] = useState(false);
  const [fastInputTarget, setFastInputTarget] = useState<TodoFastInputTarget>('todo');
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);
  const [fastInputCategories, setFastInputCategories] = useState<SitePresetCategory[]>([]);

  // ====== 新增：接收 AI 總機傳來的參數 ======
  const params = useLocalSearchParams();

  useEffect(() => {
    if (params.aiAutoFill) {
      try {
        const autoFillData = JSON.parse(params.aiAutoFill as string);
        
        if (autoFillData.todoText) {
          setNewText(autoFillData.todoText);
        }
        if (autoFillData.floor) {
          setNewFloor(String(autoFillData.floor));
        }
        if (autoFillData.priority) {
          setNewPriority(autoFillData.priority);
        }
        if (autoFillData.category) {
          setNewCategory(autoFillData.category);
        }

        Alert.alert(
          '💡 AI 總機幫您填寫好了！',
          '已經填入待辦內容與相關設定，確認後請按「新增到待辦清單」。'
        );
      } catch (e) {
        console.log('解析自動填寫參數失敗', e);
      }
    }
  }, [params.aiAutoFill]);
  // =====================================

  // 頂部週曆：直接設定「接下來新增的待辦事項」要用的期限，不再用來篩選清單
  const baseMonday = useMemo(() => getMondayOfWeek(new Date()), []);
  const [currentMonday, setCurrentMonday] = useState<Date>(baseMonday);
  const [newDueDate, setNewDueDate] = useState<string | null>(null);
  const weekPages = [-3, -2, -1, 0, 1, 2, 3];
  const initialPageIndex = 3;

  const [showDueDateCalendar, setShowDueDateCalendar] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());

  const [defaultSettings, setDefaultSettings] = useState<DefaultSettings>({
    priority: 'medium',
    category: 'other',
    formSectionOrder: DEFAULT_FORM_SECTION_ORDER,
  });
  const [floorPresets, setFloorPresets] = useState<string[]>(FLOOR_PRESETS);

  // 自訂類別（例如：區域／常用材料／常用工項類型，或任何使用者自己建立的類別）
  const [customGroups, setCustomGroups] = useState<CustomPresetGroup[]>(DEFAULT_CUSTOM_GROUPS);
  const [newCustomValues, setNewCustomValues] = useState<{ [groupId: string]: string }>({});
  const [newPhotoUris, setNewPhotoUris] = useState<string[]>([]);
  const [previewPhotoUri, setPreviewPhotoUri] = useState<string | null>(null);
  const [, setShowCreateGroupModal] = useState(false);
  const [, setEditingGroupId] = useState<string | null>(null);
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);

  const hiddenGroupIds = defaultSettings.hiddenGroupIds || [];

  const formSectionOrder = useMemo(
    () =>
      buildFormSectionOrder(
        defaultSettings.formSectionOrder,
        customGroups,
        hiddenGroupIds
      ),
    [defaultSettings.formSectionOrder, customGroups, hiddenGroupIds]
  );

  const createFormSectionOrder = useMemo(
    () => formSectionOrder.filter((sectionId) => sectionId === 'photos' || sectionId === 'note'),
    [formSectionOrder]
  );

  const visibleCustomGroups = useMemo(
    () => customGroups.filter((g) => !hiddenGroupIds.includes(g.id)),
    [customGroups, hiddenGroupIds]
  );

  useEffect(() => {
    const load = async () => {
      try {
        const [savedTodos, savedSettings, savedFloorPresets, siteCats] = await Promise.all([
          AsyncStorage.getItem(TODO_STORAGE_KEY),
          AsyncStorage.getItem(DEFAULT_SETTINGS_KEY),
          AsyncStorage.getItem(FLOOR_PRESETS_KEY),
          loadSitePresets(),
        ]);
        if (savedTodos) {
          const parsed = JSON.parse(savedTodos) as Todo[];
          setTodos(
            parsed.map((t) => ({
              ...t,
              photoUris: Array.isArray(t.photoUris) ? t.photoUris : [],
              note: typeof t.note === 'string' ? t.note : '',
              customValues: t.customValues || {},
            }))
          );
        }
        if (savedSettings) {
          const settings = JSON.parse(savedSettings) as DefaultSettings;
          setDefaultSettings({
            priority: settings.priority || 'medium',
            category: settings.category || 'other',
            formSectionOrder: settings.formSectionOrder || DEFAULT_FORM_SECTION_ORDER,
            hiddenGroupIds: Array.isArray(settings.hiddenGroupIds)
              ? settings.hiddenGroupIds.map(String)
              : [],
          });
          setNewPriority(settings.priority || 'medium');
          setNewCategory(settings.category || 'other');
        }
        if (savedFloorPresets) {
          setFloorPresets(JSON.parse(savedFloorPresets));
        }
        const groups = siteCatsToTodoGroups(siteCats);
        setFastInputCategories(siteCats);
        setCustomGroups(groups.length > 0 ? groups : DEFAULT_CUSTOM_GROUPS);
      } catch (e) {
        console.log('載入資料失敗', e);
      } finally {
        setLoaded(true);
      }
    };
    load();
  }, []);

  // 從其他頁（相機／快速輸入）改完詞庫回來時同步
  useFocusEffect(
    useCallback(() => {
      if (!loaded) return;
      loadSitePresets()
        .then((cats) => {
          setFastInputCategories(cats);
          const groups = siteCatsToTodoGroups(cats);
          if (groups.length > 0) setCustomGroups(groups);
        })
        .catch((e) => console.log('同步全站 preset 失敗', e));
    }, [loaded])
  );

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(todos)).catch((e) =>
      console.log('儲存待辦事項失敗', e)
    );
  }, [todos, loaded]);

  useEffect(() => {
    if (!loaded) return;
    syncTodoGroupsToSite(customGroups).catch((e) => console.log('同步詞庫到全站失敗', e));
  }, [customGroups, loaded]);

  useEffect(() => () => {
    aiAbortControllerRef.current?.abort();
  }, []);

  const fastInputValue = fastInputTarget === 'todo' ? newText : newNote;

  const setFastInputValue = (value: string) => {
    if (fastInputTarget === 'todo') setNewText(value);
    else setNewNote(value);
  };

  const openFastInput = (target: TodoFastInputTarget) => {
    setFastInputTarget(target);
    setFastInputHistory([]);
    Keyboard.dismiss();
    setShowFastInputModal(true);
  };

  const updateFastInputValue = (value: string) => {
    setFastInputHistory((history) => [...history, fastInputValue]);
    setFastInputValue(value);
  };

  const appendFastInputText = (value: string) => {
    const nextValue = fastInputValue ? `${fastInputValue} ${value}` : value;
    updateFastInputValue(nextValue);
  };

  const undoFastInput = () => {
    setFastInputHistory((history) => {
      if (history.length === 0) return history;
      const nextHistory = [...history];
      const previousValue = nextHistory.pop();
      if (previousValue !== undefined) setFastInputValue(previousValue);
      return nextHistory;
    });
  };

  const updateFastInputCategories = (next: SitePresetCategory[]) => {
    setFastInputCategories(next);
    saveSitePresets(next).catch((error) => console.log('儲存快速輸入詞庫失敗', error));
  };

  const toggleFastInputCategory = (categoryId: string) => {
    setFastInputCategories((categories) => {
      const next = categories.map((category) => category.id === categoryId
        ? { ...category, visible: !category.visible }
        : category
      );
      saveSitePresets(next).catch((error) => console.log('儲存快速輸入分類狀態失敗', error));
      return next;
    });
  };

  const applyAiDraft = (draft: AiTodoDraft) => {
    const validPriorities: Priority[] = ['high', 'medium', 'low'];
    const validCategories: CategoryKey[] = ['progress', 'safety', 'material', 'manpower', 'other'];
    setNewText(draft.text.trim());
    setNewNote((draft.note || '').trim());
    setNewPriority(validPriorities.includes(draft.priority as Priority) ? draft.priority as Priority : defaultSettings.priority);
    setNewCategory(validCategories.includes(draft.category as CategoryKey) ? draft.category as CategoryKey : defaultSettings.category);
    setNewFloor((draft.floor || '').trim());
    if (draft.dueDate === null || /^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate || '')) {
      setNewDueDate(draft.dueDate || null);
    }
    if (draft.note || draft.floor || draft.dueDate) setShowCreateOptions(true);
    setAiResultMessage('AI 已整理完成，您可以直接修改上方內容，確認後再新增。');
  };

  const requestAiTodoDraft = async (sourceText: string, signal: AbortSignal) => {
    const vocabulary = (userVocabulary || '').trim().slice(0, 3500);
    const response = await fetchAiChat({
        model: selectedModel === 'gpt-4o' ? 'gpt-4o' : 'gpt-4o-mini',
        temperature: 0.2,
        messages: [
          {
            role: 'system',
            content: `你是台灣營造工地的待辦助理。今天日期是 ${getLocalDateString(new Date())}。
請把使用者的描述整理成一筆清楚、可執行的待辦事項，並只回傳一個 JSON 物件，不要 Markdown。
格式：{"text":"待辦主旨","note":"補充細節","priority":"high|medium|low","category":"progress|safety|material|manpower|other","floor":"樓層或空字串","dueDate":"YYYY-MM-DD 或 null"}
不得捏造姓名、數量、日期、樓層或施工事實。若未提及期限請填 null。
【首頁專有名詞設定】${vocabulary || '目前未設定'}
辨識與整理時必須優先採用上述專有名詞的原始寫法，不可擅自改成近義詞或一般用語。`,
          },
          { role: 'user', content: sourceText.trim() },
        ],
      }, { signal });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error?.message || `AI 分析失敗（${response.status}）`);
    }
    const data = await response.json();
    return parseAiTodoDraft(String(data?.choices?.[0]?.message?.content || ''));
  };

  const transcribeAiTodoAudio = async (uri: string, signal: AbortSignal) => {
    const formData = new FormData();
    formData.append('file', { uri, name: 'todo-input.m4a', type: 'audio/m4a' } as any);
    formData.append('model', 'whisper-1');
    formData.append('language', 'zh');
    formData.append(
      'prompt',
      `${WHISPER_PROMPT_VOCABULARY} 首頁專有名詞設定：${userVocabulary || '目前未設定'}`.slice(0, 1000)
    );
    const response = await fetchAiTranscription(formData, { signal });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error?.message || `語音辨識失敗（${response.status}）`);
    }
    const data = await response.json();
    const transcript = String(data?.text || '').trim();
    if (!transcript) throw new Error('沒有辨識到語音內容，請重新錄音。');
    return transcript;
  };

  const runAiAnalysis = async (sourceText: string) => {
    const text = sourceText.trim();
    if (!text) {
      Alert.alert('請先輸入內容', '請說出或輸入要建立的待辦事項。');
      return;
    }
    aiAbortControllerRef.current?.abort();
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiResultMessage('');
    setAiProcessingLabel('AI 正在整理待辦…');
    try {
      const draft = await requestAiTodoDraft(text, controller.signal);
      applyAiDraft(draft);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        Alert.alert('AI 建立失敗', (error as Error).message || '請確認網路後再試一次。');
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiProcessingLabel(null);
      }
    }
  };

  const startAiRecording = async () => {
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('需要麥克風權限', '請允許使用麥克風，才能用語音建立待辦事項。');
        return;
      }
      setAiResultMessage('');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      Alert.alert('無法開始錄音', (error as Error).message || '請稍後再試。');
    }
  };

  const stopAiRecording = async () => {
    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('沒有取得錄音檔案，請重新錄音。');
      aiAbortControllerRef.current?.abort();
      const controller = new AbortController();
      aiAbortControllerRef.current = controller;
      setAiProcessingLabel('正在辨識語音…');
      setAiResultMessage('');
      const transcript = await transcribeAiTodoAudio(uri, controller.signal);
      setNewText(transcript);
      setAiProcessingLabel('AI 正在整理待辦…');
      const draft = await requestAiTodoDraft(transcript, controller.signal);
      applyAiDraft(draft);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        Alert.alert('語音建立失敗', (error as Error).message || '請確認網路後再試一次。');
      }
    } finally {
      aiAbortControllerRef.current = null;
      setAiProcessingLabel(null);
    }
  };

  const cancelAiProcessing = () => {
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
    setAiProcessingLabel(null);
    setAiResultMessage('已取消這次 AI 輸入。');
  };

  const handleAdd = () => {
    const text = newText.trim();
    if (!text) return;

    const newTodo: Todo = {
      id: `${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      text,
      priority: newPriority,
      category: newCategory,
      dueDate: newDueDate,
      floor: newFloor.trim(),
      customValues: newCustomValues,
      photoUris: [...newPhotoUris],
      note: newNote.trim(),
      completed: false,
      createdAt: Date.now(),
    };
    setTodos((prev) => [newTodo, ...prev]);
    setNewText('');
    setNewNote('');
    setNewFloor('');
    setNewCustomValues({});
    setNewPhotoUris([]);
    setNewPriority(defaultSettings.priority);
    setNewCategory(defaultSettings.category);
    setAiResultMessage('');
    setShowCreateOptions(false);
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    // 注意：newDueDate 故意不重設，方便你連續新增好幾筆同一天期限的待辦
  };

  const pickTodoPhotos = () => {
    pickTodoPhotoUris(newPhotoUris.length, (uris) => {
      setNewPhotoUris((prev) => [...prev, ...uris].slice(0, MAX_TODO_PHOTOS));
    });
  };

  const removeNewPhoto = (uri: string) => {
    setNewPhotoUris((prev) => prev.filter((u) => u !== uri));
  };

  const handleToggle = (id: string) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)));
  };

  const handleDelete = (id: string) => {
    Alert.alert('刪除確認', '確定要刪除這筆待辦事項嗎？此動作無法復原。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setTodos((prev) => prev.filter((t) => t.id !== id));
          setEditingTodo((cur) => (cur?.id === id ? null : cur));
        },
      },
    ]);
  };

  const handleUpdateTodo = (updated: Todo) => {
    setTodos((prev) => prev.map((t) => (t.id === updated.id ? updated : t)));
    setEditingTodo(null);
  };

  const handleCopyTodo = async (todo: Todo) => {
    await Clipboard.setStringAsync(formatTodoForCopy(todo, customGroups));
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('已複製', '這筆待辦資訊已複製，可直接貼到 LINE 或其他 App。');
  };

  const handleCopyAllTodos = async () => {
    const ordered = [...pendingTodos, ...completedTodos];
    if (ordered.length === 0) {
      Alert.alert('尚無待辦', '建立待辦事項後即可複製回報文字。');
      return;
    }
    const content = [
      `📋 工地待辦事項（共 ${ordered.length} 項）`,
      `更新時間：${new Date().toLocaleString('zh-TW')}`,
      '',
      ...ordered.map((todo, index) => formatTodoForCopy(todo, customGroups, index + 1)),
    ].join('\n\n');
    await Clipboard.setStringAsync(content);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Alert.alert('已複製全部待辦', '已轉成適合貼到 LINE 或其他 App 的文字格式。');
  };

  // 建立新的自訂類別，顏色依序輪流從調色盤裡選
  const handleCreateCustomGroup = (title: string, options: string[]) => {
    const color = CUSTOM_GROUP_COLOR_PALETTE[customGroups.length % CUSTOM_GROUP_COLOR_PALETTE.length];
    const group: CustomPresetGroup = {
      id: `${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      title,
      color,
      options,
    };
    setCustomGroups((prev) => [...prev, group]);
    setShowCreateGroupModal(false);
  };

  const handleDeleteCustomGroup = (id: string) => {
    Alert.alert('刪除類別確認', '確定要刪除這個自訂類別嗎？已經標記在待辦事項上的標籤也會一併消失。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setCustomGroups((prev) => prev.filter((g) => g.id !== id));
          setNewCustomValues((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
          setDefaultSettings((prev) => {
            const next: DefaultSettings = {
              ...prev,
              hiddenGroupIds: (prev.hiddenGroupIds || []).filter((hid) => hid !== id),
              formSectionOrder: buildFormSectionOrder(
                prev.formSectionOrder,
                customGroups.filter((g) => g.id !== id),
                (prev.hiddenGroupIds || []).filter((hid) => hid !== id)
              ),
            };
            AsyncStorage.setItem(DEFAULT_SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
            return next;
          });
        },
      },
    ]);
  };

  const handleAddGroupOption = (groupId: string, value: string) => {
    setCustomGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, options: [...g.options, value] } : g)));
  };

  const handleRemoveGroupOption = (groupId: string, index: number) => {
    setCustomGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const removed = g.options[index];
        if (newCustomValues[groupId] === removed) {
          setNewCustomValues((v) => ({ ...v, [groupId]: '' }));
        }
        return { ...g, options: g.options.filter((_, i) => i !== index) };
      })
    );
  };

  const handleReorderGroupOptions = (groupId: string, options: string[]) => {
    setCustomGroups((prev) =>
      prev.map((g) => (g.id === groupId ? { ...g, options: [...options] } : g))
    );
  };

  const handleSaveDefaultSettings = async (settings: DefaultSettings) => {
    const next: DefaultSettings = {
      priority: settings.priority,
      category: settings.category,
      hiddenGroupIds: settings.hiddenGroupIds || [],
      formSectionOrder: buildFormSectionOrder(
        settings.formSectionOrder,
        customGroups,
        settings.hiddenGroupIds
      ),
    };
    setDefaultSettings(next);
    setNewPriority(next.priority);
    setNewCategory(next.category);
    await AsyncStorage.setItem(DEFAULT_SETTINGS_KEY, JSON.stringify(next));
  };

  /** 依設定順序渲染新增表單各區塊（不含待辦文字，文字在底部輸入列） */
  const renderFormSection = (sectionId: FormSectionId) => {
    if (sectionId === 'text') {
      return null;
    }

    if (sectionId === 'note') {
      return (
        <View key="note">
          <Text style={styles.addSectionLabel}>備註</Text>
          <View style={styles.inputWithFastButton}>
            <TextInput
              style={[styles.fieldInput, styles.noteTextArea, styles.fastInputField]}
              placeholder="補充聯絡人、數量、注意事項或回報內容…"
              placeholderTextColor={AppTheme.textMuted}
              value={newNote}
              onChangeText={setNewNote}
              multiline
              maxLength={1000}
            />
            <TouchableOpacity
              style={styles.fieldFastInputButton}
              onPress={() => openFastInput('note')}
              accessibilityLabel="快速輸入備註"
            >
              <Ionicons name="flash" size={18} color={AppTheme.accentSoft} />
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (sectionId === 'photos') {
      return (
        <View key="photos">
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>
              照片說明（{newPhotoUris.length}/{MAX_TODO_PHOTOS}）
            </Text>
            <TouchableOpacity onPress={pickTodoPhotos} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={styles.manageLabel}>新增照片</Text>
            </TouchableOpacity>
          </View>
          {newPhotoUris.length === 0 ? (
            <TouchableOpacity style={styles.photoAddDashed} onPress={pickTodoPhotos}>
              <Ionicons name="camera-outline" size={22} color={AppTheme.accentSoft} />
              <Text style={styles.photoAddDashedText}>相機／相簿加入輔助說明照片</Text>
            </TouchableOpacity>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.todoPhotoRow}
            >
              {newPhotoUris.map((uri) => (
                <View key={uri} style={styles.photoThumbWrap}>
                  <TouchableOpacity onPress={() => setPreviewPhotoUri(uri)}>
                    <Image source={{ uri }} style={styles.todoPhotoThumb} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.photoRemoveBtn}
                    onPress={() => removeNewPhoto(uri)}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                  </TouchableOpacity>
                </View>
              ))}
              {newPhotoUris.length < MAX_TODO_PHOTOS && (
                <TouchableOpacity style={styles.photoAddMore} onPress={pickTodoPhotos}>
                  <Ionicons name="add" size={22} color={AppTheme.accentSoft} />
                </TouchableOpacity>
              )}
            </ScrollView>
          )}
        </View>
      );
    }

    if (sectionId === 'floor') {
      return (
        <View key="floor">
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>樓層</Text>
          </View>
          <View style={styles.floorInputRow}>
            <TextInput
              style={[styles.fieldInput, styles.floorInputFlex]}
              placeholder="樓層（數字或名稱）"
              placeholderTextColor={AppTheme.textMuted}
              value={newFloor}
              onChangeText={setNewFloor}
            />
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => {
                const num = parseInt(newFloor) || 0;
                if (num > 1) setNewFloor(String(num - 1));
              }}
            >
              <Text style={styles.stepBtnText}>−1</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.stepBtn}
              onPress={() => {
                const num = parseInt(newFloor) || 0;
                if (num < 100) setNewFloor(String(num + 1));
              }}
            >
              <Text style={styles.stepBtnText}>+1</Text>
            </TouchableOpacity>
          </View>
          <Slider
            style={styles.floorSlider}
            minimumValue={1}
            maximumValue={50}
            step={1}
            value={parseInt(newFloor) || 1}
            onValueChange={(value) => setNewFloor(String(Math.round(value)))}
            minimumTrackTintColor={AppTheme.accentDeep}
            maximumTrackTintColor={AppTheme.border}
            thumbTintColor={AppTheme.accentDeep}
          />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.chipScroll}
          >
            {floorPresets.map((floor) => {
              const active = newFloor === floor;
              return (
                <TouchableOpacity
                  key={floor}
                  style={[styles.choiceChip, active && styles.choiceChipActive]}
                  onPress={() => setNewFloor(floor)}
                >
                  <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                    {floor}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      );
    }

    if (sectionId === 'priority') {
      return (
        <View key="priority">
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>優先度</Text>
          </View>
          <View style={styles.chipRow}>
            {(Object.keys(PRIORITY_CONFIG) as Priority[]).map((p) => {
              const active = newPriority === p;
              const cfg = PRIORITY_CONFIG[p];
              return (
                <TouchableOpacity
                  key={p}
                  onPress={() => setNewPriority(p)}
                  style={[
                    styles.choiceChip,
                    { borderColor: cfg.color },
                    active && { backgroundColor: cfg.color, borderColor: cfg.color },
                  ]}
                >
                  <View
                    style={[
                      styles.priorityDot,
                      { backgroundColor: active ? AppTheme.white : cfg.color },
                    ]}
                  />
                  <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                    {cfg.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (sectionId === 'category') {
      return (
        <View key="category">
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>類別</Text>
          </View>
          <View style={styles.chipRow}>
            {(Object.keys(CATEGORY_CONFIG) as CategoryKey[]).map((key) => {
              const cfg = CATEGORY_CONFIG[key];
              const active = newCategory === key;
              return (
                <TouchableOpacity
                  key={key}
                  onPress={() => setNewCategory(key)}
                  style={[
                    styles.choiceChip,
                    active && { backgroundColor: cfg.color, borderColor: cfg.color },
                  ]}
                >
                  <Ionicons
                    name={cfg.icon}
                    size={15}
                    color={active ? AppTheme.white : cfg.color}
                  />
                  <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                    {cfg.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      );
    }

    if (sectionId.startsWith('cg:')) {
      const groupId = sectionId.slice(3);
      if (hiddenGroupIds.includes(groupId)) return null;
      const group = customGroups.find((g) => g.id === groupId);
      if (!group) return null;
      return (
        <View key={sectionId}>
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>{group.title}</Text>
            <TouchableOpacity
              onPress={() => setEditingGroupId(group.id)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.manageLabel}>管理</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.chipRow}>
            {group.options.map((opt) => {
              const active = newCustomValues[group.id] === opt;
              return (
                <TouchableOpacity
                  key={opt}
                  onPress={() =>
                    setNewCustomValues((prev) => ({
                      ...prev,
                      [group.id]: active ? '' : opt,
                    }))
                  }
                  style={[
                    styles.choiceChip,
                    active && { backgroundColor: group.color, borderColor: group.color },
                  ]}
                >
                  <Text style={[styles.choiceChipText, active && styles.choiceChipTextActive]}>
                    {opt}
                  </Text>
                </TouchableOpacity>
              );
            })}
            {group.options.length === 0 && (
              <Text style={styles.presetEmptyText}>還沒有項目，點「管理」新增</Text>
            )}
          </View>
        </View>
      );
    }

    return null;
  };

  const handleSaveFloorPresets = async (newPresets: string[]) => {
    setFloorPresets(newPresets);
    await AsyncStorage.setItem(FLOOR_PRESETS_KEY, JSON.stringify(newPresets));
  };

  const changeMonth = (delta: number) => {
    let newMonth = calendarMonth + delta;
    let newYear = calendarYear;
    if (newMonth < 0) {
      newMonth = 11;
      newYear -= 1;
    } else if (newMonth > 11) {
      newMonth = 0;
      newYear += 1;
    }
    setCalendarMonth(newMonth);
    setCalendarYear(newYear);
  };

  const onWeekScrollEnd = (e: any) => {
    const positionIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
    const weekOffset = weekPages[positionIndex] ?? (positionIndex - initialPageIndex);
    const newMonday = addDays(baseMonday, weekOffset * 7);
    setCurrentMonday(newMonday);
  };

  const todayStr = getLocalDateString(new Date());

  const pendingTodos = todos.filter((t) => !t.completed).sort((a, b) => {
    const aOverdue = !!a.dueDate && a.dueDate < todayStr;
    const bOverdue = !!b.dueDate && b.dueDate < todayStr;
    if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;

    const aToday = a.dueDate === todayStr;
    const bToday = b.dueDate === todayStr;
    if (aToday !== bToday) return aToday ? -1 : 1;

    const rankA = PRIORITY_RANK[a.priority] ?? 2;
    const rankB = PRIORITY_RANK[b.priority] ?? 2;
    if (rankA !== rankB) return rankA - rankB;
    return b.createdAt - a.createdAt;
  });

  const completedTodos = todos.filter((t) => t.completed).sort((a, b) => b.createdAt - a.createdAt);

  return (
    <IosScreen>
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      // iOS：padding 頂起底部輸入列；Android：app.json 已設 softwareKeyboardLayoutMode=resize
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      
      <View style={styles.dateSelectorContainer}>
        <IosNavBar
          title="AI 待辦事項"
          subtitle={newDueDate ? `新待辦期限：${formatShortDate(newDueDate)}` : '新待辦尚未設定期限'}
          showBorder={false}
        />

        <View style={styles.dateHeaderRow}>
          <Text style={styles.dateRangeLabel}>{formatWeekRange(currentMonday)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            {newDueDate && (
              <TouchableOpacity onPress={() => setNewDueDate(null)}>
                <Text style={styles.clearDateLabel}>清除期限</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                const t = new Date();
                setCalendarYear(t.getFullYear());
                setCalendarMonth(t.getMonth());
                setShowDueDateCalendar(true);
              }}
            >
              <Text style={styles.calendarButtonText}>📅</Text>
            </TouchableOpacity>
          </View>
        </View>

        <FlatList
          data={weekPages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={initialPageIndex}
          getItemLayout={(_, i) => ({ length: SCREEN_W, offset: SCREEN_W * i, index: i })}
          onMomentumScrollEnd={onWeekScrollEnd}
          keyExtractor={(item) => String(item)}
          renderItem={({ item }) => {
            const weekStart = addDays(baseMonday, item * 7);
            const days = getWeekDays(weekStart);
            return (
              <View style={[styles.weekPage, { width: SCREEN_W }]}>
                {days.map((d) => {
                  const dateStr = getLocalDateString(d);
                  const isSelected = dateStr === newDueDate;
                  const isToday = dateStr === todayStr;
                  return (
                    <TouchableOpacity
                      key={dateStr}
                      style={styles.dateItem}
                      onPress={() => setNewDueDate((prev) => (prev === dateStr ? null : dateStr))}
                    >
                      <Text style={styles.dayOfWeekText}>{getDayOfWeekStr(d)}</Text>
                      <View style={[styles.dayCircle, isSelected && styles.dayCircleSelected]}>
                        <Text
                          style={[
                            styles.dayNumberText,
                            isSelected && styles.dayNumberTextSelected,
                            (!isSelected && isToday) && { color: AppTheme.accentStrong },
                          ]}
                        >
                          {d.getDate()}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          }}
        />
      </View>

      <ScrollView
        style={styles.mainScroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomInset + 20 }]}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="interactive"
      >
        {/* 建立待辦：AI 輸入置頂，詳細欄位按需展開 */}
        <View style={styles.addCard}>
          <View style={styles.addCardHeader}>
            <View style={styles.aiTitleRow}>
              <View style={styles.aiIconBadge}>
                <Ionicons name="sparkles" size={16} color={AppTheme.white} />
              </View>
              <View>
                <Text style={styles.cardSectionTitle}>AI 建立待辦</Text>
                <Text style={styles.aiSubtitle}>同一個輸入框可直接新增，也能交給 AI 整理</Text>
              </View>
            </View>
          </View>

          <View style={styles.todoInputLabelRow}>
            <Text style={styles.todoInputLabel}>待辦內容</Text>
            <Text style={styles.todoInputMeta}>必填</Text>
          </View>
          <View style={styles.inputWithFastButton}>
            <TextInput
              style={[styles.todoInput, styles.fastInputField]}
              placeholder="直接輸入待辦，或描述整件事情後按「AI 整理」"
              placeholderTextColor={AppTheme.textMuted}
              value={newText}
              onChangeText={(text) => {
                setNewText(text);
                if (aiResultMessage) setAiResultMessage('');
              }}
              multiline
              maxLength={1200}
            />
            <TouchableOpacity
              style={styles.fieldFastInputButton}
              onPress={() => openFastInput('todo')}
              accessibilityLabel="快速輸入待辦內容"
            >
              <Ionicons name="flash" size={18} color={AppTheme.accentSoft} />
            </TouchableOpacity>
          </View>

          <View style={styles.aiActionRow}>
            <TouchableOpacity
              style={[styles.aiVoiceButton, recorderState.isRecording && styles.aiVoiceButtonRecording]}
              onPress={recorderState.isRecording ? stopAiRecording : startAiRecording}
              disabled={!!aiProcessingLabel}
              accessibilityLabel={recorderState.isRecording ? '結束語音輸入' : '開始語音輸入'}
            >
              <Ionicons name={recorderState.isRecording ? 'stop' : 'mic'} size={19} color={recorderState.isRecording ? AppTheme.white : AppTheme.accentSoft} />
              <Text style={[styles.aiVoiceButtonText, recorderState.isRecording && { color: AppTheme.white }]}>
                {recorderState.isRecording ? '結束並分析' : '語音輸入'}
              </Text>
            </TouchableOpacity>

            {aiProcessingLabel ? (
              <TouchableOpacity style={styles.aiCancelButton} onPress={cancelAiProcessing} accessibilityLabel="取消 AI 分析">
                <ActivityIndicator size="small" color={AppTheme.textSecondary} />
                <Text style={styles.aiCancelButtonText}>取消</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={[styles.aiAnalyzeButton, !newText.trim() && styles.aiAnalyzeButtonDisabled]}
                onPress={() => runAiAnalysis(newText)}
                disabled={!newText.trim() || recorderState.isRecording}
                accessibilityLabel="讓 AI 整理待辦"
              >
                <Ionicons name="sparkles" size={17} color={AppTheme.white} />
                <Text style={styles.aiAnalyzeButtonText}>AI 整理</Text>
              </TouchableOpacity>
            )}
          </View>

          {recorderState.isRecording && (
            <View style={styles.recordingStatusRow}>
              <View style={styles.recordingDot} />
              <Text style={styles.recordingStatusText}>正在錄音，完成後按「結束並分析」</Text>
            </View>
          )}
          {!!aiProcessingLabel && <Text selectable style={styles.aiStatusText}>{aiProcessingLabel}</Text>}
          {!!aiResultMessage && <Text selectable style={styles.aiResultText}>{aiResultMessage}</Text>}

          <TouchableOpacity
            style={styles.createOptionsToggle}
            onPress={() => setShowCreateOptions((visible) => !visible)}
            accessibilityLabel={showCreateOptions ? '收合照片與備註' : '展開照片與備註'}
          >
            <View style={styles.createOptionsToggleLeft}>
              <Ionicons name="options-outline" size={18} color={AppTheme.textSecondary} />
              <View>
                <Text style={styles.createOptionsToggleTitle}>照片與備註</Text>
                <Text style={styles.createOptionsToggleMeta}>
                  {newPhotoUris.length > 0 ? `${newPhotoUris.length} 張照片` : '尚未加入照片'}
                  {newNote.trim() ? ' · 已填備註' : ''}
                </Text>
              </View>
            </View>
            <Ionicons name={showCreateOptions ? 'chevron-up' : 'chevron-down'} size={18} color={AppTheme.textMuted} />
          </TouchableOpacity>

          {showCreateOptions && (
            <View style={styles.createOptionsBody}>
              {createFormSectionOrder.map((secId) => renderFormSection(secId))}
            </View>
          )}

          <TouchableOpacity
            style={[styles.addTodoButton, !newText.trim() && styles.addTodoButtonDisabled]}
            disabled={!newText.trim() || !!aiProcessingLabel || recorderState.isRecording}
            onPress={handleAdd}
            accessibilityLabel="新增到待辦清單"
          >
            <Ionicons name="add-circle" size={21} color={AppTheme.white} />
            <Text style={styles.addTodoButtonText}>新增到待辦清單</Text>
          </TouchableOpacity>
        </View>

        {/* 待辦清單 */}
        <View style={styles.listSection}>
          <View style={styles.listHeaderRow}>
            <Text style={styles.sectionTitle}>待辦事項（{pendingTodos.length}）</Text>
            <TouchableOpacity style={styles.copyAllButton} onPress={handleCopyAllTodos} accessibilityLabel="複製全部待辦事項">
              <Ionicons name="copy-outline" size={16} color={AppTheme.accentSoft} />
              <Text style={styles.copyAllButtonText}>複製全部</Text>
            </TouchableOpacity>
          </View>
          {pendingTodos.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="checkmark-done-circle-outline" size={40} color={AppTheme.border} />
              <Text style={styles.emptyStateText}>目前沒有待辦事項{'\n'}使用上方輸入框建立第一筆吧</Text>
            </View>
          ) : (
            pendingTodos.map((todo) => (
              <TodoCard
                key={todo.id}
                todo={todo}
                customGroups={customGroups}
                onToggle={handleToggle}
                onEdit={setEditingTodo}
                onDelete={handleDelete}
                onCopy={handleCopyTodo}
                onOpenPhoto={setPreviewPhotoUri}
              />
            ))
          )}
        </View>

        {/* 已完成 */}
        {completedTodos.length > 0 && (
          <View style={styles.listSection}>
            <TouchableOpacity style={styles.collapseHeader} onPress={() => setShowCompleted((v) => !v)}>
              <Text style={styles.sectionTitle}>已完成（{completedTodos.length}）</Text>
              <Ionicons name={showCompleted ? 'chevron-up' : 'chevron-down'} size={18} color={AppTheme.textMuted} />
            </TouchableOpacity>
            {showCompleted &&
              completedTodos.map((todo) => (
                <TodoCard
                  key={todo.id}
                  todo={todo}
                  customGroups={customGroups}
                  onToggle={handleToggle}
                  onEdit={setEditingTodo}
                  onDelete={handleDelete}
                  onCopy={handleCopyTodo}
                  onOpenPhoto={setPreviewPhotoUri}
                />
              ))}
          </View>
        )}
      </ScrollView>

      <EditTodoModal
        visible={!!editingTodo}
        todo={editingTodo}
        customGroups={visibleCustomGroups}
        floorPresets={floorPresets}
        onSave={handleUpdateTodo}
        onClose={() => setEditingTodo(null)}
        onPreviewPhoto={setPreviewPhotoUri}
      />

      {/* 照片全螢幕預覽 */}
      <Modal
        visible={!!previewPhotoUri}
        transparent
        animationType="fade"
        onRequestClose={() => setPreviewPhotoUri(null)}
      >
        <View style={styles.photoPreviewOverlay}>
          <TouchableOpacity
            style={styles.photoPreviewClose}
            onPress={() => setPreviewPhotoUri(null)}
          >
            <Ionicons name="close" size={28} color={AppTheme.white} />
          </TouchableOpacity>
          {previewPhotoUri ? (
            <Image source={{ uri: previewPhotoUri }} style={styles.photoPreviewImage} contentFit="contain" />
          ) : null}
        </View>
      </Modal>

      <Modal
        visible={showFastInputModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowFastInputModal(false)}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.fastInputModalOverlay}
        >
          <View style={[styles.fastInputModalContent, { paddingBottom: Math.max(bottomInset, 20) }]}>
            <View style={styles.fastInputModalHeader}>
              <TouchableOpacity
                style={styles.fastInputUndoButton}
                onPress={undoFastInput}
                disabled={fastInputHistory.length === 0}
                accessibilityLabel="復原快速輸入"
              >
                <Ionicons
                  name="arrow-undo"
                  size={21}
                  color={fastInputHistory.length > 0 ? AppTheme.accentSoft : AppTheme.textMuted}
                />
              </TouchableOpacity>
              <Text style={styles.fastInputModalTitle}>
                {fastInputTarget === 'todo' ? '⚡ 快速輸入待辦內容' : '⚡ 快速輸入備註'}
              </Text>
              <TouchableOpacity
                style={styles.fastInputCloseButton}
                onPress={() => setShowFastInputModal(false)}
                accessibilityLabel="關閉快速輸入"
              >
                <Ionicons name="close" size={22} color={AppTheme.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.fastInputPreviewArea}>
              <ClearableTextInput
                style={styles.fastInputPreviewInput}
                value={fastInputValue}
                onChangeText={updateFastInputValue}
                multiline
                placeholder="點選下方標籤快速輸入…"
                placeholderTextColor={AppTheme.textMuted}
              />
            </View>

            <View style={styles.fastInputPanelBody}>
              <FastInputPanel
                siteCategories={fastInputCategories}
                onAppend={appendFastInputText}
                onToggleCategory={toggleFastInputCategory}
                onUpdateCategories={updateFastInputCategories}
                currentText={fastInputValue}
                reportDate={newDueDate || getLocalDateString(new Date())}
                onSelectDate={setNewDueDate}
                projectName=""
                onSelectProject={() => {}}
                defaultFloor={newFloor || '12'}
                rememberLastFloor
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <CalendarModal
        visible={showDueDateCalendar}
        year={calendarYear}
        month={calendarMonth}
        selectedDate={newDueDate || todayStr}
        onSelect={(dateStr: string) => {
          setNewDueDate(dateStr);
          setShowDueDateCalendar(false);
          const [y, m, d] = dateStr.split('-').map(Number);
          setCurrentMonday(getMondayOfWeek(new Date(y, m - 1, d)));
        }}
        onClose={() => setShowDueDateCalendar(false)}
        onChangeMonth={changeMonth}
      />

    </KeyboardAvoidingView>
    </IosScreen>
  );
}

/** 全頁統一控制高度（iOS 建議可點擊區） */
const CTRL_H = 44;
const CHIP_H = 36;
const PAGE_PAD = 16;
const CARD_RADIUS = 14;
const CTRL_RADIUS = 12;

const styles = StyleSheet.create({
  mainScroll: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 20,
    paddingTop: 4,
  },
  reorderList: {
    gap: 6,
    marginBottom: 4,
  },
  reorderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    paddingVertical: 8,
    paddingHorizontal: 8,
    gap: 8,
  },
  reorderRowDraggable: {
    // 長按可拖時略強調可操作感
  },
  reorderHandle: {
    width: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 4,
  },
  reorderBody: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    minWidth: 0,
  },
  reorderTrailing: {
    paddingLeft: 4,
    justifyContent: 'center',
  },
  customGroupTitleHit: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 40,
    minWidth: 0,
  },
  groupActionBtn: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  customGroupHidden: {
    opacity: 0.72,
    borderColor: AppTheme.borderMuted,
  },
  hiddenGroupTitle: {
    color: AppTheme.textMuted,
  },
  hiddenBadgeText: {
    fontSize: 11,
    color: AppTheme.textDim,
    fontWeight: '500',
    marginTop: 2,
  },
  addCardHint: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '500',
    marginBottom: 4,
    lineHeight: 17,
  },
  dateSelectorContainer: {
    backgroundColor: AppTheme.bg,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.borderMuted,
  },
  dateHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: PAGE_PAD,
    marginBottom: 6,
    minHeight: 32,
  },
  dateRangeLabel: { fontSize: 14, fontWeight: '600', color: AppTheme.textSecondary },
  clearDateLabel: { fontSize: 13, color: AppTheme.danger, fontWeight: '600' },
  calendarButtonText: { fontSize: 20, paddingHorizontal: 4, paddingVertical: 2 },
  weekPage: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  dateItem: { alignItems: 'center', width: 44 },
  dayOfWeekText: {
    fontSize: 11,
    color: AppTheme.textMuted,
    fontWeight: '600',
    marginBottom: 4,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayCircleSelected: { backgroundColor: AppTheme.accentStrong },
  dayNumberText: { fontSize: 15, fontWeight: '600', color: AppTheme.textSecondary },
  dayNumberTextSelected: { color: AppTheme.textOnAccent },

  // —— 卡片通用 ——
  summaryCard: {
    backgroundColor: AppTheme.card,
    marginHorizontal: PAGE_PAD,
    marginTop: 14,
    padding: 16,
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  summaryTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryPercentRow: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  summaryPercent: { fontSize: 32, fontWeight: '800', color: AppTheme.accentStrong },
  summarySubtext: { fontSize: 14, color: AppTheme.textSecondary, fontWeight: '600' },
  settingsLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  progressTrack: {
    height: 8,
    backgroundColor: AppTheme.border,
    borderRadius: 4,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: AppTheme.accentStrong, borderRadius: 4 },
  summaryDetail: { fontSize: 13, color: AppTheme.textMuted, marginTop: 10 },

  addCard: {
    backgroundColor: AppTheme.card,
    marginHorizontal: PAGE_PAD,
    marginTop: 12,
    padding: 16,
    borderRadius: CARD_RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
    borderCurve: 'continuous',
  },
  aiTitleRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  aiIconBadge: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentDeep,
    borderCurve: 'continuous',
  },
  aiSubtitle: {
    color: AppTheme.textMuted,
    fontSize: 11,
    lineHeight: 16,
    paddingTop: 1,
  },
  todoInputLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 7,
  },
  todoInputLabel: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  todoInputMeta: {
    color: AppTheme.textMuted,
    fontSize: 11,
    fontWeight: '600',
  },
  todoInput: {
    minHeight: 92,
    maxHeight: 160,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    paddingHorizontal: 13,
    paddingVertical: 11,
    fontSize: 15,
    lineHeight: 21,
    textAlignVertical: 'top',
    borderCurve: 'continuous',
  },
  inputWithFastButton: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 9,
  },
  fastInputField: {
    flex: 1,
  },
  fieldFastInputButton: {
    width: 48,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  aiActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingTop: 10,
  },
  aiVoiceButton: {
    flex: 1,
    minHeight: CTRL_H,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderCurve: 'continuous',
  },
  aiVoiceButtonRecording: {
    backgroundColor: AppTheme.danger,
    borderColor: AppTheme.danger,
  },
  aiVoiceButtonText: {
    color: AppTheme.accentSoft,
    fontSize: 14,
    fontWeight: '700',
  },
  aiAnalyzeButton: {
    flex: 1,
    minHeight: CTRL_H,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderCurve: 'continuous',
  },
  aiAnalyzeButtonDisabled: {
    opacity: 0.4,
  },
  aiAnalyzeButtonText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '700',
  },
  aiCancelButton: {
    flex: 1,
    minHeight: CTRL_H,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
  },
  aiCancelButtonText: {
    color: AppTheme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
  },
  recordingStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingTop: 9,
  },
  recordingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: AppTheme.danger,
  },
  recordingStatusText: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '600',
  },
  aiStatusText: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    lineHeight: 18,
    paddingTop: 8,
  },
  aiResultText: {
    color: AppTheme.success,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '700',
    paddingTop: 8,
  },
  createOptionsToggle: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 12,
    borderRadius: 12,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  createOptionsToggleLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  createOptionsToggleTitle: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  createOptionsToggleMeta: {
    color: AppTheme.textMuted,
    fontSize: 11,
    paddingTop: 2,
  },
  createOptionsBody: {
    paddingTop: 2,
  },
  addTodoButton: {
    minHeight: 50,
    marginTop: 14,
    borderRadius: 13,
    backgroundColor: AppTheme.accentDeep,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderCurve: 'continuous',
  },
  addTodoButtonDisabled: {
    backgroundColor: AppTheme.border,
    opacity: 0.65,
  },
  addTodoButtonText: {
    color: AppTheme.white,
    fontSize: 15,
    fontWeight: '800',
  },
  cardSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: AppTheme.accentSoft,
  },
  addCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  orderHint: {
    fontSize: 12,
    color: AppTheme.textMuted,
    marginBottom: 10,
    lineHeight: 17,
  },
  orderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingVertical: 6,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
    gap: 6,
  },
  orderIndex: {
    width: 22,
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    textAlign: 'center',
  },
  orderLabel: {
    flex: 1,
    fontSize: 14,
    fontWeight: '600',
    color: AppTheme.text,
  },
  orderBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtnDisabled: { opacity: 0.4 },
  todoPhotoRow: { gap: 8, paddingTop: 10, paddingBottom: 2 },
  todoPhotoThumb: {
    width: 72,
    height: 72,
    borderRadius: 10,
    backgroundColor: AppTheme.border,
  },
  photoThumbWrap: { position: 'relative' },
  photoRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
  },
  photoAddDashed: {
    minHeight: 72,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 12,
  },
  photoAddDashedText: {
    fontSize: 13,
    color: AppTheme.accentSoft,
    fontWeight: '600',
    textAlign: 'center',
  },
  photoAddMore: {
    width: 72,
    height: 72,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoPreviewOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.92)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  photoPreviewImage: { width: '100%', height: '80%' },
  photoPreviewClose: {
    position: 'absolute',
    top: 52,
    right: 20,
    zIndex: 2,
    padding: 8,
  },

  /** 全頁統一輸入框 */
  fieldInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: CTRL_RADIUS,
    paddingHorizontal: 14,
    minHeight: CTRL_H,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '500',
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  floorInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  floorInputFlex: {
    flex: 1,
    textAlign: 'center',
    marginBottom: 0,
  },
  /** ± 按鈕與輸入框同高 */
  stepBtn: {
    backgroundColor: AppTheme.accentDeep,
    minWidth: CTRL_H,
    height: CTRL_H,
    borderRadius: CTRL_RADIUS,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  stepBtnText: {
    color: AppTheme.textOnAccent,
    fontSize: 16,
    fontWeight: '700',
  },
  floorSlider: {
    width: '100%',
    height: 36,
    marginTop: 4,
  },

  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 8,
    minHeight: 28,
  },
  addSectionLabel: {
    fontSize: 13,
    color: AppTheme.textSecondary,
    fontWeight: '700',
  },
  manageLabel: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '600',
  },

  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chipScroll: { gap: 8, paddingVertical: 2 },
  /** 全頁統一 chips：優先度 / 類別 / 樓層 / 自訂 */
  choiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: CHIP_H,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: AppTheme.bg,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
  },
  choiceChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentStrong,
  },
  choiceChipText: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.textSecondary,
  },
  choiceChipTextActive: {
    color: AppTheme.white,
  },
  priorityDot: { width: 8, height: 8, borderRadius: 4 },

  // 舊 style 名保留給 modal 等仍引用處
  priorityChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: CHIP_H,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
  },
  priorityChipText: { fontSize: 13, fontWeight: '700', color: AppTheme.text },
  categoryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: CHIP_H,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
  },
  categoryChipText: { fontSize: 13, fontWeight: '700', color: AppTheme.text },
  dueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: CHIP_H,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: AppTheme.bg,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
  },
  dueChipActive: { backgroundColor: AppTheme.accentStrong, borderColor: AppTheme.accentStrong },
  dueChipText: { fontSize: 13, color: AppTheme.textSecondary, fontWeight: '700' },
  dueChipTextActive: { color: AppTheme.white },
  floorPresetButton: {
    minHeight: CHIP_H,
    paddingHorizontal: 14,
    paddingVertical: 8,
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
    justifyContent: 'center',
  },
  floorPresetText: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  floorAdjustButton: {
    backgroundColor: AppTheme.accentDeep,
    minWidth: CTRL_H,
    height: CTRL_H,
    borderRadius: CTRL_RADIUS,
    justifyContent: 'center',
    alignItems: 'center',
  },
  floorAdjustButtonText: { color: AppTheme.textOnAccent, fontSize: 16, fontWeight: '700' },
  input: {
    backgroundColor: AppTheme.bg,
    borderRadius: CTRL_RADIUS,
    paddingHorizontal: 14,
    minHeight: CTRL_H,
    fontSize: 15,
    color: AppTheme.text,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  addInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: CTRL_RADIUS,
    paddingHorizontal: 14,
    minHeight: CTRL_H,
    color: AppTheme.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },

  addButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.accentDeep,
    minHeight: CTRL_H,
    borderRadius: CTRL_RADIUS,
    marginTop: 18,
  },
  addButtonDisabled: { backgroundColor: AppTheme.border, opacity: 0.7 },
  addButtonText: { color: AppTheme.white, fontSize: 15, fontWeight: '700' },

  listSection: { marginTop: 18, paddingHorizontal: PAGE_PAD },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: AppTheme.accentSoft },
  listHeaderRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  copyAllButton: {
    minHeight: 44,
    paddingHorizontal: 11,
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  copyAllButtonText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
  },
  collapseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    minHeight: 36,
    paddingVertical: 4,
  },
  emptyState: { alignItems: 'center', paddingVertical: 36, gap: 10 },
  emptyStateText: {
    color: AppTheme.textMuted,
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },

  todoCard: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    backgroundColor: AppTheme.card,
    borderRadius: CARD_RADIUS,
    padding: 14,
    marginTop: 10,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  todoCardCompleted: { opacity: 0.55 },
  checkbox: { paddingTop: 2 },
  checkboxEmpty: { width: 24, height: 24, borderRadius: 12, borderWidth: 2 },
  checkboxFilled: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: AppTheme.success,
    justifyContent: 'center',
    alignItems: 'center',
  },
  todoText: { fontSize: 15, color: AppTheme.text, fontWeight: '600', lineHeight: 22 },
  todoTextCompleted: { textDecorationLine: 'line-through', color: AppTheme.textMuted },
  todoTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  todoEditHint: {
    marginTop: 6,
    fontSize: 11,
    color: AppTheme.textDim,
    fontWeight: '500',
  },
  todoNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    marginTop: 8,
    borderRadius: 9,
    backgroundColor: AppTheme.bg,
    borderCurve: 'continuous',
  },
  todoNoteText: {
    flex: 1,
    color: AppTheme.textSecondary,
    fontSize: 12,
    lineHeight: 17,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  tagPillText: { fontSize: 11, fontWeight: '700' },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  todoCardActions: {
    alignItems: 'center',
    gap: 4,
    paddingTop: 0,
  },
  cardIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteIconButton: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editModalRoot: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.55)',
    justifyContent: 'flex-end',
  },
  editModalSheet: {
    backgroundColor: AppTheme.card,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    maxHeight: '92%',
    paddingBottom: Platform.OS === 'ios' ? 8 : 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  fastInputModalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.58)',
  },
  fastInputModalContent: {
    minHeight: '70%',
    maxHeight: '92%',
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  fastInputModalHeader: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
    paddingHorizontal: 10,
  },
  fastInputModalTitle: {
    color: AppTheme.text,
    fontSize: 16,
    fontWeight: '700',
  },
  fastInputUndoButton: {
    position: 'absolute',
    left: 10,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fastInputCloseButton: {
    position: 'absolute',
    right: 10,
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fastInputPreviewArea: {
    padding: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  fastInputPreviewInput: {
    minHeight: 76,
    maxHeight: 130,
    textAlignVertical: 'top',
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderColor: AppTheme.border,
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    fontSize: 15,
    lineHeight: 21,
  },
  fastInputPanelBody: {
    flex: 1,
  },
  editTextArea: {
    minHeight: 88,
    textAlignVertical: 'top',
    paddingTop: 12,
    paddingBottom: 12,
  },
  noteTextArea: {
    minHeight: 76,
    textAlignVertical: 'top',
    paddingTop: 12,
    paddingBottom: 12,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.7)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: AppTheme.card,
    borderRadius: 16,
    width: '88%',
    maxHeight: '82%',
    paddingBottom: 16,
  },

  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: AppTheme.border,
    minHeight: 52,
  },
  modalTitle: { fontSize: 17, fontWeight: '700', color: AppTheme.text, textAlign: 'center' },
  modalCloseButton: {
    minWidth: 36,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: { padding: 16 },
  modalSectionLabel: {
    fontSize: 13,
    color: AppTheme.textMuted,
    marginTop: 14,
    marginBottom: 8,
    fontWeight: '700',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: AppTheme.border,
  },
  modalCancelButton: {
    flex: 1,
    minHeight: CTRL_H,
    borderRadius: CTRL_RADIUS,
    backgroundColor: AppTheme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalCancelButtonText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600' },
  modalSaveButton: {
    flex: 1,
    minHeight: CTRL_H,
    borderRadius: CTRL_RADIUS,
    backgroundColor: AppTheme.accentDeep,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalSaveButtonText: { color: AppTheme.white, fontSize: 15, fontWeight: '700' },

  floorPresetInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: CTRL_RADIUS,
    paddingHorizontal: 12,
    minHeight: CTRL_H,
    color: AppTheme.text,
    fontSize: 15,
    borderWidth: 1,
    borderColor: AppTheme.border,
    flex: 1,
  },
  floorPresetAddButton: {
    backgroundColor: AppTheme.accentStrong,
    justifyContent: 'center',
    alignItems: 'center',
    minHeight: CTRL_H,
    paddingHorizontal: 16,
    borderRadius: CTRL_RADIUS,
  },
  floorPresetAddButtonText: { color: AppTheme.white, fontWeight: '700', fontSize: 14 },
  floorPresetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.border,
    paddingHorizontal: 12,
    minHeight: CHIP_H,
    borderRadius: 10,
  },
  floorPresetChipText: { color: AppTheme.text, fontSize: 13, fontWeight: '600' },

  monthNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 16,
    marginBottom: 12,
    paddingHorizontal: 12,
    minHeight: 44,
  },
  monthTitle: { fontSize: 17, fontWeight: '700', color: AppTheme.text },
  monthNavButton: { fontSize: 26, color: AppTheme.accentSoft, paddingHorizontal: 12 },
  weekdayHeaderRow: { flexDirection: 'row', marginBottom: 6, paddingHorizontal: 12 },
  weekdayHeaderText: {
    flex: 1,
    textAlign: 'center',
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 12 },
  calendarDay: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  calendarDaySelected: { backgroundColor: AppTheme.accentStrong },
  calendarDayText: { color: AppTheme.text, fontSize: 15, fontWeight: '500' },
  modalCloseButtonText: { color: AppTheme.textOnAccent, fontSize: 16, fontWeight: '700' },

  presetListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 44,
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  presetListText: { flex: 1, color: AppTheme.text, fontSize: 14, fontWeight: '600' },
  customGroupBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  customGroupExpanded: { paddingBottom: 12, paddingLeft: 4 },
  presetListRowNested: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 40,
    paddingVertical: 8,
    paddingLeft: 16,
  },
  presetEmptyText: { color: AppTheme.textMuted, fontSize: 13, paddingVertical: 8 },
  presetAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 },
  presetModalInput: {
    flex: 1,
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderRadius: CTRL_RADIUS,
    paddingHorizontal: 12,
    minHeight: CTRL_H,
    fontSize: 15,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  presetAddButton: {
    backgroundColor: AppTheme.accentDeep,
    width: CTRL_H,
    height: CTRL_H,
    borderRadius: CTRL_RADIUS,
    justifyContent: 'center',
    alignItems: 'center',
  },
  presetModalDoneButton: {
    backgroundColor: AppTheme.accentDeep,
    minHeight: CTRL_H,
    borderRadius: CTRL_RADIUS,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 16,
  },
  presetModalDoneButtonText: { color: AppTheme.white, fontSize: 15, fontWeight: '700' },
  createGroupButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    minHeight: CTRL_H,
    borderRadius: CTRL_RADIUS,
    marginTop: 12,
  },
  createGroupButtonText: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '700' },
});
