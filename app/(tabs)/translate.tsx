import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { forceSpeakerOutputAsync } from '@/modules/site-daily-report-audio-route';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { Ionicons } from '@expo/vector-icons';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState, useRef, useEffect } from 'react';
import { useGlobalContext } from '@/context/GlobalContext';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { fetchAiChat } from '@/lib/aiProxy';
import { transcribeAiAudioFile } from '@/lib/aiTranscription';
import { askAiConsent } from '@/lib/aiConsent';
import { loadSitePresets } from '@/lib/sitePresets';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Keyboard,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';
import { showToast } from '@/lib/toast';
import { isProLimitError } from '@/lib/proUpsell';

// 語言定義
type TargetLang = 'thai' | 'vietnamese' | 'indonesian' | 'filipino' | 'english';
type SpeakerMode = 'engineer' | 'worker';
type TranslateView = 'translator' | 'history';
const TRANSLATION_DRAFT_KEY = 'translationDraft_v1';
const TRANSLATION_HISTORY_KEY = 'translationHistory_v1';
const MAX_TRANSLATION_HISTORY = 200;

class VoiceTranscriptionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'VoiceTranscriptionError';
  }
}

type TranslationDraft = {
  targetLang?: TargetLang;
  engineerInput?: string;
  foreignResult?: string;
  backTranslation?: string;
  workerInput?: string;
  chineseResult?: string;
  activeSpeaker?: SpeakerMode;
};

type TranslationHistoryItem = {
  id: string;
  timestamp: number;
  targetLang: TargetLang;
  mode: SpeakerMode;
  sourceText: string;
  translatedText: string;
  backTranslation?: string;
};

function isTargetLang(value: unknown): value is TargetLang {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(LANG_CONFIG, value);
}

function parseTranslationHistory(raw: string | null): TranslationHistoryItem[] {
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || !parsed.every((item): item is TranslationHistoryItem => (
    item != null
    && typeof item.id === 'string'
    && typeof item.timestamp === 'number'
    && isTargetLang(item.targetLang)
    && (item.mode === 'engineer' || item.mode === 'worker')
    && typeof item.sourceText === 'string'
    && typeof item.translatedText === 'string'
  ))) throw new Error('翻譯歷史格式無法辨識');
  return parsed;
}

function isSuccessfulTranslation(value: unknown): value is string {
  if (typeof value !== 'string' || !value.trim()) return false;
  return !value.includes('翻譯失敗')
    && !value.includes('沒有聽清楚')
    && !value.includes('聽不清楚')
    && !value.includes('請再說一次');
}

/** 舊版會把「聆聽中」「正在解析語音」這類狀態字寫進輸入框並存進草稿；讀草稿時拿掉。 */
function cleanDraftInput(value: string): string {
  if (/^(🎙️ \[聆聽中|⏳ \[正在解析語音)/.test(value)) return '';
  return value.replace(/\n\(🔄 AI 校正與翻譯中\.\.\.\)$/, '');
}

/** 刪除前確認（網頁版的 Alert 沒有按鈕，改用瀏覽器的確認視窗） */
function confirmDelete(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: '取消', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ], { cancelable: true });
}

function formatHistoryTime(timestamp: number): string {
  return new Date(timestamp).toLocaleString('zh-TW', {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// whisper：語音轉文字時告訴 AI 是哪一種語言；waiting：還沒翻譯時顯示的提示。
const LANG_CONFIG: Record<TargetLang, { label: string; flag: string; nativeLabel: string; speechCode: string; whisper: string; waiting: string; placeholder: string; promptFromCn: string; promptToCn: string; jsonKeyFrom: string }> = {
  thai: {
    label: '泰文', flag: '🇹🇭', nativeLabel: 'คนงานไทย (พูดภาษาไทย)',
    speechCode: 'th-TH', whisper: 'th', waiting: 'รอคำสั่ง (等待指令)', placeholder: 'พิมพ์ภาษาไทย...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中泰翻譯。\n請將以下台灣工程師的指令翻譯為泰籍移工能聽懂的泰文。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用當地工人最習慣的俗稱或直譯。',
    promptToCn: '你是一個台灣帷幕營造廠的專業泰中翻譯。\n請將以下泰籍移工的泰文翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  vietnamese: {
    label: '越南文', flag: '🇻🇳', nativeLabel: 'Công nhân Việt Nam (nói tiếng Việt)',
    speechCode: 'vi-VN', whisper: 'vi', waiting: 'Chờ lệnh (等待指令)', placeholder: 'Nhập tiếng Việt...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中越翻譯。\n請將以下台灣工程師的指令翻譯為越南籍移工能聽懂的越南文。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用越南工人最習慣的俗稱或直譯。',
    promptToCn: '你是一個台灣帷幕營造廠的專業越中翻譯。\n請將以下越南籍移工的越南文翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  indonesian: {
    label: '印尼文', flag: '🇮🇩', nativeLabel: 'Pekerja Indonesia (berbahasa Indonesia)',
    speechCode: 'id-ID', whisper: 'id', waiting: 'Menunggu perintah (等待指令)', placeholder: 'Ketik dalam bahasa Indonesia...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中印尼翻譯。\n請將以下台灣工程師的指令翻譯為印尼籍移工能聽懂的印尼文（Bahasa Indonesia）。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用印尼工人最習慣的俗稱或直譯。',
    promptToCn: '你是一個台灣帷幕營造廠的專業印尼中翻譯。\n請將以下印尼籍移工的印尼文翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  filipino: {
    label: '菲律賓文', flag: '🇵🇭', nativeLabel: 'Manggagawang Pilipino (nagsasalita ng Filipino)',
    speechCode: 'fil-PH', whisper: 'tl', waiting: 'Naghihintay ng utos (等待指令)', placeholder: 'Mag-type sa Filipino...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中菲翻譯。\n請將以下台灣工程師的指令翻譯為菲律賓籍移工能聽懂的菲律賓語（Filipino / Tagalog，可夾雜工地常用英文術語）。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用菲律賓工人最習慣的說法。',
    promptToCn: '你是一個台灣帷幕營造廠的專業菲中翻譯。\n請將以下菲律賓籍移工的菲律賓語（可能夾雜英文）翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  english: {
    label: '英文', flag: '🇬🇧', nativeLabel: 'English Speaker',
    speechCode: 'en-US', whisper: 'en', waiting: 'Waiting for command...', placeholder: 'Type in English...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中英翻譯。\n請將以下台灣工程師的指令翻譯為英文。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用工程領域最通用的英文術語。',
    promptToCn: '你是一個台灣帷幕營造廠的專業英中翻譯。\n請將以下英文翻譯成繁體中文。\n請考量工地現場語境。',
    jsonKeyFrom: 'translated',
  },
};

// 解析 AI 回傳的 JSON
function extractJsonObject(raw: string): any {
  const cleaned = String(raw || '').replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(cleaned.slice(start, end + 1));
    }
    throw new Error('模型回傳不是有效 JSON');
  }
}

// 精準的錯誤訊息提示
function explainOpenAiError(error: unknown): string {
  const msg = String((error as any)?.message || error || '');
  const lower = msg.toLowerCase();
  
  if (
    lower.includes('proxy_not_configured')
    || lower.includes('proxy_url_not_configured')
    || lower.includes('openai_api_key')
    || lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('incorrect api key') || lower.includes('401')
  ) {
    return 'AI 服務暫時連不上，請稍後再試。';
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('insufficient_quota')) {
    return 'AI 服務現在太忙，請等一下再試。';
  }
  if (lower.includes('network request failed') || lower.includes('failed to fetch')) {
    return '網路連線失敗，請確認手機有網路。';
  }
  return `沒有完成，請再試一次。\n（${msg.slice(0, 160)}）`;
}

export default function TranslateScreen() {
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const { selectedModel, userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const dockPadding = useInputBottomPadding(Math.max(bottomInset, 16));

  const router = useRouter();
  const { aiAutoFill } = useLocalSearchParams<{ aiAutoFill?: string }>();

  // --- 語言選擇 ---
  const [targetLang, setTargetLang] = useState<TargetLang>('thai');
  const langConfig = LANG_CONFIG[targetLang];

  // --- 工程師端（上半部：中翻外）狀態 ---
  const [engineerInput, setEngineerInput] = useState('');
  const [foreignResult, setForeignResult] = useState('');
  const [backTranslation, setBackTranslation] = useState('');

  // --- 移工端（下半部：外翻中）狀態 ---
  const [workerInput, setWorkerInput] = useState('');
  const [chineseResult, setChineseResult] = useState('');

  // --- 系統共用狀態 ---
  const [activeSpeaker, setActiveSpeaker] = useState<SpeakerMode>('engineer');
  const [isProcessing, setIsProcessing] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'none' | SpeakerMode>('none');
  const [recording, setRecording] = useState(false);
  // 錄音、辨識、翻譯中的狀態字：只顯示在輸入框，不寫進輸入的內容（失敗時原本打的字還在）
  const [voiceStatus, setVoiceStatus] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [activeView, setActiveView] = useState<TranslateView>('translator');
  const [translationHistory, setTranslationHistory] = useState<TranslationHistoryItem[]>([]);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);
  const historyRef = useRef<TranslationHistoryItem[]>([]);
  const historyHydratedRef = useRef(false);
  const historyLoadPromiseRef = useRef<Promise<TranslationHistoryItem[]> | null>(null);

  useFocusEffect(useCallback(() => () => {
    setRecording(false);
    setRecordingMode('none');
    setIsProcessing(false);
    setVoiceStatus(null);
    void audioRecorder.stop().catch(() => {});
    void Speech.stop().catch(() => {});
    void setAudioModeAsync({
      allowsRecording: false,
      playsInSilentMode: true,
      shouldRouteThroughEarpiece: false,
    }).catch(() => {});
  }, [audioRecorder]));

  // --- 動畫狀態 ---
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const isVoiceInputBusy = isProcessing || recordingMode !== 'none';

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(TRANSLATION_DRAFT_KEY)
      .then((raw) => {
        if (cancelled) return;
        if (raw === null) { setDraftLoaded(true); return; }
        const draft = JSON.parse(raw) as TranslationDraft;
        if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw new Error('翻譯草稿格式無法辨識');
        if (isTargetLang(draft.targetLang)) {
          setTargetLang(draft.targetLang);
        }
        if (typeof draft.engineerInput === 'string') setEngineerInput(cleanDraftInput(draft.engineerInput));
        if (typeof draft.foreignResult === 'string') setForeignResult(draft.foreignResult);
        if (typeof draft.backTranslation === 'string') setBackTranslation(draft.backTranslation);
        if (typeof draft.workerInput === 'string') setWorkerInput(cleanDraftInput(draft.workerInput));
        if (typeof draft.chineseResult === 'string') setChineseResult(draft.chineseResult);
        if (draft.activeSpeaker === 'engineer' || draft.activeSpeaker === 'worker') {
          setActiveSpeaker(draft.activeSpeaker);
        }
        setDraftLoaded(true);
      })
      .catch(() => {
        if (!cancelled) Alert.alert('無法讀取翻譯草稿', '已暫停草稿自動儲存。請重新開啟頁面。');
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const loadPromise = AsyncStorage.getItem(TRANSLATION_HISTORY_KEY)
      .then(parseTranslationHistory);
    historyLoadPromiseRef.current = loadPromise;
    loadPromise
      .then((items) => {
        if (cancelled) return;
        historyRef.current = items;
        setTranslationHistory(items);
        historyHydratedRef.current = true;
      })
      .catch(() => { if (!cancelled) Alert.alert('無法讀取歷史翻譯', '原有紀錄已保留。'); });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!draftLoaded) return;
    const timer = setTimeout(() => {
      const draft: TranslationDraft = {
        targetLang,
        engineerInput,
        foreignResult,
        backTranslation,
        workerInput,
        chineseResult,
        activeSpeaker,
      };
      AsyncStorage.setItem(TRANSLATION_DRAFT_KEY, JSON.stringify(draft)).catch((error) => {
        console.log('儲存翻譯草稿失敗', error);
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [
    activeSpeaker,
    backTranslation,
    chineseResult,
    draftLoaded,
    engineerInput,
    foreignResult,
    targetLang,
    workerInput,
  ]);

  useEffect(() => {
    if (recordingMode !== 'none') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1.15,
            duration: 600,
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 600,
            useNativeDriver: true,
          }),
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      pulseAnim.setValue(1);
    }
  }, [pulseAnim, recordingMode]);

  // 切換語言時清除翻譯結果和外文輸入；已經打好的中文留著，換好語言直接按送出
  const switchLang = (lang: TargetLang) => {
    if (isVoiceInputBusy || lang === targetLang) return;
    setTargetLang(lang);
    setForeignResult('');
    setBackTranslation('');
    setChineseResult('');
    setWorkerInput('');
  };

  const saveHistoryItems = async (items: TranslationHistoryItem[]) => {
    await AsyncStorage.setItem(TRANSLATION_HISTORY_KEY, JSON.stringify(items));
    historyRef.current = items;
    setTranslationHistory(items);
  };

  const addTranslationHistory = async (
    item: Omit<TranslationHistoryItem, 'id' | 'timestamp'>
  ) => {
    if (!historyHydratedRef.current) {
      try { await historyLoadPromiseRef.current; } catch { return; }
      if (!historyHydratedRef.current) return;
    }
    const historyItem: TranslationHistoryItem = {
      ...item,
      id: `translation_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      timestamp: Date.now(),
    };
    const next = [historyItem, ...historyRef.current].slice(0, MAX_TRANSLATION_HISTORY);
    try {
      await saveHistoryItems(next);
    } catch (error) {
      console.log('儲存歷史翻譯失敗', error);
      Alert.alert('歷史紀錄未儲存', '翻譯已完成，但這次的歷史紀錄無法保存，請稍後再試。');
    }
  };

  const deleteHistoryItem = (id: string) => {
    confirmDelete('刪除翻譯紀錄？', '刪除後無法復原。', '刪除', () => {
      const next = historyRef.current.filter((item) => item.id !== id);
      setExpandedHistoryId((current) => current === id ? null : current);
      saveHistoryItems(next).catch((error) => {
        console.log('刪除歷史翻譯失敗', error);
        Alert.alert('刪除失敗', '暫時無法刪除這筆紀錄，請稍後再試。');
      });
    });
  };

  const clearTranslationHistory = () => {
    if (translationHistory.length === 0) return;
    confirmDelete('清除全部翻譯紀錄？', '全部歷史翻譯將永久刪除。', '全部清除', () => {
      setExpandedHistoryId(null);
      saveHistoryItems([]).catch((error) => {
        console.log('清除歷史翻譯失敗', error);
        Alert.alert('清除失敗', '暫時無法清除歷史紀錄，請稍後再試。');
      });
    });
  };

  const copyHistoryItem = async (item: TranslationHistoryItem) => {
    const cfg = LANG_CONFIG[item.targetLang];
    const sourceLabel = item.mode === 'engineer' ? '中文原文' : `${cfg.label}原文`;
    const resultLabel = item.mode === 'engineer' ? `${cfg.label}翻譯` : '中文翻譯';
    const content = [
      `${sourceLabel}：${item.sourceText}`,
      `${resultLabel}：${item.translatedText}`,
      item.backTranslation ? `回翻確認：${item.backTranslation}` : '',
    ].filter(Boolean).join('\n');
    try {
      await Clipboard.setStringAsync(content);
      showToast('已複製翻譯內容');
    } catch (error) {
      console.log('複製歷史翻譯失敗', error);
      Alert.alert('複製失敗', '暫時無法複製內容，請稍後再試。');
    }
  };

  const resetAudioModeForPlayback = async () => {
    try {
      await setAudioModeAsync({
        allowsRecording: false,
        playsInSilentMode: true,
        shouldPlayInBackground: false,
        shouldRouteThroughEarpiece: false,
      });
      await forceSpeakerOutputAsync();
    } catch (e) {
      console.log('Audio reset error', e);
    }
  };

  const voicesRef = useRef<Speech.Voice[] | null>(null);
  const hasVoiceFor = async (language: string) => {
    if (!voicesRef.current?.length) voicesRef.current = await Speech.getAvailableVoicesAsync().catch(() => []);
    // 讀不到語音清單時（例如網頁版）直接試著朗讀。
    if (!voicesRef.current.length) return true;
    const prefixes = language.startsWith('fil') ? ['fil', 'tl'] : [language.split('-')[0].toLowerCase()];
    return voicesRef.current.some(voice => prefixes.some(prefix => voice.language.toLowerCase().startsWith(prefix)));
  };

  const playAudio = async (text: string, language: string, label: string) => {
    if (!isSuccessfulTranslation(text)) return;
    try {
      if (!(await hasVoiceFor(language))) {
        // 沒有這種語言的朗讀聲音時，iPhone 會用別的語言硬念，工人反而聽不懂。
        Alert.alert(
          `這支手機沒有${label}的朗讀聲音`,
          language.startsWith('fil')
            ? 'iPhone 目前沒有內建菲律賓語的朗讀聲音。請把畫面上的文字直接給工人看，或改用英文。'
            : `可以到「設定」>「輔助使用」>「朗讀內容」>「聲音」下載${label}的聲音，或先把畫面上的文字直接給對方看。`,
        );
        return;
      }
      await Speech.stop();
      await resetAudioModeForPlayback();
      Speech.speak(text, { language, rate: 0.85, pitch: 1.0, useApplicationAudioSession: true });
    } catch (e) {
      console.log('Audio playback error', e);
    }
  };

  const startRecording = async (mode: 'engineer' | 'worker') => {
    if (isVoiceInputBusy) return;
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
      setRecording(true);
      setRecordingMode(mode);
      setVoiceStatus('聆聽中…說完按紅色的停止鍵');
    } catch (err) {
      console.error('Failed to start recording', err);
      Alert.alert('錄音失敗', '無法啟動麥克風');
      setRecording(false);
      setRecordingMode('none');
      setVoiceStatus(null);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    const currentMode = recordingMode;
    setIsProcessing(true);
    setRecordingMode('none');
    setVoiceStatus('正在辨識語音…');

    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = audioRecorder.uri;
      setRecording(false);
      if (!uri) throw new Error('沒有產生錄音檔');

      await processTranslation(currentMode as 'engineer' | 'worker', '', uri);
    } catch (err) {
      // 免費次數用完時，已經顯示「了解專業版」的提示，不再多跳一個錯誤視窗
      if (!isProLimitError(err)) {
        console.error('Translation error', err);
        Alert.alert(
          err instanceof VoiceTranscriptionError ? '語音辨識失敗' : '翻譯失敗',
          explainOpenAiError(err),
        );
      }
    } finally {
      setIsProcessing(false);
      setRecording(false);
      setVoiceStatus(null);
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
  };

  const handleTextTranslation = async (mode: 'engineer' | 'worker') => {
    const text = mode === 'engineer' ? engineerInput : workerInput;
    if (!text.trim()) return;
    Keyboard.dismiss();
    setIsProcessing(true);
    try {
      await processTranslation(mode, text);
    } catch (err) {
      if (!isProLimitError(err)) {
        console.error('Translation error', err);
        Alert.alert('翻譯失敗', explainOpenAiError(err));
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const processTranslation = async (mode: 'engineer' | 'worker', text: string, audioUri?: string) => {
    // 0. 讀取 App 內儲存的動態資料作為語音與翻譯的輔助字典
    let dynamicContext = "";
    try {
      const [presetCategories, materials] = await Promise.all([
        loadSitePresets(),
        AsyncStorage.getItem('curtainWallMaterials')
      ]);
      const contextParts = [];
      const presetText = presetCategories
        .map((category) => `${category.title}：${category.items.join('、')}`)
        .join('；')
        .slice(0, 500);
      if (presetText) contextParts.push(`專案設定詞庫: ${presetText}`);
      if (materials) contextParts.push(`現有材料單元: ${materials.slice(0, 500)}`);
      if (contextParts.length > 0) {
        dynamicContext = contextParts.join('；');
      }
    } catch (e) {
      console.log('讀取動態詞庫失敗', e);
    }

    let inputText = text;

    // 1. 如果有語音檔，先透過 Whisper API 進行語音轉文字
    if (audioUri) {
      try {
        const whisperPrompt = `${userVocabulary} ${WHISPER_PROMPT_VOCABULARY} ${dynamicContext}`.slice(0, 350);
        inputText = await transcribeAiAudioFile({
          uri: audioUri,
          uploadName: 'site-translation.m4a',
          language: mode === 'engineer' ? 'zh' : LANG_CONFIG[targetLang].whisper,
          prompt: whisperPrompt,
        });
      } catch (error) {
        if (isProLimitError(error)) throw error;
        const message = error instanceof Error ? error.message : String(error);
        throw new VoiceTranscriptionError(message);
      }

      // 先把聽到的字放進輸入框：翻譯失敗時字還在，可以直接按送出再翻一次
      if (mode === 'engineer') setEngineerInput(inputText);
      else setWorkerInput(inputText);
      setVoiceStatus(`${inputText}\n（AI 校正與翻譯中…）`);
    }

    // 2. 準備翻譯 Prompt
    let prompt = '';
    const cfg = langConfig;
    const vocabPrompt = (userVocabulary || dynamicContext) 
      ? `\n【重點提醒：工地專有名詞庫】：\n${userVocabulary} ${dynamicContext}\n翻譯時請務必優先參照上述專有名詞庫，若遇到庫中的台灣營造特有詞彙，請給出最道地的當地對應詞彙，切勿隨意直譯。\n` 
      : '';

    if (mode === 'engineer') {
      prompt = `${cfg.promptFromCn}
${vocabPrompt}
【重要指示】：如果你聽不清楚語音內容、只有雜音，或是沒有說話聲音，請在 translated 欄位填寫「(沒有聽清楚，請再說一次)」。絕對不要回傳「無法辨識」等會讓人誤會是系統錯誤的字眼。
      
【工程師輸入內容】：${inputText ? `"${inputText}"` : '（無有效語音內容）'}
      
【輸出格式】請嚴格回傳 JSON 物件：
{
  "corrected_input": "根據專有名詞庫與工地語境，校正錯別字後的繁體中文輸入內容（非常重要）",
  "translated": "${cfg.label}翻譯結果",
  "back_translation": "將上述外文翻譯結果，以最直白的方式重新翻譯回繁體中文，讓使用者確認意思沒有跑掉"
}`;
    } else {
      prompt = `${cfg.promptToCn}
${vocabPrompt}
【重要指示】：如果你聽不清楚語音內容、只有雜音，或是沒有說話聲音，請在 chinese 欄位填寫「(沒有聽清楚，請再說一次)」。

【移工輸入內容】：${inputText ? `"${inputText}"` : '（無有效語音內容）'}

【輸出格式】請嚴格回傳 JSON 物件：
{
  "corrected_input": "根據語境，校正錯別字後的外文輸入內容",
  "chinese": "繁體中文翻譯結果"
}`;
    }

    // 3. 呼叫 API 進行翻譯
    const reqBody: any = {
      model: selectedModel,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      reqBody.temperature = 0.2;
    }

    const chatRes = await fetchAiChat(reqBody);

    const chatData = await chatRes.json();
    if (!chatRes.ok) {
      throw new Error(chatData.error?.message || `GPT Error: ${chatRes.status}`);
    }

    const jsonText = chatData.choices?.[0]?.message?.content || '{}';
    const responseData = extractJsonObject(jsonText);

    if (mode === 'engineer') {
      const translatedText = typeof responseData.translated === 'string'
        ? responseData.translated.trim()
        : '';
      const finalSourceText = typeof responseData.corrected_input === 'string' && responseData.corrected_input.trim()
        ? responseData.corrected_input.trim()
        : inputText.trim();
      const finalBackTranslation = typeof responseData.back_translation === 'string'
        ? responseData.back_translation.trim()
        : '';

      setForeignResult(translatedText || '翻譯失敗');
      setBackTranslation(finalBackTranslation);
      if (audioUri) {
        setEngineerInput(finalSourceText || '（聽不清楚語音）');
      } else if (finalSourceText) {
        setEngineerInput(finalSourceText);
      }

      if (finalSourceText && isSuccessfulTranslation(translatedText)) {
        await addTranslationHistory({
          targetLang,
          mode,
          sourceText: finalSourceText,
          translatedText,
          backTranslation: finalBackTranslation || undefined,
        });
      }
    } else {
      const translatedText = typeof responseData.chinese === 'string'
        ? responseData.chinese.trim()
        : '';
      const finalSourceText = typeof responseData.corrected_input === 'string' && responseData.corrected_input.trim()
        ? responseData.corrected_input.trim()
        : inputText.trim();

      setChineseResult(translatedText || '翻譯失敗');
      if (audioUri) {
        setWorkerInput(finalSourceText || '（聽不清楚語音）');
      } else if (finalSourceText) {
        setWorkerInput(finalSourceText);
      }

      if (finalSourceText && isSuccessfulTranslation(translatedText)) {
        await addTranslationHistory({
          targetLang,
          mode,
          sourceText: finalSourceText,
          translatedText,
        });
      }
    }
  };

  const defaultWait = (lang: TargetLang) => LANG_CONFIG[lang].waiting;

  // 首頁 AI 總機帶來的內容：切到指定語言、放進工程師輸入框並自動翻譯。
  const handledAutoFillRef = useRef<string | null>(null);
  const [pendingAutoTranslate, setPendingAutoTranslate] = useState<string | null>(null);
  useEffect(() => {
    // 參數清空後重設，同一句話再送一次也會處理。
    if (typeof aiAutoFill !== 'string' || !aiAutoFill) { handledAutoFillRef.current = null; return; }
    if (!draftLoaded || handledAutoFillRef.current === aiAutoFill) return;
    handledAutoFillRef.current = aiAutoFill;
    router.setParams({ aiAutoFill: '' });
    let data: { sourceText?: unknown; targetLang?: unknown } = {};
    try {
      const parsed: unknown = JSON.parse(aiAutoFill);
      if (parsed && typeof parsed === 'object') data = parsed as typeof data;
    } catch {
      return;
    }
    if (isVoiceInputBusy) return;
    const sourceText = typeof data.sourceText === 'string' ? data.sourceText.trim() : '';
    const language = isTargetLang(data.targetLang) ? data.targetLang : null;
    if (!sourceText && !language) return;
    if (language) setTargetLang(language);
    setActiveView('translator');
    setActiveSpeaker('engineer');
    setForeignResult('');
    setBackTranslation('');
    if (sourceText) {
      setEngineerInput(sourceText);
      setPendingAutoTranslate(sourceText);
    }
    // 只在收到新的 AI 內容且草稿讀取完成時執行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiAutoFill, draftLoaded]);
  useEffect(() => {
    if (!pendingAutoTranslate || engineerInput !== pendingAutoTranslate || isVoiceInputBusy) return;
    setPendingAutoTranslate(null);
    void handleTextTranslation('engineer');
    // handleTextTranslation 每次 render 都是新函式；等輸入框更新後執行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAutoTranslate, engineerInput, targetLang, isVoiceInputBusy]);

  const currentInput = activeSpeaker === 'engineer' ? engineerInput : workerInput;
  const inputValue = voiceStatus ?? currentInput;
  const sendDisabled = isVoiceInputBusy || !currentInput.trim();

  return (
    <IosScreen>
      <IosNavBar title="現場翻譯" showBorder={false} />
      
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.container}>

            <View style={styles.viewSwitcherWrap}>
              <View style={styles.viewSwitcher} accessibilityRole="tablist">
                <TouchableOpacity
                  style={[styles.viewTab, activeView === 'translator' && styles.viewTabActive]}
                  onPress={() => setActiveView('translator')}
                  disabled={isVoiceInputBusy}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeView === 'translator', disabled: isVoiceInputBusy }}
                >
                  <Ionicons
                    name="language-outline"
                    size={17}
                    color={activeView === 'translator' ? AppTheme.selectedText : AppTheme.textMuted}
                  />
                  <Text style={[styles.viewTabText, activeView === 'translator' && styles.viewTabTextActive]}>
                    現場翻譯
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.viewTab, activeView === 'history' && styles.viewTabActive]}
                  onPress={() => setActiveView('history')}
                  disabled={isVoiceInputBusy}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: activeView === 'history', disabled: isVoiceInputBusy }}
                >
                  <Ionicons
                    name="time-outline"
                    size={17}
                    color={activeView === 'history' ? AppTheme.selectedText : AppTheme.textMuted}
                  />
                  <Text style={[styles.viewTabText, activeView === 'history' && styles.viewTabTextActive]}>
                    歷史翻譯
                  </Text>
                  {translationHistory.length > 0 && (
                    <View style={[styles.historyCount, activeView === 'history' && styles.historyCountActive]}>
                      <Text style={[styles.historyCountText, activeView === 'history' && styles.historyCountTextActive]}>
                        {translationHistory.length > 99 ? '99+' : translationHistory.length}
                      </Text>
                    </View>
                  )}
                </TouchableOpacity>
              </View>
            </View>

            {activeView === 'translator' ? (
              <>

            {/* ===== 語言切換列 ===== */}
            <View style={styles.langSwitcher}>
              {(Object.keys(LANG_CONFIG) as TargetLang[]).map(lang => (
                <TouchableOpacity
                  key={lang}
                  style={[styles.langTab, targetLang === lang && styles.langTabActive]}
                  onPress={() => switchLang(lang)}
                  disabled={isVoiceInputBusy}
                  accessibilityRole="button"
                  accessibilityLabel={`翻譯成${LANG_CONFIG[lang].label}`}
                  accessibilityState={{ selected: targetLang === lang, disabled: isVoiceInputBusy }}
                >
                  <Text style={styles.langTabFlag}>{LANG_CONFIG[lang].flag}</Text>
                  <Text style={[styles.langTabText, targetLang === lang && styles.langTabTextActive]} numberOfLines={1} adjustsFontSizeToFit>
                    {LANG_CONFIG[lang].label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            
            {/* ================= 內容區：結果顯示 ================= */}
            {/* 翻譯很長時可以往下捲，不會蓋住上面的語言按鈕 */}
            <ScrollView
              style={styles.resultScroll}
              contentContainerStyle={styles.resultScrollContent}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
              <View style={styles.resultBadgeRow}>
                <View style={styles.resultBadge}>
                  <Text style={styles.resultBadgeText}>
                    {activeSpeaker === 'engineer' ? `${langConfig.flag} 翻譯為${langConfig.label}` : '🇹🇼 翻譯為中文'}
                  </Text>
                </View>
              </View>

              <View style={styles.resultBoxFull}>
                {isProcessing && !recording ? (
                  <ActivityIndicator color={AppTheme.accentSoft} size="large" />
                ) : activeSpeaker === 'engineer' ? (
                  <>
                    <Text style={[styles.resultText, foreignResult.length > 60 && styles.resultTextLong, !foreignResult && styles.resultTextWaiting]} selectable>
                      {foreignResult || defaultWait(targetLang)}
                    </Text>
                    {isSuccessfulTranslation(foreignResult) && (
                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          style={styles.pronunciationBox}
                          onPress={() => playAudio(foreignResult, langConfig.speechCode, langConfig.label)}
                          accessibilityRole="button"
                        >
                          <Ionicons name="volume-medium" size={16} color={AppTheme.accentSoft} />
                          <Text style={styles.pronunciationText}>播放{langConfig.label}語音</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                    {isSuccessfulTranslation(foreignResult) && isSuccessfulTranslation(backTranslation) && (
                      <View style={styles.backTranslationBox}>
                        <View style={styles.backTranslationTitleRow}>
                          <Ionicons name="sync-outline" size={15} color={AppTheme.textSecondary} />
                          <Text style={styles.backTranslationTitle}>回翻確認（翻回中文，確認意思沒跑掉）</Text>
                        </View>
                        <Text style={styles.backTranslationText} selectable>{backTranslation}</Text>
                      </View>
                    )}
                  </>
                ) : (
                  <>
                    <Text style={[styles.resultText, chineseResult.length > 60 && styles.resultTextLong, !chineseResult && styles.resultTextWaiting]} selectable>
                      {chineseResult || '等待回報'}
                    </Text>
                    {isSuccessfulTranslation(chineseResult) && (
                      <View style={styles.actionRow}>
                        <TouchableOpacity
                          style={styles.pronunciationBox}
                          onPress={() => playAudio(chineseResult, 'zh-TW', '中文')}
                          accessibilityRole="button"
                        >
                          <Ionicons name="volume-medium" size={16} color={AppTheme.accentSoft} />
                          <Text style={styles.pronunciationText}>播放中文語音</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </>
                )}
              </View>
            </ScrollView>

            {/* ================= 底部發話切換與輸入控制 ================= */}
            <View style={[styles.bottomControlArea, { paddingBottom: dockPadding }]}>
              {/* 發話者切換 */}
              <View style={styles.speakerSwitcher}>
                <TouchableOpacity 
                  style={[styles.speakerTab, activeSpeaker === 'engineer' && styles.speakerTabEngActive]} 
                  onPress={() => setActiveSpeaker('engineer')}
                  disabled={isVoiceInputBusy}
                  accessibilityRole="button"
                  accessibilityLabel="我說中文，翻譯給工人"
                  accessibilityState={{ selected: activeSpeaker === 'engineer', disabled: isVoiceInputBusy }}
                >
                  <Text style={[styles.speakerTabText, activeSpeaker === 'engineer' && { color: AppTheme.white }]}>🇹🇼 中文</Text>
                </TouchableOpacity>
                <TouchableOpacity 
                  style={[styles.speakerTab, activeSpeaker === 'worker' && styles.speakerTabWorkerActive]} 
                  onPress={() => setActiveSpeaker('worker')}
                  disabled={isVoiceInputBusy}
                  accessibilityRole="button"
                  accessibilityLabel={`工人說${langConfig.label}，翻譯成中文`}
                  accessibilityState={{ selected: activeSpeaker === 'worker', disabled: isVoiceInputBusy }}
                >
                  <Text style={[styles.speakerTabText, activeSpeaker === 'worker' && { color: AppTheme.textOnPrimary }]}>{langConfig.flag} {langConfig.label}</Text>
                </TouchableOpacity>
              </View>

              {/* 單一輸入列 */}
              <View style={styles.inputRow}>
                <Text style={styles.flagLabel}>{activeSpeaker === 'engineer' ? '🇹🇼' : langConfig.flag}</Text>
                <ClearableTextInput
                  style={[styles.textInputFull, { maxHeight: 120 }]}
                  multiline={true}
                  // 和快速輸入、相機回報的輸入列一樣：叉叉一律在上下正中間
                  centerClearButton
                  // 網頁版的輸入框不會自己長高：依行數決定高度（最多 5 行），手機版會自動長高
                  {...(Platform.OS === 'web'
                    ? { rows: Math.min(5, Math.max(1, inputValue.split('\n').length)) }
                    : null)}
                  placeholder={activeSpeaker === 'engineer' ? '輸入中文指令…' : langConfig.placeholder}
                  placeholderTextColor={AppTheme.textDim}
                  value={inputValue}
                  onChangeText={activeSpeaker === 'engineer' ? setEngineerInput : setWorkerInput}
                  editable={!isVoiceInputBusy}
                  accessibilityLabel={activeSpeaker === 'engineer' ? '要翻譯的中文' : `要翻譯的${langConfig.label}`}
                  onClear={() => {
                    if (voiceStatus) return;
                    if (activeSpeaker === 'engineer') {
                      setEngineerInput('');
                    } else {
                      setWorkerInput('');
                    }
                  }}
                />
                {recordingMode === activeSpeaker ? (
                  <TouchableOpacity onPress={stopRecording} accessibilityLabel="結束語音輸入">
                    <Animated.View style={[styles.micButtonActive, { transform: [{ scale: pulseAnim }] }]}>
                      <Ionicons name="stop" size={24} color={AppTheme.white} />
                    </Animated.View>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[activeSpeaker === 'engineer' ? styles.micButtonEng : styles.micButtonWorker, isVoiceInputBusy && styles.buttonDisabled]}
                    onPress={() => startRecording(activeSpeaker)}
                    disabled={isVoiceInputBusy}
                    accessibilityRole="button"
                    accessibilityLabel={activeSpeaker === 'engineer' ? '用說的輸入中文' : `用說的輸入${langConfig.label}`}
                  >
                    <Ionicons name="mic" size={24} color={activeSpeaker === 'engineer' ? AppTheme.white : AppTheme.textOnPrimary} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.sendButton, sendDisabled && styles.buttonDisabled]}
                  onPress={() => handleTextTranslation(activeSpeaker)}
                  disabled={sendDisabled}
                  accessibilityRole="button"
                  accessibilityLabel="翻譯"
                  accessibilityState={{ disabled: sendDisabled }}
                >
                  <Ionicons name="send" size={19} color={AppTheme.textOnPrimary} style={{ marginLeft: 2 }} />
                </TouchableOpacity>
              </View>
            </View>

              </>
            ) : (
              <ScrollView
                style={styles.historyScroll}
                contentContainerStyle={[
                  styles.historyContent,
                  { paddingBottom: Math.max(bottomInset, AppTheme.spacing.md) + AppTheme.spacing.xl },
                ]}
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.historyHeader}>
                  <View style={styles.historyHeaderTextWrap}>
                    <Text style={styles.historyTitle}>歷史翻譯紀錄</Text>
                    <Text style={styles.historySubtitle}>翻譯成功後會自動保存在這裡</Text>
                  </View>
                  {translationHistory.length > 0 && (
                    <TouchableOpacity
                      style={styles.clearHistoryButton}
                      onPress={clearTranslationHistory}
                      accessibilityRole="button"
                      accessibilityLabel="清除全部歷史翻譯"
                    >
                      <Ionicons name="trash-outline" size={16} color={AppTheme.dangerBright} />
                      <Text style={styles.clearHistoryText}>清除全部</Text>
                    </TouchableOpacity>
                  )}
                </View>

                {translationHistory.length === 0 ? (
                  <View style={styles.historyEmptyCard}>
                    <View style={styles.historyEmptyIcon}>
                      <Ionicons name="language-outline" size={28} color={AppTheme.accentSoft} />
                    </View>
                    <Text style={styles.historyEmptyTitle}>還沒有翻譯紀錄</Text>
                    <Text style={styles.historyEmptyText}>
                      回到「現場翻譯」完成第一次翻譯後，原文與翻譯內容會自動保留。
                    </Text>
                    <TouchableOpacity style={styles.emptyAction} onPress={() => setActiveView('translator')}>
                      <Text style={styles.emptyActionText}>開始翻譯</Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  translationHistory.map((item) => {
                    const cfg = LANG_CONFIG[item.targetLang];
                    const expanded = expandedHistoryId === item.id;
                    const direction = item.mode === 'engineer'
                      ? `🇹🇼 中文 → ${cfg.flag} ${cfg.label}`
                      : `${cfg.flag} ${cfg.label} → 🇹🇼 中文`;
                    const sourceLabel = item.mode === 'engineer' ? '中文原文' : `${cfg.label}原文`;
                    const resultLabel = item.mode === 'engineer' ? `${cfg.label}翻譯` : '中文翻譯';
                    const speechCode = item.mode === 'engineer' ? cfg.speechCode : 'zh-TW';

                    return (
                      <View key={item.id} style={styles.historyCard}>
                        <TouchableOpacity
                          style={styles.historyCardSummary}
                          onPress={() => setExpandedHistoryId(expanded ? null : item.id)}
                          accessibilityRole="button"
                          accessibilityState={{ expanded }}
                        >
                          <View style={styles.historyMetaRow}>
                            <View style={styles.directionPill}>
                              <Text style={styles.directionText}>{direction}</Text>
                            </View>
                            <Text style={styles.historyTime}>{formatHistoryTime(item.timestamp)}</Text>
                          </View>
                          <Text style={styles.historySourcePreview} numberOfLines={1}>
                            {item.sourceText}
                          </Text>
                          <View style={styles.historyResultRow}>
                            <Text style={styles.historyResultPreview} numberOfLines={expanded ? undefined : 2}>
                              {item.translatedText}
                            </Text>
                            <Ionicons
                              name={expanded ? 'chevron-up' : 'chevron-down'}
                              size={18}
                              color={AppTheme.textMuted}
                            />
                          </View>
                        </TouchableOpacity>

                        {expanded && (
                          <View style={styles.historyDetails}>
                            <View style={styles.historyTextBlock}>
                              <Text style={styles.historyFieldLabel}>{sourceLabel}</Text>
                              <Text style={styles.historyFieldText} selectable>{item.sourceText}</Text>
                            </View>
                            <View style={styles.historyTextBlock}>
                              <Text style={styles.historyFieldLabel}>{resultLabel}</Text>
                              <Text style={styles.historyFieldText} selectable>{item.translatedText}</Text>
                            </View>
                            {!!item.backTranslation && (
                              <View style={styles.historyTextBlock}>
                                <Text style={styles.historyFieldLabel}>回翻確認</Text>
                                <Text style={styles.historyFieldText} selectable>{item.backTranslation}</Text>
                              </View>
                            )}
                            <View style={styles.historyActions}>
                              <TouchableOpacity
                                style={styles.historyActionButton}
                                onPress={() => playAudio(item.translatedText, speechCode, item.mode === 'engineer' ? cfg.label : '中文')}
                              >
                                <Ionicons name="volume-medium-outline" size={18} color={AppTheme.accentSoft} />
                                <Text style={styles.historyActionText}>播放</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={styles.historyActionButton}
                                onPress={() => copyHistoryItem(item)}
                              >
                                <Ionicons name="copy-outline" size={18} color={AppTheme.accentSoft} />
                                <Text style={styles.historyActionText}>複製</Text>
                              </TouchableOpacity>
                              <TouchableOpacity
                                style={[styles.historyActionButton, styles.historyDeleteButton]}
                                onPress={() => deleteHistoryItem(item.id)}
                              >
                                <Ionicons name="trash-outline" size={18} color={AppTheme.dangerBright} />
                                <Text style={styles.historyDeleteText}>刪除</Text>
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                      </View>
                    );
                  })
                )}
              </ScrollView>
            )}

          </View>
        </TouchableWithoutFeedback>
      </KeyboardAvoidingView>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  viewSwitcherWrap: {
    backgroundColor: AppTheme.surface,
    paddingHorizontal: AppTheme.spacing.md,
    paddingTop: AppTheme.spacing.xs,
    paddingBottom: AppTheme.spacing.sm,
  },
  viewSwitcher: {
    flexDirection: 'row',
    padding: AppTheme.spacing.xxs,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    gap: AppTheme.spacing.xxs,
  },
  viewTab: {
    flex: 1,
    minHeight: AppTheme.control.minimumHitSize,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 6,
  },
  viewTabActive: AppStyles.chipSelected,
  viewTabText: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.textMuted,
    fontWeight: '600',
  },
  viewTabTextActive: AppStyles.chipSelectedText,
  historyCount: {
    minWidth: 20,
    height: 20,
    paddingHorizontal: 5,
    borderRadius: AppTheme.radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.elevated,
  },
  historyCountActive: {
    backgroundColor: AppTheme.selectedText,
  },
  historyCountText: {
    ...AppTheme.typography.caption,
    color: AppTheme.textSecondary,
    fontWeight: '700',
  },
  historyCountTextActive: {
    color: AppTheme.textOnPrimary,
  },
  historyScroll: {
    flex: 1,
  },
  historyContent: {
    padding: AppTheme.spacing.md,
    paddingBottom: AppTheme.spacing.xxl,
    gap: AppTheme.spacing.sm,
  },
  historyHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: AppTheme.spacing.sm,
    marginBottom: AppTheme.spacing.xxs,
  },
  historyHeaderTextWrap: {
    flex: 1,
  },
  historyTitle: {
    ...AppTheme.typography.title3,
    color: AppTheme.text,
  },
  historySubtitle: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textMuted,
    marginTop: 2,
  },
  clearHistoryButton: {
    minHeight: AppTheme.control.minimumHitSize,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: AppTheme.spacing.sm,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.dangerSoft,
    gap: 5,
  },
  clearHistoryText: {
    ...AppTheme.typography.footnote,
    color: AppTheme.dangerBright,
    fontWeight: '600',
  },
  historyEmptyCard: {
    minHeight: 300,
    alignItems: 'center',
    justifyContent: 'center',
    padding: AppTheme.spacing.xl,
    borderRadius: AppTheme.radius.xl,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  historyEmptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
    marginBottom: AppTheme.spacing.md,
  },
  historyEmptyTitle: {
    ...AppTheme.typography.headline,
    color: AppTheme.text,
  },
  historyEmptyText: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.textMuted,
    textAlign: 'center',
    marginTop: AppTheme.spacing.xs,
    maxWidth: 280,
  },
  emptyAction: {
    minHeight: AppTheme.control.minimumHitSize,
    justifyContent: 'center',
    paddingHorizontal: AppTheme.spacing.lg,
    borderRadius: AppTheme.radius.pill,
    ...AppStyles.primaryButton,
    marginTop: AppTheme.spacing.lg,
  },
  emptyActionText: {
    ...AppTheme.typography.subheadline,
    ...AppStyles.primaryButtonText,
    fontWeight: '700',
  },
  historyCard: {
    borderRadius: AppTheme.radius.xl,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
  },
  historyCardSummary: {
    padding: AppTheme.spacing.md,
  },
  historyMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: AppTheme.spacing.xs,
    marginBottom: AppTheme.spacing.sm,
  },
  directionPill: {
    flexShrink: 1,
    paddingHorizontal: AppTheme.spacing.sm,
    paddingVertical: AppTheme.spacing.xxs,
    borderRadius: AppTheme.radius.pill,
    backgroundColor: AppTheme.accentMuted,
  },
  directionText: {
    ...AppTheme.typography.caption,
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },
  historyTime: {
    ...AppTheme.typography.caption,
    color: AppTheme.textMuted,
  },
  historySourcePreview: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textSecondary,
    marginBottom: AppTheme.spacing.xs,
  },
  historyResultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: AppTheme.spacing.xs,
  },
  historyResultPreview: {
    ...AppTheme.typography.headline,
    color: AppTheme.text,
    flex: 1,
  },
  historyDetails: {
    paddingHorizontal: AppTheme.spacing.md,
    paddingBottom: AppTheme.spacing.md,
    paddingTop: AppTheme.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: AppTheme.hairline,
    gap: AppTheme.spacing.sm,
  },
  historyTextBlock: {
    gap: AppTheme.spacing.xxs,
  },
  historyFieldLabel: {
    ...AppTheme.typography.caption,
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },
  historyFieldText: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.text,
  },
  historyActions: {
    flexDirection: 'row',
    gap: AppTheme.spacing.xs,
    marginTop: AppTheme.spacing.xxs,
  },
  historyActionButton: {
    flex: 1,
    minHeight: AppTheme.control.minimumHitSize,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.accentMuted,
    gap: 6,
  },
  historyActionText: {
    ...AppTheme.typography.footnote,
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },
  historyDeleteButton: {
    backgroundColor: AppTheme.dangerSoft,
  },
  historyDeleteText: {
    ...AppTheme.typography.footnote,
    color: AppTheme.dangerBright,
    fontWeight: '700',
  },

  // --- 語言切換列 ---
  langSwitcher: {
    flexDirection: 'row',
    backgroundColor: AppTheme.surface,
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingVertical: 8,
    gap: 8,
  },
  langTab: {
    flex: 1,
    minWidth: 0,
    minHeight: 52,
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 6,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 2,
  },
  langTabActive: AppStyles.chipSelected,
  langTabFlag: {
    fontSize: 17,
  },
  langTabText: {
    fontSize: 13,
    fontWeight: '600',
    color: AppTheme.textMuted,
  },
  langTabTextActive: AppStyles.chipSelectedText,

  // --- 發話切換器 ---
  speakerSwitcher: {
    flexDirection: 'row',
    backgroundColor: AppTheme.inset, // 更深的背景凸顯按鈕
    borderRadius: AppTheme.radius.pill, // 膠囊形狀
    padding: 5,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  speakerTab: {
    flex: 1,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.pill,
  },
  speakerTabEngActive: {
    backgroundColor: AppTheme.infoStrong,
  },
  speakerTabWorkerActive: {
    backgroundColor: AppTheme.primaryFill,
  },
  speakerTabText: {
    fontSize: 15,
    fontWeight: '700',
    color: AppTheme.textMuted,
  },

  // --- 共用區塊樣式 ---
  bottomControlArea: {
    backgroundColor: AppTheme.bg,
    borderTopWidth: 1,
    borderTopColor: AppTheme.borderSoft,
    paddingHorizontal: 16,
    paddingTop: 12,
  },
  flagLabel: {
    fontSize: 22,
    marginRight: 4,
    marginBottom: 10, // 對齊輸入框底部
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
  },
  textInputFull: {
    flex: 1,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.xl,
    color: AppTheme.text,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    fontSize: 16,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  micButtonEng: {
    backgroundColor: AppTheme.infoStrong,
    // 和其他頁輸入框旁的圓形按鈕一樣大（AppStyles.roundAction）
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micButtonWorker: {
    backgroundColor: AppTheme.primaryFill,
    // 和其他頁輸入框旁的圓形按鈕一樣大（AppStyles.roundAction）
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  micButtonActive: {
    backgroundColor: AppTheme.dangerStrong,
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: AppTheme.white,
  },
  sendButton: {
    ...AppStyles.roundAction,
  },
  buttonDisabled: {
    opacity: 0.45,
  },
  resultScroll: {
    flex: 1,
  },
  resultScrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: AppTheme.layout.screenPadding,
  },
  resultBadgeRow: {
    alignItems: 'center',
    marginBottom: AppTheme.spacing.md,
  },
  resultBoxFull: {
    width: '100%',
    minHeight: 180,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.xl,
    padding: 24,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  resultBadge: {
    backgroundColor: AppTheme.accentMuted,
    paddingHorizontal: 16,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.pill,
    borderWidth: 1,
    borderColor: AppTheme.accentPressed,
  },
  resultBadgeText: {
    color: AppTheme.accentSoft,
    fontWeight: '700',
    fontSize: 15,
  },
  resultText: {
    color: AppTheme.text,
    fontSize: 28,
    fontWeight: '700',
    textAlign: 'center',
    lineHeight: 38,
    marginBottom: 16,
  },
  // 很長的翻譯字小一點，一次看得到更多
  resultTextLong: {
    fontSize: 22,
    lineHeight: 32,
  },
  resultTextWaiting: {
    color: AppTheme.textMuted,
  },
  actionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  pronunciationBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.accentMuted,
    paddingHorizontal: 16,
    minHeight: AppTheme.control.minimumHitSize,
    borderRadius: AppTheme.radius.pill,
    gap: 8,
  },
  pronunciationText: {
    color: AppTheme.accentSoft,
    fontSize: 15,
    fontWeight: '600',
  },
  backTranslationBox: {
    width: '100%',
    backgroundColor: AppTheme.inset,
    padding: 14,
    borderRadius: AppTheme.radius.lg,
    marginTop: 8,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  backTranslationTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 6,
  },
  backTranslationTitle: {
    flex: 1,
    color: AppTheme.textSecondary,
    fontSize: 13,
    fontWeight: '700',
  },
  backTranslationText: {
    color: AppTheme.text,
    fontSize: 16,
    lineHeight: 24,
  },

});
