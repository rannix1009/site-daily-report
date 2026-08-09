import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Audio } from 'expo-av';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useRef, useState } from 'react';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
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
} from 'react-native';

import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';

const API_KEY = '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';
const STORAGE_KEY = '@voice_logs_history';

interface VoiceLog {
  id: string;
  timestamp: number;
  originalText: string;
  polishedText: string;
  tags?: string[];
}

const TAG_COLORS: Record<string, string> = {
  '缺失': AppTheme.error,
  '待辦': AppTheme.warning,
  '重要': AppTheme.accentDeep,
  '紀錄': AppTheme.success,
  '備忘': AppTheme.textDim,
};

const AVAILABLE_TAGS = ['缺失', '待辦', '重要', '紀錄', '備忘'];

export default function VoiceLogScreen() {
  const { selectedModel, userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const [logs, setLogs] = useState<VoiceLog[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [manualInput, setManualInput] = useState('');

  // 狀態管理
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [filterTag, setFilterTag] = useState<string>('全部');
  
  // 底部新增輸入列：單選標籤
  const [selectedInputTag, setSelectedInputTag] = useState<string | null>(null);

  // 補充語音專用 (使用 useRef 避免閉包狀態過期)
  const appendLogIdRef = useRef<string | null>(null);

  // 動畫狀態
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    loadLogs();
  }, []);

  useEffect(() => {
    if (isRecording) {
      Animated.loop(
        Animated.parallel([
          Animated.sequence([
            Animated.timing(pulseAnim, {
              toValue: 1.25,
              duration: 500,
              useNativeDriver: true,
            }),
            Animated.timing(pulseAnim, {
              toValue: 1,
              duration: 500,
              useNativeDriver: true,
            }),
          ]),
          Animated.sequence([
            Animated.timing(opacityAnim, {
              toValue: 0.6,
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
  }, [isRecording]);

  const loadLogs = async () => {
    try {
      const data = await AsyncStorage.getItem(STORAGE_KEY);
      if (data) setLogs(JSON.parse(data));
    } catch (e) {
      console.log('Failed to load logs', e);
    }
  };

  const saveLogs = async (newLogs: VoiceLog[]) => {
    setLogs(newLogs);
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newLogs));
    } catch (e) {
      console.log('Failed to save logs', e);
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

  const toggleAll = () => {
    if (expandedIds.size > 0) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(logs.map(l => l.id)));
    }
  };

  const toggleInputTag = (tag: string) => {
    setSelectedInputTag(prev => prev === tag ? null : tag);
  };

  const updateLogTag = (id: string, newTag: string) => {
    const updatedLogs = logs.map(l => {
      if (l.id === id) {
        return { ...l, tags: [newTag] };
      }
      return l;
    });
    saveLogs(updatedLogs);
  };

  const startRecording = async (appendLogId?: string) => {
    try {
      const permission = await Audio.requestPermissionsAsync();
      if (permission.status !== 'granted') {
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
    setIsProcessing(true);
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

      await processAudio(uri);
    } catch (err) {
      console.log('錄音處理失敗', err);
      Alert.alert('處理失敗', String((err as any)?.message || err));
      appendLogIdRef.current = null;
    } finally {
      setIsProcessing(false);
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
      // 不發送 API，直接丟棄
    } catch (err) {
      console.log('取消錄音時發生錯誤', err);
    }
  };

  const handleManualSubmit = async () => {
    if (!manualInput.trim()) return;
    Keyboard.dismiss();
    setIsProcessing(true);
    appendLogIdRef.current = null;
    try {
      await processText(manualInput);
      setManualInput('');
    } catch (err) {
      Alert.alert('處理失敗', String((err as any)?.message || err));
    } finally {
      setIsProcessing(false);
    }
  };

  const processAudio = async (audioUri: string) => {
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
    
    const originalText = whisperData.text || '';
    if (!originalText.trim()) {
      Alert.alert('無法辨識', '沒有聽清楚語音內容，請再試一次。');
      appendLogIdRef.current = null;
      return;
    }
    
    await processText(originalText, dynamicContext);
  };

  const processText = async (text: string, dynamicContextStr?: string) => {
    const targetLogId = appendLogIdRef.current;
    const isAppending = !!targetLogId;
    let targetLog: VoiceLog | undefined;
    setLogs(currentLogs => {
      targetLog = currentLogs.find(l => l.id === targetLogId);
      return currentLogs;
    });

    // 取得動態詞庫（如果是純文字輸入，可能尚未獲取）
    let dynamicContext = dynamicContextStr || "";
    if (!dynamicContextStr) {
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
      } catch (e) {}
    }

    const vocabPrompt = (userVocabulary || dynamicContext) 
      ? `\n【重點提醒：工地專有名詞庫】：\n${userVocabulary} ${dynamicContext}\n潤飾與改寫時請務必優先參照上述專有名詞庫，確保工地術語的精確度。\n` 
      : '';

    let prompt = '';

    if (isAppending && targetLog) {
      prompt = `你是一個專業的台灣營造工程助理。使用者想要為【原有的工地紀錄】補充一段新的語音或文字內容。
請將「原有內容」與「新補充內容」融合，重新改寫成一篇語意連貫、精確專業、條理分明的完整日誌。
保留兩者的原意與細節，確保適合放入正式報表或 LINE 回報。
${vocabPrompt}
【原有內容】：
"${targetLog.polishedText}"

【新補充內容】：
"${text}"

【自動分類標籤】：
請根據合併後的新內容，重新判斷最適合的 1 個標籤回傳（缺失、待辦、重要、紀錄、備忘）。

【輸出格式】請嚴格回傳 JSON 物件：
{
  "polished": "融合與潤飾後的完整專業文字",
  "tags": ["標籤名稱"]
}`;
    } else {
      prompt = `你是一個專業的台灣營造工程助理。請將以下語音辨識或手寫輸入的口語內容，重新潤飾、校正錯字，並整理成精確、專業、條理分明的工地紀錄文字。保留原意但使其適合放入正式報表或 LINE 回報。
如果涉及：預埋件、打膠、單元安裝、試水、滿銲、收邊版、塔樓 等工地專有名詞，請確保用詞正確。
${vocabPrompt}

【自動分類標籤】：
請根據語意自動判斷這段文字屬於什麼類別，並從下列標籤中選擇最適合的 1 個標籤回傳：
- 缺失 (如果有提到損壞、錯誤、不合、漏水等異常)
- 待辦 (如果有提到稍後要、記得去、提醒、需處理)
- 重要 (涉及安全、嚴重進度落後、特別提醒)
- 紀錄 (一般現場進度、現況回報)
- 備忘 (隨手筆記或雜項)

【原始內容】：
"${text}"

【輸出格式】請嚴格回傳 JSON 物件：
{
  "polished": "潤飾與校正後的專業文字",
  "tags": ["標籤名稱"]
}`;
    }

    const reqBody: any = {
      model: selectedModel,
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' }
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      reqBody.temperature = 0.3;
    }

    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`,
      },
      body: JSON.stringify(reqBody)
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error?.message || 'OpenAI API 錯誤');
    }

    const content = data.choices?.[0]?.message?.content || '{}';
    const cleaned = content.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleaned);

    let finalTags = Array.isArray(parsed.tags) ? parsed.tags : ['紀錄'];

    if (isAppending && targetLog) {
      const mergedText = `${targetLog.originalText}\n[補充用語音]: ${text}`;
      const updatedLog = {
        ...targetLog,
        originalText: mergedText,
        polishedText: parsed.polished || targetLog.polishedText,
        tags: finalTags.length > 0 ? [finalTags[0]] : ['紀錄'],
      };
      
      setLogs(prev => {
        const next = prev.map(l => l.id === targetLogId ? updatedLog : l);
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
      appendLogIdRef.current = null;
    } else {
      if (selectedInputTag) {
        finalTags = [selectedInputTag];
      } else {
        finalTags = finalTags.length > 0 ? [finalTags[0]] : ['紀錄'];
      }

      const newId = Date.now().toString();
      const newLog: VoiceLog = {
        id: newId,
        timestamp: Date.now(),
        originalText: text,
        polishedText: parsed.polished || text,
        tags: finalTags,
      };

      setExpandedIds(prev => new Set([...prev, newId]));
      setSelectedInputTag(null);
      appendLogIdRef.current = null;
      
      setLogs(prev => {
        const next = [newLog, ...prev];
        AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
        return next;
      });
    }
  };

  const deleteLog = (id: string) => {
    Alert.alert('刪除確認', '確定要刪除這筆紀錄嗎？', [
      { text: '取消', style: 'cancel' },
      { text: '刪除', style: 'destructive', onPress: () => {
        setLogs(prev => {
          const next = prev.filter(l => l.id !== id);
          AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next)).catch(() => {});
          return next;
        });
        setExpandedIds(prev => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }}
    ]);
  };

  const copyLog = async (text: string) => {
    await Clipboard.setStringAsync(text);
    Alert.alert('已複製', '已複製校正後的紀錄。');
  };

  const renderLogItem = ({ item }: { item: VoiceLog }) => {
    const d = new Date(item.timestamp);
    const timeStr = `${d.getMonth() + 1}/${d.getDate()} ${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`;
    const isExpanded = expandedIds.has(item.id);
    const itemTag = item.tags && item.tags.length > 0 ? item.tags[0] : '紀錄';

    const isAppendingThis = isRecording && appendLogIdRef.current === item.id;

    return (
      <View style={[styles.logCard, isAppendingThis && styles.logCardAppending]}>
        <TouchableOpacity style={styles.logHeader} onPress={() => toggleExpand(item.id)} activeOpacity={0.7}>
          <View style={styles.logHeaderLeft}>
            <Text style={styles.logTime}>{timeStr}</Text>
            <View style={styles.tagsContainer}>
              <View style={[styles.tagPill, { backgroundColor: TAG_COLORS[itemTag] || AppTheme.accentSoft }]}>
                <Text style={styles.tagText}>{itemTag}</Text>
              </View>
            </View>
          </View>
          <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={20} color={AppTheme.textDim} />
        </TouchableOpacity>
        
        {!isExpanded && (
          <Text style={styles.previewText} numberOfLines={1}>
            {item.polishedText}
          </Text>
        )}

        {isExpanded && (
          <View style={styles.expandedContent}>
            {/* 編輯標籤列 */}
            <View style={styles.editTagSection}>
              <Text style={styles.editTagLabel}>變更標籤：</Text>
              <View style={styles.editTagRow}>
                {AVAILABLE_TAGS.map(t => {
                  const isActive = t === itemTag;
                  return (
                    <TouchableOpacity
                      key={t}
                      style={[styles.editTagChip, isActive && { backgroundColor: TAG_COLORS[t] || AppTheme.accentSoft, borderColor: TAG_COLORS[t] || AppTheme.accentSoft }]}
                      onPress={() => updateLogTag(item.id, t)}
                    >
                      <Text style={[styles.editTagText, isActive && { color: AppTheme.white }]}>{t}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            <View style={styles.originalSection}>
              <Text style={styles.originalLabel}>🎙️ 原始辨識</Text>
              <Text style={styles.originalText}>{item.originalText}</Text>
            </View>

            <View style={styles.polishedSection}>
              <Text style={styles.polishedLabel}>✨ AI 校正</Text>
              <Text style={styles.polishedText} selectable>{item.polishedText}</Text>
            </View>
            
            <View style={styles.logActions}>
              <TouchableOpacity onPress={() => copyLog(item.polishedText)} style={styles.actionBtn}>
                <Ionicons name="copy-outline" size={16} color={AppTheme.accentSoft} />
                <Text style={styles.actionBtnText}>複製</Text>
              </TouchableOpacity>
              
              <TouchableOpacity onPress={() => deleteLog(item.id)} style={[styles.actionBtn, styles.actionBtnErrorSolid]}>
                <Ionicons name="trash-outline" size={16} color={AppTheme.white} />
                <Text style={styles.actionBtnTextErrorSolid}>刪除</Text>
              </TouchableOpacity>

              <View style={{ flex: 1 }} />
              
              {isAppendingThis && (
                <TouchableOpacity onPress={cancelRecording} style={styles.actionBtnCancel}>
                  <Ionicons name="close" size={16} color={AppTheme.textSecondary} />
                  <Text style={styles.actionBtnTextCancel}>取消</Text>
                </TouchableOpacity>
              )}

              <TouchableOpacity
                onPress={() => isAppendingThis ? stopRecordingAndProcess() : startRecording(item.id)}
                disabled={isProcessing && !isAppendingThis}
              >
                <Animated.View style={[
                  styles.actionBtn, 
                  styles.actionBtnAppend, 
                  isAppendingThis && styles.actionBtnAppending,
                  isAppendingThis && { transform: [{ scale: pulseAnim }], opacity: opacityAnim }
                ]}>
                  <Ionicons name={isAppendingThis ? 'checkmark' : 'mic'} size={16} color={isAppendingThis ? AppTheme.white : AppTheme.accentSoft} />
                  <Text style={[styles.actionBtnText, isAppendingThis && { color: AppTheme.white }]}>
                    {isAppendingThis ? '完成' : '補充語音'}
                  </Text>
                </Animated.View>
              </TouchableOpacity>
            </View>
          </View>
        )}
      </View>
    );
  };

  const filteredLogs = filterTag === '全部' ? logs : logs.filter(log => log.tags?.includes(filterTag));

  return (
    <IosScreen>
      <IosNavBar 
        title="AI 語音日誌" 
        right={
          logs.length > 0 ? (
            <IosNavIconButton onPress={toggleAll}>
              <Ionicons name={expandedIds.size > 0 ? 'contract-outline' : 'expand-outline'} size={22} color={AppTheme.accentSoft} />
            </IosNavIconButton>
          ) : null
        }
      />

      {/* 頂部過濾列 */}
      <View style={styles.filterBarContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterBar}>
          {['全部', ...AVAILABLE_TAGS].map(tag => (
            <TouchableOpacity
              key={tag}
              style={[styles.filterChip, filterTag === tag && styles.filterChipActive]}
              onPress={() => setFilterTag(tag)}
            >
              <Text style={[styles.filterChipText, filterTag === tag && styles.filterChipTextActive]}>{tag}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>

      <View style={styles.container}>
        {filteredLogs.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="mic-outline" size={48} color={AppTheme.border} />
            <Text style={styles.emptyText}>
              {filterTag === '全部' ? '點擊下方麥克風，開始用語音紀錄工地日誌！' : `目前沒有【${filterTag}】標籤的紀錄`}
            </Text>
          </View>
        ) : (
          <FlatList
            data={filteredLogs}
            keyExtractor={(item) => item.id}
            renderItem={renderLogItem}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
          />
        )}
      </View>

      {/* 當正在對單一項目補充語音時，隱藏底部的全域輸入列，讓畫面保持專注 */}
      {!appendLogIdRef.current && (
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.bottomBar, { paddingBottom: Math.max(bottomInset, 16) }]}>
            
            {/* 底部輸入標籤單選列 */}
            {!isProcessing && (
              <View style={styles.inputTagsContainer}>
                <Text style={styles.inputTagsLabel}>指定標籤：</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.inputTagsScroll}>
                  {AVAILABLE_TAGS.map(tag => {
                    const isSelected = selectedInputTag === tag;
                    const tagColor = TAG_COLORS[tag] || AppTheme.accentSoft;
                    return (
                      <TouchableOpacity
                        key={tag}
                        style={[styles.inputTagChip, isSelected && { backgroundColor: tagColor, borderColor: tagColor }]}
                        onPress={() => toggleInputTag(tag)}
                      >
                        <Text style={[styles.inputTagChipText, isSelected && { color: AppTheme.white }]}>{tag}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </View>
            )}

            {isProcessing ? (
              <View style={styles.processingContainer}>
                <ActivityIndicator color={AppTheme.accentStrong} />
                <Text style={styles.processingText}>AI 處理中...</Text>
              </View>
            ) : (
              <View style={styles.inputRow}>
                {isRecording ? (
                  // 當全域錄音時，隱藏輸入框，顯示取消按鈕與巨大的停止按鈕
                  <View style={styles.recordingActionsRow}>
                    <TouchableOpacity onPress={cancelRecording} style={styles.globalCancelBtn}>
                      <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
                      <Text style={styles.globalCancelText}>取消錄音</Text>
                    </TouchableOpacity>
                    <View style={{ flex: 1 }} />
                  </View>
                ) : (
                  <View style={styles.inputWrapper}>
                    <TextInput
                      style={styles.input}
                      placeholder="可手動輸入補充..."
                      placeholderTextColor={AppTheme.textDim}
                      value={manualInput}
                      onChangeText={setManualInput}
                      multiline
                      maxLength={500}
                    />
                    {manualInput.length > 0 && (
                      <TouchableOpacity onPress={handleManualSubmit} style={styles.submitBtn}>
                        <Ionicons name="send" size={18} color={AppTheme.white} />
                      </TouchableOpacity>
                    )}
                  </View>
                )}

                <View style={styles.recordBtnContainer}>
                  {isRecording ? (
                    <TouchableOpacity onPress={() => stopRecordingAndProcess()} activeOpacity={0.8}>
                      <Animated.View style={[styles.recordBtnActive, { transform: [{ scale: pulseAnim }], opacity: opacityAnim }]}>
                        <Ionicons name="checkmark" size={28} color={AppTheme.white} />
                      </Animated.View>
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity onPress={() => startRecording()} style={styles.recordBtnIdle}>
                      <Ionicons name="mic" size={28} color={AppTheme.white} />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
            )}
          </View>
        </KeyboardAvoidingView>
      )}
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  filterBarContainer: {
    backgroundColor: AppTheme.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  filterBar: {
    paddingHorizontal: 16,
    paddingVertical: 10,
    gap: 8,
  },
  filterChip: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  filterChipActive: {
    backgroundColor: AppTheme.accentSoft,
    borderColor: AppTheme.accentSoft,
  },
  filterChipText: {
    fontSize: 13,
    color: AppTheme.textSecondary,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: AppTheme.white,
    fontWeight: '700',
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
    padding: 16,
    paddingBottom: 24,
    gap: 12,
  },
  logCard: {
    backgroundColor: AppTheme.card,
    borderRadius: 16,
    padding: 12,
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
    gap: 8,
  },
  logTime: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '600',
  },
  tagsContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  tagPill: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  tagText: {
    color: AppTheme.white,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  previewText: {
    marginTop: 8,
    fontSize: 14,
    color: AppTheme.textSecondary,
    lineHeight: 20,
  },
  expandedContent: {
    marginTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.borderSoft,
    paddingTop: 12,
  },
  editTagSection: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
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
    fontSize: 11,
    fontWeight: '600',
    color: AppTheme.textSecondary,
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
  originalText: {
    fontSize: 14,
    color: AppTheme.textMuted,
    lineHeight: 20,
  },
  polishedSection: {
    backgroundColor: AppTheme.bg,
    borderRadius: 12,
    padding: 10,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    marginBottom: 12,
  },
  polishedLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: AppTheme.accentSoft,
    marginBottom: 4,
  },
  polishedText: {
    fontSize: 16,
    color: AppTheme.text,
    lineHeight: 24,
    fontWeight: '500',
  },
  logActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnAppend: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.accentSoft + '10',
  },
  actionBtnAppending: {
    backgroundColor: AppTheme.error,
    borderColor: AppTheme.error,
  },
  actionBtnText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.accentSoft,
  },
  actionBtnErrorSolid: {
    backgroundColor: AppTheme.error,
    borderColor: AppTheme.error,
  },
  actionBtnTextErrorSolid: {
    fontSize: 12,
    fontWeight: '700',
    color: AppTheme.white,
  },
  actionBtnCancel: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    gap: 4,
  },
  actionBtnTextCancel: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  bottomBar: {
    backgroundColor: AppTheme.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
    paddingHorizontal: 16,
    paddingTop: 8,
    flexDirection: 'column',
    gap: 8,
  },
  inputTagsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  inputTagsLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textDim,
    marginRight: 4,
  },
  inputTagsScroll: {
    gap: 6,
    paddingVertical: 4,
  },
  inputTagChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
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
    gap: 12,
  },
  inputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderRadius: 24,
    paddingHorizontal: 16,
    minHeight: 48,
    maxHeight: 120,
    marginBottom: 4,
  },
  input: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 16,
    paddingVertical: 12,
    paddingTop: Platform.OS === 'ios' ? 14 : 12,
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
  recordBtnContainer: {
    width: 56,
    height: 56,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 0,
  },
  recordBtnIdle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: AppTheme.accentStrong,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: AppTheme.black,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 5,
  },
  recordBtnActive: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: AppTheme.error,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: AppTheme.error,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 8,
  },
  recordingActionsRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 8,
  },
  globalCancelBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.bg,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    gap: 8,
  },
  globalCancelText: {
    fontSize: 16,
    fontWeight: '700',
    color: AppTheme.textSecondary,
  },
  processingContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    height: 48,
    gap: 12,
    marginBottom: 4,
  },
  processingText: {
    color: AppTheme.accentSoft,
    fontSize: 15,
    fontWeight: '600',
  },
});
