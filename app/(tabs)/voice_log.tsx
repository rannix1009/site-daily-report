import { EntryEditFields, EntryEditSheet, type EntryEditValues } from '@/components/site/EntryEditSheet';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ENTRY_COMPOSER_DOCK_HEIGHT, EntryComposerSheet, type EntryComposerHandle, type EntryCreationMode } from '@/components/site/EntryComposerSheet';
import { EntryCreateFields } from '@/components/site/EntryCreateFields';
import { VendorFilterSheet } from '@/components/site/EntryVendorField';
import {
  checkVendorName, findTimeInText, findVendorsInText, isMemoTime, MEMO_VENDOR_DEFAULTS,
  normalizeVendorList, replaceTimestampTime,
} from '@/lib/memoDetails';
import { EntryFastInputModal } from '@/components/site/EntryFastInputModal';
import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useFocusEffect } from '@react-navigation/native';
import { FastInputPanel } from '@/components/FastInputPanel';
import { formatYearMonthDay, getLocalDateString, replaceTimestampDate } from '@/lib/dateUtils';
import { type SitePresetCategory, loadSitePresets, saveSitePresets } from '@/lib/sitePresets';
import { useGlobalContext } from '@/context/GlobalContext';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { fetchAiChat } from '@/lib/aiProxy';
import { transcribeAiAudioFile } from '@/lib/aiTranscription';
import { askAiConsent } from '@/lib/aiConsent';
import {
  keepPendingRecording, loadPendingRecordings, removePendingRecording, type PendingRecording,
} from '@/lib/pendingRecordings';
import {
  Alert,
  FlatList,
  Keyboard,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import {
  IosNavBar,
  IosNavTextButton,
  IosScreen,
} from '@/components/ios/IosNavBar';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, colorWithAlpha } from '@/constants/app-theme';
import { VoiceCalendar } from '@/components/ui/VoiceCalendar';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { ListBulkActions } from '@/components/ui/list-bulk-actions';
import { TagBadge } from '@/components/ui/tag-badge';
import PhotoEditorModal from '@/components/photo/PhotoEditorModal';
import { EditablePhotoPreviewModal } from '@/components/photo/editable-photo-preview-modal';
import { AlbumPhotoActions } from '@/components/photo/album-photo-actions';
import { TAG_COLOR_OPTIONS } from '@/constants/tag-colors';
import {
  DEFAULT_SHARED_TAGS as DEFAULT_TAGS,
  getSharedTagColor as getTagColor,
  nextUnusedTagColor,
  parseSharedTags,
  REMOVED_SHARED_TAGS as REMOVED_TAGS,
  SHARED_TAG_COLORS_KEY as TAG_COLORS_STORAGE_KEY,
  SHARED_TAGS_KEY as TAGS_STORAGE_KEY,
  sharedTagNameProblem,
  MAX_TAG_NAME_LENGTH,
} from '@/lib/siteTags';
import { onSharedTagRenamed, renameSharedTag } from '@/lib/sharedTagRename';
import { moveTagColor, parseTagRenames, renameTagIn, resolveSharedTag, SHARED_TAG_RENAMES_KEY, withTagRename, type TagRenames } from '@/lib/tagRenames';
import { TagManagerModal } from '@/components/ui/tag-manager-modal';
import { cleanupUnreferencedManagedMediaFiles, persistMediaFile } from '@/lib/persistentFiles';
import {
  persistPhotoEditorResult,
  repairStoredPhotoReferences,
  replacePhotoEditorState,
} from '@/lib/photoEditorStorage';
import type { PhotoEditorResult } from '@/lib/photoEditorTypes';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { JOURNAL_REPORT_LIMIT, JournalEditor } from '@/components/journal/JournalEditor';
import { JournalList } from '@/components/journal/JournalList';
import { useLocalToday } from '@/hooks/use-local-today';
import { useQuickInputPrefs } from '@/hooks/use-quick-input-prefs';
import { loadMemoJournals } from '@/lib/memoJournalStorage';
import type { MemoJournal } from '@/lib/memoJournalText';

import {
  compactCameraReportText,
  compactMaterialIssueText,
  editVoiceMemo,
  VOICE_LOG_VENDORS_STORAGE_KEY,
  VOICE_LOGS_STORAGE_KEY,
  type VoiceLogRecord,
} from '@/lib/voiceLogStorage';
import { showToast } from '@/lib/toast';

/** 上方切換：一則一則的備忘錄，或一整篇的備忘錄；記住上次用哪一種 */
type MemoView = 'single' | 'journal';
const MEMO_VIEW_KEY = '@voice_log_view';

const MAX_LOG_PHOTOS = 10;

const persistVoiceLogPhoto = async (sourceUri: string) => {
  return persistMediaFile(sourceUri, 'voiceLogPhotos', 'memo');
};

type AiProcessingMode = 'initial' | 'summary';

type VoiceLog = VoiceLogRecord;

// 標籤清單和顏色和「AI 待辦事項」共用（lib/siteTags.ts）
const DEFAULT_TAG_COLOR_MAP = parseSharedTags(null, null).colors;

const toOneLine = (value: string) =>
  String(value || '')
    .replace(/\s*\r?\n\s*/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();

const getCompactLogPreview = (log: VoiceLogRecord) =>
  toOneLine(log.summaryText?.trim() || (
    log.source === 'material_issue'
      ? compactMaterialIssueText(log.polishedText)
      : log.polishedText
  ));

type FastInputTarget = 'search' | 'manual' | 'note';
type VoicePhotoTarget = { logId: string; uri: string };

function VisiblePhotoStrip({children}: {children: React.ReactNode}) {
  // Avoid starting image decodes for rows that are immediately collapsed or scrolled away.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 120);
    return () => clearTimeout(timer);
  }, []);
  return ready ? <>{children}</> : <View style={{height:78}} />;
}

/** 剛新增的備忘錄：卡片外框亮起來一下（和待辦事項的新增效果一樣） */
function MemoHighlight({ active }: { active: boolean }) {
  const opacity = useSharedValue(0);
  useEffect(() => {
    opacity.set(withTiming(active ? 1 : 0, {
      duration: active ? 180 : 420,
      easing: Easing.bezier(0.23, 1, 0.32, 1),
      reduceMotion: ReduceMotion.System,
    }));
  }, [active, opacity]);
  const style = useAnimatedStyle(() => ({ opacity: opacity.get() }));
  return <Animated.View pointerEvents="none" style={[styles.memoHighlight, style]} />;
}

/** 標示多久（毫秒） */
const MEMO_HIGHLIGHT_MS = 3000;

export default function VoiceLogScreen() {
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const router = useRouter();
  const { memoId, fromCalendar, aiAutoFill, highlightId } = useLocalSearchParams<{
    memoId?: string; fromCalendar?: string; aiAutoFill?: string; highlightId?: string;
  }>();
  const focusedMemoId = typeof memoId === 'string' && memoId ? memoId : null;
  const [hasCheckedLogs, setHasCheckedLogs] = useState(false);
  const { selectedModel, userVocabulary } = useGlobalContext();
  const { bottom: safeBottomInset } = useSafeAreaInsets();
  const today = useLocalToday();
  const [memoView, setMemoView] = useState<MemoView>('single');
  const [journals, setJournals] = useState<MemoJournal[]>([]);
  const [journalsLoaded, setJournalsLoaded] = useState(false);
  const [openJournal, setOpenJournal] = useState<MemoJournal | null>(null);
  // 從待辦、日曆或 AI 總機帶單則備忘錄過來時，一定顯示單則備忘錄
  const forceSingle = Boolean(focusedMemoId || (typeof aiAutoFill === 'string' && aiAutoFill));
  useEffect(() => {
    if (forceSingle) { setMemoView('single'); return; }
    AsyncStorage.getItem(MEMO_VIEW_KEY).then(value => { if (value === 'journal') setMemoView('journal'); }).catch(() => {});
  }, [forceSingle]);
  const changeMemoView = (next: MemoView) => {
    setMemoView(next);
    void AsyncStorage.setItem(MEMO_VIEW_KEY, next).catch(() => {});
  };
  useEffect(() => {
    if (memoView !== 'journal') return;
    let active = true;
    loadMemoJournals().then(list => { if (active) setJournals(list); })
      .catch(error => console.warn('讀取整篇備忘錄失敗', error))
      .finally(() => { if (active) setJournalsLoaded(true); });
    return () => { active = false; };
  }, [memoView]);
  const createJournal = (date?: string) => {
    const now = Date.now();
    setOpenJournal({ id: 'journal-' + now, title: '', date: date ?? today, body: '', createdAt: now, updatedAt: now });
  };
  const journalSaved = useCallback((list: MemoJournal[]) => setJournals(list), []);
  const closeJournal = useCallback(() => setOpenJournal(null), []);
  // 整篇備忘錄 →「施工日報」：用最近使用的模板建立那天的日報，交給 AI 填入欄位（和首頁 AI 總機同一套）
  const journalToReport = useCallback((journal: MemoJournal) => {
    setOpenJournal(null);
    const reportText = journal.body.trim().slice(0, JOURNAL_REPORT_LIMIT);
    router.navigate({ pathname: '/daily_report', params: { aiAutoFill: JSON.stringify({ reportText, date: journal.date }) } });
  }, [router]);
  const bottomInset = Math.max(safeBottomInset, AppTheme.spacing.sm) + AppTheme.spacing.xs;
  const [logs, setLogs] = useState<VoiceLog[]>([]);
  const logsRef = useRef<VoiceLog[]>([]);
  const logsLoadedRef = useRef(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFastInputModal, setShowFastInputModal] = useState(false);
  // ⚡ 快速輸入照「快速輸入」頁的預設值設定（空格、日期符號、固定排列）
  const fastInputPrefs = useQuickInputPrefs(showFastInputModal);
  const createSheetRef = useRef<EntryComposerHandle>(null);
  const [fastInputTarget, setFastInputTarget] = useState<FastInputTarget>('search');
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [processingMsg, setProcessingMsg] = useState<string | null>(null);
  const isProcessing = processingMsg !== null;
  
  const [isRecording, setIsRecording] = useState(false);
  const [manualInput, setManualInput] = useState('');
  const [creationMode, setCreationMode] = useState<EntryCreationMode>('ai');
  const [aiDraftReady, setAiDraftReady] = useState(false);
  const [draftOriginalText, setDraftOriginalText] = useState('');
  const [draftSummaryText, setDraftSummaryText] = useState('');
  const [inputResultMessage, setInputResultMessage] = useState('');
  const [newPhotoUris, setNewPhotoUris] = useState<string[]>([]);

  // 狀態管理
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [visibleCardIds, setVisibleCardIds] = useState<Set<string>>(new Set());
  const onVisibleCardsChange = useRef(({ viewableItems }: { viewableItems: { item: VoiceLog }[] }) => {
    const ids = viewableItems.map(token => token.item.id);
    setVisibleCardIds(previous => ids.length === previous.size && ids.every(id => previous.has(id)) ? previous : new Set(ids));
  }).current;
  const [editDraft, setEditDraft] = useState<(EntryEditValues & {
    id: string; date: string; eventTime: string | null; tags: string[]; vendors: string[]; photoUris: string[];
  }) | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editPhotoBusy, setEditPhotoBusy] = useState(false);
  const editLock = useRef(false);
  // The memo being edited, and its photos as saved, so photos picked but not saved can be removed.
  const editSessionRef = useRef<{ id: string; savedPhotos: string[] } | null>(null);
  const [filterTag, setFilterTag] = useState<string>('全部');
  const [filterVendor, setFilterVendor] = useState<string | null>(null);
  const [showVendorFilter, setShowVendorFilter] = useState(false);
  const [showCalendar, setShowCalendar] = useState<boolean>(false);
  const [selectedFilterDate, setSelectedFilterDate] = useState<string | null>(null);
  
  // 底部新增輸入列
  const [selectedInputTags, setSelectedInputTags] = useState<string[]>([]);
  // The day the recorded event happened; null means today.
  const [newMemoDate, setNewMemoDate] = useState<string | null>(null);
  // When it happened, 'HH:mm'; null means the time the memo is saved.
  const [newMemoTime, setNewMemoTime] = useState<string | null>(null);
  const [selectedVendors, setSelectedVendors] = useState<string[]>([]);
  const [vendorOptions, setVendorOptions] = useState<string[]>(MEMO_VENDOR_DEFAULTS);
  const [showVendorManager, setShowVendorManager] = useState(false);
  const [newVendorName, setNewVendorName] = useState('');
  const [newNote, setNewNote] = useState('');
  const [newFloor, setNewFloor] = useState('');
  const [previewPhotoTarget, setPreviewPhotoTarget] = useState<VoicePhotoTarget | null>(null);
  const [draftPreviewUri, setDraftPreviewUri] = useState<string>();
  const [photoEditorTarget, setPhotoEditorTarget] = useState<VoicePhotoTarget | null>(null);
  const [availableTags, setAvailableTags] = useState<string[]>(DEFAULT_TAGS);
  const [tagColorMap, setTagColorMap] = useState<Record<string, string>>(DEFAULT_TAG_COLOR_MAP);
  /** 標籤改過名稱：App 自動加的「紀錄」「缺失」等改用新名稱 */
  const [tagRenames, setTagRenames] = useState<TagRenames>({});
  const [showTagManager, setShowTagManager] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState(TAG_COLOR_OPTIONS[0].color);


  const abortControllerRef = useRef<AbortController | null>(null);
  // 使用者自己按取消時不保留錄音；離開頁面或網路失敗時保留，之後可以重新轉文字。
  const userCancelledRef = useRef(false);
  const [pendingRecordings, setPendingRecordings] = useState<PendingRecording[]>([]);
  const [retryingRecordingId, setRetryingRecordingId] = useState<string | null>(null);
  const refreshPendingRecordings = useCallback(() => {
    loadPendingRecordings().then(setPendingRecordings).catch(() => {});
  }, []);
  useFocusEffect(refreshPendingRecordings);
  // 標籤和待辦共用：在待辦改過標籤，回到這頁就重新讀
  useFocusEffect(useCallback(() => { void loadTagOptions(); }, []));

  useFocusEffect(useCallback(() => () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsRecording(false);
    setProcessingMsg(null);
    void audioRecorder.stop().catch(() => {});
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [audioRecorder]));

  useFocusEffect(useCallback(() => () => {
    setExpandedIds(new Set());
    setEditDraft(null);
  }, []));

  const cancelProcessing = () => {
    userCancelledRef.current = true;
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setProcessingMsg(null);
  };

  useEffect(() => {
    loadTagOptions();
    AsyncStorage.getItem(VOICE_LOG_VENDORS_STORAGE_KEY).then((stored) => {
      // 還沒自訂過就用預設的常用廠商；存過（即使是空清單）就照使用者的清單。
      if (stored !== null) setVendorOptions(normalizeVendorList(JSON.parse(stored)));
    }).catch((error) => console.log('讀取常用廠商失敗', error));
  }, []);

  const loadLogs = useCallback(async () => {
    logsLoadedRef.current = false;
    try {
      const [data, renameData] = await Promise.all([
        AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY),
        AsyncStorage.getItem(SHARED_TAG_RENAMES_KEY),
      ]);
      const record = resolveSharedTag('紀錄', parseTagRenames(renameData));
      if (data) {
        const parsed = JSON.parse(data) as VoiceLog[];
        let photosRepaired = false;
        let missingPhotoCount = 0;
        const normalized = await Promise.all(parsed.map(async (log) => {
          const tags = (log.tags ?? []).filter((tag) => !REMOVED_TAGS.has(tag));
          const compactText = log.source === 'camera_report'
            ? compactCameraReportText(log.originalText || log.polishedText)
            : null;
          const compactMaterialOriginal = log.source === 'material_issue'
            ? compactMaterialIssueText(log.originalText)
            : null;
          const compactMaterialPolished = log.source === 'material_issue'
            ? compactMaterialIssueText(log.polishedText)
            : null;
          const repairedPhotos = await repairStoredPhotoReferences(
            log.photoUris,
            log.photoEditorStates,
            'voiceLogPhotos',
            'memo',
          );
          photosRepaired = photosRepaired || repairedPhotos.changed;
          missingPhotoCount += repairedPhotos.missingUris.length;
          return {
            ...log,
            ...(compactText
              ? { originalText: compactText, polishedText: compactText }
              : compactMaterialOriginal && compactMaterialPolished
                ? {
                    originalText: compactMaterialOriginal,
                    polishedText: compactMaterialPolished,
                  }
                : {}),
            tags: tags.length > 0 ? tags : [record],
            photoUris: repairedPhotos.photoUris,
            photoEditorStates: repairedPhotos.photoEditorStates,
          };
        }));
        logsRef.current = normalized;
        setLogs(normalized);
        if (photosRepaired || JSON.stringify(normalized) !== JSON.stringify(parsed)) {
          await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(normalized));
        }
        if (missingPhotoCount > 0) {
          console.log('語音備忘錄有照片檔案無法復原', missingPhotoCount);
        }
      } else {
        logsRef.current = [];
        setLogs([]);
      }
      logsLoadedRef.current = true;
    } catch {
      Alert.alert('無法讀取備忘錄', '已暫停儲存，請重新開啟頁面。');
    } finally {
      setHasCheckedLogs(true);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadLogs();
    }, [loadLogs]),
  );

  const loadTagOptions = async () => {
    try {
      const [tagData, colorData, renameData] = await Promise.all([
        AsyncStorage.getItem(TAGS_STORAGE_KEY),
        AsyncStorage.getItem(TAG_COLORS_STORAGE_KEY),
        AsyncStorage.getItem(SHARED_TAG_RENAMES_KEY),
      ]);
      const { tags, colors } = parseSharedTags(tagData, colorData);
      setTagRenames(parseTagRenames(renameData));
      setAvailableTags(tags);
      setTagColorMap(colors);
      // 新增標籤時預設用還沒人用的顏色
      setNewTagColor(nextUnusedTagColor(Object.values(colors), tags.length));
    } catch (e) {
      console.log('Failed to load tag options', e);
    }
  };

  const saveTagOptions = async (tags: string[]) => {
    setAvailableTags(tags);
    try {
      await AsyncStorage.setItem(TAGS_STORAGE_KEY, JSON.stringify(tags));
    } catch (e) {
      console.log('Failed to save tag options', e);
    }
  };

  const saveTagColors = async (colors: Record<string, string>) => {
    setTagColorMap(colors);
    try {
      await AsyncStorage.setItem(TAG_COLORS_STORAGE_KEY, JSON.stringify(colors));
    } catch (e) {
      console.log('Failed to save tag colors', e);
    }
  };

  const saveVendorOptions = (vendors: string[]) => {
    setVendorOptions(vendors);
    AsyncStorage.setItem(VOICE_LOG_VENDORS_STORAGE_KEY, JSON.stringify(vendors))
      .catch((error) => console.log('儲存常用廠商失敗', error));
  };

  /** 把廠商加進常用清單；不能加時回傳原因。已經在清單裡的名稱直接沿用。 */
  const addVendorOption = (rawName: string) => {
    const problem = checkVendorName(rawName);
    if (problem) return { problem, name: '' };
    const name = rawName.trim();
    if (!vendorOptions.includes(name)) saveVendorOptions([...vendorOptions, name]);
    return { problem: null, name };
  };

  const addVendorFromManager = () => {
    const name = newVendorName.trim();
    if (vendorOptions.includes(name)) {
      Alert.alert('廠商已存在', `「${name}」已經在常用廠商裡。`);
      return;
    }
    const { problem } = addVendorOption(name);
    if (problem) {
      Alert.alert('無法新增', problem);
      return;
    }
    setNewVendorName('');
  };

  const confirmDeleteVendor = (vendor: string) => {
    Alert.alert('刪除廠商', `確定從常用廠商刪除「${vendor}」嗎？已記錄的備忘錄仍會保留這個廠商名稱。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          saveVendorOptions(vendorOptions.filter((name) => name !== vendor));
          setSelectedVendors((current) => current.filter((name) => name !== vendor));
        },
      },
    ]);
  };

  const toggleSelectedVendor = (vendor: string) => {
    setSelectedVendors((current) => current.includes(vendor)
      ? current.filter((name) => name !== vendor)
      : [...current, vendor]);
  };

  const saveLogs = async (newLogs: VoiceLog[]) => {
    if (!logsLoadedRef.current) throw new Error('備忘錄尚未載入');
    logsRef.current = newLogs;
    setLogs(newLogs);
    try {
      await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(newLogs));
    } catch (e) {
      console.log('Failed to save logs', e);
    }
  };

  /** saveLogs 的 functional-update 版本，取得最新 state 後再存檔 */
  const saveLogsWithUpdater = async (updater: (prev: VoiceLog[]) => VoiceLog[]) => {
    if (!logsLoadedRef.current) throw new Error('備忘錄尚未載入');
    // React 19 的 state updater 不保證在下一個 timer 前執行。
    // 以同步 ref 保存最新清單，避免新增照片時誤把尚未取得的空陣列寫回儲存空間。
    const nextLogs = updater(logsRef.current);
    logsRef.current = nextLogs;
    setLogs(nextLogs);
    try {
      await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(nextLogs));
    } catch (e) {
      console.log('Failed to save logs', e);
    }
  };

  const openEdit = (log: VoiceLog) => {
    const photoUris = [...(log.photoUris ?? [])];
    editSessionRef.current = { id: log.id, savedPhotos: photoUris };
    setEditDraft({
      id: log.id, text: log.polishedText || log.originalText || '', note: log.note || '',
      date: getLocalDateString(new Date(log.timestamp)),
      eventTime: isMemoTime(log.eventTime) ? log.eventTime : null,
      tags: [...(log.tags ?? [])], vendors: normalizeVendorList(log.vendors),
      floor: log.floor ?? log.materialIssueRef?.floorKey ?? '', photoUris,
    });
  };

  /** Removes photo copies that were picked in the edit sheet but never saved. */
  const discardUnsavedEditPhotos = (uris: readonly string[], savedPhotos: readonly string[]) => {
    const unsaved = uris.filter((uri) => !savedPhotos.includes(uri));
    if (unsaved.length) void cleanupUnreferencedManagedMediaFiles(unsaved).catch((error) => {
      console.log('清理未儲存的備忘錄照片失敗', error);
    });
  };

  const closeEdit = () => {
    const session = editSessionRef.current;
    editSessionRef.current = null;
    if (session && editDraft) discardUnsavedEditPhotos(editDraft.photoUris, session.savedPhotos);
    setEditDraft(null);
  };

  const addEditPhotos = async (sourceUris: string[]) => {
    const session = editSessionRef.current;
    if (!session || !sourceUris.length) return;
    setEditPhotoBusy(true);
    const persisted: string[] = [];
    try {
      for (const uri of sourceUris) persisted.push(await persistVoiceLogPhoto(uri));
      if (editSessionRef.current !== session) {
        discardUnsavedEditPhotos(persisted, session.savedPhotos);
        return;
      }
      setEditDraft((current) => current && {
        ...current, photoUris: [...current.photoUris, ...persisted].slice(0, MAX_LOG_PHOTOS),
      });
    } catch (error) {
      console.log('加入備忘錄照片失敗', error);
      discardUnsavedEditPhotos(persisted, session.savedPhotos);
      Alert.alert('加入失敗', '無法加入照片，請稍後再試。');
    } finally {
      setEditPhotoBusy(false);
    }
  };

  const removeEditPhoto = (uri: string) => {
    setEditDraft((current) => current && { ...current, photoUris: current.photoUris.filter((item) => item !== uri) });
    // A photo that was already saved stays until the edit is saved, so 取消 can still keep it.
    if (editSessionRef.current) discardUnsavedEditPhotos([uri], editSessionRef.current.savedPhotos);
  };

  const saveEdit = async () => {
    if (!editDraft || editLock.current || editPhotoBusy) return;
    Keyboard.dismiss();
    editLock.current = true;
    setEditBusy(true);
    try {
      const text = editDraft.text.trim();
      let removedPhotos: string[] = [];
      const { logs: nextLogs } = await editVoiceMemo(editDraft.id, log => {
        if (!text && !editDraft.photoUris.length) throw new Error('請輸入備忘錄內容，或加入照片。');
        const changedText = text !== (log.polishedText || log.originalText || '').trim();
        const kept = new Set(editDraft.photoUris);
        const photoEditorStates = Object.fromEntries(
          Object.entries(log.photoEditorStates ?? {}).filter(([uri]) => kept.has(uri)),
        );
        removedPhotos = (log.photoUris ?? []).filter((uri) => !kept.has(uri))
          .flatMap((uri) => [uri, log.photoEditorStates?.[uri]?.baseUri ?? '']).filter(Boolean);
        const day = replaceTimestampDate(log.timestamp, editDraft.date);
        return {
          ...log, timestamp: editDraft.eventTime ? replaceTimestampTime(day, editDraft.eventTime) : day,
          eventTime: editDraft.eventTime ?? undefined,
          ...(changedText ? { polishedText: text, summaryText: undefined } : {}),
          note: editDraft.note.trim(), floor: editDraft.floor.trim(), tags: editDraft.tags,
          vendors: editDraft.vendors.length ? [...editDraft.vendors] : undefined,
          photoUris: editDraft.photoUris.length ? [...editDraft.photoUris] : undefined,
          photoEditorStates: Object.keys(photoEditorStates).length ? photoEditorStates : undefined,
        };
      });
      logsRef.current = nextLogs;
      setLogs(nextLogs);
      editSessionRef.current = null;
      setEditDraft(null);
      if (removedPhotos.length) void cleanupUnreferencedManagedMediaFiles(removedPhotos).catch((error) => {
        console.log('清理已移除的備忘錄照片失敗', error);
      });
    } catch (error) {
      Alert.alert('無法儲存備忘錄', error instanceof Error ? error.message : '請再試一次。');
    } finally {
      editLock.current = false;
      setEditBusy(false);
    }
  };

  const openVoicePhotoEditor = () => {
    if (!previewPhotoTarget) return;
    setPhotoEditorTarget(previewPhotoTarget);
    setPreviewPhotoTarget(null);
  };

  const handleVoicePhotoEditorSave = async (result: PhotoEditorResult) => {
    const target = photoEditorTarget;
    if (!target) return;
    try {
      const persisted = await persistPhotoEditorResult(result, 'voiceLogPhotos', 'memo');
      const nextLogs = logsRef.current.map((log) => {
        if (log.id !== target.logId) return log;
        return {
          ...log,
          photoUris: (log.photoUris ?? []).map((uri) => uri === target.uri ? persisted.uri : uri),
          photoEditorStates: replacePhotoEditorState(
            log.photoEditorStates,
            target.uri,
            persisted.uri,
            persisted.editorState,
          ),
        };
      });
      await saveLogs(nextLogs);
      setPhotoEditorTarget(null);
      await cleanupUnreferencedManagedMediaFiles([target.uri]).catch((error) => {
        console.log('清理備忘錄舊照片失敗', error);
      });
    } catch (error) {
      console.log('儲存備忘錄照片編輯失敗', error);
      throw error;
    }
  };

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };


  const deleteLog = (id: string) => {
    Alert.alert('確認刪除', '確定要刪除這筆紀錄嗎？', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: async () => {
          const removed = logs.find((log) => log.id === id);
          await saveLogs(logs.filter((log) => log.id !== id));
          const removedEditorBaseUris = Object.values(removed?.photoEditorStates ?? {})
            .map((state) => state.baseUri);
          await cleanupUnreferencedManagedMediaFiles([
            ...(removed?.photoUris ?? []),
            ...removedEditorBaseUris,
          ]).catch((error) => {
            console.log('清理未使用備忘錄照片失敗', error);
          });
        }
      }
    ]);
  };

  const toggleInputTag = (tag: string) => {
    setSelectedInputTags((currentTags) => currentTags.includes(tag)
      ? currentTags.filter((currentTag) => currentTag !== tag)
      : [...currentTags, tag]
    );
  };

  const addTag = async () => {
    const tag = newTagName.trim();
    if (!tag) return;
    const problem = sharedTagNameProblem(tag, availableTags);
    if (problem) {
      Alert.alert('無法新增', problem);
      return;
    }
    const nextTags = [...availableTags, tag];
    await Promise.all([
      saveTagOptions(nextTags),
      saveTagColors({ ...tagColorMap, [tag]: newTagColor }),
    ]);
    setNewTagName('');
    setNewTagColor(nextUnusedTagColor([...Object.values(tagColorMap), newTagColor], nextTags.length));
  };

  const confirmDeleteTag = (tag: string) => {
    if (availableTags.length <= 1) {
      Alert.alert('至少保留一個標籤', '請先新增其他標籤後再刪除。');
      return;
    }
    Alert.alert('刪除標籤', `確定刪除「${tag}」嗎？待辦事項也會一起拿掉這個標籤選項；已套用在備忘錄上的這個標籤也會移除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: async () => {
          const nextTags = availableTags.filter((currentTag) => currentTag !== tag);
          const nextColors = { ...tagColorMap };
          delete nextColors[tag];
          await Promise.all([saveTagOptions(nextTags), saveTagColors(nextColors)]);
          setSelectedInputTags((currentTags) => currentTags.filter((currentTag) => currentTag !== tag));
          if (filterTag === tag) setFilterTag('全部');
          await saveLogs(logs.map((log) => ({
            ...log,
            tags: (log.tags ?? []).filter((currentTag) => currentTag !== tag),
          })));
        },
      },
    ]);
  };

  const saveDraftPhotos = async (sourceUris: string[]) => {
    if (sourceUris.length === 0) return;
    setProcessingMsg('正在加入照片...');
    try {
      const persistedUris: string[] = [];
      for (const uri of sourceUris) {
        persistedUris.push(await persistVoiceLogPhoto(uri));
      }
      setNewPhotoUris((current) => [...current, ...persistedUris].slice(0, MAX_LOG_PHOTOS));
    } catch (error) {
      console.log('加入新備忘錄照片失敗', error);
      Alert.alert('加入失敗', '無法加入照片，請稍後再試。');
    } finally {
      setProcessingMsg(null);
    }
  };

  const pickDraftPhotos = () => choosePhotos(newPhotoUris.length, saveDraftPhotos);
  const pickEditPhotos = () => { if (editDraft) choosePhotos(editDraft.photoUris.length, addEditPhotos); };

  /** Asks for camera or album, then hands the picked photo addresses to onPicked. */
  const choosePhotos = (currentCount: number, onPicked: (uris: string[]) => Promise<void>) => {
    const remaining = MAX_LOG_PHOTOS - currentCount;
    if (remaining <= 0) {
      Alert.alert('照片已達上限', `每筆備忘錄最多可加入 ${MAX_LOG_PHOTOS} 張照片。`);
      return;
    }
    Keyboard.dismiss();
    Alert.alert('新增照片', `還可以加入 ${remaining} 張照片`, [
      {
        text: '相機拍照',
        onPress: async () => {
          const permission = await ImagePicker.requestCameraPermissionsAsync();
          if (!permission.granted) {
            Alert.alert('需要相機權限', '請允許使用相機，才能拍攝備忘錄照片。');
            return;
          }
          const result = await ImagePicker.launchCameraAsync({
            mediaTypes: ['images'],
            allowsEditing: false,
            quality: 0.8,
          });
          if (!result.canceled && result.assets?.[0]) {
            await onPicked([result.assets[0].uri]);
          }
        },
      },
      {
        text: '從相簿選擇',
        onPress: async () => {
          const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (!permission.granted) {
            Alert.alert('需要相簿權限', '請允許讀取相簿，才能加入備忘錄照片。');
            return;
          }
          const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ['images'],
            allowsMultipleSelection: true,
            selectionLimit: remaining,
            quality: 0.8,
          });
          if (!result.canceled && result.assets?.length) {
            await onPicked(result.assets.map((asset) => asset.uri).slice(0, remaining));
          }
        },
      },
      { text: '取消', style: 'cancel' },
    ]);
  };

  const removeDraftPhoto = async (uri: string) => {
    setNewPhotoUris((current) => current.filter((item) => item !== uri));
    await cleanupUnreferencedManagedMediaFiles([uri]).catch((error) => {
      console.log('清理未使用的新備忘錄照片失敗', error);
    });
  };

  const updateTagColor = (tag: string, color: string) => {
    void saveTagColors({ ...tagColorMap, [tag]: color });
  };

  /** 標籤改名：名稱不能用就回傳原因 */
  const renameTag = (from: string, to: string) => {
    const problem = sharedTagNameProblem(to, availableTags.filter((tag) => tag !== from));
    if (problem) return problem;
    renameSharedTag(from, to).catch((error) => {
      console.log('標籤改名失敗', error);
      Alert.alert('改名失敗', '請稍後再試。');
    });
    return null;
  };

  // 在這裡或「AI 待辦事項」改了標籤名稱：畫面上的備忘錄、篩選和正在填的內容也一起改
  useEffect(() => onSharedTagRenamed((from, to) => {
    const rename = (tags: string[]) => renameTagIn(tags, from, to);
    setAvailableTags(rename);
    setTagColorMap((colors) => moveTagColor(colors, from, to));
    setTagRenames((current) => withTagRename(current, from, to));
    setSelectedInputTags(rename);
    setFilterTag((current) => current === from ? to : current);
    setEditDraft((current) => current && { ...current, tags: rename(current.tags) });
    if (logsLoadedRef.current) {
      logsRef.current = logsRef.current.map((log) => log.tags?.includes(from) ? { ...log, tags: rename(log.tags) } : log);
      setLogs(logsRef.current);
    }
  }), []);


  const startRecording = async () => {
    try {
      // Recordings are always sent to AI transcription: ask before recording.
      if (!(await askAiConsent())) return;
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('需要權限', '請允許麥克風權限以使用語音紀錄。');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      setIsRecording(true);
      createSheetRef.current?.open();
    } catch (err) {
      console.log('啟動錄音失敗', err);
      Alert.alert('錄音失敗', String((err as any)?.message || err));
      setIsRecording(false);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  };

  const stopRecordingAndProcess = async () => {
    if (!isRecording) return;
    setProcessingMsg('語音檔案處理中...');
    setIsRecording(false);
    userCancelledRef.current = false;
    let uri: string | null = null;

    try {
      await audioRecorder.stop();
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch {}

      uri = audioRecorder.uri;
      if (!uri) throw new Error('沒有產生錄音檔');

      abortControllerRef.current = new AbortController();
      setProcessingMsg('語音辨識中...');
      await processAudio(uri, abortControllerRef.current.signal);
    } catch (err) {
      // processAudio 只在語音轉文字失敗時丟出錯誤：保留錄音，有網路時再轉。
      const aborted = (err as Error).name === 'AbortError';
      const kept = uri && !(aborted && userCancelledRef.current)
        ? await keepPendingRecording(uri, 'voice_log').catch(() => null)
        : null;
      if (kept) refreshPendingRecordings();
      if (aborted) return;
      console.log('錄音處理失敗', err);
      const message = String((err as any)?.message || err);
      Alert.alert('語音轉文字失敗', kept
        ? message + '\n\n錄音已保留在上方「待轉文字的錄音」，有網路時可以重新轉換。'
        : message);
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      setProcessingMsg(null);
    }
  };

  const cancelRecording = async () => {
    if (!isRecording) return;
    setIsRecording(false);

    try {
      await audioRecorder.stop();
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          playsInSilentMode: true,
        });
      } catch {}
    } catch (err) {
      console.log('取消錄音時發生錯誤', err);
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  };

  const suggestTagFromText = (text: string) => {
    const tag = ['缺失', '材料', '設計', '現場問題'].find((word) => text.includes(word));
    return tag ? resolveSharedTag(tag, tagRenames) : null;
  };

  const prepareAiDraft = async (sourceText = manualInput) => {
    const trimmedText = sourceText.trim();
    if (!trimmedText) return;
    Keyboard.dismiss();
    setProcessingMsg('AI 潤飾與分析中...');
    abortControllerRef.current = new AbortController();

    try {
      await processText(trimmedText, abortControllerRef.current.signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      Alert.alert('處理失敗', String((err as any)?.message || err));
    } finally {
      setProcessingMsg(null);
    }
  };

  const processAudio = async (uri: string, signal?: AbortSignal) => {
    const transcript = await transcribeAiAudioFile({
      uri,
      uploadName: 'voice-memo-input.m4a',
      language: 'zh',
      prompt: `${WHISPER_PROMPT_VOCABULARY} ${userVocabulary || ''}`,
      signal,
    });

    if (creationMode === 'direct') {
      setManualInput(transcript);
      setAiDraftReady(false);
      setDraftOriginalText('');
      setDraftSummaryText('');
      setInputResultMessage('語音已轉成文字，內容不會經過 AI 改寫。');
      return;
    }

    setProcessingMsg('AI 潤飾與分析中...');
    try {
      await processText(transcript, signal);
    } catch (error) {
      // 語音已經轉成文字：AI 整理失敗時保留原文，不讓整段內容消失。
      setManualInput(transcript);
      setAiDraftReady(false);
      setDraftOriginalText('');
      setDraftSummaryText('');
      setCreationMode('direct');
      setInputResultMessage((error as Error).name === 'AbortError'
        ? '已保留語音轉出的原文，可以修改後直接建立備忘錄。'
        : 'AI 整理失敗，已保留語音轉出的原文，可以修改後直接建立備忘錄。');
    }
  };

  const retryPendingRecording = async (item: PendingRecording) => {
    if (isProcessing || isRecording || retryingRecordingId) return;
    if (!(await askAiConsent())) return;
    createSheetRef.current?.open();
    setRetryingRecordingId(item.id);
    userCancelledRef.current = false;
    abortControllerRef.current = new AbortController();
    setProcessingMsg('語音辨識中...');
    try {
      await processAudio(item.uri, abortControllerRef.current.signal);
      await removePendingRecording(item.id);
      setPendingRecordings((current) => current.filter((recording) => recording.id !== item.id));
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        Alert.alert('還是無法轉成文字', String((err as any)?.message || err) + '\n\n錄音仍然保留，稍後可以再試。');
      }
    } finally {
      setProcessingMsg(null);
      setRetryingRecordingId(null);
    }
  };

  const deletePendingRecording = (item: PendingRecording) => {
    Alert.alert('刪除這段錄音？', '刪除後無法復原。', [
      { text: '取消', style: 'cancel' },
      { text: '刪除', style: 'destructive', onPress: () => {
        void removePendingRecording(item.id).then(refreshPendingRecordings);
      } },
    ]);
  };

  const processText = async (originalText: string, signal?: AbortSignal) => {
    const resultText = await callOpenAI(originalText, 'initial', signal);
    const summaryText = await createAiSummaryWithFallback(resultText, signal);
    const suggestedTag = suggestTagFromText(resultText);
    setManualInput(resultText);
    setDraftOriginalText(originalText);
    setDraftSummaryText(summaryText);
    setAiDraftReady(true);
    if (selectedInputTags.length === 0 && suggestedTag) setSelectedInputTags([suggestedTag]);
    // 內容有提到時間或常用廠商，就幫忙帶入；使用者已經自己選過的不覆蓋。
    const filled: string[] = [];
    const spokenTime = newMemoTime === null ? findTimeInText(resultText) ?? findTimeInText(originalText) : null;
    if (spokenTime) {
      setNewMemoTime(spokenTime);
      filled.push(`時間 ${spokenTime}`);
    }
    const spokenVendors = selectedVendors.length === 0 ? findVendorsInText(resultText, vendorOptions) : [];
    if (spokenVendors.length) {
      setSelectedVendors(spokenVendors);
      filled.push(`廠商 ${spokenVendors.join('、')}`);
    }
    setInputResultMessage(filled.length
      ? `AI 已整理完成，並從內容帶入${filled.join('、')}。你可以先修改，再建立備忘錄。`
      : 'AI 已整理完成，你可以先修改內容，再建立備忘錄。');
  };

  // 首頁 AI 總機帶來的備忘內容：放進新增框並交給 AI 整理，使用者確認後再建立。
  const handledAutoFillRef = useRef<string | null>(null);
  useEffect(() => {
    // 參數清空後重設，同一句話再送一次也會處理。
    if (typeof aiAutoFill !== 'string' || !aiAutoFill) { handledAutoFillRef.current = null; return; }
    if (!hasCheckedLogs || handledAutoFillRef.current === aiAutoFill) return;
    handledAutoFillRef.current = aiAutoFill;
    router.setParams({ aiAutoFill: '' });
    let memoText = '';
    try {
      const data: unknown = JSON.parse(aiAutoFill);
      if (data && typeof data === 'object' && typeof (data as { memoText?: unknown }).memoText === 'string') {
        memoText = (data as { memoText: string }).memoText.trim();
      }
    } catch {
      // 格式不對就只開啟頁面。
    }
    if (!memoText) return;
    setCreationMode('ai');
    setManualInput(memoText);
    createSheetRef.current?.open();
    void prepareAiDraft(memoText);
    // prepareAiDraft 每次 render 都是新函式；只在收到新的內容時執行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiAutoFill, hasCheckedLogs]);

  const resetCreateDraft = () => {
    setManualInput('');
    setAiDraftReady(false);
    setDraftOriginalText('');
    setDraftSummaryText('');
    setInputResultMessage('');
    setNewPhotoUris([]);
    setSelectedInputTags([]);
    setNewMemoDate(null);
    setNewMemoTime(null);
    setSelectedVendors([]);
    setNewNote('');
    setNewFloor('');
  };

  const createMemoFromDraft = async () => {
    const text = manualInput.trim();
    if (!text || isProcessing || isRecording) return;
    const suggestedTag = suggestTagFromText(text);
    const now = Date.now();
    // 日期與發生時間是事件發生的時候；預設不設定時間，只有選了才記錄。
    const eventTime = newMemoTime;
    const day = newMemoDate ? replaceTimestampDate(now, newMemoDate) : now;
    const newLog: VoiceLog = {
      id: now.toString(),
      timestamp: eventTime ? replaceTimestampTime(day, eventTime) : day,
      eventTime: eventTime ?? undefined,
      vendors: selectedVendors.length > 0 ? [...selectedVendors] : undefined,
      originalText: creationMode === 'ai' && aiDraftReady
        ? draftOriginalText.trim() || text
        : text,
      polishedText: text,
      summaryText: creationMode === 'ai' && aiDraftReady
        ? draftSummaryText || toOneLine(text)
        : toOneLine(text),
      tags: selectedInputTags.length > 0
        ? selectedInputTags
        : suggestedTag ? [suggestedTag] : [resolveSharedTag('紀錄', tagRenames)],
      note: newNote.trim() || undefined,
      floor: newFloor.trim() || undefined,
      source: 'manual',
      photoUris: newPhotoUris.length > 0 ? [...newPhotoUris] : undefined,
    };

    await saveLogsWithUpdater((current) => [newLog, ...current]);
    setFilterTag('全部');
    setFilterVendor(null);
    setSelectedFilterDate(null);
    setSearchQuery('');
    setExpandedIds((current) => new Set(current).add(newLog.id));
    resetCreateDraft();
    Keyboard.dismiss();
    createSheetRef.current?.close();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  const handleCreateSubmit = () => {
    if (!manualInput.trim()) return;
    if (creationMode === 'ai' && !aiDraftReady) {
      void prepareAiDraft();
      return;
    }
    void createMemoFromDraft();
  };

  const callOpenAI = async (text: string, mode: AiProcessingMode, signal?: AbortSignal) => {
    const sourceText = text.trim();
    if (!sourceText) throw new Error('沒有可供 AI 校正的內容。');

    const prompts: Record<AiProcessingMode, string> = {
      initial: '請修飾以下這段營造工地的語音紀錄，使其語句通順、錯字修正，並保留原本的語意。只需輸出修正後的文字，不要加入任何額外的標題、標籤或格式。',
      summary: '請把以下營造工地備忘錄縮減成一行摘要，建議 42 個中文字以內。必須保留關鍵工項、樓層、材料編號、數量與待處理事項；不可增加原文沒有的事實。只輸出一行摘要，不要標題、標籤、換行或解說。',
    };

    const requestBody: Record<string, unknown> = {
      model: selectedModel,
      messages: [
        {
          role: 'system',
          content: `${prompts[mode]}\n\n請優先參照以下使用者專有名詞，避免改錯人名、工項、樓層與材料編號：\n${userVocabulary?.trim() || '（尚未設定專有名詞）'}`,
        },
        { role: 'user', content: sourceText },
      ],
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      requestBody.temperature = 0.3;
    }
    const res = await fetchAiChat(requestBody, { signal });

    if (!res.ok) {
      const errorText = await res.text();
      let errorMessage = errorText;
      try {
        errorMessage = JSON.parse(errorText)?.error?.message || errorText;
      } catch {
        // 非 JSON 錯誤回應直接顯示原始文字。
      }
      throw new Error(`AI 處理失敗（${res.status}）：${errorMessage || '請稍後再試。'}`);
    }

    const data = await res.json();
    const resultText = data?.choices?.[0]?.message?.content;
    if (typeof resultText !== 'string' || !resultText.trim()) {
      throw new Error('AI 沒有回傳可用的校正內容，請再試一次。');
    }
    return resultText.trim();
  };

  const createAiSummaryWithFallback = async (text: string, signal?: AbortSignal) => {
    try {
      const summary = await callOpenAI(text, 'summary', signal);
      return toOneLine(summary);
    } catch (error) {
      if ((error as Error).name === 'AbortError') throw error;
      // 摘要失敗不阻擋主要紀錄儲存，離線時首頁仍會以本機單行文字顯示。
      return toOneLine(text);
    }
  };


  const copyToClipboard = async (text: string) => {
    await Clipboard.setStringAsync(text);
    showToast('已複製');
  };

  const handleRefresh = useCallback(async () => {
    setIsRefreshing(true);
    await loadLogs();
    setIsRefreshing(false);
  }, [loadLogs]);

  useFocusEffect(useCallback(() => {
    let active = true;
    loadSitePresets().then((categories) => {
      if (active) setSiteCategories(categories);
    }).catch((error) => console.log('載入快速輸入詞庫失敗', error));
    return () => { active = false; };
  }, []));

  const fastInputValue = fastInputTarget === 'search' ? searchQuery : fastInputTarget === 'note' ? newNote : manualInput;

  const setFastInputValue = (value: string) => {
    if (fastInputTarget === 'search') setSearchQuery(value);
    else if (fastInputTarget === 'note') setNewNote(value.slice(0, 1000));
    else setManualInput(value);
  };

  const openFastInput = (target: FastInputTarget) => {
    setFastInputTarget(target);
    setFastInputHistory([]);
    Keyboard.dismiss();
    setShowFastInputModal(true);
  };

  const updateFastInputValue = (val: string) => {
    setFastInputHistory((prev) => [...prev, fastInputValue]);
    setFastInputValue(val);
  };

  const appendFastInputText = (text: string, source?: string) => {
    updateFastInputValue(fastInputPrefs.place(fastInputValue, text, source));
  };

  const undoFastInput = () => {
    setFastInputHistory((prev) => {
      if (prev.length === 0) return prev;
      const newHistory = [...prev];
      const lastVal = newHistory.pop();
      if (lastVal !== undefined) {
        setFastInputValue(lastVal);
      }
      return newHistory;
    });
  };

  const updateFastInputCategories = (next: SitePresetCategory[]) => {
    setSiteCategories(next);
    saveSitePresets(next).catch((error) => console.log('儲存快速輸入詞庫失敗', error));
  };

  const handleToggleCategory = (categoryId: string) => {
    updateFastInputCategories(siteCategories.map((category) => category.id === categoryId
      ? { ...category, visible: category.visible === false }
      : category));
  };

  const filteredLogs = useMemo(() => {
    if (focusedMemoId) return logs.filter((log) => log.id === focusedMemoId);
    return logs.filter(log => {
      let matchesTag = true;
      let matchesDate = true;
      let matchesSearch = true;

      if (filterTag !== '全部') {
        matchesTag = !!(log.tags && log.tags.includes(filterTag));
      }
      if (filterVendor && !(log.vendors ?? []).includes(filterVendor)) return false;
      if (selectedFilterDate) {
        const logDateStr = new Date(log.timestamp).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-');
        matchesDate = logDateStr === selectedFilterDate;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        matchesSearch = Boolean(
          (log.originalText && log.originalText.toLowerCase().includes(q)) ||
          (log.polishedText && log.polishedText.toLowerCase().includes(q)) ||
          (log.summaryText && log.summaryText.toLowerCase().includes(q)) ||
          (log.vendors ?? []).some((vendor) => vendor.toLowerCase().includes(q))
        );
      }
      return matchesTag && matchesDate && matchesSearch;
    });
  }, [logs, focusedMemoId, filterTag, filterVendor, selectedFilterDate, searchQuery]);

  // 篩選面板列出常用廠商，以及備忘錄上用過、但已從清單刪掉的廠商。
  const vendorCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const log of logs) for (const vendor of log.vendors ?? []) counts[vendor] = (counts[vendor] ?? 0) + 1;
    return counts;
  }, [logs]);
  const vendorFilterOptions = useMemo(
    () => Array.from(new Set([...vendorOptions, ...Object.keys(vendorCounts)])),
    [vendorOptions, vendorCounts],
  );

  useFocusEffect(useCallback(() => {
    if (focusedMemoId) setExpandedIds((current) => new Set(current).add(focusedMemoId));
  }, [focusedMemoId]));

  // 從「相機回報」按「新增備忘錄」過來：展開剛新增的那一筆、捲過去，外框亮起來幾秒
  const memoListRef = useRef<FlatList<VoiceLog>>(null);
  const [highlightedMemoId, setHighlightedMemoId] = useState<string | null>(null);
  const handledHighlightRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
  }, []);
  useEffect(() => {
    const id = typeof highlightId === 'string' ? highlightId : '';
    if (!id || handledHighlightRef.current === id || !logs.some((log) => log.id === id)) return;
    handledHighlightRef.current = id;
    setMemoView('single');
    // 篩選條件把它藏起來的話，先清掉篩選，才看得到
    if (!filteredLogs.some((log) => log.id === id)) {
      setFilterTag('全部');
      setFilterVendor(null);
      setSelectedFilterDate(null);
      setSearchQuery('');
    }
    setExpandedIds((current) => new Set(current).add(id));
    setHighlightedMemoId(id);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMemoId((current) => current === id ? null : current);
      highlightTimerRef.current = null;
    }, MEMO_HIGHLIGHT_MS);
    router.setParams({ highlightId: '' });
  }, [filteredLogs, highlightId, logs, router]);
  const highlightIndex = highlightedMemoId && memoView === 'single'
    ? filteredLogs.findIndex((log) => log.id === highlightedMemoId) : -1;
  useEffect(() => {
    if (highlightIndex < 0) return;
    const frame = requestAnimationFrame(() => {
      memoListRef.current?.scrollToIndex({ index: highlightIndex, animated: true, viewPosition: 0.1 });
    });
    return () => cancelAnimationFrame(frame);
  }, [highlightIndex]);

  const allVisibleLogsExpanded = filteredLogs.length > 0
    && filteredLogs.every((log) => expandedIds.has(log.id));
  const allVisibleLogsCollapsed = filteredLogs.every((log) => !expandedIds.has(log.id));

  const expandAllVisibleLogs = () => {
    setExpandedIds((current) => new Set([
      ...current,
      ...filteredLogs.map((log) => log.id),
    ]));
    void Haptics.selectionAsync();
  };

  const collapseAllVisibleLogs = () => {
    setExpandedIds(new Set());
    closeEdit();
    void Haptics.selectionAsync();
  };

  const handleCopyAllVisibleLogs = async () => {
    if (filteredLogs.length === 0) {
      Alert.alert('沒有可複製的備忘錄', '請先新增備忘錄，或調整目前的篩選條件。');
      return;
    }

    const content = [
      `📝 AI 語音備忘錄（共 ${filteredLogs.length} 筆）`,
      `複製時間：${new Date().toLocaleString('zh-TW')}`,
      '',
      ...filteredLogs.map((log, index) => {
        const metadata = [
          formatYearMonthDay(log.timestamp) + (isMemoTime(log.eventTime) ? ` ${log.eventTime}` : ''),
          log.vendors?.length ? `廠商 ${log.vendors.join('、')}` : '',
          log.floor ? `樓層 ${log.floor}` : '',
          ...(log.tags ?? []).map((tag) => `#${tag}`),
        ].filter(Boolean).join('｜');
        const text = log.polishedText?.trim() || log.originalText?.trim() || '（無文字內容）';
        return [`${index + 1}. ${metadata}`, text, log.note?.trim() ? '備註 ' + log.note.trim() : ''].filter(Boolean).join('\n');
      }),
    ].join('\n\n');

    await Clipboard.setStringAsync(content);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    showToast('已複製畫面上的全部備忘錄，可以貼到 LINE');
  };

  const renderItem = ({ item }: { item: VoiceLog }) => {
    const isExpanded = expandedIds.has(item.id);
    const createdDateLabel = formatYearMonthDay(item.timestamp);
    const itemTags = item.tags ?? [];
    const firstTag = itemTags[0];
    const hiddenTagCount = itemTags.length - 1;
    const headerTags = isExpanded ? itemTags : itemTags.slice(0, 1);
    const floor = item.floor ?? item.materialIssueRef?.floorKey;
    const eventTime = isMemoTime(item.eventTime) ? item.eventTime : '';
    const itemVendors = item.vendors ?? [];
    const photoCount = item.photoUris?.length ?? 0;
    const compactPreview = getCompactLogPreview(item) || (photoCount ? '照片備忘錄' : '無文字內容');
    const canCreateTodo = [item.summaryText, item.polishedText, item.originalText].some((text) => Boolean(text?.trim()));
    // 展開後下方會顯示完整內容，上方那行預覽就收起來，避免同一段文字出現兩次。
    // AI 主旨和內容不一樣時，主旨改成粗體顯示在下方內容的上面。
    const summary = item.summaryText?.trim() ?? '';
    const bodyText = item.polishedText?.trim() ?? '';
    const expandedSummary = summary && toOneLine(summary) !== toOneLine(bodyText) ? summary : '';
    const showHeaderPreview = !isExpanded || (!summary && !bodyText);

    return (
      <View style={styles.logCard}>
        <MemoHighlight active={highlightedMemoId === item.id} />
        <TouchableOpacity
          style={styles.logHeader}
          onPress={() => toggleExpand(item.id)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityState={{ expanded: isExpanded }}
          accessibilityLabel={`${itemTags.join('、') || '無標籤'}，${photoCount ? '有照片' : '無照片'}，日期 ${createdDateLabel}${eventTime ? ` ${eventTime}` : ''}，${compactPreview}`}
        >
          <View style={[styles.rowTags, isExpanded && styles.rowTagsExpanded]}>
            {firstTag ? headerTags.map((tag) => (
              <TagBadge key={tag} label={tag} color={getTagColor(tag, tagColorMap)} />
            )) : <Text style={styles.logTime} numberOfLines={1}>無標籤</Text>}
            {!isExpanded && hiddenTagCount > 0 && <Text style={styles.moreTagsText}>+{hiddenTagCount}</Text>}
          </View>
          <View accessible={false} style={styles.rowPhoto}>
            <Ionicons name={photoCount ? 'image' : 'image-outline'} size={17}
              color={photoCount ? AppTheme.accentSoft : AppTheme.textMuted} />
          </View>
          <Text style={styles.logTime} numberOfLines={1} maxFontSizeMultiplier={1.4}>{createdDateLabel}</Text>
          {showHeaderPreview
            ? <Text style={styles.previewText} numberOfLines={1} ellipsizeMode="tail">{compactPreview}</Text>
            : <View style={styles.previewText} />}
          <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={14} color={AppTheme.textMuted} />
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.expandedContent}>
            {!!expandedSummary && <Text style={styles.summaryExpanded}>{expandedSummary}</Text>}
            <Text style={styles.previewTextExpanded}>
              {item.polishedText}
            </Text>
            {!!eventTime && <View style={styles.memoMetaRow}>
              <Ionicons name="time-outline" size={15} color={AppTheme.textSecondary} />
              <Text style={styles.memoMetaText}>發生時間 {createdDateLabel} {eventTime}</Text>
            </View>}
            {itemVendors.length > 0 && <View style={styles.memoMetaRow}>
              <Ionicons name="business-outline" size={15} color={AppTheme.textSecondary} />
              <Text selectable style={styles.memoMetaText}>相關廠商 {itemVendors.join('、')}</Text>
            </View>}
            {!!floor && <Text style={styles.memoDetail}>樓層 {floor}</Text>}
            {!!item.note?.trim() && <Text selectable style={styles.memoDetail}>備註　{item.note.trim()}</Text>}

            {photoCount > 0 && (
              <View style={styles.reportPhotosSection}>
              <View style={styles.reportPhotosHeader}>
                <Ionicons name="images-outline" size={15} color={AppTheme.accentSoft} />
                <Text style={styles.reportPhotosTitle}>照片</Text>
                <Text style={styles.reportPhotosCount}>
                  {photoCount}/{MAX_LOG_PHOTOS}
                </Text>
              </View>

              <AlbumPhotoActions photos={item.photoUris} />
              {!!item.photoUris?.length ? (
                visibleCardIds.has(item.id) ? <VisiblePhotoStrip>
                <FlatList
                  horizontal
                  data={item.photoUris}
                  keyExtractor={(uri, index) => item.id + '_' + index}
                  initialNumToRender={3}
                  maxToRenderPerBatch={3}
                  windowSize={3}
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.reportPhotosRow}
                  renderItem={({item: uri, index}) => (
                    <View style={styles.reportPhotoWrap}>
                      <TouchableOpacity
                        onPress={() => setPreviewPhotoTarget({ logId: item.id, uri })}
                        activeOpacity={0.8}
                        accessibilityLabel={`放大檢視照片 ${index + 1}`}
                      >
                        <Image
                          source={{ uri }}
                          style={styles.reportPhoto}
                          contentFit="cover"
                          enforceEarlyResizing
                          cachePolicy="disk"
                          recyclingKey={uri}
                          accessibilityLabel={`照片 ${index + 1}`}
                        />
                      </TouchableOpacity>
                    </View>
                  )}
                /></VisiblePhotoStrip> : <View style={{height:78}} />
              ) : null}
              </View>
            )}

            {(
              <>
                {canCreateTodo && (
                  <TouchableOpacity style={styles.createLinkedTodo} accessibilityRole="button" accessibilityLabel="從備忘錄建立待辦"
                    onPress={() => router.navigate({ pathname: '/todo', params: { fromMemoId: item.id } })}>
                    <Ionicons name="checkbox-outline" size={17} color={AppTheme.accentSoft} />
                    <Text style={styles.createLinkedTodoText}>建立待辦</Text>
                    <Ionicons name="chevron-forward" size={14} color={AppTheme.accentSoft} />
                  </TouchableOpacity>
                )}
                <View style={styles.memoExpandedFooter}>
                  <View style={styles.memoExpandedActions}>
                    <TouchableOpacity
                      style={styles.memoExpandedActionButton}
                      onPress={() => openEdit(item)}
                      accessibilityLabel="編輯備忘錄"
                    >
                      <Ionicons name="create-outline" size={17} color={AppTheme.accentSoft} />
                      <Text style={styles.memoExpandedActionText}>編輯</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.memoExpandedActionButton}
                      onPress={() => copyToClipboard(item.polishedText)}
                      accessibilityLabel="複製備忘錄內容"
                    >
                      <Ionicons name="copy-outline" size={17} color={AppTheme.textSecondary} />
                      <Text style={styles.memoExpandedActionText}>複製</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.memoExpandedActionButton}
                      onPress={() => deleteLog(item.id)}
                      accessibilityLabel="刪除備忘錄"
                    >
                      <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
                      <Text style={[styles.memoExpandedActionText, { color: AppTheme.danger }]}>刪除</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </>
            )}
          </View>
        )}
      </View>
    );
  };

  const activeVoicePhotoEditorState = photoEditorTarget
    ? logs.find((log) => log.id === photoEditorTarget.logId)
      ?.photoEditorStates?.[photoEditorTarget.uri]
    : undefined;
  const selectCreationMode = (mode: EntryCreationMode) => {
    if (mode === creationMode) return;
    setCreationMode(mode);
    setAiDraftReady(false);
    setDraftOriginalText('');
    setDraftSummaryText('');
    setInputResultMessage('');
    void Haptics.selectionAsync();
  };


  return (
    <IosScreen>
      <View style={styles.screenBody}>
        <IosNavBar
          title="AI 語音備忘錄"
          showBorder={false}
          right={memoView === 'journal' ? undefined : (
            <IosNavTextButton label="標籤" accessibilityLabel="管理備忘錄標籤和顏色"
              onPress={() => setShowTagManager(true)} />
          )}
        />

        <View style={styles.memoViewRow} accessibilityRole="tablist">
          {([
            ['single', '單則備忘錄', 'list-outline'],
            ['journal', '整篇備忘錄', 'document-text-outline'],
          ] as const).map(([value, label, icon]) => {
            const active = memoView === value;
            return <Pressable key={value} accessibilityRole="tab" accessibilityLabel={label} aria-selected={active}
              onPress={() => changeMemoView(value)}
              style={({ pressed }) => [styles.memoViewTab, active && styles.memoViewTabActive, pressed && { opacity: 0.75 }]}>
              <Ionicons name={icon} size={16} color={active ? AppTheme.selectedText : AppTheme.textMuted} />
              <Text style={[styles.memoViewText, active && styles.memoViewTextActive]}>{label}</Text>
            </Pressable>;
          })}
        </View>

        {memoView === 'journal' ? <JournalList journals={journals} loaded={journalsLoaded} today={today}
          bottomInset={bottomInset} editing={Boolean(openJournal)} onOpen={setOpenJournal} onCreate={createJournal} /> : <>
        {focusedMemoId && (
          <View style={styles.sourceMemoBar}>
            <Text style={styles.sourceMemoTitle}>{fromCalendar === '1' ? '日曆備忘錄' : '來源備忘錄'}</Text>
            {fromCalendar !== '1' && <TouchableOpacity accessibilityRole="button" style={styles.sourceMemoButton}
              onPress={() => router.navigate('/todo')}>
              <Text style={styles.createLinkedTodoText}>返回待辦</Text>
            </TouchableOpacity>}
            <TouchableOpacity accessibilityRole="button" style={styles.sourceMemoButton}
              onPress={() => router.setParams({ memoId: '', fromCalendar: '' })}>
              <Text style={styles.createLinkedTodoText}>顯示全部</Text>
            </TouchableOpacity>
          </View>
        )}

        {!focusedMemoId && pendingRecordings.length > 0 && (
          <View style={styles.pendingCard}>
            <View style={styles.pendingHeader}>
              <Ionicons name="cloud-offline-outline" size={18} color={AppTheme.warning} />
              <Text style={styles.pendingTitle}>{pendingRecordings.length} 段錄音還沒轉成文字</Text>
            </View>
            <Text style={styles.pendingHint}>網路不穩時錄音會先保留在這裡，有網路時按「轉成文字」。</Text>
            {pendingRecordings.map((item) => {
              const time = new Date(item.createdAt);
              const label = `${time.getMonth() + 1}/${time.getDate()} ${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
              const retrying = retryingRecordingId === item.id;
              return (
                <View key={item.id} style={styles.pendingRow}>
                  <Text style={styles.pendingTime}>{label}{item.source === 'home' ? '・首頁錄音' : ''}</Text>
                  <TouchableOpacity accessibilityRole="button" style={styles.sourceMemoButton}
                    disabled={isProcessing || isRecording || !!retryingRecordingId}
                    onPress={() => { void retryPendingRecording(item); }}>
                    <Text style={styles.createLinkedTodoText}>{retrying ? '轉換中…' : '轉成文字'}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" accessibilityLabel={`刪除 ${label} 的錄音`}
                    style={styles.sourceMemoButton} disabled={retrying}
                    onPress={() => deletePendingRecording(item)}>
                    <Ionicons name="trash-outline" size={18} color={AppTheme.danger} />
                  </TouchableOpacity>
                </View>
              );
            })}
          </View>
        )}

        {!focusedMemoId && logs.length > 0 && (
          <View style={styles.filterArea}>
            <View style={styles.compactSearchRow}>
              <View style={styles.searchInputWrapper}>
                <Ionicons name="search" size={15} color={AppTheme.textDim} />
                <TextInput
                  style={styles.searchInput}
                  placeholder="搜尋備忘錄…"
                  placeholderTextColor={AppTheme.textMuted}
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  clearButtonMode="while-editing"
                />
              </View>
              <TouchableOpacity
                style={styles.searchFastInputBtn}
                onPress={() => openFastInput('search')}
                accessibilityLabel="快速輸入搜尋關鍵字"
              >
                <Ionicons name="flash" size={16} color={AppTheme.accentSoft} />
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterBar}>
              <TouchableOpacity
                style={[styles.calendarToggleBtn, showCalendar && styles.calendarToggleBtnActive]}
                onPress={() => setShowCalendar(!showCalendar)}
                accessibilityLabel={showCalendar ? '收合日曆' : '顯示日曆'}
              >
                <Ionicons name="calendar" size={16} color={showCalendar ? AppTheme.selectedText : AppTheme.textSecondary} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.vendorFilterChip, !!filterVendor && styles.vendorFilterChipActive]}
                onPress={() => setShowVendorFilter(true)}
                accessibilityRole="button"
                accessibilityLabel={filterVendor ? `依廠商篩選：${filterVendor}，點一下更換` : '依廠商篩選'}
              >
                <Ionicons name="business-outline" size={15} color={filterVendor ? AppTheme.selectedText : AppTheme.textSecondary} />
                <Text style={[styles.filterChipText, !!filterVendor && { color: AppTheme.selectedText, fontWeight: '700' }]}
                  numberOfLines={1}>{filterVendor ?? '廠商'}</Text>
                <Ionicons name="chevron-down" size={13} color={filterVendor ? AppTheme.selectedText : AppTheme.textMuted} />
              </TouchableOpacity>
              {['全部', ...availableTags].map((tag) => {
                const active = filterTag === tag;
                // 選取時統一用「淡色底＋同色框＋同色字」：「全部」用黃色，其他標籤用自己的顏色
                const color = tag === '全部' ? AppTheme.selectedText : getTagColor(tag, tagColorMap);
                return (
                  <TouchableOpacity
                    key={tag}
                    style={[styles.filterChip, active && { backgroundColor: colorWithAlpha(color, 0.16), borderColor: color, borderWidth: 1 }]}
                    onPress={() => setFilterTag(tag)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    {!active && tag !== '全部' && <View style={[styles.filterChipDot, { backgroundColor: color }]} />}
                    <Text style={[styles.filterChipText, active && { color, fontWeight: '700' }]}>{tag}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {!focusedMemoId && showCalendar && (
          <VoiceCalendar
            logs={logs}
            selectedDate={selectedFilterDate}
            onSelectDate={setSelectedFilterDate}
            onClose={() => {
              setShowCalendar(false);
              setSelectedFilterDate(null);
            }}
            tagColors={Object.fromEntries(availableTags.map((tag) => [tag, getTagColor(tag, tagColorMap)]))}
          />
        )}

        {!focusedMemoId && logs.length > 0 && (
          <View style={styles.listHeaderRow}>
            <Text style={styles.listHeaderTitle}>備忘錄（{filteredLogs.length}）</Text>
            <ListBulkActions
              itemCount={filteredLogs.length}
              allExpanded={allVisibleLogsExpanded}
              allCollapsed={allVisibleLogsCollapsed}
              onExpandAll={expandAllVisibleLogs}
              onCollapseAll={collapseAllVisibleLogs}
              onCopyAll={handleCopyAllVisibleLogs}
            />
          </View>
        )}

        {focusedMemoId && filteredLogs.length === 0 ? (
          <AppEmptyState
            icon="document-outline"
            title={hasCheckedLogs ? '找不到來源備忘錄' : '正在讀取來源備忘錄'}
            message={hasCheckedLogs ? '可返回待辦繼續處理。' : '請稍候。'}
            style={{ flex: 1, paddingBottom: ENTRY_COMPOSER_DOCK_HEIGHT + bottomInset }}
          />
        ) : logs.length === 0 ? (
          <AppEmptyState
            icon="mic-outline"
            title="還沒有備忘錄"
            message="點下方「新增備忘錄」留存第一筆紀錄"
            style={{ flex: 1, paddingBottom: ENTRY_COMPOSER_DOCK_HEIGHT + bottomInset }}
          />
        ) : filteredLogs.length === 0 ? (
          <AppEmptyState
            icon="search-outline"
            title="找不到符合條件的備忘錄"
            message="嘗試調整搜尋關鍵字或篩選條件"
            style={{ flex: 1, paddingBottom: ENTRY_COMPOSER_DOCK_HEIGHT + bottomInset }}
          />
        ) : (
          <FlatList
            ref={memoListRef}
            key={focusedMemoId ?? 'all'}
            data={filteredLogs}
            onScrollToIndexFailed={(info) => {
              // 還沒畫到那一筆：先依平均高度捲到附近，再捲一次到準確位置
              memoListRef.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true });
              setTimeout(() => {
                memoListRef.current?.scrollToIndex({ index: info.index, animated: true, viewPosition: 0.1 });
              }, 300);
            }}
            onViewableItemsChanged={onVisibleCardsChange}
            initialNumToRender={5}
            maxToRenderPerBatch={4}
            windowSize={3}
            removeClippedSubviews={false}
            keyExtractor={(item) => item.id}
            renderItem={renderItem}
            contentContainerStyle={[
              styles.listContent,
              { paddingBottom: ENTRY_COMPOSER_DOCK_HEIGHT + bottomInset + 20 },
            ]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
            refreshControl={
              <RefreshControl
                refreshing={isRefreshing}
                onRefresh={handleRefresh}
                tintColor={AppTheme.accentSoft}
                colors={[AppTheme.accentSoft]}
              />
            }
          />
        )}

        <EntryComposerSheet
          ref={createSheetRef}
          title="新增備忘錄"
          inputLabel="備忘錄內容"
          placeholder="輸入事件、觀察或現場紀錄…"
          submitLabel="儲存備忘錄"
          value={manualInput}
          maxLength={2400}
          bottomInset={bottomInset}
          mode={creationMode}
          aiReady={aiDraftReady}
          aiHint="修正文字並產生一行摘要，確認後再儲存。"
          recording={isRecording}
          busyMessage={processingMsg}
          resultMessage={inputResultMessage}
          photos={newPhotoUris}
          photoLimit={MAX_LOG_PHOTOS}
          onChangeText={(text) => { setManualInput(text); if (inputResultMessage) setInputResultMessage(''); }}
          onModeChange={selectCreationMode}
          onFastInput={() => openFastInput('manual')}
          onRecord={() => { if (isRecording) void stopRecordingAndProcess(); else void startRecording(); }}
          onCancelRecording={() => void cancelRecording()}
          onCancelProcessing={processingMsg && !processingMsg.includes('加入照片') ? cancelProcessing : undefined}
          onAddPhoto={pickDraftPhotos}
          onRemovePhoto={(uri) => void removeDraftPhoto(uri)}
          onPreviewPhoto={(uri) => { Keyboard.dismiss(); setDraftPreviewUri(uri); }}
          onSubmit={handleCreateSubmit}
        >
          <EntryCreateFields due={newMemoDate ?? getLocalDateString(new Date())} setDue={setNewMemoDate}
            dateLabel="日期" dateClearable={false}
            time={{ value: newMemoTime, onChange: setNewMemoTime }}
            vendors={{
              options: vendorOptions, selected: selectedVendors, onToggle: toggleSelectedVendor,
              onManage: () => setShowVendorManager(true),
              onAdd: (name) => {
                const added = addVendorOption(name);
                if (!added.problem) setSelectedVendors((current) => current.includes(added.name) ? current : [...current, added.name]);
                return added.problem;
              },
            }}
            note={newNote} setNote={setNewNote} quickNote={() => openFastInput('note')}
            floor={newFloor} setFloor={setNewFloor} onManage={() => setShowTagManager(true)}
            tags={availableTags.map(tag => ({
              key: tag, label: tag, color: getTagColor(tag, tagColorMap),
              selected: selectedInputTags.includes(tag), onPress: () => toggleInputTag(tag),
            }))} />
        </EntryComposerSheet>
        </>}
      </View>

      {editDraft && <EntryEditSheet visible title="編輯備忘錄" saving={editBusy}
        blocked={editPhotoBusy || (!editDraft.text.trim() && !editDraft.photoUris.length)}
        onClose={closeEdit} onSave={() => void saveEdit()}>
        <EntryEditFields values={editDraft}
          calendar={{ title: '日期', value: editDraft.date,
            onSelect: date => setEditDraft(current => current && { ...current, date }),
            time: { value: editDraft.eventTime, onChange: eventTime => setEditDraft(current => current && { ...current, eventTime }) } }}
          vendors={{
            options: vendorOptions, selected: editDraft.vendors,
            onToggle: vendor => setEditDraft(current => current && { ...current, vendors: current.vendors.includes(vendor)
              ? current.vendors.filter(name => name !== vendor) : [...current.vendors, vendor] }),
            onAdd: (name) => {
              const added = addVendorOption(name);
              if (!added.problem) setEditDraft(current => current && {
                ...current, vendors: current.vendors.includes(added.name) ? current.vendors : [...current.vendors, added.name],
              });
              return added.problem;
            },
          }}
          onChange={change => setEditDraft(current => current && { ...current, ...change })}
          photos={{ uris: editDraft.photoUris, limit: MAX_LOG_PHOTOS, adding: editPhotoBusy,
            onAdd: pickEditPhotos, onRemove: removeEditPhoto }}
          tags={availableTags.map(tag => ({
            key: tag, label: tag, color: getTagColor(tag, tagColorMap), selected: editDraft.tags.includes(tag),
            onPress: () => setEditDraft(current => current && { ...current, tags: current.tags.includes(tag)
              ? current.tags.filter(value => value !== tag) : [...current.tags, tag] }),
          }))} />
      </EntryEditSheet>}

      <EntryFastInputModal
        visible={showFastInputModal}
        title={fastInputTarget === 'search' ? '快速輸入搜尋' : fastInputTarget === 'note' ? '快速輸入備註' : '快速輸入備忘錄內容'}
        bottomInset={bottomInset}
        value={fastInputValue}
        canUndo={fastInputHistory.length > 0}
        onChange={updateFastInputValue}
        onUndo={undoFastInput}
        onClose={() => setShowFastInputModal(false)}
      >
        <FastInputPanel
          siteCategories={siteCategories}
          onAppend={appendFastInputText}
          onToggleCategory={handleToggleCategory}
          onUpdateCategories={updateFastInputCategories}
          currentText={fastInputValue}
          projectName=""
          onSelectProject={() => {}}
          projectWritesText
          defaultFloor="12"
          rememberLastFloor
          {...fastInputPrefs.panelProps}
        />
      </EntryFastInputModal>

      <TagManagerModal
        visible={showTagManager}
        subtitle="和「AI 待辦事項」共用同一組標籤；新增、改名、刪除或改顏色，兩邊會一起改"
        tags={availableTags}
        maxNameLength={MAX_TAG_NAME_LENGTH}
        onRenameTag={renameTag}
        newTagName={newTagName}
        newTagColor={newTagColor}
        getTagColor={(tag) => getTagColor(tag, tagColorMap)}
        onClose={() => setShowTagManager(false)}
        onNewTagNameChange={setNewTagName}
        onNewTagColorChange={setNewTagColor}
        onAddTag={addTag}
        onDeleteTag={confirmDeleteTag}
        onColorChange={updateTagColor}
      />
      <TagManagerModal
        visible={showVendorManager}
        noun="廠商"
        subtitle="新增或刪除常用廠商。刪除後，已記錄的備忘錄仍會保留廠商名稱。"
        tags={vendorOptions}
        newTagName={newVendorName}
        onClose={() => setShowVendorManager(false)}
        onNewTagNameChange={setNewVendorName}
        onAddTag={addVendorFromManager}
        onDeleteTag={confirmDeleteVendor}
      />
      <VendorFilterSheet
        visible={showVendorFilter}
        options={vendorFilterOptions}
        counts={vendorCounts}
        selected={filterVendor}
        onSelect={setFilterVendor}
        onClose={() => setShowVendorFilter(false)}
      />
      <EditablePhotoPreviewModal
        uri={previewPhotoTarget?.uri ?? draftPreviewUri}
        photoUris={previewPhotoTarget
          ? logs.find((log) => log.id === previewPhotoTarget.logId)?.photoUris
          : newPhotoUris}
        onClose={() => { setPreviewPhotoTarget(null); setDraftPreviewUri(undefined); }}
        onEdit={previewPhotoTarget ? openVoicePhotoEditor : undefined}
      />

      <PhotoEditorModal
        visible={!!photoEditorTarget}
        uri={activeVoicePhotoEditorState?.baseUri || photoEditorTarget?.uri || ''}
        width={activeVoicePhotoEditorState?.width || 1600}
        height={activeVoicePhotoEditorState?.height || 1200}
        initialAnnotations={activeVoicePhotoEditorState?.annotations}
        onCancel={() => setPhotoEditorTarget(null)}
        onSave={handleVoicePhotoEditorSave}
      />
      {openJournal && <JournalEditor key={openJournal.id} journal={openJournal} onClose={closeJournal}
        onSaved={journalSaved} onMakeReport={journalToReport} />}
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  createLinkedTodo: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 9, minHeight: 42, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  createLinkedTodoText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  sourceMemoBar: {
    flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6,
    marginHorizontal: 16, marginBottom: 9, paddingHorizontal: 8,
    borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card,
  },
  sourceMemoTitle: { flex: 1, color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  sourceMemoButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 7 },
  pendingCard: {
    marginHorizontal: AppTheme.layout.screenPadding, marginBottom: 8, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 4, gap: 4,
    borderRadius: AppTheme.radius.lg, borderCurve: 'continuous', backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: colorWithAlpha(AppTheme.warning, 0.5),
  },
  pendingHeader: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pendingTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  pendingHint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18 },
  pendingRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pendingTime: { flex: 1, color: AppTheme.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  memoViewRow: {
    flexDirection: 'row', gap: 4, padding: 3, marginHorizontal: 16, marginTop: 2, marginBottom: 8,
    borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.inset,
  },
  memoViewTab: {
    flex: 1, minHeight: 40, borderRadius: AppTheme.radius.md, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'transparent',
  },
  memoViewTabActive: AppStyles.chipSelected,
  memoViewText: { color: AppTheme.textMuted, fontSize: 15, fontWeight: '700' },
  memoViewTextActive: { color: AppTheme.selectedText },
  screenBody: {
    flex: 1,
  },
  filterArea: {
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingTop: 6,
    paddingBottom: 8,
    gap: 8,
    backgroundColor: AppTheme.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.borderMuted,
  },
  bottomSafeArea: {
    backgroundColor: AppTheme.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
  },
  compactSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.borderSoft,
    marginBottom: 10,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
    minHeight: 44,
    paddingLeft: 12,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 10,
    paddingRight: 10,
    color: AppTheme.text,
    fontSize: 15,
  },
  searchFastInputBtn: {
    width: 44,
    height: 44,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  filterBarContainer: {
    backgroundColor: AppTheme.card,
  },
  filterBar: {
    alignItems: 'center',
    paddingRight: 16,
    gap: 8,
  },
  filterChip: {
    minHeight: 34,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: 17,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
  },
  filterChipDot: { width: 7, height: 7, borderRadius: 4 },
  filterChipText: {
    fontSize: 13,
    color: AppTheme.textSecondary,
    fontWeight: '500',
  },
  calendarToggleBtn: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  calendarToggleBtnActive: AppStyles.chipSelected,
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    color: AppTheme.textMuted,
    fontSize: 15,
    marginTop: 16,
    textAlign: 'center',
    lineHeight: 24,
  },
  listContent: {
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingVertical: 12,
    paddingBottom: 24,
    gap: 8,
  },
  listHeaderRow: {
    minHeight: AppTheme.control.minimumHitSize,
    paddingHorizontal: AppTheme.layout.screenPadding,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: AppTheme.bg,
  },
  listHeaderTitle: AppStyles.sectionTitle,
  logCard: {
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  memoHighlight: {
    position: 'absolute',
    top: -1,
    right: -1,
    bottom: -1,
    left: -1,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 2,
    borderColor: AppTheme.accent,
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.16),
  },
  logHeader: {
    minHeight: AppTheme.control.minimumHitSize,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 9,
    paddingVertical: 4,
  },
  rowTags: {
    maxWidth: 72,
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  /** 展開時：所有標籤排在同一列，放不下就換行 */
  rowTagsExpanded: {
    // 不能寫 undefined：網頁版不會蓋掉上面的 72
    maxWidth: '100%',
    flexShrink: 1,
    flexWrap: 'wrap',
    rowGap: 4,
  },
  rowPhoto: { width: 19, alignItems: 'center', flexShrink: 0 },
  logTime: {
    fontSize: 12,
    color: AppTheme.textSecondary,
    fontWeight: '600',
    flexShrink: 0,
    fontVariant: ['tabular-nums'],
  },
  previewText: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    color: AppTheme.text,
    lineHeight: 19,
  },
  moreTagsText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '700',
    flexShrink: 0,
  },
  summaryExpanded: {
    marginTop: 4,
    fontSize: 15,
    fontWeight: '700',
    color: AppTheme.text,
    lineHeight: 22,
  },
  previewTextExpanded: {
    marginTop: 4,
    fontSize: 15,
    color: AppTheme.text,
    lineHeight: 22,
  },
  expandedContent: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
    paddingTop: 8,
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  reportPhotosSection: {
    gap: 8,
    paddingVertical: 10,
    marginBottom: 8,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    borderCurve: 'continuous',
  },
  reportPhotosHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
  },
  reportPhotosTitle: {
    flex: 1,
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  reportPhotosCount: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  addLogPhotoButton: {
    minHeight: 44,
    paddingHorizontal: 9,
    borderRadius: AppTheme.radius.md,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.accentSoft,
    borderCurve: 'continuous',
  },
  addLogPhotoButtonText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
  },
  addLogPhotoButtonDisabled: {
    opacity: 0.45,
  },
  reportPhotosRow: {
    gap: 8,
    paddingHorizontal: 10,
  },
  reportPhotoWrap: {
    position: 'relative',
  },
  reportPhoto: {
    width: 104,
    height: 78,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card,
    borderCurve: 'continuous',
  },
  removeLogPhotoButton: {
    position: 'absolute',
    top: 5,
    right: 5,
    width: 24,
    height: 24,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colorWithAlpha(AppTheme.surface, 0.82),
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  noLogPhotosText: {
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingHorizontal: 10,
    paddingBottom: 2,
  },
  editSectionContainer: {
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.lg,
    padding: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  editTagSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 7,
  },
  editTagLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: AppTheme.textDim,
    marginRight: 8,
  },
  editTagRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    flex: 1,
  },
  editTagChip: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
  },
  editTagText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  dateStepper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: AppTheme.border,
    overflow: 'hidden',
  },
  dateStepperBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dateStepperDisplay: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: AppTheme.border,
    gap: 6,
    minWidth: 130,
    justifyContent: 'center',
  },
  dateStepperText: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.text,
  },
  clearDateBtn: {
    padding: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
  },
  originalSection: {
    marginBottom: 6,
  },
  originalLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: AppTheme.textSecondary,
    marginBottom: 2,
  },
  originalInput: {
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderRadius: AppTheme.radius.sm,
    padding: 10,
    fontSize: 15,
    color: AppTheme.text,
    minHeight: 44,
    maxHeight: 120,
  },
  memoDetail: { color: AppTheme.textSecondary, fontSize: 13, marginTop: 6, lineHeight: 19 },
  memoMetaRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 5, marginTop: 6 },
  memoMetaText: { flex: 1, color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  vendorFilterChip: {
    minHeight: 34,
    maxWidth: 150,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: 17,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
  },
  vendorFilterChipActive: AppStyles.chipSelected,
  finishEditingButton: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentSoft,
  },
  memoExpandedFooter: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 6,
    paddingTop: 8,
  },
  memoExpandedActions: {
    flexDirection: 'row',
    gap: 6,
    flexShrink: 1,
  },
  memoExpandedActionButton: {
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
  memoExpandedActionText: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '700',
  },
  bottomBar: {
    backgroundColor: AppTheme.card,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    flexDirection: 'column',
    gap: 8,
  },
  expandOptionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
    backgroundColor: AppTheme.bg,
  },
  expandOptionsLead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  expandOptionsText: {
    fontSize: 13,
    color: AppTheme.textSecondary,
    fontWeight: '600',
  },
  expandOptionsBadge: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: AppTheme.accentSoft,
  },
  inputOptionsContainer: {
    padding: 12,
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.xl,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  inputWrapper: {
    flex: 1,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    borderRadius: 24,
    borderCurve: 'continuous',
    paddingHorizontal: 15,
    height: 48,
    justifyContent: 'center',
  },
  input: {
    width: '100%',
    height: 46,
    color: AppTheme.text,
    fontSize: 16,
    lineHeight: 21,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
  },
  manualFastInputBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: AppTheme.accentMuted,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.accentPressed,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryInputAction: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: AppTheme.accentStrong,
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordingOverlay: {
    backgroundColor: AppTheme.card,
    alignItems: 'center',
    paddingTop: 24,
    paddingBottom: 12,
  },
  recordingText: {
    fontSize: 16,
    fontWeight: '600',
    color: AppTheme.textSecondary,
    marginBottom: 32,
  },
  pulseCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: AppTheme.accentStrong,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 32,
  },
  stopBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: AppTheme.dangerStrong,
    justifyContent: 'center',
    alignItems: 'center',
  },
  cancelRecordBtn: {
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  cancelRecordText: {
    fontSize: 16,
    color: AppTheme.textDim,
  },
  processingBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: 12,
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
  },
  processingText: {
    color: AppTheme.textSecondary,
    fontSize: 15,
    fontWeight: '600',
  },
  cancelProcessingBtn: {
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: 12,
    backgroundColor: AppTheme.card,
    borderRadius: 18,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
  },
  cancelProcessingText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  tagManagerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: AppTheme.overlay,
  },
  tagManagerCard: {
    maxHeight: '88%',
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.sheet,
    borderTopRightRadius: AppTheme.radius.sheet,
    paddingHorizontal: 16,
    paddingTop: 14,
  },
  tagManagerHeader: {
    minHeight: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  tagManagerTitle: {
    color: AppTheme.text,
    fontSize: 17,
    fontWeight: '700',
  },
  tagManagerSubtitle: {
    color: AppTheme.textMuted,
    fontSize: 12,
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
  addTagRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  newTagColorPanel: {
    padding: 12,
    marginBottom: 12,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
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
    paddingHorizontal: 11,
    borderRadius: AppTheme.radius.pill,
    justifyContent: 'center',
  },
  tagPreviewText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '700',
  },
  addTagInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  addTagBtn: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: AppTheme.radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: AppTheme.accentStrong,
  },
  addTagBtnText: {
    color: AppTheme.white,
    fontSize: 15,
    fontWeight: '700',
  },
  tagManagerList: {
    flexGrow: 0,
  },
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
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.card,
  },
  tagManagerItemEditing: {
    borderColor: AppTheme.accentSoft,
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
    alignItems: 'center',
    justifyContent: 'center',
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
    paddingHorizontal: 6,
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
  existingTagColorPanel: {
    paddingHorizontal: 12,
    paddingTop: 4,
    paddingBottom: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
  },
  deleteTagBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
