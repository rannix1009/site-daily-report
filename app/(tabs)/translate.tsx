import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { Ionicons } from '@expo/vector-icons';
import { Audio } from 'expo-av';
import * as Speech from 'expo-speech';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useState, useRef, useEffect } from 'react';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import {
    ActivityIndicator,
    Alert,
    Animated,
    Keyboard,
    KeyboardAvoidingView,
    LogBox,
    Platform,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    TouchableWithoutFeedback,
    View,
} from 'react-native';

// ==========================================
// ⚠️ 請填入你的真實 OpenAI API Key
// ==========================================
const API_KEY = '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';

// 語言定義
type TargetLang = 'thai' | 'vietnamese' | 'english';
const LANG_CONFIG: Record<TargetLang, { label: string; flag: string; nativeLabel: string; speechCode: string; placeholder: string; promptFromCn: string; promptToCn: string; jsonKeyFrom: string }> = {
  thai: {
    label: '泰文', flag: '🇹🇭', nativeLabel: 'คนงานไทย (พูดภาษาไทย)',
    speechCode: 'th-TH', placeholder: 'พิมพ์ภาษาไทย...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中泰翻譯。\n請將以下台灣工程師的指令翻譯為泰籍移工能聽懂的泰文。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用當地工人最習慣的俗稱或直譯。',
    promptToCn: '你是一個台灣帷幕營造廠的專業泰中翻譯。\n請將以下泰籍移工的泰文翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  vietnamese: {
    label: '越南文', flag: '🇻🇳', nativeLabel: 'Công nhân Việt Nam (nói tiếng Việt)',
    speechCode: 'vi-VN', placeholder: 'Nhập tiếng Việt...',
    promptFromCn: '你是一個台灣帷幕營造廠的專業中越翻譯。\n請將以下台灣工程師的指令翻譯為越南籍移工能聽懂的越南文。\n如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請使用越南工人最習慣的俗稱或直譯。',
    promptToCn: '你是一個台灣帷幕營造廠的專業越中翻譯。\n請將以下越南籍移工的越南文翻譯成繁體中文。\n請考量工地現場語境，他們可能正在回報安裝進度、反映工具損壞、或是缺料。',
    jsonKeyFrom: 'translated',
  },
  english: {
    label: '英文', flag: '🇬🇧', nativeLabel: 'English Speaker',
    speechCode: 'en-US', placeholder: 'Type in English...',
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
  
  if (!API_KEY || API_KEY.includes('請把這段文字換成你的')) {
    return '尚未設定有效的 API Key。';
  }
  if (lower.includes('api key not valid') || lower.includes('invalid api key') || lower.includes('incorrect api key') || lower.includes('401')) {
    return 'API Key 無效或已過期，請確認金鑰是否複製正確。';
  }
  if (lower.includes('quota') || lower.includes('429') || lower.includes('insufficient_quota')) {
    return 'OpenAI 額度不足或請求太頻繁。';
  }
  if (lower.includes('network request failed') || lower.includes('failed to fetch')) {
    return '網路連線失敗，請確認手機有網路。';
  }
  return `發生錯誤：\n${msg.slice(0, 200)}`;
}

export default function TranslateScreen() {
  const { selectedModel, userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);

  // --- 語言選擇 ---
  const [targetLang, setTargetLang] = useState<TargetLang>('thai');
  const langConfig = LANG_CONFIG[targetLang];

  // --- 工程師端（上半部：中翻外）狀態 ---
  const [engineerInput, setEngineerInput] = useState('');
  const [foreignResult, setForeignResult] = useState('');
  const [pronunciation, setPronunciation] = useState('');

  // --- 移工端（下半部：外翻中）狀態 ---
  const [workerInput, setWorkerInput] = useState('');
  const [chineseResult, setChineseResult] = useState('');

  // --- 系統共用狀態 ---
  const [isProcessing, setIsProcessing] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'none' | 'engineer' | 'worker'>('none');
  const [recording, setRecording] = useState<Audio.Recording | null>(null);

  // --- 動畫狀態 ---
  const pulseAnim = useRef(new Animated.Value(1)).current;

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
  }, [recordingMode]);

  // 切換語言時清除結果
  const switchLang = (lang: TargetLang) => {
    setTargetLang(lang);
    setForeignResult('');
    setPronunciation('');
    setChineseResult('');
    setEngineerInput('');
    setWorkerInput('');
  };

  const playAudio = async (text: string, language: string) => {
    if (!text || text.includes('翻譯失敗') || text.includes('聽不清楚')) return;
    try {
      await Audio.setAudioModeAsync({
        allowsRecordingIOS: false,
        playsInSilentModeIOS: true,
      });
      Speech.speak(text, { language, rate: 0.85, pitch: 1.0 });
    } catch (e) {
      console.log('Audio playback error', e);
    }
  };

  const startRecording = async (mode: 'engineer' | 'worker') => {
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (permission.status !== 'granted') {
        Alert.alert('需要權限', '請允許麥克風權限以使用語音紀錄。');
        return;
      }
      setRecordingMode(mode);
      await Audio.setAudioModeAsync({ allowsRecordingIOS: true, playsInSilentModeIOS: true });
      
      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      setRecording(recording);
    } catch (err) {
      console.error('Failed to start recording', err);
      Alert.alert('錄音失敗', '無法啟動麥克風');
      setRecordingMode('none');
    }
  };

  const stopRecordingAndTranslate = async () => {
    if (!recording) return;
    const currentMode = recordingMode;
    setIsProcessing(true);
    setRecordingMode('none');

    try {
      await recording.stopAndUnloadAsync();
      await Audio.setAudioModeAsync({ allowsRecordingIOS: false, playsInSilentModeIOS: true });
      const uri = recording.getURI();
      setRecording(null);
      if (!uri) throw new Error('沒有產生錄音檔');
      
      await processTranslation(currentMode as 'engineer' | 'worker', '', uri);
    } catch (err) {
      console.error('Translation error', err);
      Alert.alert('翻譯失敗', explainOpenAiError(err));
    } finally {
      setIsProcessing(false);
      setRecording(null);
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
      console.error('Translation error', err);
      Alert.alert('翻譯失敗', explainOpenAiError(err));
    } finally {
      setIsProcessing(false);
    }
  };

  const processTranslation = async (mode: 'engineer' | 'worker', text: string, audioUri?: string) => {
    if (!API_KEY || API_KEY.includes('請把這段文字換成你的')) {
      throw new Error('MISSING_API_KEY');
    }

    // 0. 讀取 App 內儲存的動態資料作為語音與翻譯的輔助字典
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

    let inputText = text;

    // 1. 如果有語音檔，先透過 Whisper API 進行語音轉文字
    if (audioUri) {
      const formData = new FormData();
      formData.append('file', {
        uri: audioUri,
        name: 'audio.m4a',
        type: 'audio/m4a'
      } as any);
      formData.append('model', 'whisper-1');
      const whisperPrompt = `${userVocabulary} ${WHISPER_PROMPT_VOCABULARY} ${dynamicContext}`.slice(0, 350);
      formData.append('prompt', whisperPrompt);
      
      const whisperRes = await fetch('https://api.openai.com/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${API_KEY}`,
        },
        body: formData,
      });

      const whisperData = await whisperRes.json();
      if (!whisperRes.ok) {
        throw new Error(whisperData.error?.message || `Whisper Error: ${whisperRes.status}`);
      }
      inputText = whisperData.text || '';
      
      // 即時顯示語音辨識結果，減少使用者的等待焦慮
      if (mode === 'engineer') {
        setEngineerInput(inputText + ' (翻譯中...)');
      } else {
        setWorkerInput(inputText + ' (翻譯中...)');
      }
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
  "pronunciation": "台灣人能直接跟著唸的中文諧音或羅馬拼音（標註聲調提示）"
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

    const chatRes = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify(reqBody)
    });

    const chatData = await chatRes.json();
    if (!chatRes.ok) {
      throw new Error(chatData.error?.message || `GPT Error: ${chatRes.status}`);
    }

    const jsonText = chatData.choices?.[0]?.message?.content || '{}';
    const responseData = extractJsonObject(jsonText);

    if (mode === 'engineer') {
      setForeignResult(responseData.translated || '翻譯失敗');
      setPronunciation(responseData.pronunciation || '');
      if (audioUri) {
        setEngineerInput(responseData.corrected_input || inputText || '（聽不清楚語音）');
      } else if (responseData.corrected_input) {
        setEngineerInput(responseData.corrected_input);
      }
    } else {
      setChineseResult(responseData.chinese || '翻譯失敗');
      if (audioUri) {
        setWorkerInput(responseData.corrected_input || inputText || '（聽不清楚語音）');
      } else if (responseData.corrected_input) {
        setWorkerInput(responseData.corrected_input);
      }
    }
  };

  const defaultWait = (lang: TargetLang) => {
    switch (lang) {
      case 'thai': return 'รอคำสั่ง (等待指令)';
      case 'vietnamese': return 'Chờ lệnh (等待指令)';
      case 'english': return 'Waiting for command...';
    }
  };

  return (
    <IosScreen>
      <IosNavBar title="現場翻譯對講機" showBorder={false} />
      
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.container}>

            {/* ===== 語言切換列 ===== */}
            <View style={styles.langSwitcher}>
              {(Object.keys(LANG_CONFIG) as TargetLang[]).map(lang => (
                <TouchableOpacity
                  key={lang}
                  style={[styles.langTab, targetLang === lang && styles.langTabActive]}
                  onPress={() => switchLang(lang)}
                >
                  <Text style={styles.langTabFlag}>{LANG_CONFIG[lang].flag}</Text>
                  <Text style={[styles.langTabText, targetLang === lang && styles.langTabTextActive]}>
                    {LANG_CONFIG[lang].label}
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
            
            {/* ================= 內容區：上下結果顯示 ================= */}
            <View style={{ flex: 1 }}>
              {/* 台灣工程師結果 */}
              <View style={[styles.engineerSection, { paddingBottom: 8 }]}>
                <Text style={styles.sectionTitleEng}>🇹🇼 台灣工程師 (說中文)</Text>
                <View style={styles.resultBoxEng}>
                  {isProcessing && recordingMode !== 'worker' && !recording ? (
                    <ActivityIndicator color={AppTheme.accentSoft} />
                  ) : (
                    <>
                      <Text style={styles.foreignResultText} selectable>{foreignResult || defaultWait(targetLang)}</Text>
                      {!!foreignResult && foreignResult !== '翻譯失敗' && (
                        <TouchableOpacity 
                          style={styles.pronunciationBox}
                          onPress={() => playAudio(foreignResult, langConfig.speechCode)}
                        >
                          <Ionicons name="volume-medium" size={16} color={AppTheme.accentSoft} />
                          <Text style={styles.pronunciationText} selectable>
                            {pronunciation || `點擊播放${langConfig.label}語音`}
                          </Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              </View>

              {/* 中間分隔線 */}
              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <View style={styles.dividerIcon}>
                  <Ionicons name="swap-vertical" size={18} color={AppTheme.accentSoft} />
                </View>
                <View style={styles.dividerLine} />
              </View>

              {/* 移工結果 */}
              <View style={[styles.workerSection, { paddingTop: 8, paddingBottom: 16 }]}>
                 <Text style={styles.sectionTitleWorker}>{langConfig.flag} {langConfig.nativeLabel}</Text>
                 <View style={styles.resultBoxWorker}>
                  {isProcessing && recordingMode !== 'engineer' && !recording ? (
                    <ActivityIndicator color={AppTheme.accentSoft} />
                  ) : (
                    <>
                      <TouchableOpacity onPress={() => playAudio(chineseResult, 'zh-TW')}>
                        <Text style={styles.chineseResultText} selectable>{chineseResult || '等待回報'}</Text>
                      </TouchableOpacity>
                      {!!chineseResult && chineseResult !== '翻譯失敗' && (
                        <TouchableOpacity 
                          style={styles.pronunciationBox}
                          onPress={() => playAudio(chineseResult, 'zh-TW')}
                        >
                          <Ionicons name="volume-medium" size={16} color={AppTheme.accentSoft} />
                          <Text style={styles.pronunciationText}>點擊播放中文語音</Text>
                        </TouchableOpacity>
                      )}
                    </>
                  )}
                </View>
              </View>
            </View>

            {/* ================= 底部輸入控制區 (鍵盤上方) ================= */}
            <View style={[styles.bottomControlArea, { paddingBottom: Math.max(bottomInset, 16) }]}>
              {/* 工程師輸入列 */}
              <View style={styles.inputRow}>
                <Text style={styles.flagLabel}>🇹🇼</Text>
                <TextInput
                  style={styles.textInputEng}
                  placeholder="輸入中文指令..."
                  placeholderTextColor="#6b5744"
                  value={engineerInput}
                  onChangeText={setEngineerInput}
                  onSubmitEditing={() => handleTextTranslation('engineer')}
                  returnKeyType="send"
                  editable={!isProcessing}
                />
                {recordingMode === 'engineer' ? (
                  <TouchableOpacity onPress={stopRecordingAndTranslate}>
                    <Animated.View style={[styles.micButtonActive, { transform: [{ scale: pulseAnim }] }]}>
                      <Ionicons name="stop" size={24} color={AppTheme.white} />
                    </Animated.View>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity 
                    style={styles.micButtonEng} 
                    onPress={() => startRecording('engineer')}
                    disabled={isProcessing}
                  >
                    <Ionicons name="mic" size={24} color={AppTheme.white} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity 
                  style={styles.sendButton} 
                  onPress={() => handleTextTranslation('engineer')}
                  disabled={isProcessing || !engineerInput.trim()}
                >
                  <Ionicons name="arrow-forward" size={20} color={AppTheme.white} />
                </TouchableOpacity>
              </View>

              {/* 移工輸入列 */}
              <View style={styles.inputRow}>
                <Text style={styles.flagLabel}>{langConfig.flag}</Text>
                <TextInput
                  style={styles.textInputWorker}
                  placeholder={langConfig.placeholder}
                  placeholderTextColor="#6b5744"
                  value={workerInput}
                  onChangeText={setWorkerInput}
                  onSubmitEditing={() => handleTextTranslation('worker')}
                  returnKeyType="send"
                  editable={!isProcessing}
                />
                {recordingMode === 'worker' ? (
                  <TouchableOpacity onPress={stopRecordingAndTranslate}>
                    <Animated.View style={[styles.micButtonActive, { transform: [{ scale: pulseAnim }] }]}>
                      <Ionicons name="stop" size={24} color={AppTheme.white} />
                    </Animated.View>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity 
                    style={styles.micButtonWorker} 
                    onPress={() => startRecording('worker')}
                    disabled={isProcessing}
                  >
                    <Ionicons name="mic" size={24} color={AppTheme.white} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity 
                  style={styles.sendButton} 
                  onPress={() => handleTextTranslation('worker')}
                  disabled={isProcessing || !workerInput.trim()}
                >
                  <Ionicons name="arrow-forward" size={20} color={AppTheme.white} />
                </TouchableOpacity>
              </View>
            </View>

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

  // --- 語言切換列 ---
  langSwitcher: {
    flexDirection: 'row',
    backgroundColor: AppTheme.surface,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 8,
  },
  langTab: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: 'transparent',
    gap: 6,
  },
  langTabActive: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: 'rgba(224, 178, 122, 0.12)',
  },
  langTabFlag: {
    fontSize: 18,
  },
  langTabText: {
    fontSize: 14,
    fontWeight: '600',
    color: AppTheme.textMuted,
  },
  langTabTextActive: {
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },

  // --- 工程師端樣式 ---
  engineerSection: {
    flex: 1,
    backgroundColor: AppTheme.surface,
    padding: 16,
    justifyContent: 'center',
  },
  sectionTitleEng: {
    color: AppTheme.accentSoft,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },
  bottomControlArea: {
    backgroundColor: AppTheme.bg,
    borderTopWidth: 1,
    borderTopColor: AppTheme.borderSoft,
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 12,
  },
  flagLabel: {
    fontSize: 22,
    marginRight: 4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  textInputEng: {
    flex: 1,
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    color: AppTheme.text,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  micButtonEng: {
    backgroundColor: AppTheme.danger,
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: AppTheme.danger,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
  },
  micButtonActive: {
    backgroundColor: '#FF3B30',
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: AppTheme.white,
  },
  sendButton: {
    backgroundColor: AppTheme.accentStrong,
    width: 46,
    height: 46,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resultBoxEng: {
    flex: 1,
    backgroundColor: AppTheme.card,
    borderRadius: 16,
    padding: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  foreignResultText: {
    color: AppTheme.text,
    fontSize: 28,
    fontWeight: 'bold',
    textAlign: 'center',
    marginBottom: 12,
  },
  pronunciationBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(224, 178, 122, 0.15)',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    gap: 8,
  },
  pronunciationText: {
    color: AppTheme.accentSoft,
    fontSize: 15,
    fontWeight: '600',
  },

  // --- 分隔線 ---
  divider: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    paddingVertical: 4,
    paddingHorizontal: 12,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: AppTheme.border,
  },
  dividerIcon: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: AppTheme.card,
    justifyContent: 'center',
    alignItems: 'center',
    marginHorizontal: 10,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },

  // --- 移工端樣式 ---
  workerSection: {
    flex: 1,
    backgroundColor: AppTheme.surface,
    padding: 16,
    justifyContent: 'center',
  },
  sectionTitleWorker: {
    color: AppTheme.textSecondary,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 10,
  },
  textInputWorker: {
    flex: 1,
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    color: AppTheme.text,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontSize: 16,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  micButtonWorker: {
    backgroundColor: '#4a7fb5',
    width: 46,
    height: 46,
    borderRadius: 23,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#4a7fb5',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 4,
  },
  resultBoxWorker: {
    flex: 1,
    backgroundColor: AppTheme.card,
    borderRadius: 16,
    padding: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  chineseResultText: {
    color: AppTheme.text,
    fontSize: 26,
    fontWeight: 'bold',
    textAlign: 'center',
    lineHeight: 38,
    marginBottom: 12,
  },
});