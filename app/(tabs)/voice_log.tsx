import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';
import * as Clipboard from 'expo-clipboard';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { FastInputPanel } from '@/components/FastInputPanel';
import { getLocalDateString } from '@/lib/dateUtils';
import { SitePresetCategory, loadSitePresets } from '@/lib/sitePresets';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { fetchAiChat, fetchAiTranscription } from '@/lib/aiProxy';
import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  Modal,
} from 'react-native';

import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { VoiceCalendar } from '@/components/ui/VoiceCalendar';
import {
  compactCameraReportText,
  VOICE_LOGS_STORAGE_KEY,
  type VoiceLogRecord,
} from '@/lib/voiceLogStorage';

const TAGS_STORAGE_KEY = '@voice_log_tags';
const MAX_LOG_PHOTOS = 10;

const getVoiceLogPhotoDir = () => {
  if (Platform.OS === 'web') return null;
  return new Directory(Paths.document, 'voiceLogPhotos');
};

const persistVoiceLogPhoto = async (sourceUri: string) => {
  if (Platform.OS === 'web') return sourceUri;
  const directory = getVoiceLogPhotoDir();
  if (!directory) return sourceUri;

  directory.create({ intermediates: true, idempotent: true });
  const extension = sourceUri.match(/\.(\w+)(?:\?|$)/)?.[1] || 'jpg';
  const destination = new File(
    directory,
    `memo_${Date.now()}_${Math.floor(Math.random() * 100000)}.${extension}`,
  );
  await new File(sourceUri).copy(destination);
  return destination.uri;
};

type AiProcessingMode = 'initial' | 'append' | 'recalibrate';

type VoiceLog = VoiceLogRecord;

const TAG_COLORS: Record<string, string> = {
  '缺失': '#ff5c5c',
  '重要': AppTheme.accentDeep,
  '紀錄': AppTheme.success,
  '材料': '#4a7fb5',
  '設計': '#8b6fb1',
  '現場問題': '#d97706',
  '犯錯': '#c2415d',
};

const DEFAULT_TAGS = ['缺失', '重要', '紀錄', '材料', '設計', '現場問題', '犯錯'];
const REMOVED_TAGS = new Set(['備忘', '待辦']);
const CUSTOM_TAG_COLORS = ['#477a91', '#7c6aa6', '#b06b3c', '#4f8b68', '#a85d7b', '#607d9a'];

const getTagColor = (tag: string) => {
  if (TAG_COLORS[tag]) return TAG_COLORS[tag];
  const colorIndex = [...tag].reduce((total, char) => total + char.charCodeAt(0), 0) % CUSTOM_TAG_COLORS.length;
  return CUSTOM_TAG_COLORS[colorIndex];
};

type FastInputTarget = 'search' | 'manual';

export default function VoiceLogScreen() {
  const router = useRouter();
  const { selectedModel, userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(8);
  const [logs, setLogs] = useState<VoiceLog[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [showFastInputModal, setShowFastInputModal] = useState(false);
  const [fastInputTarget, setFastInputTarget] = useState<FastInputTarget>('search');
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [processingMsg, setProcessingMsg] = useState<string | null>(null);
  const isProcessing = processingMsg !== null;
  
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [manualInput, setManualInput] = useState('');

  // 狀態管理
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [filterTag, setFilterTag] = useState<string>('全部');
  const [showCalendar, setShowCalendar] = useState<boolean>(false);
  const [selectedFilterDate, setSelectedFilterDate] = useState<string | null>(null);
  
  // 底部新增輸入列
  const [selectedInputTags, setSelectedInputTags] = useState<string[]>([]);
  const [selectedPriority, setSelectedPriority] = useState<'高' | '中' | '低' | null>(null);
  const [isInputOptionsExpanded, setIsInputOptionsExpanded] = useState(false);
  const [availableTags, setAvailableTags] = useState<string[]>(DEFAULT_TAGS);
  const [showTagManager, setShowTagManager] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [photoBusyLogId, setPhotoBusyLogId] = useState<string | null>(null);

  type CalendarTarget = { id: string, type: 'timestamp' | 'dueDate' } | null;
  const [calendarTarget, setCalendarTarget] = useState<CalendarTarget>(null);

  // 補充語音專用 (使用 useRef 避免閉包狀態過期)
  const appendLogIdRef = useRef<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const cancelProcessing = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    setProcessingMsg(null);
    appendLogIdRef.current = null;
  };

  // 動畫狀態
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    loadTagOptions();
  }, []);

  useEffect(() => {
    if (isRecording) {
      Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(pulseAnim, { toValue: 1.25, duration: 500, useNativeDriver: true }),
            Animated.timing(pulseAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
          ]),
          Animated.sequence([
            Animated.timing(opacityAnim, { toValue: 0.6, duration: 500, useNativeDriver: true }),
            Animated.timing(opacityAnim, { toValue: 1, duration: 500, useNativeDriver: true }),
          ])
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      opacityAnim.stopAnimation();
      pulseAnim.setValue(1);
      opacityAnim.setValue(1);
    }
  }, [isRecording]);

  const loadLogs = useCallback(async () => {
    try {
      const data = await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY);
      if (data) {
        const parsed = JSON.parse(data) as VoiceLog[];
        const normalized = parsed.map((log) => {
          const tags = (log.tags ?? []).filter((tag) => !REMOVED_TAGS.has(tag));
          const compactText = log.source === 'camera_report'
            ? compactCameraReportText(log.originalText || log.polishedText)
            : null;
          return {
            ...log,
            ...(compactText ? { originalText: compactText, polishedText: compactText } : {}),
            tags: tags.length > 0 ? tags : ['紀錄'],
          };
        });
        setLogs(normalized);
        if (JSON.stringify(normalized) !== JSON.stringify(parsed)) {
          await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(normalized));
        }
      } else {
        setLogs([]);
      }
    } catch (e) {
      console.log('Failed to load logs', e);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      void loadLogs();
    }, [loadLogs]),
  );

  const loadTagOptions = async () => {
    try {
      const data = await AsyncStorage.getItem(TAGS_STORAGE_KEY);
      if (!data) return;
      const parsed = JSON.parse(data);
      if (!Array.isArray(parsed)) return;
      const normalized = Array.from(new Set(
        parsed
          .filter((tag): tag is string => typeof tag === 'string')
          .map((tag) => tag.trim())
          .filter((tag) => tag.length > 0 && !REMOVED_TAGS.has(tag))
      ));
      if (normalized.length > 0) setAvailableTags(normalized);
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

  const saveLogs = async (newLogs: VoiceLog[]) => {
    setLogs(newLogs);
    try {
      await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(newLogs));
    } catch (e) {
      console.log('Failed to save logs', e);
    }
  };

  const savePickedPhotos = async (logId: string, sourceUris: string[]) => {
    if (sourceUris.length === 0) return;
    setPhotoBusyLogId(logId);
    try {
      const persistedUris: string[] = [];
      for (const uri of sourceUris) {
        persistedUris.push(await persistVoiceLogPhoto(uri));
      }
      const nextLogs = logs.map((log) => {
        if (log.id !== logId) return log;
        const currentUris = log.photoUris ?? [];
        return {
          ...log,
          photoUris: [...currentUris, ...persistedUris].slice(0, MAX_LOG_PHOTOS),
        };
      });
      await saveLogs(nextLogs);
    } catch (error) {
      console.log('新增備忘錄照片失敗', error);
      Alert.alert('新增失敗', '無法加入照片，請稍後再試。');
    } finally {
      setPhotoBusyLogId(null);
    }
  };

  const addPhotosToLog = (log: VoiceLog) => {
    const remaining = MAX_LOG_PHOTOS - (log.photoUris?.length ?? 0);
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
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: false,
            quality: 0.8,
          });
          if (!result.canceled && result.assets?.[0]) {
            await savePickedPhotos(log.id, [result.assets[0].uri]);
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
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsMultipleSelection: true,
            selectionLimit: remaining,
            quality: 0.8,
          });
          if (!result.canceled && result.assets?.length) {
            await savePickedPhotos(log.id, result.assets.map((asset) => asset.uri));
          }
        },
      },
      { text: '取消', style: 'cancel' },
    ]);
  };

  const removePhotoFromLog = async (logId: string, photoUri: string) => {
    const nextLogs = logs.map((log) => log.id === logId
      ? { ...log, photoUris: (log.photoUris ?? []).filter((uri) => uri !== photoUri) }
      : log
    );
    await saveLogs(nextLogs);
  };

  const toggleExpand = (id: string) => {
    setExpandedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const saveEditedText = async (id: string) => {
    Keyboard.dismiss();
    const log = logs.find(l => l.id === id);
    if (!log) return;

    const originalText = log.originalText.trim();
    if (!originalText) {
      Alert.alert('無法重新校正', '請先輸入日誌內容。');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setProcessingMsg('AI 重新校正中...');

    try {
      const resultText = await callOpenAI(originalText, 'recalibrate', controller.signal);
      const updatedLogs = logs.map(l => {
        if (l.id === id) {
          return { ...l, originalText, polishedText: resultText };
        }
        return l;
      });
      await saveLogs(updatedLogs);
      Alert.alert('校正完成', 'AI 已更新這筆日誌內容。');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      Alert.alert('重新處理失敗', String((err as any)?.message || err));
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null;
        setProcessingMsg(null);
      }
    }
  };

  const deleteLog = (id: string) => {
    Alert.alert('確認刪除', '確定要刪除這筆紀錄嗎？', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          saveLogs(logs.filter(l => l.id !== id));
        }
      }
    ]);
  };

  const getPriorityColor = (p?: string) => {
    switch (p) {
      case '高': return '#ff5c5c'; // Vibrant red
      case '中': return AppTheme.warning;
      case '低': return '#4a7fb5';
      default: return AppTheme.textDim;
    }
  };

  const getPriorityIcon = (p?: string) => {
    switch (p) {
      case '高': return 'alert-circle';
      case '中': return 'alert';
      case '低': return 'arrow-down-circle';
      default: return 'ellipse';
    }
  };

  const toggleLogTag = (id: string, tag: string) => {
    saveLogs(logs.map((log) => {
      if (log.id !== id) return log;
      const currentTags = log.tags ?? [];
      const tags = currentTags.includes(tag)
        ? currentTags.filter((currentTag) => currentTag !== tag)
        : [...currentTags, tag];
      return { ...log, tags };
    }));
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
    if (REMOVED_TAGS.has(tag)) {
      Alert.alert('無法新增', `「${tag}」已從標籤選項中移除，請改用其他名稱。`);
      return;
    }
    if (tag === '全部') {
      Alert.alert('無法新增', '「全部」是篩選功能的保留名稱，請改用其他名稱。');
      return;
    }
    if (availableTags.includes(tag)) {
      Alert.alert('標籤已存在', `「${tag}」已經在標籤選項中。`);
      return;
    }
    if (tag.length > 10) {
      Alert.alert('名稱過長', '標籤名稱請控制在 10 個字以內。');
      return;
    }
    await saveTagOptions([...availableTags, tag]);
    setNewTagName('');
  };

  const confirmDeleteTag = (tag: string) => {
    if (availableTags.length <= 1) {
      Alert.alert('至少保留一個標籤', '請先新增其他標籤後再刪除。');
      return;
    }
    Alert.alert('刪除標籤', `確定刪除「${tag}」嗎？已套用在日誌上的這個標籤也會移除。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: async () => {
          const nextTags = availableTags.filter((currentTag) => currentTag !== tag);
          await saveTagOptions(nextTags);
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

  const updateLogPriority = (id: string, p: "高" | "中" | "低") => {
    saveLogs(logs.map(l => (l.id === id ? { ...l, priority: p } : l)));
  };

  const changeLogDate = (id: string, deltaDays: number) => {
    saveLogs(logs.map(l => {
      if (l.id === id) {
        const d = new Date(l.timestamp);
        d.setDate(d.getDate() + deltaDays);
        return { ...l, timestamp: d.getTime() };
      }
      return l;
    }));
  };

  const changeDueDate = (id: string, deltaDays: number | null) => {
    saveLogs(logs.map(l => {
      if (l.id === id) {
        if (deltaDays === null) return { ...l, dueDate: undefined };
        const d = l.dueDate ? new Date(l.dueDate) : new Date();
        d.setDate(d.getDate() + deltaDays);
        return { ...l, dueDate: d.getTime() };
      }
      return l;
    }));
  };

  const startRecording = async (appendLogId?: string) => {
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (permission.status !== "granted") {
        Alert.alert('需要權限', '請允許麥克風權限以使用語音紀錄。');
        return;
      }
      appendLogIdRef.current = appendLogId || null;
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      
      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      setRecording(recording);
      setIsRecording(true);
    } catch (err) {
      console.log('啟動錄音失敗', err);
      Alert.alert('錄音失敗', String((err as any)?.message || err));
    }
  };

  const stopRecordingAndProcess = async () => {
    if (!recording) return;
    setProcessingMsg('語音檔案處理中...');
    setIsRecording(false);
    setRecording(null);

    try {
      await recording.stopAndUnloadAsync();
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
        });
      } catch (e) {}

      const uri = recording.getURI();
      if (!uri) throw new Error('沒有產生錄音檔');

      abortControllerRef.current = new AbortController();
      setProcessingMsg('語音辨識中...');
      await processAudio(uri, abortControllerRef.current.signal);
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      console.log('錄音處理失敗', err);
      Alert.alert('處理失敗', String((err as any)?.message || err));
      appendLogIdRef.current = null;
    } finally {
      setProcessingMsg(null);
    }
  };

  const cancelRecording = async () => {
    if (!recording) return;
    setIsRecording(false);
    setRecording(null);
    appendLogIdRef.current = null;

    try {
      await recording.stopAndUnloadAsync();
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          playsInSilentModeIOS: true,
        });
      } catch (e) {}
    } catch (err) {
      console.log('取消錄音時發生錯誤', err);
    }
  };

  const handleManualSubmit = async () => {
    if (!manualInput.trim()) return;
    Keyboard.dismiss();
    setProcessingMsg('AI 潤飾與分析中...');
    appendLogIdRef.current = null;
    abortControllerRef.current = new AbortController();

    try {
      await processText(manualInput, abortControllerRef.current.signal);
      setManualInput('');
    } catch (err) {
      if ((err as Error).name === 'AbortError') return;
      Alert.alert('處理失敗', String((err as any)?.message || err));
    } finally {
      setProcessingMsg(null);
    }
  };

  const processAudio = async (uri: string, signal?: AbortSignal) => {
    const formData = new FormData();
    formData.append('file', {
      uri,
      name: 'audio.m4a',
      type: 'audio/m4a',
    } as any);
    formData.append('model', 'whisper-1');
    formData.append('prompt', WHISPER_PROMPT_VOCABULARY + (userVocabulary || ''));

    const res = await fetchAiTranscription(formData, { signal });

    if (!res.ok) {
      const errorText = await res.text();
      throw new Error('語音辨識失敗: ' + errorText);
    }

    const data = await res.json();
    if (!data.text) throw new Error('無法辨識語音內容');

    setProcessingMsg('AI 潤飾與分析中...');
    await processText(data.text, signal);
  };

  const processText = async (originalText: string, signal?: AbortSignal) => {
    const targetId = appendLogIdRef.current;

    if (targetId) {
      const existingLog = logs.find(l => l.id === targetId);
      if (!existingLog) throw new Error('找不到要補充的紀錄');

      const newOriginalText = existingLog.originalText + "\n(補充): " + originalText;
      const resultText = await callOpenAI(newOriginalText, 'append', signal);

      const updatedLogs = logs.map(l => {
        if (l.id === targetId) {
          return { ...l, originalText: newOriginalText, polishedText: resultText };
        }
        return l;
      });
      saveLogs(updatedLogs);

    } else {
      const resultText = await callOpenAI(originalText, 'initial', signal);

      let suggestedTag = null;
      if (resultText.includes('缺失')) suggestedTag = '缺失';
      else if (resultText.includes('材料')) suggestedTag = '材料';
      else if (resultText.includes('設計')) suggestedTag = '設計';
      else if (resultText.includes('現場問題')) suggestedTag = '現場問題';

      const newLog: VoiceLog = {
        id: Date.now().toString(),
        timestamp: Date.now(),
        originalText,
        polishedText: resultText,
        tags: selectedInputTags.length > 0 ? selectedInputTags : (suggestedTag ? [suggestedTag] : ['紀錄']),
        priority: selectedPriority || undefined,
      };

      saveLogs([newLog, ...logs]);
    }

    appendLogIdRef.current = null;
  };

  const callOpenAI = async (text: string, mode: AiProcessingMode, signal?: AbortSignal) => {
    const sourceText = text.trim();
    if (!sourceText) throw new Error('沒有可供 AI 校正的內容。');

    const prompts: Record<AiProcessingMode, string> = {
      initial: '請修飾以下這段營造工地的語音紀錄，使其語句通順、錯字修正，並保留原本的語意。只需輸出修正後的文字，不要加入任何額外的標題、標籤或格式。',
      append: '這是一段原本的工地日誌紀錄，以及後續補充說明的語音。請將兩者融合成一段語句通順的內容，修正錯字並保留完整語意。只需輸出修正後的文字，不要出現「補充」等字眼，也不要加入任何額外的標題或格式。',
      recalibrate: '請重新校正以下營造工地日誌。修正錯字、標點與不通順的句子，並準確保留人名、數字、日期、樓層、編號、數量及施工專有名詞，不可自行增加或刪除事實。只需輸出校正後的完整文字，不要加入標題、標籤、解說或其他格式。',
    };

    const res = await fetchAiChat({
        model: selectedModel === 'gpt-4o' ? 'gpt-4o' : 'gpt-4o-mini',
        messages: [
          { role: 'system', content: prompts[mode] },
          { role: 'user', content: sourceText }
        ],
        temperature: 0.3,
      }, { signal });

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

  const copyToClipboard = async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('已複製', '內容已複製到剪貼簿');
  };

  const updateOriginalText = (id: string, newText: string) => {
    setLogs(prev => prev.map(l => l.id === id ? { ...l, originalText: newText } : l));
  };

  useEffect(() => {
    loadSitePresets().then(setSiteCategories).catch(e => console.log('load presets failed', e));
  }, []);

  const fastInputValue = fastInputTarget === 'search' ? searchQuery : manualInput;

  const setFastInputValue = (value: string) => {
    if (fastInputTarget === 'search') setSearchQuery(value);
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

  const appendFastInputText = (text: string) => {
    const currentVal = fastInputValue;
    const newVal = currentVal ? `${currentVal} ${text}` : text;
    updateFastInputValue(newVal);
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

  const handleToggleCategory = useCallback(
    (categoryId: string) => {
      setSiteCategories((prev) =>
        prev.map((cat) => cat.id === categoryId ? { ...cat, visible: !cat.visible } : cat)
      );
    },
    []
  );

  const filteredLogs = useMemo(() => {
    return logs.filter(log => {
      let matchesTag = true;
      let matchesDate = true;
      let matchesSearch = true;

      if (filterTag !== '全部') {
        matchesTag = !!(log.tags && log.tags.includes(filterTag));
      }
      if (selectedFilterDate) {
        const logDateStr = new Date(log.timestamp).toLocaleDateString('zh-TW', { year: 'numeric', month: '2-digit', day: '2-digit' }).replace(/\//g, '-');
        matchesDate = logDateStr === selectedFilterDate;
      }
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        matchesSearch = Boolean(
          (log.originalText && log.originalText.toLowerCase().includes(q)) ||
          (log.polishedText && log.polishedText.toLowerCase().includes(q))
        );
      }
      return matchesTag && matchesDate && matchesSearch;
    });
  }, [logs, filterTag, selectedFilterDate, searchQuery]);

  const renderItem = ({ item }: { item: VoiceLog }) => {
    const isExpanded = expandedIds.has(item.id);
    const dateObj = new Date(item.timestamp);
    const dateStr = dateObj.toLocaleDateString('zh-TW', { month: '2-digit', day: '2-digit' });
    const timeStr = dateObj.toLocaleTimeString('zh-TW', { hour: '2-digit', minute: '2-digit' });
    const displayTimeStr = `${dateStr} ${timeStr}`;
    const itemTags = (item.tags && item.tags.length > 0) ? item.tags : [];
    const isAppending = appendLogIdRef.current === item.id;
    const photoCount = item.photoUris?.length ?? 0;
    const isPhotoLimitReached = photoCount >= MAX_LOG_PHOTOS;

    return (
      <View style={[styles.logCard, isAppending && styles.logCardAppending]}>
        <TouchableOpacity
          style={styles.logHeader}
          onPress={() => toggleExpand(item.id)}
          activeOpacity={0.7}
        >
          <View style={styles.logHeaderLeft}>
            <Text style={styles.logTime}>{displayTimeStr}</Text>
            <View style={styles.tagsContainer}>
              {!!item.photoUris?.length && (
                <View style={styles.photoCountPill}>
                  <Ionicons name="images-outline" size={10} color={AppTheme.textSecondary} />
                  <Text style={styles.photoCountText}>{item.photoUris.length} 張</Text>
                </View>
              )}
              {item.dueDate && (
                <View style={[styles.tagPill, { backgroundColor: AppTheme.danger + '15' }]}>
                  <Ionicons name="calendar" size={10} color={AppTheme.danger} style={{ marginRight: 2 }} />
                  <Text style={[styles.tagText, { color: AppTheme.danger, fontWeight: '700' }]}>
                    {new Date(item.dueDate).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' })}前
                  </Text>
                </View>
              )}
              {item.priority && (
                <View style={[styles.tagPill, { backgroundColor: getPriorityColor(item.priority) + '15' }]}>
                  <Ionicons name={getPriorityIcon(item.priority)} size={10} color={getPriorityColor(item.priority)} style={{ marginRight: 2 }} />
                  <Text style={[styles.tagText, { color: getPriorityColor(item.priority), fontWeight: '700' }]}>{item.priority}</Text>
                </View>
              )}
              {itemTags.map((tag) => (
                <View key={tag} style={[styles.tagPill, { backgroundColor: getTagColor(tag) }]}>
                  <Text style={styles.tagText}>{tag}</Text>
                </View>
              ))}
            </View>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {isAppending && (
              <Text style={{ fontSize: 12, color: AppTheme.error, marginRight: 8, fontWeight: 'bold' }}>
                補充錄音中...
              </Text>
            )}
            <Ionicons name={isExpanded ? "chevron-up" : "chevron-down"} size={20} color={AppTheme.textDim} />
          </View>
        </TouchableOpacity>

        {!isExpanded && (
          <Text style={styles.previewText} numberOfLines={3}>
            {item.polishedText}
          </Text>
        )}

        {isExpanded && (
          <View style={styles.expandedContent}>

            <View style={[styles.originalSection, { marginBottom: 10 }]}>
              <Text style={styles.originalLabel}>AI修正後之輸入：</Text>
              <Text style={styles.previewTextExpanded}>
                {item.polishedText}
              </Text>
            </View>

            <View style={styles.reportPhotosSection}>
              <View style={styles.reportPhotosHeader}>
                <Ionicons name="images-outline" size={15} color={AppTheme.accentSoft} />
                <Text style={styles.reportPhotosTitle}>照片</Text>
                <Text style={styles.reportPhotosCount}>
                  {photoCount}/{MAX_LOG_PHOTOS}
                </Text>
                <TouchableOpacity
                  style={[
                    styles.addLogPhotoButton,
                    isPhotoLimitReached && styles.addLogPhotoButtonDisabled,
                  ]}
                  onPress={() => addPhotosToLog(item)}
                  disabled={photoBusyLogId === item.id || isPhotoLimitReached}
                  accessibilityLabel="新增照片"
                >
                  {photoBusyLogId === item.id ? (
                    <ActivityIndicator size="small" color={AppTheme.accentSoft} />
                  ) : (
                    <Ionicons name="add" size={15} color={AppTheme.accentSoft} />
                  )}
                  <Text style={styles.addLogPhotoButtonText}>
                    {isPhotoLimitReached ? '已達上限' : '新增照片'}
                  </Text>
                </TouchableOpacity>
              </View>

              {!!item.photoUris?.length ? (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.reportPhotosRow}
                >
                  {item.photoUris.map((uri, index) => (
                    <View key={`${item.id}_${index}`} style={styles.reportPhotoWrap}>
                      <Image
                        source={{ uri }}
                        style={styles.reportPhoto}
                        contentFit="cover"
                        accessibilityLabel={`照片 ${index + 1}`}
                      />
                      <TouchableOpacity
                        style={styles.removeLogPhotoButton}
                        onPress={() => void removePhotoFromLog(item.id, uri)}
                        accessibilityLabel={`移除照片 ${index + 1}`}
                      >
                        <Ionicons name="close" size={14} color={AppTheme.white} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </ScrollView>
              ) : (
                <Text style={styles.noLogPhotosText}>尚未加入照片</Text>
              )}
            </View>

            {/* 編輯屬性區塊 (卡片樣式) */}
            <View style={styles.editSectionContainer}>
              <View style={styles.editTagSection}>
                <Text style={styles.editTagLabel}>標籤：</Text>
                <View style={styles.editTagRow}>
                  {availableTags.map(t => {
                    const isActive = itemTags.includes(t);
                    return (
                      <TouchableOpacity
                        key={t}
                        style={[styles.editTagChip, isActive && { backgroundColor: getTagColor(t), borderColor: getTagColor(t) }]}
                        onPress={() => toggleLogTag(item.id, t)}
                        accessibilityState={{ selected: isActive }}
                      >
                        <Text style={[styles.editTagText, isActive && { color: AppTheme.white }]}>{t}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.editTagSection}>
                <Text style={styles.editTagLabel}>優先度：</Text>
                <View style={styles.editTagRow}>
                  {(['高', '中', '低'] as const).map(p => {
                    const isActive = p === item.priority;
                    return (
                      <TouchableOpacity
                        key={p}
                        style={[styles.editTagChip, isActive && { backgroundColor: getPriorityColor(p), borderColor: getPriorityColor(p) }]}
                        onPress={() => updateLogPriority(item.id, p)}
                      >
                        <Text style={[styles.editTagText, isActive && { color: AppTheme.white }]}>{p}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </View>

              <View style={styles.editTagSection}>
                <Text style={styles.editTagLabel}>日期：</Text>
                <View style={styles.dateStepper}>
                  <TouchableOpacity style={styles.dateStepperBtn} onPress={() => changeLogDate(item.id, -1)}>
                    <Ionicons name="chevron-back" size={16} color={AppTheme.textDim} />
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.dateStepperDisplay} onPress={() => setCalendarTarget({ id: item.id, type: 'timestamp' })}>
                    <Ionicons name="calendar-outline" size={14} color={AppTheme.textDim} />
                    <Text style={styles.dateStepperText}>
                      {new Date(item.timestamp).toLocaleDateString('zh-TW')}
                    </Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.dateStepperBtn} onPress={() => changeLogDate(item.id, 1)}>
                    <Ionicons name="chevron-forward" size={16} color={AppTheme.textDim} />
                  </TouchableOpacity>
                </View>
              </View>

              <View style={[styles.editTagSection, { marginBottom: 0 }]}>
                <Text style={styles.editTagLabel}>期限：</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <View style={[styles.dateStepper, { borderColor: item.dueDate ? AppTheme.danger + '80' : AppTheme.border }]}>
                    <TouchableOpacity style={styles.dateStepperBtn} onPress={() => changeDueDate(item.id, -1)}>
                      <Ionicons name="chevron-back" size={16} color={item.dueDate ? AppTheme.danger : AppTheme.textDim} />
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.dateStepperDisplay, { borderColor: item.dueDate ? AppTheme.danger + '80' : AppTheme.border }]}
                      onPress={() => setCalendarTarget({ id: item.id, type: 'dueDate' })}
                    >
                      <Ionicons name="calendar-outline" size={14} color={item.dueDate ? AppTheme.danger : AppTheme.textDim} />
                      <Text style={[styles.dateStepperText, item.dueDate ? { color: AppTheme.danger } : undefined]}>
                        {item.dueDate ? new Date(item.dueDate).toLocaleDateString('zh-TW') : '設定期限'}
                      </Text>
                    </TouchableOpacity>

                    <TouchableOpacity style={styles.dateStepperBtn} onPress={() => changeDueDate(item.id, 1)}>
                      <Ionicons name="chevron-forward" size={16} color={item.dueDate ? AppTheme.danger : AppTheme.textDim} />
                    </TouchableOpacity>
                  </View>

                  {item.dueDate && (
                    <TouchableOpacity style={styles.clearDateBtn} onPress={() => changeDueDate(item.id, null)}>
                      <Ionicons name="close-circle" size={20} color={AppTheme.textDim} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            </View>

            <View style={styles.originalSection}>
              <Text style={styles.originalLabel}>辨識原文：</Text>
              <TextInput
                style={styles.originalInput}
                multiline
                value={item.originalText}
                onChangeText={(t) => updateOriginalText(item.id, t)}
              />
            </View>

            <View style={styles.actionBtnsRow}>
              <TouchableOpacity style={styles.actionBtn} onPress={() => copyToClipboard(item.polishedText)}>
                <Ionicons name="copy-outline" size={16} color={AppTheme.textSecondary} style={{ marginRight: 4 }} />
                <Text style={styles.actionBtnText}>複製</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.actionBtn, isProcessing && { opacity: 0.5 }]}
                onPress={() => saveEditedText(item.id)}
                disabled={isProcessing}
              >
                <Ionicons name="refresh-outline" size={16} color={AppTheme.textSecondary} style={{ marginRight: 4 }} />
                <Text style={styles.actionBtnText}>重新 AI 校正</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.actionBtn, { borderColor: AppTheme.accentSoft }]} onPress={() => startRecording(item.id)}>
                <Ionicons name="mic-outline" size={16} color={AppTheme.accentSoft} style={{ marginRight: 4 }} />
                <Text style={[styles.actionBtnText, { color: AppTheme.accentSoft }]}>語音補充</Text>
              </TouchableOpacity>

              <TouchableOpacity style={[styles.actionBtn, { borderColor: 'transparent', backgroundColor: AppTheme.error }]} onPress={() => deleteLog(item.id)}>
                <Ionicons name="trash" size={16} color={AppTheme.white} style={{ marginRight: 4 }} />
                <Text style={[styles.actionBtnText, { color: AppTheme.white }]}>刪除</Text>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  };

  return (
    <IosScreen>
      <IosNavBar title="AI 語音備忘錄" showBorder={false} />

      {/* 日曆區塊 */}
      {showCalendar && (
        <VoiceCalendar
          logs={logs}
          selectedDate={selectedFilterDate}
          onSelectDate={setSelectedFilterDate}
          onClose={() => {
            setShowCalendar(false);
            setSelectedFilterDate(null);
          }}
          tagColors={Object.fromEntries(availableTags.map((tag) => [tag, getTagColor(tag)]))}
        />
      )}

      {logs.length === 0 ? (
        <View style={styles.emptyContainer}>
          <Ionicons name="mic-outline" size={64} color={AppTheme.border} />
          <Text style={styles.emptyText}>
            尚無紀錄。可在下方用語音或文字新增，也可在相機回報完成後加入。
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredLogs}
          keyExtractor={item => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.listContent}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets={true}
        />
      )}

      {isRecording ? (
        <View style={[styles.recordingOverlay, { paddingBottom: bottomInset + 16 }]}>
          <Text style={styles.recordingText}>
            {appendLogIdRef.current ? "請說出補充內容..." : "正在聆聽..."}
          </Text>
          <Animated.View style={[styles.pulseCircle, { transform: [{ scale: pulseAnim }], opacity: opacityAnim }]}>
            <TouchableOpacity style={styles.stopBtn} onPress={stopRecordingAndProcess}>
              <Ionicons name="square" size={24} color={AppTheme.white} />
            </TouchableOpacity>
          </Animated.View>
          <TouchableOpacity style={styles.cancelRecordBtn} onPress={cancelRecording}>
            <Text style={styles.cancelRecordText}>取消</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.bottomBar, { paddingBottom: bottomInset }]}
        >
            {/* 分類與日曆篩選列 (移到底部) */}
            <View style={styles.filterBarContainer}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterBar}>
                <TouchableOpacity
                  style={[styles.calendarToggleBtn, showCalendar && styles.calendarToggleBtnActive]}
                  onPress={() => setShowCalendar(!showCalendar)}
                >
                  <Ionicons name="calendar" size={16} color={showCalendar ? AppTheme.white : AppTheme.textSecondary} />
                </TouchableOpacity>

                {['全部', ...availableTags].map(tag => {
                  const isActive = filterTag === tag;
                  const tagColor = tag === '全部' ? AppTheme.accentSoft : getTagColor(tag);
                  return (
                    <TouchableOpacity
                      key={tag}
                      style={[
                        styles.filterChip,
                        isActive && { backgroundColor: tagColor, borderColor: tagColor }
                      ]}
                      onPress={() => setFilterTag(tag)}
                    >
                      <Text style={[styles.filterChipText, isActive && { color: AppTheme.white }]}>
                        {tag}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            </View>

            {/* 底部輸入選項：類別與優先度 */}
            {!isProcessing && (
              <>
                <TouchableOpacity
                  style={styles.expandOptionsBtn}
                  onPress={() => setIsInputOptionsExpanded(!isInputOptionsExpanded)}
                  activeOpacity={0.7}
                  hitSlop={{ top: 5, bottom: 5, left: 5, right: 5 }}
                >
                  <Ionicons name="options" size={14} color={AppTheme.textDim} style={{ marginRight: 4 }} />
                  <Text style={styles.expandOptionsText}>
                    快速設定標籤與優先度 {isInputOptionsExpanded ? '▲' : '▼'}
                  </Text>
                  {(searchQuery.trim() || selectedInputTags.length > 0 || selectedPriority) && !isInputOptionsExpanded && (
                    <View style={styles.expandOptionsBadge} />
                  )}
                </TouchableOpacity>

                {isInputOptionsExpanded && (
                  <View style={styles.inputOptionsContainer}>
                    <View style={styles.compactSearchRow}>
                      <View style={styles.searchInputWrapper}>
                        <Ionicons name="search" size={15} color={AppTheme.textDim} />
                        <TextInput
                          style={styles.searchInput}
                          placeholder="搜尋關鍵字..."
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
                    <View style={styles.inputTagsContainer}>
                      <View style={styles.inputTagsLabelRow}>
                        <Text style={styles.inputTagsLabel}>標籤：</Text>
                        <TouchableOpacity
                          style={styles.manageTagsBtn}
                          onPress={() => setShowTagManager(true)}
                          accessibilityLabel="新增或刪除標籤"
                        >
                          <Ionicons name="settings-outline" size={15} color={AppTheme.accentSoft} />
                          <Text style={styles.manageTagsText}>管理</Text>
                        </TouchableOpacity>
                      </View>
                      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.inputTagsScroll}>
                        {availableTags.map(tag => {
                          const isSelected = selectedInputTags.includes(tag);
                          const tagColor = getTagColor(tag);
                          return (
                            <TouchableOpacity
                              key={tag}
                              style={[styles.inputTagChip, isSelected && { backgroundColor: tagColor, borderColor: tagColor }]}
                              onPress={() => toggleInputTag(tag)}
                              accessibilityState={{ selected: isSelected }}
                            >
                              <Text style={[styles.inputTagChipText, isSelected && { color: AppTheme.white }]}>{tag}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </ScrollView>
                    </View>
                    <View style={styles.inputPriorityContainer}>
                      <Text style={styles.inputTagsLabel}>優先度：</Text>
                      <View style={styles.inputPriorityRow}>
                        {(['高', '中', '低'] as const).map(p => {
                          const isSelected = selectedPriority === p;
                          const color = getPriorityColor(p);
                          return (
                            <TouchableOpacity
                              key={p}
                              style={[styles.inputTagChip, isSelected && { backgroundColor: color, borderColor: color }]}
                              onPress={() => setSelectedPriority(isSelected ? null : p)}
                            >
                              <Text style={[styles.inputTagChipText, isSelected && { color: AppTheme.white }]}>{p}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                    </View>
                  </View>
                )}
              </>
            )}

            {isProcessing ? (
              <View style={styles.processingBar}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color={AppTheme.accentSoft} />
                  <Text style={styles.processingText}>{processingMsg || 'AI 處理中...'}</Text>
                </View>
                <TouchableOpacity onPress={cancelProcessing} style={styles.cancelProcessingBtn}>
                  <Text style={styles.cancelProcessingText}>取消</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.inputRow}>
                <View style={styles.inputWrapper}>
                  <TextInput
                    style={styles.input}
                    placeholder="手動輸入日誌內容..."
                    placeholderTextColor={AppTheme.textMuted}
                    value={manualInput}
                    onChangeText={setManualInput}
                    multiline
                  />
                  {manualInput.trim().length > 0 && (
                    <TouchableOpacity style={styles.submitBtn} onPress={handleManualSubmit}>
                      <Ionicons name="arrow-up" size={20} color={AppTheme.white} />
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity
                  style={[styles.fastInputBtn, styles.manualFastInputBtn]}
                  onPress={() => openFastInput('manual')}
                  accessibilityLabel="快速輸入日誌內容"
                >
                  <Ionicons name="flash" size={17} color={AppTheme.accentSoft} />
                </TouchableOpacity>
                {manualInput.length === 0 && (
                  <TouchableOpacity style={styles.micBtn} onPress={() => startRecording()}>
                    <Ionicons name="mic" size={24} color={AppTheme.white} />
                  </TouchableOpacity>
                )}
              </View>
            )}
        </KeyboardAvoidingView>
      )}

      <Modal visible={!!calendarTarget} animationType="fade" transparent={true} onRequestClose={() => setCalendarTarget(null)}>
        <View style={styles.modalOverlay}>
           <View style={styles.modalContent}>
             <VoiceCalendar
               logs={[]}
               selectedDate={null}
               onSelectDate={(dateStr) => {
                 if (dateStr && calendarTarget) {
                    const time = new Date(dateStr).getTime();
                    if (calendarTarget.type === 'timestamp') {
                       setLogs(prev => prev.map(l => l.id === calendarTarget.id ? { ...l, timestamp: time } : l));
                    } else {
                       setLogs(prev => prev.map(l => l.id === calendarTarget.id ? { ...l, dueDate: time } : l));
                    }
                    saveLogs(logs.map(l => l.id === calendarTarget.id ? { ...l, [calendarTarget.type]: time } : l));
                 }
                 setCalendarTarget(null);
               }}
               onClose={() => setCalendarTarget(null)}
             />
           </View>
        </View>
      </Modal>

      {/* Fast Input Modal */}
      <Modal visible={showFastInputModal} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.fastInputModalOverlay}>
          <View style={styles.fastInputModalContent}>
            <View style={styles.modalHeader}>
              <TouchableOpacity
                onPress={undoFastInput}
                style={{ position: 'absolute', right: 56, top: 14, padding: 4, opacity: fastInputHistory.length > 0 ? 1 : 0.4 }}
                disabled={fastInputHistory.length === 0}
                accessibilityLabel="上一動"
              >
                <Ionicons name="arrow-undo" size={24} color={AppTheme.accentSoft} />
              </TouchableOpacity>
              <Text style={styles.modalTitle} numberOfLines={1}>
                {fastInputTarget === 'search' ? '⚡ 快速輸入搜尋' : '⚡ 快速輸入日誌'}
              </Text>
              <TouchableOpacity onPress={() => setShowFastInputModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={24} color={AppTheme.text} />
              </TouchableOpacity>
            </View>
            <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: AppTheme.card }}>
              <ClearableTextInput
                style={{ minHeight: 80, textAlignVertical: 'top', backgroundColor: AppTheme.bg, color: AppTheme.text, borderColor: AppTheme.border, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 16 }}
                value={fastInputValue}
                onChangeText={updateFastInputValue}
                multiline
                placeholder="點選下方標籤快速輸入..."
                placeholderTextColor={AppTheme.textMuted}
               />
            </View>
            <View style={{ flex: 1 }}>
              <FastInputPanel
                siteCategories={siteCategories}
                onAppend={appendFastInputText}
                onToggleCategory={handleToggleCategory}
                onUpdateCategories={setSiteCategories}
                currentText={fastInputValue}
                reportDate={getLocalDateString(new Date())}
                onSelectDate={() => {}}
                projectName=""
                onSelectProject={() => {}}
                defaultFloor="12"
                rememberLastFloor={true}
              />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showTagManager} animationType="fade" transparent onRequestClose={() => setShowTagManager(false)}>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.tagManagerOverlay}>
          <View style={[styles.tagManagerCard, { paddingBottom: Math.max(bottomInset, 20) }]}>
            <View style={styles.tagManagerHeader}>
              <View>
                <Text style={styles.tagManagerTitle}>管理標籤</Text>
                <Text style={styles.tagManagerSubtitle}>可新增或刪除，日誌可同時選取多個標籤</Text>
              </View>
              <TouchableOpacity style={styles.tagManagerCloseBtn} onPress={() => setShowTagManager(false)} accessibilityLabel="關閉標籤管理">
                <Ionicons name="close" size={22} color={AppTheme.text} />
              </TouchableOpacity>
            </View>

            <View style={styles.addTagRow}>
              <TextInput
                style={styles.addTagInput}
                value={newTagName}
                onChangeText={setNewTagName}
                placeholder="輸入新標籤名稱"
                placeholderTextColor={AppTheme.textMuted}
                maxLength={10}
                returnKeyType="done"
                onSubmitEditing={addTag}
              />
              <TouchableOpacity style={styles.addTagBtn} onPress={addTag} accessibilityLabel="新增標籤">
                <Ionicons name="add" size={20} color={AppTheme.white} />
                <Text style={styles.addTagBtnText}>新增</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.tagManagerList} contentContainerStyle={styles.tagManagerListContent} keyboardShouldPersistTaps="handled">
              {availableTags.map((tag) => (
                <View key={tag} style={styles.tagManagerItem}>
                  <View style={[styles.tagColorDot, { backgroundColor: getTagColor(tag) }]} />
                  <Text style={styles.tagManagerItemText}>{tag}</Text>
                  <TouchableOpacity style={styles.deleteTagBtn} onPress={() => confirmDeleteTag(tag)} accessibilityLabel={`刪除${tag}標籤`}>
                    <Ionicons name="trash-outline" size={19} color={AppTheme.error} />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  compactSearchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingBottom: 7,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.borderSoft,
    marginBottom: 7,
  },
  searchInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
    minHeight: 38,
    paddingLeft: 10,
  },
  searchInput: {
    flex: 1,
    paddingVertical: 8,
    paddingRight: 8,
    color: AppTheme.text,
    fontSize: 13,
  },
  searchFastInputBtn: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  fastInputBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    paddingHorizontal: 8,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
    marginLeft: 0,
  },

  filterBarContainer: {
    backgroundColor: AppTheme.card,
  },
  filterBar: {
    paddingVertical: 5,
    gap: 6,
  },
  filterChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  filterChipActive: {
    backgroundColor: AppTheme.accentSoft,
    borderColor: AppTheme.accentSoft,
  },
  filterChipText: {
    fontSize: 12,
    color: AppTheme.textSecondary,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: AppTheme.white,
    fontWeight: '700',
  },
  calendarToggleBtn: {
    width: 30,
    height: 30,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
    borderRadius: 8,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  calendarToggleBtnActive: {
    backgroundColor: AppTheme.accentSoft,
    borderColor: AppTheme.accentSoft,
  },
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
    padding: 12,
    paddingBottom: 24,
    gap: 8,
  },
  logCard: {
    backgroundColor: AppTheme.card,
    borderRadius: 14,
    padding: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  logCardAppending: {
    borderColor: AppTheme.error,
    borderWidth: 2,
  },
  logHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  logHeaderLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    flexWrap: 'wrap',
    gap: 5,
    paddingRight: 6,
  },
  logTime: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '600',
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
  },
  tagPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
  },
  tagText: {
    color: AppTheme.white,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  photoCountPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  photoCountText: {
    color: AppTheme.textSecondary,
    fontSize: 10,
    fontWeight: '700',
  },
  previewText: {
    marginTop: 6,
    fontSize: 14,
    color: AppTheme.textSecondary,
    lineHeight: 20,
  },
  previewTextExpanded: {
    marginTop: 4,
    fontSize: 15,
    color: AppTheme.text,
    lineHeight: 22,
  },
  expandedContent: {
    marginTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
    paddingTop: 8,
  },
  reportPhotosSection: {
    gap: 8,
    paddingVertical: 10,
    marginBottom: 8,
    borderRadius: 12,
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
    fontSize: 11,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  addLogPhotoButton: {
    minHeight: 32,
    paddingHorizontal: 9,
    borderRadius: 9,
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
    fontSize: 11,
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
    borderRadius: 10,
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
    backgroundColor: 'rgba(36, 25, 19, 0.82)',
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
    borderRadius: 12,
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
    borderRadius: 6,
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
    borderRadius: 8,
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
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    width: '100%',
    maxWidth: 400,
  },
  fastInputModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.6)',
    justifyContent: 'flex-end',
  },
  fastInputModalContent: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '90%',
    minHeight: '60%',
    paddingBottom: 20,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: AppTheme.card,
  },
  modalTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: AppTheme.text,
  },
  modalCloseBtn: {
    position: 'absolute',
    right: 16,
    padding: 4,
  },
  originalSection: {
    marginBottom: 6,
  },
  originalLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: AppTheme.textSecondary,
    marginBottom: 2,
  },
  originalInput: {
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    color: AppTheme.text,
    minHeight: 60,
  },
  actionBtnsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  bottomBar: {
    backgroundColor: AppTheme.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
    paddingHorizontal: 12,
    paddingTop: 4,
    flexDirection: 'column',
    gap: 2,
  },
  expandOptionsBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    minHeight: 32,
    paddingHorizontal: 2,
    paddingVertical: 2,
  },
  expandOptionsText: {
    fontSize: 12,
    color: AppTheme.textDim,
    fontWeight: '600',
  },
  expandOptionsBadge: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: AppTheme.accentSoft,
    marginLeft: 6,
  },
  inputOptionsContainer: {
    padding: 8,
    backgroundColor: AppTheme.bg,
    borderRadius: 13,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    marginBottom: 4,
  },
  inputTagsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  inputTagsLabelRow: {
    width: 102,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
  },
  manageTagsBtn: {
    minHeight: 28,
    borderRadius: 14,
    paddingHorizontal: 6,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  manageTagsText: {
    color: AppTheme.accentSoft,
    fontSize: 11,
    fontWeight: '700',
  },
  inputPriorityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 1,
  },
  inputPriorityRow: {
    flexDirection: 'row',
    gap: 6,
  },
  inputTagsLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textDim,
    marginRight: 4,
  },
  inputTagsScroll: {
    gap: 5,
    paddingVertical: 1,
  },
  inputTagChip: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 11,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  inputTagChipText: {
    fontSize: 11,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 7,
    marginBottom: 2,
  },
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderRadius: 22,
    paddingHorizontal: 13,
    minHeight: 44,
    maxHeight: 120,
  },
  input: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 15,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'ios' ? 11 : 10,
  },
  submitBtn: {
    backgroundColor: AppTheme.accentSoft,
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  micBtn: {
    backgroundColor: AppTheme.accent,
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  manualFastInputBtn: {
    width: 44,
    height: 44,
    paddingHorizontal: 0,
    paddingVertical: 0,
    marginLeft: 0,
    justifyContent: 'center',
  },
  recordingOverlay: {
    backgroundColor: AppTheme.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
    alignItems: 'center',
    paddingTop: 32,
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
    backgroundColor: AppTheme.accentSoft,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 32,
  },
  stopBtn: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: AppTheme.error,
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
    paddingVertical: 16,
    paddingHorizontal: 8,
  },
  processingText: {
    color: AppTheme.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  cancelProcessingBtn: {
    paddingHorizontal: 12,
    paddingBottom: 20,
    backgroundColor: AppTheme.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  cancelProcessingText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  tagManagerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  tagManagerCard: {
    maxHeight: '75%',
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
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
    fontSize: 18,
    fontWeight: '800',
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
  addTagInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 12,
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
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    backgroundColor: AppTheme.accentSoft,
  },
  addTagBtnText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '700',
  },
  tagManagerList: {
    flexGrow: 0,
  },
  tagManagerListContent: {
    gap: 7,
  },
  tagManagerItem: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 12,
    paddingRight: 4,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.card,
  },
  tagColorDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 10,
  },
  tagManagerItemText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '600',
  },
  deleteTagBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
