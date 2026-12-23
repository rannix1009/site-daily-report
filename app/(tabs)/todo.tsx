import { EntryEditFields, EntryEditSheet, type EntryEditValues } from '@/components/site/EntryEditSheet';
import { EntryFastInputModal } from '@/components/site/EntryFastInputModal';
import { TodoSettingsSheet } from '@/components/site/TodoSettingsSheet';
import { Ionicons } from '@expo/vector-icons';
import { ENTRY_COMPOSER_DOCK_HEIGHT, EntryComposerSheet, type EntryComposerHandle, type EntryCreationMode } from '@/components/site/EntryComposerSheet';
import AsyncStorage from '@/lib/projectStorage';
import { useFocusEffect } from '@react-navigation/native';
import { useGlobalContext } from '@/context/GlobalContext';
import { FastInputPanel } from '@/components/FastInputPanel';
import { ENTRY_FIELD_ORDER, ENTRY_FLOORS, EntryCreateFields } from '@/components/site/EntryCreateFields';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { ListBulkActions } from '@/components/ui/list-bulk-actions';
import { useLocalToday } from '@/hooks/use-local-today';
import { TagManagerModal } from '@/components/ui/tag-manager-modal';
import { restoreTagColor, SITE_PRESET_COLORS } from '@/constants/tag-colors';
import { TagBadge } from '@/components/ui/tag-badge';
import PhotoEditorModal from '@/components/photo/PhotoEditorModal';
import { EditablePhotoPreviewModal } from '@/components/photo/editable-photo-preview-modal';
import { AlbumPhotoActions } from '@/components/photo/album-photo-actions';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { fetchAiChat } from '@/lib/aiProxy';
import { recordingMs, transcribeAiAudioFile } from '@/lib/aiTranscription';
import { askAiConsent } from '@/lib/aiConsent';
import { findVoiceMemo, type VoiceLogRecord } from '@/lib/voiceLogStorage';
import { TODO_DEFAULT_SETTINGS_KEY, TODO_STORAGE_KEY } from '@/lib/todoStorage';
import {
  DEFAULT_SHARED_TAGS, getSharedTagColor, nextUnusedTagColor, parseSharedTags,
  MAX_TAG_NAME_LENGTH, SHARED_TAG_COLORS_KEY, SHARED_TAGS_KEY, sharedTagNameProblem,
} from '@/lib/siteTags';
import { onSharedTagRenamed, renameSharedTag } from '@/lib/sharedTagRename';
import { moveTagColor, renameTagIn } from '@/lib/tagRenames';
import {
  readTodoRemindersEnabled, setTodoRemindersEnabled, syncTodoReminders, TODO_REMINDER_HOUR,
} from '@/lib/todoReminders';
import { searchTerms, todoMatchesQuery } from '@/lib/todoSearch';
import { supportsSystemReminder } from '@/lib/localNotifications';
import { getImageAsset, makeImageAttachment, releaseImageAsset } from '@/lib/siteImageAssets';
import { findSiteImage, type SiteImage } from '@/lib/siteImageLibrary';
import {
  cleanupUnreferencedManagedMediaFiles,
  persistMediaFile,
} from '@/lib/persistentFiles';
import {
  persistPhotoEditorResult,
  repairStoredPhotoReferences,
  replacePhotoEditorState,
} from '@/lib/photoEditorStorage';
import type { PhotoEditorResult, PhotoEditorStateMap } from '@/lib/photoEditorTypes';
import { showToast } from '@/lib/toast';
// ====== 新增：用來接收首頁傳過來的參數 ======
import {
  IosNavBar,
  IosNavIconButton,
  IosNavTextButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex, colorWithAlpha } from '@/constants/app-theme';
import {
  loadSitePresets,
  saveSitePresets,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import {
  appendFastInputPiece,
  loadFastInputSpace,
  saveFastInputSpace,
  TODO_FAST_INPUT_SPACE_KEY,
} from '@/lib/fastInputSpacing';
import { formatYearMonthDay } from '@/lib/dateUtils';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import {
  Alert,
  Keyboard,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

const DEFAULT_SETTINGS_KEY = TODO_DEFAULT_SETTINGS_KEY;
const FLOOR_PRESETS_KEY = 'todoFloorPresets';
const CATEGORY_COLORS_KEY = 'todoCategoryColors';

type Priority = 'high' | 'medium' | 'low';
type TodoFastInputTarget = 'todo' | 'note';
type TodoPhotoPreviewTarget = {
  uri: string;
  todoId?: string;
};

type Todo = {
  id: string;
  text: string;
  priority: Priority;
  tags?: string[];
  dueDate: string | null; // YYYY-MM-DD
  floor: string;
  customValues: { [groupId: string]: string }; // 自訂類別 → 選中的選項
  /** 輔助說明照片（本機 URI） */
  photoUris?: string[];
  /** 原圖與尚未壓平的編輯圖層，讓照片可重複進入編輯器。 */
  photoEditorStates?: PhotoEditorStateMap;
  /** 可複製回報的補充備註 */
  note?: string;
  sourceMemoId?: string;
  sourceImageId?: string;
  completed: boolean;
  createdAt: number;
};

type TodoDraftSource = { kind: 'memo'; memo: VoiceLogRecord } | { kind: 'image'; photo: SiteImage };

/** 新增表單區塊 id：固定欄位 + cg:{groupId} */
type FormSectionId = string;

type DefaultSettings = {
  priority: Priority;
  tags: string[];
  floor?: string;
  /** 新增表單區塊順序（可在預設值設定調整） */
  formSectionOrder?: FormSectionId[];
  /** 在新增／編輯表單中隱藏的自訂類別 id（仍可在設定中管理） */
  hiddenGroupIds?: string[];
  /** 舊版本使用的單選類別，僅供讀取舊資料時轉換 */
  category?: string | string[];
};

const MAX_TODO_PHOTOS = 5;

const FIXED_FORM_SECTIONS: { id: FormSectionId; label: string }[] = [
  // 「待辦內容」使用建立卡片內的單一主要輸入框，不在額外欄位中重複顯示
  { id: 'photos', label: '照片說明' },
  { id: 'note', label: '備註' },
  { id: 'floor', label: '樓層' },
  { id: 'priority', label: '優先度' },
  { id: 'category', label: '類別' },
];

const DEFAULT_FORM_SECTION_ORDER: FormSectionId[] = ['photos', ...ENTRY_FIELD_ORDER];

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


// 新增自訂類別時依序輪流套用的顏色
const CUSTOM_GROUP_COLOR_PALETTE = SITE_PRESET_COLORS;

// 預先建立「區域」「常用材料」「常用工項類型」三個類別，跟相機回報目前的預設值一致
const DEFAULT_CUSTOM_GROUPS: CustomPresetGroup[] = [
  { id: 'area', title: '區域', color: AppTheme.primaryFill, options: ['裙樓A區', '裙樓B區', '塔樓T1', '塔樓T2', '回補區'] },
  { id: 'material', title: '常用材料', color: AppTheme.tagPalette[5], options: ['預埋件', '二次件', '樑下件', '單元'] },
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

const formatShortDate = (dateStr: string) => {
  const [, m, d] = dateStr.split('-');
  return `${Number(m)}/${Number(d)}`;
};

// --- 配置常數 ---
const PRIORITY_CONFIG: Record<Priority, { label: string; color: string }> = {
  high: { label: '高', color: AppTheme.tagPalette[0] },
  medium: { label: '中', color: AppTheme.tagPalette[2] },
  low: { label: '低', color: AppTheme.tagPalette[10] },
};

const TODO_PRIORITY_COLOR_KEYS: Record<Priority, string> = {
  high: '__priority_high',
  medium: '__priority_medium',
  low: '__priority_low',
};

const getTodoPriorityColor = (priority: Priority, colors: Record<string, string>) =>
  colors[TODO_PRIORITY_COLOR_KEYS[priority]] ?? PRIORITY_CONFIG[priority].color;


// 標籤清單和顏色和「AI 語音備忘錄」共用（lib/siteTags.ts）。
// 這裡另外存優先度的顏色，以及舊版待辦標籤（進度、安全…）的顏色，讓舊待辦上的標籤照原本的顏色顯示。
const TODO_TAG_COLORS_STORAGE_KEY = '@todo_tag_colors';
const DEFAULT_TODO_TAG_COLOR_MAP: Record<string, string> = {
  [TODO_PRIORITY_COLOR_KEYS.high]: PRIORITY_CONFIG.high.color,
  [TODO_PRIORITY_COLOR_KEYS.medium]: PRIORITY_CONFIG.medium.color,
  [TODO_PRIORITY_COLOR_KEYS.low]: PRIORITY_CONFIG.low.color,
  進度: AppTheme.tagPalette[6],
  安全: AppTheme.tagPalette[3],
  材料: AppTheme.tagPalette[1],
  人力: AppTheme.tagPalette[8],
  其他: AppTheme.tagPalette[11],
};

const LEGACY_TODO_TAG_LABELS: Record<string, string> = {
  progress: '進度',
  safety: '安全',
  material: '材料',
  manpower: '人力',
  other: '其他',
};

/** 將舊版單一 category 或新版 tags 統一轉成不重複的標籤陣列。 */
const normalizeTodoTags = (value: unknown): string[] => {
  const source = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
  return Array.from(
    new Set(
      source
        .map((tag) => LEGACY_TODO_TAG_LABELS[String(tag)] ?? String(tag))
        .map((tag) => tag.trim())
        .filter(Boolean)
    )
  );
};

const getTagColor = getSharedTagColor;

/** 已有的待辦合併共用標籤的顏色 */
const mergeSharedTagColors = (current: Record<string, string>, tagData: string | null, colorData: string | null) => {
  const shared = parseSharedTags(tagData, colorData);
  return { tags: shared.tags, colors: { ...current, ...shared.colors } };
};

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };

type AiTodoDraft = {
  text: string;
  note?: string;
  priority?: Priority;
  tags?: string[];
  /** 相容舊版 AI 回傳格式 */
  category?: string | string[];
  floor?: string;
  dueDate?: string | null;
};

const formatTodoForCopy = (
  todo: Todo,
  customGroups: CustomPresetGroup[],
  index?: number
) => {
  const priority = PRIORITY_CONFIG[todo.priority]?.label || '低';
  const category = Array.isArray(todo.tags) && todo.tags.length > 0 ? todo.tags.join(', ') : '其他';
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
  if (completed) return { label: formatShortDate(dueDate), color: AppThemeHex.textMuted };
  if (dueDate < todayStr) return { label: '已逾期', color: AppTheme.danger };
  if (dueDate === todayStr) return { label: '今天到期', color: AppTheme.warning };
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dueDate === getLocalDateString(tomorrow)) return { label: '明天到期', color: AppTheme.warning };
  return { label: formatShortDate(dueDate), color: AppThemeHex.textMuted };
};

const persistTodoPhotos = async (sourceUris: string[]) => {
  const persistedUris: string[] = [];
  for (const uri of sourceUris) {
    persistedUris.push(await persistMediaFile(uri, 'todoPhotos', 'todo'));
  }
  return persistedUris;
};

/** 相機／相簿挑選照片，回傳已保存至 App 文件目錄的 URI 列表（不超過上限） */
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
        try {
          onPicked(await persistTodoPhotos(result.assets.map((a) => a.uri).slice(0, remain)));
        } catch (error) {
          console.log('保存待辦照片失敗', error);
          Alert.alert('照片未保存', '無法將照片寫入 App 文件目錄，請再試一次。');
        }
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
          mediaTypes: ['images'],
          allowsMultipleSelection: true,
          selectionLimit: remain,
          quality: 0.7,
        });
        if (result.canceled || !result.assets?.length) return;
        try {
          onPicked(await persistTodoPhotos(result.assets.map((a) => a.uri).slice(0, remain)));
        } catch (error) {
          console.log('保存待辦照片失敗', error);
          Alert.alert('照片未保存', '無法將照片寫入 App 文件目錄，請再試一次。');
        }
      },
    },
    { text: '取消', style: 'cancel' },
  ]);
}

// --- 元件：TodoCard ---
const TodoCard = ({
  todo,
  customGroups,
  tagColorMap,
  priorityColorMap,
  expanded,
  highlighted,
  onToggleExpanded,
  onToggle,
  onEdit,
  onDelete,
  onCopy,
  onOpenMemo,
  onOpenLibraryPhoto,
  onOpenPhoto,
  onLayout,
}: {
  todo: Todo;
  customGroups: CustomPresetGroup[];
  tagColorMap: Record<string, string>;
  priorityColorMap: Record<string, string>;
  expanded: boolean;
  highlighted: boolean;
  onToggleExpanded: (id: string) => void;
  onToggle: (id: string) => void;
  onEdit: (todo: Todo) => void;
  onDelete: (id: string) => void;
  onCopy: (todo: Todo) => void;
  onOpenMemo: (memoId: string) => void;
  onOpenLibraryPhoto: (photoId: string) => void;
  onOpenPhoto?: (todoId: string, uri: string) => void;
  onLayout?: (todoId: string, y: number) => void;
}) => {
  const priorityCfg = PRIORITY_CONFIG[todo.priority] || PRIORITY_CONFIG['low'];
  const priorityColor = getTodoPriorityColor(todo.priority, priorityColorMap);
  const dueBadge = getDueBadge(todo.dueDate, todo.completed);
  const photos = todo.photoUris || [];
  const sourceMemoId = todo.sourceMemoId;
  const sourceImageId = todo.sourceImageId;
  const hasPhoto = photos.length > 0 || !!sourceImageId;
  const createdDateLabel = formatYearMonthDay(todo.createdAt);
  const highlightOpacity = useSharedValue(0);

  useEffect(() => {
    highlightOpacity.set(withTiming(highlighted ? 1 : 0, {
      duration: highlighted ? 180 : 240,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      reduceMotion: ReduceMotion.System,
    }));
  }, [highlightOpacity, highlighted]);

  const highlightStyle = useAnimatedStyle(() => ({
    opacity: highlightOpacity.get(),
  }));

  const renderRightActions = useCallback((
    _progress: unknown,
    _translation: unknown,
    swipeableMethods: { close: () => void },
  ) => (
    <TouchableOpacity
      style={styles.swipeDeleteAction}
      onPress={() => {
        swipeableMethods.close();
        onDelete(todo.id);
      }}
      activeOpacity={0.82}
      accessibilityRole="button"
      accessibilityLabel={`刪除待辦：${todo.text}`}
    >
      <Ionicons name="trash-outline" size={22} color={AppTheme.white} />
      <Text style={styles.swipeDeleteText}>刪除</Text>
    </TouchableOpacity>
  ), [onDelete, todo.id, todo.text]);

  return (
    <View
      style={styles.todoSwipeRow}
      onLayout={(event) => onLayout?.(todo.id, event.nativeEvent.layout.y)}
    >
      <ReanimatedSwipeable
        friction={1.7}
        rightThreshold={44}
        dragOffsetFromRightEdge={12}
        overshootRight={false}
        renderRightActions={renderRightActions}
        containerStyle={styles.todoSwipeContainer}
      >
        <Animated.View style={[styles.todoCard, todo.completed && styles.todoCardCompleted]}>
          <Animated.View
            pointerEvents="none"
            style={[styles.todoHighlightOverlay, highlightStyle]}
          />
      <View style={[styles.todoCardHeader, expanded && styles.todoCardHeaderExpanded]}>
        <TouchableOpacity
          style={styles.checkbox}
          onPress={() => onToggle(todo.id)}
          accessibilityLabel={todo.completed ? '設為未完成' : '設為已完成'}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: todo.completed }}
        >
          {todo.completed ? (
            <View style={styles.checkboxFilled}>
              <Ionicons name="checkmark" size={16} color={AppTheme.white} />
            </View>
          ) : (
            <View style={styles.checkboxEmpty} />
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.todoSummary, expanded && styles.todoSummaryExpanded]}
          onPress={() => onToggleExpanded(todo.id)}
          activeOpacity={0.72}
          accessibilityRole="button"
          accessibilityLabel={`${expanded ? '收起' : '展開'}待辦 ${todo.text}，${priorityCfg.label}優先，${hasPhoto ? '有照片' : '無照片'}`}
          accessibilityState={{ expanded }}
        >
          <TagBadge label={priorityCfg.label} color={priorityColor} style={styles.rowPriority} />
          <View accessible={false} style={styles.rowPhoto}>
            <Ionicons name={hasPhoto ? 'image' : 'image-outline'} size={17}
              color={hasPhoto ? AppTheme.accentSoft : AppTheme.textMuted} />
          </View>
          {/* 收起時只顯示一行；展開時直接在這裡顯示完整內容，下方不再重複一次 */}
          <Text numberOfLines={expanded ? undefined : 1}
            style={[styles.todoText, styles.rowText, todo.completed && styles.todoTextCompleted]}>
            {todo.text}
          </Text>
        </TouchableOpacity>
      </View>

      {expanded && (
        <View style={styles.todoExpandedContent}>
          <View style={styles.todoTagRow}>
            {todo.tags?.map(tag => <TagBadge key={tag} label={tag} color={getTagColor(tag, tagColorMap)} />)}
            {dueBadge && (
              <View style={[styles.tagPill, { backgroundColor: `${dueBadge.color}26` }]}>
                <Ionicons name="calendar-outline" size={11} color={dueBadge.color} />
                <Text style={[styles.tagPillText, { color: dueBadge.color }]}>{dueBadge.label}</Text>
              </View>
            )}
            {!!todo.floor && (
              <View style={[styles.tagPill, { backgroundColor: colorWithAlpha(AppTheme.accent, 0.18) }]}>
                <Ionicons name="layers-outline" size={11} color={AppTheme.accent} />
                <Text style={[styles.tagPillText, { color: AppTheme.accent }]}>{todo.floor}</Text>
              </View>
            )}
            {customGroups.map((group) => {
              const value = todo.customValues?.[group.id];
              if (!value) return null;
              return <TagBadge key={group.id} label={value} color={group.color} />;
            })}
          </View>
          {!!todo.note?.trim() && (
            <View style={styles.todoNoteBox}>
              <Ionicons name="document-text-outline" size={14} color={AppTheme.textMuted} />
              <Text selectable style={styles.todoNoteText}>{todo.note.trim()}</Text>
            </View>
          )}
          {!!sourceMemoId && (
            <TouchableOpacity style={styles.memoSourceLink} accessibilityRole="button" accessibilityLabel="查看原備忘錄"
              onPress={() => onOpenMemo(sourceMemoId)}>
              <Ionicons name="document-text-outline" size={16} color={AppTheme.accentSoft} />
              <Text style={styles.memoSourceLinkText}>查看原備忘錄</Text>
              <Ionicons name="chevron-forward" size={14} color={AppTheme.accentSoft} />
            </TouchableOpacity>
          )}
          {!!sourceImageId && (
            <TouchableOpacity style={styles.memoSourceLink} accessibilityRole="button" accessibilityLabel="查看資料庫照片"
              onPress={() => onOpenLibraryPhoto(sourceImageId)}>
              <Ionicons name="images-outline" size={16} color={AppTheme.accentSoft} />
              <Text style={styles.memoSourceLinkText}>查看資料庫照片</Text>
              <Ionicons name="chevron-forward" size={14} color={AppTheme.accentSoft} />
            </TouchableOpacity>
          )}
          {photos.length > 0 && (
            <View>
              <AlbumPhotoActions photos={photos} />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.todoPhotoRow}
              >
                {photos.map((uri, index) => (
                  <TouchableOpacity
                    key={uri}
                    onPress={() => onOpenPhoto?.(todo.id, uri)}
                    activeOpacity={0.85}
                    accessibilityRole="button"
                    accessibilityLabel={`檢視照片 ${index + 1}`}
                  >
                    <Image source={{ uri }} style={styles.todoPhotoThumb} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          )}

          <View style={styles.todoExpandedFooter}>
            <View style={styles.createdDateMeta}>
              <Ionicons name="calendar-clear-outline" size={12} color={AppTheme.textMuted} />
              <Text style={styles.createdDateMetaText}>建立 {createdDateLabel}</Text>
            </View>
            <View style={styles.todoExpandedActions}>
              <TouchableOpacity
                style={styles.todoExpandedActionButton}
                onPress={() => onEdit(todo)}
                accessibilityLabel="編輯待辦"
              >
                <Ionicons name="create-outline" size={17} color={AppTheme.accentSoft} />
                <Text style={styles.todoExpandedActionText}>編輯</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.todoExpandedActionButton}
                onPress={() => onCopy(todo)}
                accessibilityLabel="複製待辦資訊"
              >
                <Ionicons name="copy-outline" size={17} color={AppTheme.textSecondary} />
                <Text style={styles.todoExpandedActionText}>複製</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.todoExpandedActionButton}
                onPress={() => onDelete(todo.id)}
                accessibilityLabel="刪除待辦"
              >
                <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
                <Text style={[styles.todoExpandedActionText, { color: AppTheme.danger }]}>刪除</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      )}
        </Animated.View>
      </ReanimatedSwipeable>
    </View>
  );
};

// --- 元件：編輯待辦 Modal ---
const EditTodoModal = ({
  todo, availableTags, tagColorMap, onSave, onClose,
}: {
  todo: Todo;
  availableTags: string[];
  tagColorMap: Record<string, string>;
  onSave: (updated: Todo) => void;
  onClose: () => void;
}) => {
  const [values, setValues] = useState<EntryEditValues & { due: string | null }>(() => ({
    text: todo.text || '', note: todo.note || '',
    due: todo.dueDate ?? null, floor: todo.floor || '',
  }));
  const [priority, setPriority] = useState<Priority>(todo.priority || 'medium');
  const [tags, setTags] = useState(() => normalizeTodoTags(todo.tags));
  const [photos, setPhotos] = useState(() => [...(todo.photoUris ?? [])]);
  const photosRef = useRef(photos);
  photosRef.current = photos;
  const open = useRef(true);
  // Photos picked here are copied into the app right away; drop the copies nobody saved.
  const discardAddedPhotos = (uris: readonly string[]) => {
    const added = uris.filter(uri => !todo.photoUris?.includes(uri));
    if (added.length) void cleanupUnreferencedManagedMediaFiles(added).catch(error => console.log('清理待辦照片失敗', error));
  };
  useEffect(() => () => { open.current = false; }, []);

  const handleSave = () => {
    const text = values.text.trim();
    if (!text) return;
    open.current = false;
    onSave({ ...todo, text, note: values.note.trim(), priority, tags, floor: values.floor.trim(),
      dueDate: values.due, photoUris: photos });
  };

  const handleClose = () => {
    open.current = false;
    discardAddedPhotos(photosRef.current);
    onClose();
  };

  return <EntryEditSheet visible title="編輯待辦" blocked={!values.text.trim()} onClose={handleClose} onSave={handleSave}>
    <EntryEditFields source="todo" values={values} onChange={change => setValues(previous => ({ ...previous, ...change }))} maxLength={500}
      photos={{ uris: photos, limit: MAX_TODO_PHOTOS,
        onAdd: () => pickTodoPhotoUris(photosRef.current.length, uris => {
          if (!open.current) { discardAddedPhotos(uris); return; }
          setPhotos(previous => [...previous, ...uris].slice(0, MAX_TODO_PHOTOS));
        }),
        onRemove: uri => {
          setPhotos(previous => previous.filter(item => item !== uri));
          discardAddedPhotos([uri]);
        } }}
      calendar={{ title: '期限', value: values.due,
        onSelect: due => setValues(previous => ({ ...previous, due })),
        onClear: () => setValues(previous => ({ ...previous, due: null })) }}
      tags={[...availableTags, ...normalizeTodoTags(todo.tags).filter(tag => !availableTags.includes(tag))].map(tag => ({
        key: tag, label: tag, color: getTagColor(tag, tagColorMap), selected: tags.includes(tag),
        onPress: () => setTags(previous => previous.includes(tag) ? previous.filter(item => item !== tag) : [...previous, tag]),
      }))}
      priorities={(Object.keys(PRIORITY_CONFIG) as Priority[]).map(value => ({
        key: value, label: PRIORITY_CONFIG[value].label + '優先', color: getTodoPriorityColor(value, tagColorMap),
        selected: priority === value, onPress: () => setPriority(value),
      }))} />
  </EntryEditSheet>;
};
export default function TodoScreen() {
  const { selectedModel, userVocabulary } = useGlobalContext();
  const router = useRouter();
  const bottomInset = useIosBottomInset(8);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const createSheetRef = useRef<EntryComposerHandle>(null);
  const mainScrollRef = useRef<ScrollView>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [todos, setTodos] = useState<Todo[]>([]);
  const pendingTodoMediaCleanupRef = useRef<Set<string>>(new Set());
  const [expandedTodoIds, setExpandedTodoIds] = useState<Set<string>>(() => new Set());
  const [loaded, setLoaded] = useState(false);

  const [newText, setNewText] = useState('');
  const [source, setSource] = useState<TodoDraftSource | null>(null);
  const [incomingSource, setIncomingSource] = useState<TodoDraftSource | null>(null);
  const [sourceMessage, setSourceMessage] = useState('');
  const [isApplyingSource, setIsApplyingSource] = useState(false);
  const applyingSourceRef = useRef(false);
  const [creationMode, setCreationMode] = useState<EntryCreationMode>('ai');
  const [aiDraftReady, setAiDraftReady] = useState(false);
  const [newNote, setNewNote] = useState('');
  const [newPriority, setNewPriority] = useState<Priority>('medium');
  const [newTags, setNewTags] = useState<string[]>([]);
  const [newFloor, setNewFloor] = useState('');
  const [availableTags, setAvailableTags] = useState<string[]>(DEFAULT_SHARED_TAGS);
  const [tagColorMap, setTagColorMap] = useState<Record<string, string>>(
    () => mergeSharedTagColors(DEFAULT_TODO_TAG_COLOR_MAP, null, null).colors);
  const [showTagManager, setShowTagManager] = useState(false);
  const [showTodoSettings, setShowTodoSettings] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(AppTheme.tagPalette[0]);

  const [showCompleted, setShowCompleted] = useState(false);
  const [todoSearch, setTodoSearch] = useState('');
  const [remindersEnabled, setRemindersEnabled] = useState(false);
  useEffect(() => {
    let active = true;
    void readTodoRemindersEnabled().then((enabled) => { if (active) setRemindersEnabled(enabled); });
    return () => { active = false; };
  }, []);
  const [aiProcessingLabel, setAiProcessingLabel] = useState<string | null>(null);
  const [aiResultMessage, setAiResultMessage] = useState('');
  const [pendingFocusTodoId, setPendingFocusTodoId] = useState<string | null>(null);
  const [highlightedTodoId, setHighlightedTodoId] = useState<string | null>(null);
  const [showFastInputModal, setShowFastInputModal] = useState(false);
  const [fastInputTarget, setFastInputTarget] = useState<TodoFastInputTarget>('todo');
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);
  /** 快速輸入：選項之間要不要自動加空格（預設開） */
  const [fastInputSpaced, setFastInputSpaced] = useState(true);
  const [fastInputCategories, setFastInputCategories] = useState<SitePresetCategory[]>([]);

  // ====== 新增：接收 AI 總機傳來的參數 ======
  const params = useLocalSearchParams();
  const requestedSourceMemoId = typeof params.fromMemoId === 'string' ? params.fromMemoId : undefined;
  const requestedSourceImageId = typeof params.fromImageId === 'string' ? params.fromImageId : undefined;
  const focusedTodoId = typeof params.todoId === 'string' && !requestedSourceMemoId && !requestedSourceImageId && !params.aiAutoFill
    ? params.todoId : undefined;

  useEffect(() => {
    if (typeof params.aiAutoFill === 'string' && params.aiAutoFill) {
      // 清掉參數：同一句話再送一次也會重新帶入。
      router.setParams({ aiAutoFill: '' });
      try {
        const autoFillData = JSON.parse(params.aiAutoFill as string);
        // 只是要打開待辦時不跳出新增視窗。
        if (typeof autoFillData?.todoText !== 'string' || !autoFillData.todoText.trim()) return;

        if (autoFillData.todoText) {
          setNewText(autoFillData.todoText);
          setAiDraftReady(true);
          setSource(null);
        }
        if (autoFillData.floor) {
          setNewFloor(String(autoFillData.floor));
        }
        if (autoFillData.priority) {
          setNewPriority(autoFillData.priority);
        }
        if (autoFillData.tags || autoFillData.category) {
          setNewTags(normalizeTodoTags(autoFillData.tags ?? autoFillData.category));
        }

        createSheetRef.current?.open();

        Alert.alert(
          '💡 AI 總機幫您填寫好了！',
          '已經填入待辦內容與相關設定，確認後請按「新增到待辦清單」。'
        );
      } catch (e) {
        console.log('解析自動填寫參數失敗', e);
      }
    }
    // router 不會改變；只在收到新的 AI 內容時執行。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.aiAutoFill]);
  // =====================================

  const localToday = useLocalToday();
  const [newDueDate, setNewDueDate] = useState<string | null>(localToday);
  const defaultDueDate = useRef(localToday);
  useEffect(() => {
    const previousToday = defaultDueDate.current;
    defaultDueDate.current = localToday;
    setNewDueDate((current) => current === previousToday ? localToday : current);
  }, [localToday]);

  const [defaultSettings, setDefaultSettings] = useState<DefaultSettings>({
    priority: 'medium',
    tags: [],
    formSectionOrder: DEFAULT_FORM_SECTION_ORDER,
  });
  const [floorPresets, setFloorPresets] = useState<string[]>(ENTRY_FLOORS);

  // 自訂類別（例如：區域／常用材料／常用工項類型，或任何使用者自己建立的類別）
  const [customGroups, setCustomGroups] = useState<CustomPresetGroup[]>(DEFAULT_CUSTOM_GROUPS);
  const [newPhotoUris, setNewPhotoUris] = useState<string[]>([]);
  const [previewPhotoTarget, setPreviewPhotoTarget] = useState<TodoPhotoPreviewTarget | null>(null);
  const [photoEditorTarget, setPhotoEditorTarget] = useState<{ todoId: string; uri: string } | null>(null);
  const [editingTodo, setEditingTodo] = useState<Todo | null>(null);

  const hiddenGroupIds = useMemo(
    () => defaultSettings.hiddenGroupIds ?? [],
    [defaultSettings.hiddenGroupIds],
  );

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
    () => formSectionOrder.filter((sectionId) => ['note', 'floor', 'priority', 'category'].includes(sectionId)),
    [formSectionOrder]
  );

  useFocusEffect(useCallback(() => {
    if (!loaded || (!requestedSourceMemoId && !requestedSourceImageId)) return;
    let active = true;
    const receive = async () => {
      try {
        if (requestedSourceImageId) {
          const photo = await findSiteImage(requestedSourceImageId);
          if (!active) return;
          setIncomingSource(photo ? { kind: 'image', photo } : null);
          setSourceMessage(photo ? '' : '找不到來源照片，仍可直接建立待辦。');
        } else if (requestedSourceMemoId) {
          const memo = await findVoiceMemo(requestedSourceMemoId);
          if (!active) return;
          const valid = memo && [memo.summaryText, memo.polishedText, memo.originalText].some((text) => text?.trim());
          setIncomingSource(valid ? { kind: 'memo', memo } : null);
          setSourceMessage(valid ? '' : '這筆備忘錄沒有可帶入的內容，仍可直接建立待辦。');
        }
      } catch {
        if (active) setSourceMessage('暫時無法讀取來源，請回原紀錄再試。');
      } finally {
        if (active) {
          router.setParams({ fromMemoId: undefined, fromImageId: undefined });
          createSheetRef.current?.open();
        }
      }
    };
    void receive();
    return () => { active = false; };
  }, [loaded, requestedSourceMemoId, requestedSourceImageId, router]));

  const applyDraftSource = useCallback(async (next: TodoDraftSource, discardedPhotos: string[] = []) => {
    if (applyingSourceRef.current) return;
    applyingSourceRef.current = true;
    setIsApplyingSource(true);
    let uri: string | null = null;
    try {
      const memo = next.kind === 'memo' ? next.memo : null;
      const photo = next.kind === 'image' ? next.photo : null;
      const body = memo?.polishedText?.trim() || memo?.originalText?.trim() || '';
      const title = photo?.name || memo?.summaryText?.trim() || body.split(/\r?\n/, 1)[0] || '';
      const note = photo ? [photo.date && '照片日期 ' + photo.date, photo.tags && '照片標籤 ' + photo.tags]
        .filter(Boolean).join('\n') : body !== title ? body : '';
      const tags = normalizeTodoTags(photo ? photo.tags.split(/[\s,，、]+/) : memo?.tags)
        .filter((tag) => availableTags.includes(tag));
      let attachments: string[] = [];
      if (photo) {
        uri = await getImageAsset(photo.id, false);
        if (!uri) throw new Error('找不到來源照片，原草稿仍可繼續編輯。');
        attachments = [await makeImageAttachment(uri, 'todo')];
      }
      setNewPhotoUris(attachments);
      setNewText(title.slice(0, 1200));
      setNewNote(note.slice(0, 1000));
      setNewPriority(memo?.priority === '高' ? 'high' : memo?.priority === '中' ? 'medium' : memo?.priority === '低' ? 'low' : defaultSettings.priority);
      setNewTags(tags.length ? tags : defaultSettings.tags);
      setNewDueDate(null);
      setNewFloor(photo?.location || '');
      setCreationMode('direct');
      setAiDraftReady(false);
      setAiResultMessage('');
      setSource(next);
      setSourceMessage('');
      void cleanupUnreferencedManagedMediaFiles(discardedPhotos).catch((error) => console.log('清理待辦草稿照片失敗', error));
    } catch (error) {
      setSourceMessage(error instanceof Error ? error.message : '無法附上來源照片。');
    } finally {
      if (uri) releaseImageAsset(uri);
      setIncomingSource(null);
      applyingSourceRef.current = false;
      setIsApplyingSource(false);
    }
  }, [availableTags, defaultSettings]);

  const hasDraft = Boolean(source || newText.trim() || newNote.trim() || newFloor.trim() || newPhotoUris.length ||
    newDueDate !== localToday || newPriority !== defaultSettings.priority ||
    newTags.length !== defaultSettings.tags.length || newTags.some((tag) => !defaultSettings.tags.includes(tag)));
  useEffect(() => {
    if (incomingSource && !hasDraft && !aiProcessingLabel && !recorderState.isRecording) {
      void applyDraftSource(incomingSource);
    }
  }, [incomingSource, hasDraft, applyDraftSource, aiProcessingLabel, recorderState.isRecording]);

  useEffect(() => {
    const load = async () => {
      try {
        const [
          savedTodos,
          savedSettings,
          savedFloorPresets,
          savedCategoryColors,
          sharedTagData,
          sharedTagColorData,
          savedTagColors,
          siteCats,
        ] = await Promise.all([
          AsyncStorage.getItem(TODO_STORAGE_KEY),
          AsyncStorage.getItem(DEFAULT_SETTINGS_KEY),
          AsyncStorage.getItem(FLOOR_PRESETS_KEY),
          AsyncStorage.getItem(CATEGORY_COLORS_KEY),
          AsyncStorage.getItem(SHARED_TAGS_KEY),
          AsyncStorage.getItem(SHARED_TAG_COLORS_KEY),
          AsyncStorage.getItem(TODO_TAG_COLORS_STORAGE_KEY),
          loadSitePresets(),
        ]);
        if (savedTodos) {
          const parsed = JSON.parse(savedTodos) as Todo[];
          let photosMigrated = false;
          const normalizedTodos = await Promise.all(
            parsed.map(async (todo) => {
              const repairedPhotos = await repairStoredPhotoReferences(
                todo.photoUris,
                todo.photoEditorStates,
                'todoPhotos',
                'todo',
              );
              photosMigrated = photosMigrated || repairedPhotos.changed;
              if (repairedPhotos.missingUris.length > 0) {
                console.log('待辦事項有照片檔案無法復原', repairedPhotos.missingUris.length);
              }
              return {
                ...todo,
                tags: normalizeTodoTags(
                  todo.tags ?? (todo as Todo & { category?: string | string[] }).category
                ),
                photoUris: repairedPhotos.photoUris,
                photoEditorStates: repairedPhotos.photoEditorStates,
                note: typeof todo.note === 'string' ? todo.note : '',
                customValues: todo.customValues || {},
              };
            })
          );
          setTodos(normalizedTodos);
          if (photosMigrated) {
            await AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(normalizedTodos));
          }
        }
        if (savedSettings) {
          const settings = JSON.parse(savedSettings) as DefaultSettings;
          const savedDefaultTags = normalizeTodoTags(settings.tags ?? settings.category);
          setDefaultSettings({
            priority: settings.priority || 'medium',
            tags: savedDefaultTags,
            formSectionOrder: settings.formSectionOrder || DEFAULT_FORM_SECTION_ORDER,
            hiddenGroupIds: Array.isArray(settings.hiddenGroupIds)
              ? settings.hiddenGroupIds.map(String)
              : [],
          });
          setNewPriority(settings.priority || 'medium');
          setNewTags(savedDefaultTags);
        }
        if (savedFloorPresets) {
          setFloorPresets(JSON.parse(savedFloorPresets));
        }
        const storedColors = savedTagColors ?? savedCategoryColors;
        let todoColors = DEFAULT_TODO_TAG_COLOR_MAP;
        if (storedColors) {
          const parsedColors = JSON.parse(storedColors) as Record<string, unknown>;
          const validColors = Object.fromEntries(
            Object.entries(parsedColors).filter(
              ([, color]) => typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color)
            ).map(([key, color]) => [key, restoreTagColor(color, AppTheme.accent)])
          );
          todoColors = { ...DEFAULT_TODO_TAG_COLOR_MAP, ...validColors };
        }
        const shared = mergeSharedTagColors(todoColors, sharedTagData, sharedTagColorData);
        setAvailableTags(shared.tags);
        setTagColorMap(shared.colors);
        setNewTagColor(nextUnusedTagColor(Object.values(shared.colors), shared.tags.length));
        const groups = siteCatsToTodoGroups(siteCats);
        setFastInputCategories(siteCats);
        setCustomGroups(groups.length > 0 ? groups : DEFAULT_CUSTOM_GROUPS);
        setLoaded(true);
      } catch (e) {
        console.log('載入資料失敗', e);
        Alert.alert('待辦資料讀取失敗', '已暫停自動儲存，請重新開啟頁面。');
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
    const cleanupCandidates = Array.from(pendingTodoMediaCleanupRef.current);
    pendingTodoMediaCleanupRef.current.clear();

    AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(todos))
      .then(() => {
        // 到期提醒跟著待辦更新：完成、刪除或改期限時自動調整通知。
        void syncTodoReminders(todos);
        if (cleanupCandidates.length === 0) return;

        const cleanupRemovedPhotos = () => {
          void cleanupUnreferencedManagedMediaFiles(cleanupCandidates).catch((error) => {
            console.log('清理待辦已移除照片失敗', error);
          });
        };

        if (typeof globalThis.requestIdleCallback === 'function') {
          globalThis.requestIdleCallback(cleanupRemovedPhotos, { timeout: 1500 });
        } else {
          setTimeout(cleanupRemovedPhotos, 0);
        }
      })
      .catch((e) => console.log('儲存待辦事項失敗', e));
  }, [todos, loaded]);

  useEffect(() => {
    if (!loaded) return;
    syncTodoGroupsToSite(customGroups).catch((e) => console.log('同步詞庫到全站失敗', e));
  }, [customGroups, loaded]);

  useEffect(() => {
    if (!loaded) return;
    Promise.all([
      AsyncStorage.setItem(CATEGORY_COLORS_KEY, JSON.stringify(tagColorMap)),
      AsyncStorage.setItem(TODO_TAG_COLORS_STORAGE_KEY, JSON.stringify(tagColorMap)),
      // 共用清單的顏色也存一份給語音備忘錄
      AsyncStorage.setItem(SHARED_TAG_COLORS_KEY, JSON.stringify(
        Object.fromEntries(availableTags.map((tag) => [tag, getTagColor(tag, tagColorMap)])))),
    ]).catch((e) => console.log('儲存待辦標籤顏色失敗', e));
  }, [tagColorMap, availableTags, loaded]);

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(SHARED_TAGS_KEY, JSON.stringify(availableTags)).catch((e) =>
      console.log('儲存標籤清單失敗', e)
    );
  }, [availableTags, loaded]);

  // 標籤和語音備忘錄共用：在備忘錄改過標籤，回到這頁就重新讀
  useFocusEffect(useCallback(() => {
    if (!loaded) return;
    let active = true;
    void Promise.all([AsyncStorage.getItem(SHARED_TAGS_KEY), AsyncStorage.getItem(SHARED_TAG_COLORS_KEY)])
      .then(([tagData, colorData]) => {
        if (!active) return;
        const shared = parseSharedTags(tagData, colorData);
        setAvailableTags((tags) => tags.join('\n') === shared.tags.join('\n') ? tags : shared.tags);
        setTagColorMap((current) => ({ ...current, ...shared.colors }));
      })
      .catch((e) => console.log('讀取標籤清單失敗', e));
    return () => { active = false; };
  }, [loaded]));

  const addTodoTag = () => {
    const tag = newTagName.trim();
    if (!tag) return;
    const problem = sharedTagNameProblem(tag, availableTags);
    if (problem) {
      Alert.alert('無法新增', problem);
      return;
    }
    setAvailableTags((current) => [...current, tag]);
    setTagColorMap((current) => ({ ...current, [tag]: newTagColor }));
    setNewTagName('');
    setNewTagColor(nextUnusedTagColor([...Object.values(tagColorMap), newTagColor], availableTags.length + 1));
  };

  /** 標籤改名：名稱不能用就回傳原因 */
  const renameTodoTag = (from: string, to: string) => {
    const problem = sharedTagNameProblem(to, availableTags.filter((tag) => tag !== from));
    if (problem) return problem;
    renameSharedTag(from, to).catch((error) => {
      console.log('標籤改名失敗', error);
      Alert.alert('改名失敗', '請稍後再試。');
    });
    return null;
  };

  // 在這裡或「AI 語音備忘錄」改了標籤名稱：畫面上的待辦和正在填的內容也一起改
  useEffect(() => onSharedTagRenamed((from, to) => {
    const rename = (tags: string[]) => renameTagIn(tags, from, to);
    setAvailableTags(rename);
    setTagColorMap((colors) => moveTagColor(colors, from, to));
    setNewTags(rename);
    setDefaultSettings((current) => current.tags.includes(from) ? { ...current, tags: rename(current.tags) } : current);
    setTodos((current) => current.some((todo) => todo.tags?.includes(from))
      ? current.map((todo) => todo.tags?.includes(from) ? { ...todo, tags: rename(todo.tags) } : todo)
      : current);
  }), []);

  const confirmDeleteTodoTag = (tag: string) => {
    if (availableTags.length <= 1) {
      Alert.alert('至少保留一個標籤', '請先新增其他標籤後再刪除。');
      return;
    }
    Alert.alert('刪除標籤', `確定刪除「${tag}」嗎？語音備忘錄也會一起拿掉這個標籤選項；已套用在待辦上的這個標籤也會移除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setAvailableTags((current) => current.filter((item) => item !== tag));
          setNewTags((current) => current.filter((item) => item !== tag));
          setTodos((current) => current.map((todo) => ({
            ...todo,
            tags: normalizeTodoTags(todo.tags).filter((item) => item !== tag),
          })));
          setTagColorMap((current) => {
            const next = { ...current };
            delete next[tag];
            return next;
          });
        },
      },
    ]);
  };

  useFocusEffect(useCallback(() => () => {
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
    setAiProcessingLabel(null);
    void audioRecorder.stop().catch(() => {});
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [audioRecorder]));

  useFocusEffect(useCallback(() => () => {
    setExpandedTodoIds(new Set());
    setShowCompleted(false);
    setPendingFocusTodoId(null);
    setHighlightedTodoId(null);
  }, []));
  useFocusEffect(useCallback(() => {
    if (focusedTodoId) {
      setExpandedTodoIds((current) => new Set(current).add(focusedTodoId));
      mainScrollRef.current?.scrollTo({ y: 0, animated: false });
    }
  }, [focusedTodoId]));

  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);

  const fastInputValue = fastInputTarget === 'todo' ? newText : newNote;

  const setFastInputValue = (value: string) => {
    if (fastInputTarget === 'todo') {
      setNewText(value);
    } else {
      setNewNote(value);
    }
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
    updateFastInputValue(appendFastInputPiece(fastInputValue, value, fastInputSpaced));
  };

  useEffect(() => {
    loadFastInputSpace(TODO_FAST_INPUT_SPACE_KEY).then(setFastInputSpaced).catch(() => {});
  }, []);

  const changeFastInputSpaced = (spaced: boolean) => {
    setFastInputSpaced(spaced);
    saveFastInputSpace(TODO_FAST_INPUT_SPACE_KEY, spaced).catch((error) => console.log('儲存快速輸入空格設定失敗', error));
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
    const suggestedTags = normalizeTodoTags(draft.tags ?? draft.category)
      .filter((tag) => availableTags.includes(tag));
    setNewText(draft.text.trim());
    setNewNote((draft.note || '').trim());
    setNewPriority(
      validPriorities.includes(draft.priority as Priority)
        ? draft.priority as Priority
        : defaultSettings.priority
    );
    setNewTags(suggestedTags.length > 0 ? suggestedTags : defaultSettings.tags);
    setNewFloor((draft.floor || '').trim());
    if (draft.dueDate && /^\d{4}-\d{2}-\d{2}$/.test(draft.dueDate)) {
      setNewDueDate(draft.dueDate);
    }
    setAiDraftReady(true);
    setAiResultMessage('AI 已整理完成，您可以直接修改上方內容，確認後再新增。');
  };

  const requestAiTodoDraft = async (sourceText: string, signal: AbortSignal) => {
    const vocabulary = (userVocabulary || '').trim().slice(0, 3500);
    const requestBody: Record<string, unknown> = {
      model: selectedModel,
      messages: [
        {
          role: 'system',
          content: `你是台灣營造工地的待辦助理。今天日期是 ${getLocalDateString(new Date())}。
請把使用者的描述整理成一筆清楚、可執行的待辦事項，並只回傳一個 JSON 物件，不要 Markdown。
格式：{"text":"待辦主旨","note":"補充細節","priority":"high|medium|low","tags":["標籤"],"floor":"樓層或空字串","dueDate":"YYYY-MM-DD 或 null"}
tags 只能從以下標籤選擇，可複選；沒有適合的標籤時回傳空陣列：${availableTags.join('、') || '（還沒有標籤）'}。
不得捏造姓名、數量、日期、樓層或施工事實。若未提及期限請填 null。
【首頁專有名詞設定】${vocabulary || '目前未設定'}
辨識與整理時必須優先採用上述專有名詞的原始寫法，不可擅自改成近義詞或一般用語。`,
        },
        { role: 'user', content: sourceText.trim() },
      ],
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      requestBody.temperature = 0.2;
    }
    const response = await fetchAiChat(requestBody, { signal, feature: 'todo' });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body?.error?.message || `AI 分析失敗（${response.status}）`);
    }
    const data = await response.json();
    return parseAiTodoDraft(String(data?.choices?.[0]?.message?.content || ''));
  };

  const transcribeAiTodoAudio = async (uri: string, signal: AbortSignal, durationMs?: number) => {
    return transcribeAiAudioFile({
      uri,
      feature: 'todoSpeech', durationMs, uploadName: 'todo-input.m4a',
      language: 'zh',
      prompt: `${userVocabulary || ''}、${WHISPER_PROMPT_VOCABULARY}`,
      signal,
    });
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
      // Recordings are always sent to AI transcription: ask before recording.
      if (!(await askAiConsent())) return;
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
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      Alert.alert('無法開始錄音', (error as Error).message || '請稍後再試。');
    }
  };

  const stopAiRecording = async () => {
    try {
      const durationMs = recordingMs(audioRecorder);
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('沒有取得錄音檔案，請重新錄音。');
      aiAbortControllerRef.current?.abort();
      const controller = new AbortController();
      aiAbortControllerRef.current = controller;
      setAiProcessingLabel('正在辨識語音…');
      setAiResultMessage('');
      const transcript = await transcribeAiTodoAudio(uri, controller.signal, durationMs);
      setNewText(transcript);
      if (creationMode === 'ai') {
        setAiProcessingLabel('AI 正在整理待辦…');
        const draft = await requestAiTodoDraft(transcript, controller.signal);
        applyAiDraft(draft);
      } else {
        setAiDraftReady(false);
        setAiResultMessage('語音已轉成文字；確認內容後可直接建立，不會再經過 AI 整理。');
      }
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        Alert.alert('語音建立失敗', (error as Error).message || '請確認網路後再試一次。');
      }
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      aiAbortControllerRef.current = null;
      setAiProcessingLabel(null);
    }
  };

  const cancelTodoRecording = async () => {
    try {
      await audioRecorder.stop();
    } catch (error) {
      console.log('取消待辦錄音失敗', error);
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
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
      tags: newTags,
      dueDate: newDueDate,
      floor: newFloor.trim(),
      customValues: {},
      photoUris: [...newPhotoUris],
      note: newNote.trim(),
      sourceMemoId: source?.kind === 'memo' ? source.memo.id : undefined,
      sourceImageId: source?.kind === 'image' ? source.photo.id : undefined,
      completed: false,
      createdAt: Date.now(),
    };
    setTodos((prev) => [newTodo, ...prev]);
    if (focusedTodoId) router.setParams({ todoId: '' });
    setPendingFocusTodoId(newTodo.id);
    setHighlightedTodoId(newTodo.id);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedTodoId((current) => current === newTodo.id ? null : current);
      highlightTimerRef.current = null;
    }, 2200);
    setNewText('');
    setNewNote('');
    setNewFloor('');
    setNewPhotoUris([]);
    setNewPriority(defaultSettings.priority);
    setNewTags(defaultSettings.tags || []);
    setAiDraftReady(false);
    setAiResultMessage('');
    setSource(null);
    setIncomingSource(null);
    setSourceMessage('');
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    Keyboard.dismiss();
    createSheetRef.current?.close();
    setNewDueDate(getLocalDateString(new Date()));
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

  const toggleTodoExpanded = (id: string) => {
    setExpandedTodoIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const expandAllTodos = () => {
    setExpandedTodoIds(new Set(todos.map((todo) => todo.id)));
    void Haptics.selectionAsync();
  };

  const collapseAllTodos = () => {
    setExpandedTodoIds(new Set());
    void Haptics.selectionAsync();
  };

  const handleDelete = (id: string) => {
    Alert.alert('刪除確認', '確定要刪除這筆待辦事項嗎？此動作無法復原。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: async () => {
          const removed = todos.find((todo) => todo.id === id);
          const nextTodos = todos.filter((todo) => todo.id !== id);
          setTodos(nextTodos);
          setExpandedTodoIds((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          setEditingTodo((cur) => (cur?.id === id ? null : cur));
          try {
            await AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(nextTodos));
            const removedEditorBaseUris = Object.values(removed?.photoEditorStates ?? {})
              .map((state) => state.baseUri);
            await cleanupUnreferencedManagedMediaFiles([
              ...(removed?.photoUris ?? []),
              ...removedEditorBaseUris,
            ]);
          } catch (error) {
            console.log('刪除待辦後清理照片失敗', error);
          }
        },
      },
    ]);
  };

  const handleUpdateTodo = (updated: Todo) => {
    const retainedPhotoUris = new Set(updated.photoUris ?? []);
    const previous = todos.find((todo) => todo.id === updated.id);
    const photoEditorStates = Object.fromEntries(
      Object.entries(updated.photoEditorStates ?? {})
        .filter(([uri]) => retainedPhotoUris.has(uri)),
    );
    const normalizedUpdated: Todo = {
      ...updated,
      photoEditorStates: Object.keys(photoEditorStates).length > 0 ? photoEditorStates : undefined,
    };
    const nextTodos = todos.map((todo) => todo.id === updated.id ? normalizedUpdated : todo);
    const removedPhotoCandidates = (previous?.photoUris ?? [])
      .filter((uri) => !retainedPhotoUris.has(uri))
      .flatMap((uri) => [uri, previous?.photoEditorStates?.[uri]?.baseUri])
      .filter(Boolean) as string[];

    removedPhotoCandidates.forEach((uri) => pendingTodoMediaCleanupRef.current.add(uri));
    Keyboard.dismiss();
    setEditingTodo(null);
    setTodos(nextTodos);
  };

  const openTodoPhotoEditor = () => {
    if (!previewPhotoTarget?.todoId) return;
    setPhotoEditorTarget({
      todoId: previewPhotoTarget.todoId,
      uri: previewPhotoTarget.uri,
    });
    setPreviewPhotoTarget(null);
  };

  const handleTodoPhotoEditorSave = async (result: PhotoEditorResult) => {
    const target = photoEditorTarget;
    if (!target) return;
    try {
      const persisted = await persistPhotoEditorResult(result, 'todoPhotos', 'todo');
      const nextTodos = todos.map((todo) => {
        if (todo.id !== target.todoId) return todo;
        return {
          ...todo,
          photoUris: (todo.photoUris ?? []).map((uri) => uri === target.uri ? persisted.uri : uri),
          photoEditorStates: replacePhotoEditorState(
            todo.photoEditorStates,
            target.uri,
            persisted.uri,
            persisted.editorState,
          ),
        };
      });
      await AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(nextTodos));
      setTodos(nextTodos);
      setEditingTodo((current) => current?.id === target.todoId
        ? nextTodos.find((todo) => todo.id === target.todoId) ?? null
        : current);
      setPhotoEditorTarget(null);
      await cleanupUnreferencedManagedMediaFiles([target.uri]).catch((error) => {
        console.log('清理待辦舊照片失敗', error);
      });
    } catch (error) {
      console.log('儲存待辦照片編輯失敗', error);
      throw error;
    }
  };

  const handleCopyTodo = async (todo: Todo) => {
    await Clipboard.setStringAsync(formatTodoForCopy(todo, customGroups));
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast('已複製這筆待辦，可以貼到 LINE');
  };

  const handleCopyAllTodos = async () => {
    const ordered = [...pendingTodos, ...completedTodos];
    if (ordered.length === 0) {
      Alert.alert('還沒有待辦', '建立待辦事項後即可複製回報文字。');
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
    showToast(`已複製全部 ${ordered.length} 項待辦，可以貼到 LINE`);
  };

  const todayStr = getLocalDateString(new Date());

  const terms = focusedTodoId ? [] : searchTerms(todoSearch);
  const searching = terms.length > 0;
  const visibleTodos = focusedTodoId
    ? todos.filter(todo => todo.id === focusedTodoId)
    : searching ? todos.filter(todo => todoMatchesQuery(todo, terms)) : todos;

  const changeReminders = async (enabled: boolean) => {
    const result = await setTodoRemindersEnabled(enabled).catch(() => null);
    if (result === 'enabled' || result === 'disabled') {
      setRemindersEnabled(enabled);
      void Haptics.selectionAsync();
      if (result === 'enabled') {
        Alert.alert('已開啟到期提醒', `有設定期限的待辦，會在到期當天早上 ${TODO_REMINDER_HOUR}:00 用 iPhone 通知提醒你。`);
      }
    } else if (result === 'blocked') {
      Alert.alert('無法開啟提醒', '請到 iPhone「設定 › 工地管理 › 通知」允許通知，再回來開啟。');
    } else {
      Alert.alert('無法開啟提醒', '請稍後再試一次。');
    }
  };
  const openReminderSettings = () => {
    if (!supportsSystemReminder) {
      Alert.alert('到期提醒', '請在 iPhone App 中使用到期提醒。');
      return;
    }
    if (remindersEnabled) {
      Alert.alert('待辦到期提醒', `目前已開啟：到期當天早上 ${TODO_REMINDER_HOUR}:00 會通知你。`, [
        { text: '關閉提醒', style: 'destructive', onPress: () => { void changeReminders(false); } },
        { text: '好', style: 'cancel' },
      ]);
    } else {
      Alert.alert('開啟待辦到期提醒？', `有設定期限的待辦，會在到期當天早上 ${TODO_REMINDER_HOUR}:00 用 iPhone 通知提醒你。`, [
        { text: '取消', style: 'cancel' },
        { text: '開啟', onPress: () => { void changeReminders(true); } },
      ]);
    }
  };
  const pendingTodos = visibleTodos.filter((t) => !t.completed).sort((a, b) => {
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

  const completedTodos = visibleTodos.filter((t) => t.completed).sort((a, b) => b.createdAt - a.createdAt);
  const allTodoCardsExpanded = todos.length > 0 && todos.every((todo) => expandedTodoIds.has(todo.id));
  const allTodoCardsCollapsed = todos.every((todo) => !expandedTodoIds.has(todo.id));

  const selectCreationMode = (mode: EntryCreationMode) => {
    if (mode === creationMode) return;
    setCreationMode(mode);
    setAiDraftReady(false);
    setAiResultMessage('');
    void Haptics.selectionAsync();
  };

  const handleTodoCardLayout = useCallback((todoId: string, y: number) => {
    if (todoId !== pendingFocusTodoId) return;
    requestAnimationFrame(() => {
      mainScrollRef.current?.scrollTo({ y: Math.max(0, y + 42), animated: true });
    });
    setPendingFocusTodoId(null);
  }, [pendingFocusTodoId]);

  const handleCreateSubmit = () => {
    if (!newText.trim() || incomingSource || applyingSourceRef.current) return;
    if (creationMode === 'ai' && !aiDraftReady) {
      void runAiAnalysis(newText);
      return;
    }
    handleAdd();
  };

  const openOriginalMemo = (memoId: string) => {
    router.navigate({ pathname: '/voice_log', params: { memoId, fromCalendar: '' } });
  };
  const openLibraryPhoto = (photoId: string) => router.navigate({ pathname: '/image_library', params: { photoId } });

  const activeTodoPhotoEditorState = photoEditorTarget
    ? todos.find((todo) => todo.id === photoEditorTarget.todoId)
      ?.photoEditorStates?.[photoEditorTarget.uri]
    : undefined;

  return (
    <IosScreen>
      <View style={styles.screenBody}>
        <IosNavBar
          title="AI 待辦事項"
          subtitle={focusedTodoId ? undefined : pendingTodos.length > 0 ? `${pendingTodos.length} 項待辦等待處理` : todos.length > 0 ? '待辦都完成了' : '還沒有待辦'}
          right={(
            <View style={styles.navActions}>
              {/* 和語音備忘錄、材料管控一樣用「標籤」文字按鈕；到期提醒在齒輪「待辦事項設定」裡 */}
              <IosNavTextButton label="標籤" accessibilityLabel="管理待辦標籤和顏色"
                onPress={() => setShowTagManager(true)} />
              <IosNavIconButton onPress={() => setShowTodoSettings(true)} accessibilityLabel="待辦事項設定">
                <Ionicons name="settings-outline" size={22} color={AppTheme.accent} />
              </IosNavIconButton>
            </View>
          )}
        />
        {!!focusedTodoId && <View style={styles.calendarFocusBar}>
          <Text style={styles.sectionTitle}>從日曆開啟</Text>
          <TouchableOpacity accessibilityRole="button" onPress={() => router.setParams({ todoId: '' })}
            style={styles.calendarFocusAction}>
            <Text style={styles.memoSourceLinkText}>顯示全部待辦</Text>
          </TouchableOpacity>
        </View>}

      <ScrollView
        ref={mainScrollRef}
        style={styles.mainScroll}
        contentContainerStyle={[
          styles.scrollContent,
          { paddingBottom: ENTRY_COMPOSER_DOCK_HEIGHT + bottomInset + 20 },
        ]}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="interactive"
      >
        {!focusedTodoId && todos.length > 0 && (
          <View style={styles.searchRow}>
            <Ionicons name="search" size={15} color={AppTheme.textDim} />
            <TextInput
              style={styles.searchInput}
              placeholder="搜尋待辦、樓層、標籤…"
              placeholderTextColor={AppTheme.textMuted}
              value={todoSearch}
              onChangeText={setTodoSearch}
              clearButtonMode="while-editing"
              returnKeyType="search"
              accessibilityLabel="搜尋待辦"
            />
          </View>
        )}

        {/* 待辦清單 */}
        {(!focusedTodoId || completedTodos.length === 0) && <View style={styles.listSection}>
          <View style={styles.listHeaderRow}>
            <Text style={styles.sectionTitle}>待辦事項（{pendingTodos.length}）</Text>
            {!focusedTodoId && <ListBulkActions
              itemCount={todos.length}
              allExpanded={allTodoCardsExpanded}
              allCollapsed={allTodoCardsCollapsed}
              onExpandAll={expandAllTodos}
              onCollapseAll={collapseAllTodos}
              onCopyAll={handleCopyAllTodos}
            />}
          </View>
          {pendingTodos.length === 0 ? (
            <AppEmptyState
              icon="checkmark-done-circle-outline"
              title={focusedTodoId ? loaded ? '找不到這筆待辦' : '正在讀取待辦…'
                : searching ? '找不到符合的未完成待辦' : todos.length > 0 ? '待辦都完成了' : '還沒有待辦事項'}
              message={focusedTodoId ? undefined : searching ? '試試其他關鍵字，或查看下方已完成的項目' : '點下方「新增待辦」建立第一筆'}
            />
          ) : (
            pendingTodos.map((todo) => (
              <TodoCard
                key={todo.id}
                todo={todo}
                customGroups={customGroups}
                tagColorMap={tagColorMap}
                priorityColorMap={tagColorMap}
                expanded={expandedTodoIds.has(todo.id)}
                highlighted={highlightedTodoId === todo.id}
                onToggleExpanded={toggleTodoExpanded}
                onToggle={handleToggle}
                onEdit={setEditingTodo}
                onDelete={handleDelete}
                onCopy={handleCopyTodo}
                onOpenMemo={openOriginalMemo}
                onOpenLibraryPhoto={openLibraryPhoto}
                onOpenPhoto={(todoId, uri) => setPreviewPhotoTarget({ todoId, uri })}
                onLayout={handleTodoCardLayout}
              />
            ))
          )}
        </View>}

        {/* 已完成 */}
        {completedTodos.length > 0 && (
          <View style={styles.listSection}>
            {!focusedTodoId && <TouchableOpacity style={styles.collapseHeader} onPress={() => setShowCompleted((v) => !v)}>
              <Text style={styles.sectionTitle}>已完成（{completedTodos.length}）</Text>
              <Ionicons name={showCompleted ? 'chevron-up' : 'chevron-down'} size={18} color={AppTheme.textMuted} />
            </TouchableOpacity>}
            {(showCompleted || !!focusedTodoId || searching) &&
              completedTodos.map((todo) => (
                <TodoCard
                  key={todo.id}
                  todo={todo}
                  customGroups={customGroups}
                  tagColorMap={tagColorMap}
                  priorityColorMap={tagColorMap}
                  expanded={expandedTodoIds.has(todo.id)}
                  highlighted={highlightedTodoId === todo.id}
                  onToggleExpanded={toggleTodoExpanded}
                  onToggle={handleToggle}
                  onEdit={setEditingTodo}
                  onDelete={handleDelete}
                  onCopy={handleCopyTodo}
                  onOpenMemo={openOriginalMemo}
                  onOpenLibraryPhoto={openLibraryPhoto}
                  onOpenPhoto={(todoId, uri) => setPreviewPhotoTarget({ todoId, uri })}
                  onLayout={handleTodoCardLayout}
                />
              ))}
          </View>
        )}
      </ScrollView>

      <EntryComposerSheet
        ref={createSheetRef}
        title="新增待辦"
        inputLabel="待辦內容"
        placeholder="輸入需要處理的工作…"
        submitLabel="新增到待辦清單"
        submitBlocked={!!incomingSource}
        value={newText}
        maxLength={1200}
        bottomInset={bottomInset}
        mode={creationMode}
        aiReady={aiDraftReady}
        aiHint="整理主旨、備註、標籤與期限，確認後再新增。"
        recording={recorderState.isRecording}
        busyMessage={aiProcessingLabel || (isApplyingSource ? '正在帶入來源資料…' : null)}
        resultMessage={aiResultMessage}
        photos={newPhotoUris}
        photoLimit={MAX_TODO_PHOTOS}
        context={incomingSource && hasDraft ? (
          <View style={styles.memoDraftNotice}>
            <Text style={styles.memoSourceLinkText}>目前已有待辦草稿</Text>
            <Text style={styles.memoDraftNoticeText}>請選擇要帶入{incomingSource.kind === 'memo' ? '這筆備忘錄' : '這張照片'}，或繼續原本的草稿。</Text>
            <View style={styles.chipRow}>
              <TouchableOpacity style={styles.choiceChip} accessibilityRole="button" disabled={isApplyingSource}
                onPress={() => setIncomingSource(null)}>
                <Text style={styles.choiceChipText}>保留目前草稿</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.choiceChip} accessibilityRole="button"
                disabled={!!aiProcessingLabel || recorderState.isRecording || isApplyingSource}
                onPress={() => void applyDraftSource(incomingSource, newPhotoUris)}>
                <Text style={styles.memoSourceLinkText}>帶入並取代草稿</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : source || sourceMessage ? (
          <View style={styles.memoDraftNotice}>
            {source && <Text style={styles.memoSourceLinkText}>{source.kind === 'memo' ? '來源備忘錄已帶入' : '資料庫照片已附上'}</Text>}
            <Text accessibilityLiveRegion="polite" style={styles.memoDraftNoticeText}>
              {sourceMessage || (source?.kind === 'memo' && source.memo.photoUris?.length
                ? '儲存後可從待辦查看原備忘錄及其照片。'
                : '可改寫主旨，並在下方選擇期限。')}
            </Text>
          </View>
        ) : undefined}
        onChangeText={(text) => { setNewText(text); if (aiResultMessage) setAiResultMessage(''); }}
        onModeChange={selectCreationMode}
        onFastInput={() => openFastInput('todo')}
        onRecord={() => { if (recorderState.isRecording) void stopAiRecording(); else void startAiRecording(); }}
        onCancelRecording={() => void cancelTodoRecording()}
        onCancelProcessing={cancelAiProcessing}
        onAddPhoto={pickTodoPhotos}
        onRemovePhoto={removeNewPhoto}
        onPreviewPhoto={(uri) => { Keyboard.dismiss(); setPreviewPhotoTarget({ uri }); }}
        onSubmit={handleCreateSubmit}
      >
        <EntryCreateFields order={createFormSectionOrder}
          due={newDueDate} setDue={setNewDueDate} note={newNote} setNote={setNewNote}
          quickNote={() => openFastInput('note')} floor={newFloor} setFloor={setNewFloor} floorPresets={floorPresets}
          onManage={() => setShowTagManager(true)}
          tags={availableTags.map(tag => ({
            key: tag, label: tag, color: getTagColor(tag, tagColorMap), selected: newTags.includes(tag),
            onPress: () => setNewTags(prev => prev.includes(tag) ? prev.filter(item => item !== tag) : [...prev, tag]),
          }))}
          priorities={Object.entries(PRIORITY_CONFIG).map(([key, { label }]) => ({
            key, label: label + '優先', color: getTodoPriorityColor(key as Priority, tagColorMap),
            selected: newPriority === key, onPress: () => setNewPriority(key as Priority),
          }))} />
      </EntryComposerSheet>

      {editingTodo && <EditTodoModal
        key={editingTodo.id}
        todo={editingTodo}
        availableTags={availableTags}
        tagColorMap={tagColorMap}
        onSave={handleUpdateTodo}
        onClose={() => setEditingTodo(null)}
      />}

      <EditablePhotoPreviewModal
        uri={previewPhotoTarget?.uri}
        photoUris={previewPhotoTarget?.todoId
          ? todos.find((todo) => todo.id === previewPhotoTarget.todoId)?.photoUris
          : newPhotoUris}
        onClose={() => setPreviewPhotoTarget(null)}
        onEdit={previewPhotoTarget?.todoId ? openTodoPhotoEditor : undefined}
      />

      <PhotoEditorModal
        visible={!!photoEditorTarget}
        uri={activeTodoPhotoEditorState?.baseUri || photoEditorTarget?.uri || ''}
        width={activeTodoPhotoEditorState?.width || 1600}
        height={activeTodoPhotoEditorState?.height || 1200}
        initialAnnotations={activeTodoPhotoEditorState?.annotations}
        onCancel={() => setPhotoEditorTarget(null)}
        onSave={handleTodoPhotoEditorSave}
      />


      <TagManagerModal
        visible={showTagManager}
        subtitle="和「AI 語音備忘錄」共用同一組標籤；新增、改名、刪除或改顏色，兩邊會一起改"
        tags={availableTags}
        maxNameLength={MAX_TAG_NAME_LENGTH}
        onRenameTag={renameTodoTag}
        priorities={(Object.keys(PRIORITY_CONFIG) as Priority[]).map((priority) => ({
          key: TODO_PRIORITY_COLOR_KEYS[priority],
          label: `${PRIORITY_CONFIG[priority].label}優先度`,
          color: getTodoPriorityColor(priority, tagColorMap),
        }))}
        newTagName={newTagName}
        newTagColor={newTagColor}
        getTagColor={(tag) => getTagColor(tag, tagColorMap)}
        onClose={() => setShowTagManager(false)}
        onNewTagNameChange={setNewTagName}
        onNewTagColorChange={setNewTagColor}
        onAddTag={addTodoTag}
        onDeleteTag={confirmDeleteTodoTag}
        onColorChange={(key, color) => {
          setTagColorMap((current) => ({ ...current, [key]: color }));
        }}
      />


      <TodoSettingsSheet
        visible={showTodoSettings}
        onClose={() => setShowTodoSettings(false)}
        spacing={{ value: fastInputSpaced, onChange: changeFastInputSpaced }}
        reminder={{
          enabled: remindersEnabled,
          detail: remindersEnabled
            ? `有期限的待辦，到期當天早上 ${TODO_REMINDER_HOUR}:00 通知你`
            : '開啟後，有期限的待辦會在到期當天提醒你',
          onPress: openReminderSettings,
        }}
      />

      <EntryFastInputModal
        visible={showFastInputModal}
        title={fastInputTarget === 'todo' ? '快速輸入待辦內容' : '快速輸入備註'}
        bottomInset={bottomInset}
        value={fastInputValue}
        canUndo={fastInputHistory.length > 0}
        onChange={updateFastInputValue}
        onUndo={undoFastInput}
        onClose={() => setShowFastInputModal(false)}
      >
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
      </EntryFastInputModal>

      </View>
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
  calendarFocusBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: AppTheme.surface, paddingHorizontal: 16 },
  calendarFocusAction: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  screenBody: {
    flex: 1,
  },
  mainScroll: {
    flex: 1,
  },
  memoSourceLink: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 9, minHeight: 42, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  memoSourceLinkText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  memoDraftNotice: {
    padding: 10, gap: 5, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card,
    borderWidth: 1, borderColor: AppTheme.borderMuted,
  },
  memoDraftNoticeText: { color: AppTheme.textSecondary, fontSize: 13, lineHeight: 18 },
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
    borderRadius: AppTheme.radius.md,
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
    minWidth: 44,
    minHeight: 44,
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
    fontSize: 12,
    color: AppTheme.textDim,
    fontWeight: '500',
    marginTop: 2,
  },
  dateSelectorContainer: {
    backgroundColor: AppTheme.bg,
    paddingTop: 7,
    paddingBottom: 3,
    borderRadius: CTRL_RADIUS,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
    overflow: 'hidden',
  },
  dateHeaderActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  calendarButton: {
    width: 40,
    height: 40,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  dateHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    marginBottom: 3,
    minHeight: 25,
  },
  dateRangeLabel: { fontSize: 15, fontWeight: '600', color: AppTheme.textSecondary },
  clearDateLabel: { fontSize: 13, color: AppTheme.danger, fontWeight: '600' },
  weekPage: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 10,
  },
  dateItem: { alignItems: 'center', width: 44 },
  dayOfWeekText: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '600',
    marginBottom: 4,
    textAlign: 'center',
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayCircleSelected: { backgroundColor: AppTheme.accentStrong },
  dayNumberText: { fontSize: 15, fontWeight: '600', color: AppTheme.textSecondary, textAlign: 'center' },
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
  summaryPercent: { fontSize: 34, fontWeight: '700', color: AppTheme.accent },
  summarySubtext: { fontSize: 15, color: AppTheme.textSecondary, fontWeight: '600' },
  settingsLinkBtn: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  progressTrack: {
    height: 8,
    backgroundColor: AppTheme.border,
    borderRadius: 4,
    marginTop: 12,
    overflow: 'hidden',
  },
  progressFill: { height: 8, backgroundColor: AppTheme.primaryFill, borderRadius: 4 },
  summaryDetail: { fontSize: 13, color: AppTheme.textMuted, marginTop: 10 },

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
    fontSize: 12,
    fontWeight: '600',
  },
  todoInput: {
    minHeight: 72,
    maxHeight: 160,
    borderRadius: AppTheme.radius.lg,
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
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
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
    fontSize: 15,
    fontWeight: '600',
    color: AppTheme.text,
  },
  orderBtn: {
    width: 44,
    height: 44,
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.border,
  },
  photoThumbWrap: { position: 'relative' },
  photoRemoveBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.md,
  },
  photoAddDashed: {
    minHeight: 72,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    borderRadius: AppTheme.radius.lg,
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
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.md,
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
  navActions: { flexDirection: 'row', alignItems: 'center' },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12, marginHorizontal: PAGE_PAD, paddingLeft: 12,
    minHeight: 44, borderRadius: AppTheme.radius.lg, borderCurve: 'continuous', backgroundColor: AppTheme.bg,
    borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  searchInput: { flex: 1, paddingVertical: 10, paddingRight: 10, color: AppTheme.text, fontSize: 15 },
  sectionTitle: AppStyles.sectionTitle,
  listHeaderRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 21,
  },

  todoSwipeRow: {
    marginTop: 8,
    borderRadius: CARD_RADIUS,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  todoSwipeContainer: {
    borderRadius: CARD_RADIUS,
    overflow: 'hidden',
  },
  swipeDeleteAction: {
    width: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: AppTheme.dangerStrong,
  },
  swipeDeleteText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '700',
  },
  todoCard: {
    backgroundColor: AppTheme.card,
    borderRadius: CARD_RADIUS,
    borderCurve: 'continuous',
    paddingHorizontal: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
    overflow: 'hidden',
  },
  todoHighlightOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: CARD_RADIUS,
    borderCurve: 'continuous',
    borderWidth: 2,
    borderColor: AppTheme.accent,
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.16),
  },
  todoCardCompleted: { opacity: 0.55 },
  todoCardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  // 展開後內容可能有好幾行：勾選框、優先度與第一行文字對齊
  todoCardHeaderExpanded: { alignItems: 'flex-start' },
  todoSummaryExpanded: { alignItems: 'flex-start', paddingVertical: 11 },
  checkbox: {
    width: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkboxEmpty: { width: 20, height: 20, borderRadius: AppTheme.radius.sm, borderWidth: 1.5, borderColor: AppTheme.textMuted },
  checkboxFilled: {
    width: 20,
    height: 20,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.successStrong,
    justifyContent: 'center',
    alignItems: 'center',
  },
  todoSummary: {
    flex: 1,
    minWidth: 0,
    minHeight: 44,
    paddingRight: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  rowPriority: { minWidth: 26, justifyContent: 'center', flexShrink: 0 },
  rowPhoto: { width: 19, height: 22, alignItems: 'center', justifyContent: 'center' },
  rowText: { flex: 1, minWidth: 0 },
  todoText: { fontSize: 15, color: AppTheme.text, fontWeight: '600', lineHeight: 22 },
  todoTextCompleted: { textDecorationLine: 'line-through', color: AppTheme.textMuted },
  createdDateMeta: {
    minHeight: 23,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingRight: 4,
  },
  createdDateMetaText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  todoExpandedContent: {
    marginLeft: 8,
    paddingTop: 8,
    paddingBottom: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
  },
  todoTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  todoNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 7,
    marginTop: 8,
    borderRadius: AppTheme.radius.md,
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
    borderRadius: AppTheme.radius.sm,
  },
  tagPillText: { fontSize: 12, fontWeight: '700' },
  todoExpandedFooter: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingTop: 8,
  },
  todoExpandedActions: {
    flexDirection: 'row',
    gap: 6,
    flexShrink: 1,
  },
  todoExpandedActionButton: {
    minHeight: 36,
    paddingHorizontal: 6,
    borderRadius: AppTheme.radius.md,
    borderCurve: 'continuous',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  todoExpandedActionText: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  deleteIconButton: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editModalRoot: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
  },
  editModalSheet: {
    backgroundColor: AppTheme.card,
    borderTopLeftRadius: AppTheme.radius.sheet,
    borderTopRightRadius: AppTheme.radius.sheet,
    maxHeight: '92%',
    paddingBottom: Platform.OS === 'ios' ? 8 : 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  editTextArea: {
    minHeight: 72,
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
    backgroundColor: AppTheme.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.sheet,
    width: '88%',
    maxHeight: '82%',
    paddingBottom: 16,
  },
  tagManagerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: AppTheme.overlay,
  },
  tagManagerCard: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.sheet,
    borderTopRightRadius: AppTheme.radius.sheet,
    borderCurve: 'continuous',
    paddingHorizontal: 16,
    paddingTop: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderMuted,
  },
  tagManagerHeader: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  tagManagerHeaderText: {
    flex: 1,
    minWidth: 0,
    paddingRight: 8,
  },
  tagManagerTitle: {
    color: AppTheme.text,
    fontSize: 17,
    fontWeight: '700',
  },
  tagManagerSubtitle: {
    color: AppTheme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 3,
  },
  tagManagerCloseBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
  },
  tagManagerList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginBottom: 12,
  },
  categoryColorTab: {
    minHeight: 38,
    paddingHorizontal: 12,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
  },
  categoryColorTabText: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  categoryColorTabTextSelected: {
    color: AppTheme.white,
  },
  existingTagColorPanel: {
    padding: 14,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    gap: 12,
  },
  categoryColorPreviewRow: {
    minHeight: 30,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  categoryColorPreviewLabel: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  categoryColorPreviewPill: {
    minHeight: 30,
    paddingHorizontal: 11,
    borderRadius: AppTheme.radius.pill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  categoryColorPreviewText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '700',
  },
  categoryColorDoneButton: {
    minHeight: 50,
    marginTop: 14,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentDeep,
  },
  categoryColorDoneText: {
    color: AppTheme.white,
    fontSize: 16,
    fontWeight: '700',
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
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: { padding: 16 },
  editDateHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  editDateClearButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 4,
    marginTop: 6,
  },
  editDateClearText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  editDateStripWrap: {
    overflow: 'hidden',
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.bg,
    paddingTop: 10,
  },
  editDateStatusText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    paddingTop: 6,
    paddingHorizontal: 2,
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
  floorPresetAddButtonText: { color: AppTheme.white, fontWeight: '700', fontSize: 15 },
  floorPresetChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.border,
    paddingHorizontal: 12,
    minHeight: CHIP_H,
    borderRadius: AppTheme.radius.md,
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
  monthNavButton: { fontSize: 28, color: AppTheme.accentSoft, paddingHorizontal: 12 },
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
    width: '14.285%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: AppTheme.radius.sm,
  },
  calendarDaySelected: { backgroundColor: AppTheme.accentStrong },
  calendarDayText: { color: AppTheme.text, fontSize: 15, fontWeight: '500', textAlign: 'center' },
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
  presetListText: { flex: 1, color: AppTheme.text, fontSize: 15, fontWeight: '600' },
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
  createGroupButtonText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },

  tagManagerListContent: {
    gap: 7,
  },
  priorityColorSection: {
    gap: 7,
    paddingBottom: 10,
    marginBottom: 3,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  priorityColorSectionHeader: {
    paddingHorizontal: 4,
    paddingBottom: 2,
  },
  priorityColorSectionTitle: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  priorityColorSectionHint: {
    color: AppTheme.textMuted,
    fontSize: 12,
    marginTop: 2,
  },
  tagManagerItem: {
    overflow: 'hidden',
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
  },
  tagManagerItemEditing: {
    borderColor: AppTheme.accentSoft,
    borderWidth: 1,
  },
  tagManagerItemMain: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: 4,
  },
  tagColorButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tagColorDot: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.28)',
  },
  tagManagerItemText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '600',
  },
  tagColorEditButton: {
    minWidth: 58,
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tagColorEditText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
  },
  deleteTagBtn: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  addTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 12,
    gap: 8,
  },
  addTagInput: {
    flex: 1,
    minHeight: 44,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    paddingHorizontal: 14,
    color: AppTheme.text,
    fontSize: 15,
  },
  addTagBtn: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 14,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.accentStrong,
    gap: 4,
  },
  addTagBtnText: {
    color: AppTheme.white,
    fontSize: 15,
    fontWeight: '700',
  },
  newTagColorPanel: {
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    padding: 12,
    marginBottom: 12,
    gap: 10,
  },
  newTagPreviewRow: {
    minHeight: 28,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  newTagPreviewLabel: {
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '600',
  },
  tagPreviewPill: {
    minHeight: 28,
    maxWidth: '58%',
    paddingHorizontal: 12,
    borderRadius: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tagPreviewText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '700',
  },

});
