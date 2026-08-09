import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

/**
 * OpenAI API Key
 * ⚠️ 請務必將下方引號內的文字，替換成你真正申請到、以 sk-proj- 開頭的金鑰！
 */
const API_KEY = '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';

// 專為 OpenAI Whisper 客製化的錄音設定，強制 iOS 產出真實的 .m4a (AAC) 格式
// ⚠️ 這裡的 ios 設定絕對不能加入任何 linearPCM 開頭的屬性，否則麥克風會當機
const WHISPER_RECORDING_OPTIONS: Audio.RecordingOptions = {
  isMeteringEnabled: true,
  android: {
    extension: '.m4a',
    outputFormat: Audio.AndroidOutputFormat.MPEG_4,
    audioEncoder: Audio.AndroidAudioEncoder.AAC,
    sampleRate: 44100,
    numberOfChannels: 1,
    bitRate: 128000,
  },
  ios: {
    extension: '.m4a',
    outputFormat: Audio.IOSOutputFormat.MPEG4AAC,
    audioQuality: Audio.IOSAudioQuality.MAX,
    sampleRate: 44100,
    numberOfChannels: 1,
    bitRate: 128000,
  },
  web: {
    mimeType: 'audio/webm',
    bitsPerSecond: 128000,
  },
};

const { width: SCREEN_W } = Dimensions.get('window');

// 首頁選單
const MENU_ITEMS = [
  { id: 'progress', title: '進度管理', subtitle: '帷幕工程進度追蹤', icon: 'stats-chart', route: '/progress', color: AppTheme.modules.progress },
  { id: 'explore', title: '相機回報', subtitle: '現場拍照與浮水印', icon: 'camera', route: '/explore', color: AppTheme.modules.explore },
  { id: 'fast_input', title: '快速輸入', subtitle: '一鍵產生 LINE 報表', icon: 'flash', route: '/fast_input', color: AppTheme.modules.fast_input },
  { id: 'material', title: '材料管控', subtitle: '單元進場與安裝', icon: 'cube', route: '/material', color: AppTheme.modules.material },
  { id: 'todo', title: '待辦事項', subtitle: '工地任務與派工', icon: 'checkbox', route: '/todo', color: AppTheme.modules.todo },
  { id: 'forms', title: '各項表單', subtitle: '進出場與電梯申請', icon: 'file-tray-full', route: '/forms', color: AppTheme.modules.forms },
  { id: 'history', title: '歷史紀錄', subtitle: '出工歷史與照片查詢', icon: 'time', route: '/history', color: AppTheme.modules.history },
  { id: 'translate', title: '現場翻譯', subtitle: '中泰語音雙向對講機', icon: 'language', route: '/translate', color: AppTheme.accentStrong },
  { id: 'voice_log', title: 'AI 語音日誌', subtitle: '工地紀錄語音智慧校正', icon: 'mic', route: '/voice_log', color: AppTheme.accentDeep },
];

const getFormattedToday = () => {
  const date = new Date();
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const wd = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][date.getDay()];
  return `${y}年${m}月${d}日 ${wd}`;
};

/** 從模型回覆中盡量抽出 JSON 物件 */
function extractJsonObject(raw: string): any {
  const cleaned = String(raw || '')
    .replace(/```json/gi, '')
    .replace(/```/g, '')
    .trim();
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

function explainOpenAiError(error: unknown): string {
  const msg = String((error as any)?.message || error || '');
  const lower = msg.toLowerCase();

  if (lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('incorrect api key') || lower.includes('401')) {
    return 'API Key 無效或已過期，請確認金鑰是否複製正確 (應為 sk-proj- 開頭)，或前往 OpenAI 重新產生一把新的。';
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('insufficient_quota')) {
    return 'OpenAI 額度不足或請求太頻繁，請檢查您的 OpenAI 帳戶餘額或使用量限制。';
  }
  if (lower.includes('network request failed') || lower.includes('failed to fetch')) {
    return '網路連線失敗，請確認手機有網路。';
  }
  return `發生錯誤：\n${msg.slice(0, 200)}`;
}

// 處理文字指令導航
async function generateWithFallback(prompt: string, model: string, signal?: AbortSignal): Promise<string> {
  if (!API_KEY || API_KEY.includes('請把這段文字換成你的')) {
    throw new Error('MISSING_API_KEY');
  }
    const reqBody: any = {
      model: model,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    };
    if (!model.includes('luna') && !model.includes('o1')) {
      reqBody.temperature = 0.2;
    }

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify(reqBody),
      signal
    });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || `API Error: ${response.status}`);
  }

  const text = data.choices?.[0]?.message?.content;
  if (text && text.trim()) return text;
  throw new Error('空回覆');
}

// 處理語音辨識轉文字（加入動態字典）
async function transcribeAudio(uri: string, dynamicContext: string, userVocabulary: string, signal?: AbortSignal): Promise<string> {
  if (!API_KEY || API_KEY.includes('請把這段文字換成你的')) {
    throw new Error('MISSING_API_KEY');
  }
  
  const formData = new FormData();
  formData.append('file', {
    uri: uri,
    name: 'audio.m4a',
    type: 'audio/m4a'
  } as any);
  formData.append('model', 'whisper-1');
  
  formData.append('prompt', `${WHISPER_PROMPT_VOCABULARY} ${userVocabulary} ${dynamicContext}`);

  const response = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${API_KEY}`,
    },
    body: formData,
    signal
  });

  const data = await response.json();
  if (!response.ok) {
    throw new Error(data.error?.message || `API Error: ${response.status}`);
  }

  return data.text || '';
}

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useIosBottomInset(16);
  const [todayStr] = useState(() => getFormattedToday());

  // AI 總機的狀態
  const [aiInput, setAiInput] = useState('');
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const { selectedModel, userVocabulary } = useGlobalContext();

  // 錄音相關狀態
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);

  // 中斷控制器
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const audioAbortControllerRef = useRef<AbortController | null>(null);

  // 動態錄音動畫
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    if (recording) {
      Animated.loop(
        Animated.sequence([
          Animated.parallel([
            Animated.timing(pulseAnim, {
              toValue: 1.15,
              duration: 500,
              useNativeDriver: true,
            }),
            Animated.timing(opacityAnim, {
              toValue: 0.6,
              duration: 500,
              useNativeDriver: true,
            }),
          ]),
          Animated.parallel([
            Animated.timing(pulseAnim, {
              toValue: 1,
              duration: 500,
              useNativeDriver: true,
            }),
            Animated.timing(opacityAnim, {
              toValue: 1,
              duration: 500,
              useNativeDriver: true,
            }),
          ])
        ])
      ).start();
    } else {
      pulseAnim.stopAnimation();
      opacityAnim.stopAnimation();
      pulseAnim.setValue(1);
      opacityAnim.setValue(1);
    }
  }, [recording]);

  const cancelRecording = async () => {
    if (recording) {
      setRecording(null);
      try {
        await recording.stopAndUnloadAsync();
      } catch (e) {
        // ignore
      }
    }
    if (audioAbortControllerRef.current) {
      audioAbortControllerRef.current.abort();
      audioAbortControllerRef.current = null;
    }
    setIsTranscribing(false);
  };

  const cancelAiCommand = () => {
    if (aiAbortControllerRef.current) {
      aiAbortControllerRef.current.abort();
      aiAbortControllerRef.current = null;
    }
    setIsAiProcessing(false);
  };

  const startRecording = async () => {
    try {
      // 請求麥克風權限
      const permission = await Audio.requestPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('需要權限', '請允許麥克風權限以使用語音輸入。');
        return;
      }
      
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      // 建立並啟動錄音
      const { recording } = await Audio.Recording.createAsync(
        WHISPER_RECORDING_OPTIONS
      );
      setRecording(recording);
    } catch (err) {
      console.error('Failed to start recording', err);
      Alert.alert('錄音失敗', '無法啟動麥克風，請再試一次。');
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    setIsTranscribing(true);
    setRecording(null);

    try {
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      if (!uri) throw new Error('沒有產生錄音檔');

      // 讀取 App 內儲存的動態資料作為語音辨識的輔助字典
      let dynamicContext = "";
      try {
        const [presets, forms, materials] = await Promise.all([
          AsyncStorage.getItem('sitePresets'),
          AsyncStorage.getItem('elevatorFormDefaults'),
          AsyncStorage.getItem('curtainWallMaterials')
        ]);

        const contextParts = [];
        if (presets) contextParts.push(`專案設定詞庫: ${presets.slice(0, 500)}`); 
        if (forms) contextParts.push(`表單常用詞: ${forms.slice(0, 500)}`);
        if (materials) contextParts.push(`現有材料單元: ${materials.slice(0, 500)}`);

        if (contextParts.length > 0) {
          dynamicContext = contextParts.join('；');
        }
      } catch (e) {
        console.log('讀取動態詞庫失敗', e);
      }

      // 送交 Whisper 解析（帶上動態字典）
      audioAbortControllerRef.current = new AbortController();
      const text = await transcribeAudio(uri, dynamicContext, userVocabulary, audioAbortControllerRef.current.signal);
      if (text) {
        const finalInput = aiInput ? aiInput + ' ' + text : text;
        setAiInput(finalInput);
        // 直接觸發 AI 處理
        handleAiCommand(finalInput);
      }
    } catch (err: any) {
      if (err.name === 'AbortError') {
        console.log('Voice transcription aborted');
        return;
      }
      console.error('Transcription failed', err);
      Alert.alert('辨識失敗', explainOpenAiError(err));
    } finally {
      setIsTranscribing(false);
      audioAbortControllerRef.current = null;
    }
  };

  // 處理文字指令導航
  async function handleAiCommand(textOverride?: string) {
    const inputToUse = textOverride || aiInput;
    if (!inputToUse.trim()) return;

    if (!API_KEY || API_KEY.includes('請把這段文字換成你的')) {
      Alert.alert(
        '尚未設定 API Key',
        '請打開 index.tsx 檔案，將第 18 行的 API_KEY 換成你在 Google AI Studio 申請到的真實金鑰 (AIza 開頭)。'
      );
      return;
    }

    setIsAiProcessing(true);

    try {
      const prompt = `
你是一個工地管理系統的智慧助理總機。請根據使用者的描述，決定要前往哪個分頁，並萃取相關數據。

1. progress（進度管理）：出工人數、天氣、工項、安裝、施作、進度
   - params: managerCount(number), workItemName(string)
2. explore（相機回報）：拍照、回報、浮水印
3. fast_input（快速輸入）：LINE 報表、快速文字
4. todo（待辦）：待辦、任務、記得去、提醒、明天要、下午要
   - params: todoText(string, 待辦的具體內容), floor(string, 樓層，例如 "18F" 或 "B1")
5. material（材料）：材料、單元、進場
6. forms（表單）：表單、電梯、進出場
7. history（歷史）：歷史紀錄
8. flashcards（閃卡）：考試、閃卡
9. guide（導覽）：使用說明、怎麼用、功能介紹、導覽
   - 若判定為 guide，請根據以下資訊，自動生成一篇豐富、排版舒適的新手導覽說明（可分段），並將生成的文字放進參數中：
   - 包含的資訊：AI 語音日誌(工地巡視與待辦)、現場翻譯(中泰語音互譯)、材料管控(AI解析施工圖與修改單元)、專有名詞設定(自訂字庫)。
   - params: guideContent(string, 完整的導覽說明文字)

【使用者輸入】
${JSON.stringify(inputToUse)}

【輸出格式】
只回傳 JSON 物件，不要 markdown。例如：
{"targetRoute":"progress","params":{"managerCount":3,"workItemName":"C1-18F預埋件安裝20顆"}}
若無法判斷，回傳：{"targetRoute":"","params":{}}
`;

      aiAbortControllerRef.current = new AbortController();
      const responseText = await generateWithFallback(prompt, selectedModel, aiAbortControllerRef.current.signal);
      const actionData = extractJsonObject(responseText);

      const route = String(actionData?.targetRoute || '').replace(/^\//, '');
      if (route === 'guide') {
        setAiInput('');
        router.push({
          pathname: '/guide',
          params: { content: actionData.params?.guideContent || '歡迎使用工地管理系統！' },
        });
      } else if (route) {
        setAiInput('');
        router.push({
          pathname: `/${route}` as any,
          params: { aiAutoFill: JSON.stringify(actionData.params || {}) },
        });
      } else {
        Alert.alert('無法辨識', '總機聽不太懂，可以更具體一點嗎？\n例如：今日出工 3 人，C1-18F 預埋件安裝');
      }
    } catch (error: any) {
      if (error.name === 'AbortError') {
        console.log('AI Command aborted');
        return;
      }
      console.log('AI 解析失敗', error);
      Alert.alert('AI 總機錯誤', explainOpenAiError(error));
    } finally {
      setIsAiProcessing(false);
      aiAbortControllerRef.current = null;
    }
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={0}
    >
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{todayStr}</Text>
          <Text style={styles.headerTitle}>工地管理系統</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity onPress={() => router.push('/modal')} style={styles.headerAvatar}>
            <Ionicons name="settings-outline" size={20} color={AppTheme.textSecondary} />
          </TouchableOpacity>
          <View style={styles.headerAvatar}>
            <Ionicons name="person" size={22} color={AppTheme.accentSoft} />
          </View>
        </View>
      </View>

      <ScrollView
        style={styles.menuScroll}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
      >
        <View style={styles.gridContainer}>
          {MENU_ITEMS.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={styles.card}
              activeOpacity={0.65}
              onPress={() => router.push(item.route as any)}
            >
              <View style={[styles.iconContainer, { backgroundColor: AppTheme.accentMuted }]}>
                <Ionicons name={item.icon as any} size={22} color={item.color} />
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardSubtitle} numberOfLines={2}>
                {item.subtitle}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>

      {/* AI 總機：固定螢幕底部，鍵盤彈出時隨 KeyboardAvoidingView 上移 */}
      <View style={[styles.aiInputContainer, { paddingBottom: Math.max(bottomInset, 8) }]}>
        <View style={styles.aiInputWrapper}>
          <Ionicons name="sparkles" size={20} color={AppTheme.accentStrong} style={{ marginRight: 8 }} />
          <TextInput
            style={styles.aiInput}
            placeholder="告訴 AI 或按麥克風錄音..."
            placeholderTextColor={AppTheme.textMuted}
            value={aiInput}
            onChangeText={setAiInput}
            onSubmitEditing={() => handleAiCommand()}
            editable={!isAiProcessing && !isTranscribing}
            returnKeyType="send"
            blurOnSubmit={false}
          />
          {isAiProcessing || isTranscribing ? (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <ActivityIndicator color={AppTheme.accentSoft} style={{ marginLeft: 8 }} />
              <TouchableOpacity onPress={isAiProcessing ? cancelAiCommand : cancelRecording} style={{ padding: 4, marginLeft: 8 }} accessibilityLabel="取消">
                <Ionicons name="close-circle-outline" size={24} color={AppTheme.danger} />
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {recording && (
                <TouchableOpacity onPress={cancelRecording} style={{ padding: 4, marginRight: 4 }} accessibilityLabel="取消錄音">
                  <Ionicons name="trash-outline" size={22} color={AppTheme.textMuted} />
                </TouchableOpacity>
              )}
              <Animated.View style={{ transform: [{ scale: pulseAnim }], opacity: opacityAnim }}>
                <TouchableOpacity 
                  onPress={recording ? stopRecording : startRecording} 
                  style={{ padding: 4, marginRight: 8 }} 
                  accessibilityLabel="錄音辨識"
                >
                  <Ionicons 
                    name={recording ? "stop-circle" : "mic-outline"} 
                    size={28} 
                    color={recording ? AppTheme.danger : AppTheme.accentSoft} 
                  />
                </TouchableOpacity>
              </Animated.View>
              {!recording && (
                <TouchableOpacity onPress={() => handleAiCommand()} style={{ padding: 4 }} accessibilityLabel="送出">
                  <Ionicons name="send" size={20} color={AppTheme.accentSoft} />
                </TouchableOpacity>
              )}
            </View>
          )}
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: AppTheme.bg,
  },
  headerSubtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: AppTheme.textMuted,
    marginBottom: 4,
    letterSpacing: -0.08,
  },
  headerTitle: {
    fontSize: 34,
    fontWeight: '700',
    color: AppTheme.text,
    letterSpacing: 0.37,
    lineHeight: 41,
  },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: AppTheme.card,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    marginBottom: 4,
  },
  menuScroll: {
    flex: 1,
  },
  aiInputContainer: {
    paddingHorizontal: 16,
    paddingTop: 10,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.hairline,
  },
  aiInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
    shadowColor: AppTheme.accentSoft,
    shadowOffset: { width: 0, height: -2 },
    shadowOpacity: 0.15,
    shadowRadius: 4,
    elevation: 6,
  },
  aiInput: {
    flex: 1,
    minHeight: 50,
    color: AppTheme.text,
    fontSize: 15,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
  },

  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 8,
  },
  card: {
    width: (SCREEN_W - 32 - 8) / 2,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    padding: 12,
    minHeight: 100,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    shadowColor: AppTheme.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
    elevation: 2,
  },
  iconContainer: {
    width: 38,
    height: 38,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: AppTheme.text,
    marginBottom: 2,
    letterSpacing: -0.41,
  },
  cardSubtitle: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '400',
    lineHeight: 16,
  },
});