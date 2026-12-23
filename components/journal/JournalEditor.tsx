import { Ionicons } from '@expo/vector-icons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Keyboard, Platform, Pressable, ScrollView, Share, StyleSheet, Text,
  TextInput, View,
} from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReportQuickFill } from '@/components/daily-report/quick-fill';
import { DateStripCalendarModal } from '@/components/site/ReportDateStrip';
import { AppTheme } from '@/constants/app-theme';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { useGlobalContext } from '@/context/GlobalContext';
import { useKeyboardDockStyle } from '@/hooks/use-keyboard-dock-style';
import { askAiConsent } from '@/lib/aiConsent';
import { fetchAiChat } from '@/lib/aiProxy';
import { recordingMs, transcribeAiAudioFile } from '@/lib/aiTranscription';
import {
  keepJournalRecording, loadJournalRecordings, removeJournalRecordings, removeJournalRecordingsOf, type JournalRecording,
} from '@/lib/journalRecordings';
import { deleteMemoJournal, saveMemoJournal } from '@/lib/memoJournalStorage';
import {
  countJournalChars, defaultJournalTitle, fillJournalRecording, formatJournalDate, insertJournalText, journalRecordingMarker,
  journalTitle, MEMO_JOURNAL_MAX_LENGTH, parseOrganizedJournal, removeJournalMarker, type MemoJournal,
} from '@/lib/memoJournalText';
import { showToast } from '@/lib/toast';
import { isProLimitError } from '@/lib/proUpsell';

/** 生成施工日報時一次最多帶幾個字（交給 AI 填入的上限） */
export const JOURNAL_REPORT_LIMIT = 6000;

type Status = 'idle' | 'recording' | 'transcribing' | 'organizing';
type Draft = Pick<MemoJournal, 'title' | 'date' | 'body'>;

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}
function confirm(title: string, message: string, action: string, destructive = false) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n' + message));
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: action, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}
/** 沒網路、網路太慢這類「等一下再試就會好」的錯誤 */
function isNetworkError(error: unknown) {
  const lower = String((error as Error)?.message || error || '').toLowerCase();
  return (error as Error)?.name === 'AbortError' || lower.includes('network') || lower.includes('failed to fetch')
    || lower.includes('timed out') || lower.includes('timeout') || lower.includes('504') || lower.includes('aborted');
}
/** 錄音裡沒有聽到任何話（再試也一樣） */
function isEmptyTranscript(error: unknown) {
  return String((error as Error)?.message || error || '').includes('沒有辨識到文字');
}
function explainAiError(error: unknown) {
  const message = String((error as Error)?.message || error || '');
  const lower = message.toLowerCase();
  if (lower.includes('network request failed') || lower.includes('failed to fetch')) return '網路連線失敗，請確認手機網路後再試。';
  if ((error as Error)?.name === 'AbortError' || lower.includes('aborted')) return '網路太慢，等了很久都沒有回應。';
  if (lower.includes('429') || lower.includes('quota')) return 'AI 使用量太多，請稍後再試。';
  if (lower.includes('504') || lower.includes('timed out')) return 'AI 回應太慢，請稍後再試。你的內容都還在。';
  return message || 'AI 處理失敗，請稍後再試。';
}

const ORGANIZE_PROMPT = [
  '你是營造工地的備忘錄整理助理。使用者會給你一整天隨手記下的內容（可能是語音轉成的文字），請整理成清楚好讀的備忘錄：',
  '1. 修正錯字、刪除口語贅詞（例如「然後」「那個」「就是」），語句通順，但保持原本的意思。',
  '2. 依時間或主題分段，每段用「【】」寫一個簡短的小標題；同一段裡的多件事，用「・」開頭一行一件。',
  '3. 一定要保留所有日期、時間、樓層、區域、數量、編號、人名、廠商名稱和金額。',
  '4. 需要追蹤或還沒完成的事，另外整理到最後的「【待辦事項】」段落；沒有就不要寫這段。',
  '5. 不可以加入原文沒有的事實，不要寫結語、建議或評論。',
  '6. 不要使用 Markdown 符號（#、*、-）。',
  '另外幫這篇取一個 16 個字以內的名稱，點出今天的重點（例如「C1 15F 吊裝與二級查驗」）。',
  '只回傳 JSON：{"title":"名稱","text":"整理後的全文"}',
].join('\n');

function ToolButton({ icon, label, onPress, disabled, active }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; disabled?: boolean; active?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} aria-disabled={disabled} disabled={disabled}
    onPress={onPress} style={({ pressed }) => [styles.tool, active && styles.toolActive, pressed && styles.pressed, disabled && styles.disabled]}>
    <Ionicons name={icon} size={21} color={active ? AppTheme.white : AppTheme.accentSoft} />
    {/* 6 顆按鈕（打字時多一顆「收起鍵盤」）或戶外大字時，字自動縮小一點放進按鈕，不會變成「語音…」 */}
    <Text style={[styles.toolText, active && styles.toolTextActive]} numberOfLines={1}
      adjustsFontSizeToFit minimumFontScale={0.7}>{label}</Text>
  </Pressable>;
}

/**
 * 一整篇的備忘錄：上面改名稱和日期，中間自由打字，下面可以語音輸入、AI 整理、生成施工日報。
 * 打字時每隔一下會自動儲存，也可以按右上角「儲存」。
 */
export function JournalEditor({ journal, onClose, onSaved, onMakeReport }: {
  journal: MemoJournal;
  onClose: () => void;
  /** 存檔或刪除後，最新的清單 */
  onSaved: (list: MemoJournal[]) => void;
  /** 存好之後，帶著內容去施工日報（AI 填入） */
  onMakeReport: (journal: MemoJournal) => void;
}) {
  const insets = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();
  const { selectedModel, userVocabulary } = useGlobalContext();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const [title, setTitle] = useState(journal.title);
  const [date, setDate] = useState(journal.date);
  const [body, setBody] = useState(journal.body);
  const [saved, setSaved] = useState<Draft>({ title: journal.title, date: journal.date, body: journal.body });
  const [status, setStatus] = useState<Status>('idle');
  /** 沒網路時先存起來、還沒轉成文字的錄音 */
  const [pending, setPending] = useState<JournalRecording[]>([]);
  /** 「全部轉成文字」進行到第幾段 */
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [aiResult, setAiResult] = useState<{ title: string; text: string } | null>(null);
  const [undo, setUndo] = useState<Draft | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);
  /** 名稱或內文正在輸入（鍵盤打開）時，工具列多一顆「收起鍵盤」 */
  const [typing, setTyping] = useState(false);
  /**
   * 還沒在打字時滑動內文：滑動的這段時間先不能點進去打字。
   * 不然手指放開時，iPhone 會把這次滑動當成「點一下」，鍵盤就自己跳出來。
   */
  const [scrolling, setScrolling] = useState(false);
  const touching = useRef(false);
  const scrollStop = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quickFill = useReportQuickFill();
  useEffect(() => () => { if (scrollStop.current) clearTimeout(scrollStop.current); }, []);

  const bodyInput = useRef<TextInput>(null);
  const cursor = useRef<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const latest = useRef<Draft>({ title, date, body });
  latest.current = { title, date, body };
  const savedRef = useRef(saved);
  savedRef.current = saved;
  const statusRef = useRef(status);
  statusRef.current = status;
  const exists = useRef(Boolean(journal.body || journal.title));
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  /** 這段錄音是幾點開始說的（記號上顯示這個時間） */
  const recordedAt = useRef(new Date());
  /** 正在刪除這篇：不要再把錄音存起來 */
  const discarding = useRef(false);

  useEffect(() => {
    let active = true;
    loadJournalRecordings(journal.id).then(list => { if (active) setPending(list); })
      .catch(error => console.warn('讀取待轉文字的錄音失敗', error));
    return () => { active = false; };
  }, [journal.id]);

  const dirty = title !== saved.title || date !== saved.date || body !== saved.body;
  // 新的一篇還沒寫東西時，不要顯示「已儲存」
  const showSaved = !dirty && exists.current;
  const busy = status === 'transcribing' || status === 'organizing';

  /* ---------- 儲存 ---------- */
  const save = useCallback(async () => {
    const draft = latest.current;
    const last = savedRef.current;
    if (draft.title === last.title && draft.date === last.date && draft.body === last.body) return true;
    // 新的一篇還是空白就不存，免得清單多一篇空的
    if (!exists.current && !draft.body.trim() && !draft.title.trim()) return true;
    try {
      const list = await saveMemoJournal({ ...journal, ...draft, updatedAt: Date.now() });
      exists.current = true;
      setSaved(draft);
      onSaved(list);
      return true;
    } catch (error) {
      notify('儲存失敗', String((error as Error)?.message || error) || '請再試一次。');
      return false;
    }
  }, [journal, onSaved]);

  // 停止打字 1.5 秒後自動儲存
  useEffect(() => {
    if (!dirty) return;
    const timer = setTimeout(() => { void save(); }, 1500);
    return () => clearTimeout(timer);
  }, [dirty, title, date, body, save]);
  // App 切到背景、或畫面關掉時，馬上存
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') void save(); });
    return () => { listener.remove(); void save(); };
  }, [save]);

  const stopAll = useCallback(async () => {
    controller.current?.abort();
    controller.current = null;
    if (statusRef.current === 'recording') {
      await recorder.stop().catch(() => {});
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
    setStatus('idle');
  }, [recorder]);

  const close = useCallback(async () => {
    Keyboard.dismiss();
    await stopAll();
    if (await save()) onClose();
  }, [onClose, save, stopAll]);
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { void close(); return true; });
    return () => sub.remove();
  }, [close]);

  const pressSave = async () => {
    Keyboard.dismiss();
    if (!body.trim() && !title.trim()) {
      notify('還沒有內容', '先寫一些內容再儲存。');
      return;
    }
    exists.current = true;
    if (await save()) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  };

  // 新的一篇：直接把游標放在內文，可以馬上打字
  useEffect(() => {
    if (exists.current) return;
    const timer = setTimeout(() => bodyInput.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, []);

  /* ---------- 語音輸入 ---------- */
  const putText = (text: string) => {
    const next = insertJournalText(latest.current.body, text, cursor.current);
    setBody(next.body.slice(0, MEMO_JOURNAL_MAX_LENGTH));
    cursor.current = next.cursor;
  };
  const speechPrompt = () => `${userVocabulary || ''}、${WHISPER_PROMPT_VOCABULARY}`;
  /** 錄音先存進手機，文字裡放一個記號，有網路時再轉成文字放回記號的位置 */
  const keepForLater = async (uri: string) => {
    const marker = journalRecordingMarker(recordedAt.current, [latest.current.body, ...pendingRef.current.map(item => item.marker)]);
    const kept = await keepJournalRecording(uri, journal.id, marker);
    setPending(list => [...list, kept]);
    putText(marker);
  };
  const transcribe = async (uri: string, durationMs?: number) => {
    setStatus('transcribing');
    const job = new AbortController();
    controller.current = job;
    try {
      const transcript = await transcribeAiAudioFile({
        feature: 'journalSpeech', durationMs, uri, uploadName: 'memo-journal.m4a', language: 'zh', prompt: speechPrompt(), signal: job.signal,
      });
      if (discarding.current) return;
      if (transcript.trim()) putText(transcript);
      else notify('沒有聽到內容', '這段錄音沒有辨識出文字，請靠近手機再說一次。');
    } catch (error) {
      if (discarding.current) return;
      if (isEmptyTranscript(error)) {
        notify('沒有聽到內容', '這段錄音沒有辨識出文字，請靠近手機再說一次。');
        return;
      }
      // 沒網路、太慢、或按了「晚點再轉」：錄音存起來，不會不見
      try {
        await keepForLater(uri);
      } catch (keepError) {
        notify('錄音沒有存好', String((keepError as Error)?.message || keepError) || '請再錄一次。');
        return;
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      // 沒網路就不跳視窗（下方會顯示「等網路轉成文字」），其他問題才提醒
      // 用完免費額度時已經顯示過說明，不再跳錯誤視窗
      if (!job.signal.aborted && !isNetworkError(error) && !isProLimitError(error)) {
        notify('語音轉文字失敗', explainAiError(error) + '\n\n錄音已經存好，之後按「全部轉成文字」再試。');
      }
    } finally {
      if (controller.current === job) controller.current = null;
      setStatus(current => current === 'transcribing' ? 'idle' : current);
    }
  };
  /** 把存起來的錄音依先後一段一段轉成文字。全部轉完回傳 true。 */
  const convertPending = async () => {
    const queue = [...pendingRef.current].sort((a, b) => a.createdAt - b.createdAt);
    if (!queue.length) return true;
    if (statusRef.current !== 'idle') return false;
    Keyboard.dismiss();
    if (!(await askAiConsent())) return false;
    setStatus('transcribing');
    setUndo(null);
    const job = new AbortController();
    controller.current = job;
    let silent = 0;
    try {
      for (let index = 0; index < queue.length; index += 1) {
        const item = queue[index];
        setProgress({ done: index, total: queue.length });
        let text = '';
        try {
          text = await transcribeAiAudioFile({
            feature: 'journalSpeech', uri: item.uri, uploadName: 'memo-journal.m4a', language: 'zh', prompt: speechPrompt(), signal: job.signal,
          });
        } catch (error) {
          if (job.signal.aborted || discarding.current || isProLimitError(error)) return false;
          if (!isEmptyTranscript(error)) {
            const left = queue.length - index;
            notify('還沒辦法轉成文字', explainAiError(error)
              + `\n\n還有 ${left} 段錄音存在手機裡，等網路好一點再按「全部轉成文字」。`);
            return false;
          }
          silent += 1;
        }
        if (discarding.current) return false;
        const next = fillJournalRecording(latest.current.body, item.marker, text).slice(0, MEMO_JOURNAL_MAX_LENGTH);
        latest.current = { ...latest.current, body: next };
        setBody(next);
        cursor.current = null;
        await removeJournalRecordings([item.id]);
        setPending(list => list.filter(recording => recording.id !== item.id));
      }
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (silent) notify('有錄音沒有聽到內容', `${silent} 段錄音沒有辨識出文字，已經拿掉這段的記號。`);
      return true;
    } finally {
      if (controller.current === job) controller.current = null;
      setProgress(null);
      setStatus(current => current === 'transcribing' ? 'idle' : current);
    }
  };
  const discardPending = async () => {
    setMenuOpen(false);
    const list = pendingRef.current;
    if (!list.length) return;
    const ok = await confirm('放棄還沒轉成文字的錄音？',
      `${list.length} 段錄音會刪除，文字裡的「〔錄音…待轉文字〕」記號也會拿掉。刪除後無法復原。`, '放棄錄音', true);
    if (!ok) return;
    try {
      await removeJournalRecordings(list.map(item => item.id));
      setBody(current => list.reduce((text, item) => removeJournalMarker(text, item.marker), current));
      setPending([]);
    } catch (error) {
      notify('刪除失敗', String((error as Error)?.message || error));
    }
  };
  const toggleRecording = async () => {
    if (status === 'recording') {
      try {
        const durationMs = recordingMs(recorder);
        await recorder.stop();
        await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
        const uri = recorder.uri;
        if (!uri) throw new Error('沒有產生錄音檔');
        await transcribe(uri, durationMs);
      } catch (error) {
        setStatus('idle');
        notify('錄音失敗', String((error as Error)?.message || error));
      }
      return;
    }
    if (busy) return;
    Keyboard.dismiss();
    try {
      if (!(await askAiConsent())) return;
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        notify('需要麥克風權限', '請到手機的「設定」允許這個 App 使用麥克風，才能用說的輸入。');
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordedAt.current = new Date();
      setStatus('recording');
    } catch (error) {
      setStatus('idle');
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      notify('無法開始錄音', String((error as Error)?.message || error));
    }
  };

  /* ---------- AI 整理 ---------- */
  const organize = async () => {
    if (!body.trim()) {
      notify('還沒有內容', '先打字或用語音輸入，再請 AI 整理。');
      return;
    }
    Keyboard.dismiss();
    // 還有錄音沒轉成文字：先轉，AI 才看得到錄音的內容
    if (pendingRef.current.length && !(await convertPending())) return;
    const source = latest.current.body.trim();
    setStatus('organizing');
    const job = new AbortController();
    controller.current = job;
    try {
      const request: Record<string, unknown> = {
        model: selectedModel,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: `${ORGANIZE_PROMPT}\n\n請優先參照以下使用者專有名詞，避免改錯人名、工項、樓層與材料編號：\n${userVocabulary?.trim() || '（尚未設定專有名詞）'}`,
          },
          { role: 'user', content: source },
        ],
      };
      if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) request.temperature = 0.3;
      const response = await fetchAiChat(request, { signal: job.signal, feature: 'journal' });
      const raw = await response.text();
      let data: { choices?: { message?: { content?: unknown } }[]; error?: { message?: string } } | null = null;
      try { data = JSON.parse(raw); } catch { /* 下面一起處理 */ }
      if (!response.ok) throw new Error(data?.error?.message || raw || `HTTP ${response.status}`);
      const content = data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) throw new Error('AI 沒有回傳內容，請再試一次。');
      if (job.signal.aborted) return;
      setAiResult(parseOrganizedJournal(content));
    } catch (error) {
      if ((error as Error).name !== 'AbortError') notify('AI 整理失敗', explainAiError(error));
    } finally {
      if (controller.current === job) controller.current = null;
      setStatus(current => current === 'organizing' ? 'idle' : current);
    }
  };
  const applyAiResult = (mode: 'replace' | 'append') => {
    if (!aiResult) return;
    setUndo({ title, date, body });
    if (mode === 'replace') {
      setBody(aiResult.text.slice(0, MEMO_JOURNAL_MAX_LENGTH));
      if (!title.trim() && aiResult.title) setTitle(aiResult.title);
    } else {
      setBody(`${body.trimEnd()}\n\n【AI 整理】\n${aiResult.text}`.slice(0, MEMO_JOURNAL_MAX_LENGTH));
    }
    cursor.current = null;
    setAiResult(null);
  };

  /* ---------- 施工日報、更多 ---------- */
  const makeReport = async () => {
    if (!body.trim()) {
      notify('還沒有內容', '先寫下今天做了什麼，再生成施工日報。');
      return;
    }
    Keyboard.dismiss();
    if (pendingRef.current.length && !(await convertPending())) return;
    const text = latest.current.body;
    const tooLong = text.trim().length > JOURNAL_REPORT_LIMIT;
    const ok = await confirm('生成施工日報？',
      `會打開「施工日報」，用你最近使用的模板建立 ${formatJournalDate(date)} 的日報，再請 AI 把這篇內容填進欄位。`
      + '\n\n填好後請對照原文檢查，再按儲存。'
      + (tooLong ? `\n\n這篇超過 ${JOURNAL_REPORT_LIMIT} 字，只會帶入前 ${JOURNAL_REPORT_LIMIT} 字。` : ''), '前往施工日報');
    if (!ok) return;
    await stopAll();
    exists.current = true;
    if (!(await save())) return;
    onMakeReport({ ...journal, ...latest.current });
  };
  const fullText = () => `${journalTitle({ title, date })}\n${formatJournalDate(date)}\n\n${body.trim()}`;
  const copyAll = async () => {
    setMenuOpen(false);
    await Clipboard.setStringAsync(fullText());
    showToast('已複製整篇內容，可以貼到 LINE');
  };
  const shareAll = async () => {
    setMenuOpen(false);
    if (Platform.OS === 'web') { await copyAll(); return; }
    await Share.share({ message: fullText() }).catch(() => {});
  };
  const remove = async () => {
    setMenuOpen(false);
    const recordings = pendingRef.current.length ? `\n還沒轉成文字的 ${pendingRef.current.length} 段錄音也會一起刪除。` : '';
    if (!(await confirm('刪除這篇備忘錄？', `「${journalTitle({ title, date })}」刪除後無法復原。${recordings}`, '刪除', true))) return;
    discarding.current = true;
    await stopAll();
    try {
      const list = await deleteMemoJournal(journal.id);
      await removeJournalRecordingsOf(journal.id).catch(error => console.warn('刪除待轉文字的錄音失敗', error));
      // 關掉時不要再存回去
      savedRef.current = latest.current;
      exists.current = false;
      setSaved(latest.current);
      onSaved(list);
      onClose();
    } catch (error) {
      discarding.current = false;
      notify('刪除失敗', String((error as Error)?.message || error));
    }
  };

  const keyboardSpace = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -keyboard.height.value) }));
  // 工具列底部留白跟著鍵盤一起縮（不會等鍵盤停下來才往下跳）
  const toolbarSpace = useKeyboardDockStyle(Math.max(insets.bottom, 12), 8);
  /** 滑動停下來、手指也放開一下子之後，才又可以點進去打字 */
  const settleScroll = () => {
    if (scrollStop.current) clearTimeout(scrollStop.current);
    scrollStop.current = setTimeout(() => { if (!touching.current) setScrolling(false); }, 220);
  };
  const scrollGuard = Platform.OS === 'web' ? null : {
    onScroll: () => {
      if (typing) return;
      if (!scrolling) setScrolling(true);
      settleScroll();
    },
    onPressIn: () => { touching.current = true; },
    onPressOut: () => { touching.current = false; if (scrolling) settleScroll(); },
  };
  const openQuickInput = () => {
    Keyboard.dismiss();
    // 點選詞組組好一句話，按「填入」就放進內文游標的位置
    quickFill.open({ label: '內文', value: '', apply: text => { if (text.trim()) putText(text); } });
  };
  const count = countJournalChars(body);
  const statusLine = status === 'recording' ? { icon: 'radio-button-on' as const, text: '錄音中…說完按「停止」，會自動轉成文字放進內文。' }
    : status === 'transcribing' ? progress
      ? { icon: null, text: `正在把存起來的錄音轉成文字（第 ${progress.done + 1} / ${progress.total} 段）…`, stop: '停止' }
      : { icon: null, text: '正在把語音轉成文字…網路慢的話，可以先存起來晚點再轉。', stop: '晚點再轉' }
      : status === 'organizing' ? { icon: null, text: 'AI 正在整理這篇備忘錄…' } : null;

  return <Animated.View style={[styles.screen, { paddingTop: insets.top }, keyboardSpace]} accessibilityViewIsModal>
    <View style={styles.top}>
      <Pressable onPress={() => void close()} accessibilityRole="button" accessibilityLabel="返回備忘錄清單" hitSlop={8}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}>
        <Ionicons name="chevron-back" size={24} color={AppTheme.accent} />
        <Text style={styles.backText}>清單</Text>
      </Pressable>
      <Text style={styles.topTitle}>整篇備忘錄</Text>
      <Pressable onPress={() => void pressSave()} accessibilityRole="button" accessibilityLabel={showSaved ? '已儲存' : '儲存'}
        style={({ pressed }) => [styles.save, showSaved && styles.saved, pressed && styles.pressed]}>
        <Ionicons name={showSaved ? 'checkmark' : 'save-outline'} size={17} color={showSaved ? AppTheme.success : AppTheme.textOnPrimary} />
        <Text style={[styles.saveText, showSaved && styles.savedText]}>{showSaved ? '已儲存' : '儲存'}</Text>
      </Pressable>
    </View>

    <View style={styles.head}>
      <TextInput accessibilityLabel="備忘錄名稱" style={styles.title} value={title} onChangeText={setTitle}
        placeholder={defaultJournalTitle(date)} placeholderTextColor={AppTheme.textDim} maxLength={40}
        onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
        returnKeyType="next" onSubmitEditing={() => bodyInput.current?.focus()} />
      <View style={styles.meta}>
        <Pressable onPress={() => { Keyboard.dismiss(); setCalendarOpen(true); }} accessibilityRole="button"
          accessibilityLabel={`日期 ${formatJournalDate(date)}，點一下更改`}
          style={({ pressed }) => [styles.dateChip, pressed && styles.pressed]}>
          <Ionicons name="calendar-outline" size={15} color={AppTheme.accentSoft} />
          <Text style={styles.dateText}>{formatJournalDate(date)}</Text>
          <Ionicons name="chevron-down" size={14} color={AppTheme.textMuted} />
        </Pressable>
        <Text style={styles.count}>{count} 字</Text>
      </View>
    </View>

    {undo && <View style={styles.undoBar}>
      <Ionicons name="sparkles" size={15} color={AppTheme.accentSoft} />
      <Text style={styles.undoText}>已套用 AI 整理的內容</Text>
      <Pressable onPress={() => { setTitle(undo.title); setBody(undo.body); setUndo(null); }} accessibilityRole="button"
        accessibilityLabel="復原成整理前的內容" hitSlop={8}>
        <Text style={styles.undoLink}>復原</Text>
      </Pressable>
      <Pressable onPress={() => setUndo(null)} accessibilityRole="button" accessibilityLabel="關閉提示" hitSlop={8}>
        <Ionicons name="close" size={18} color={AppTheme.textMuted} />
      </Pressable>
    </View>}

    <TextInput ref={bodyInput} accessibilityLabel="備忘錄內容" style={styles.body} value={body} multiline
      scrollEnabled textAlignVertical="top" maxLength={MEMO_JOURNAL_MAX_LENGTH}
      editable={typing || !scrolling} {...scrollGuard}
      placeholder={'今天發生了什麼事？\n\n直接在這裡打字，或按下方「語音輸入」用說的。\n想到什麼就寫什麼，寫完可以請 AI 幫你整理。'}
      placeholderTextColor={AppTheme.textDim}
      onFocus={() => setTyping(true)} onBlur={() => setTyping(false)}
      onChangeText={text => { setBody(text); if (undo && text !== body) setUndo(null); }}
      onSelectionChange={event => { cursor.current = event.nativeEvent.selection.start; }} />

    {statusLine && <View style={[styles.status, status === 'recording' && styles.statusRecording]} accessibilityLiveRegion="polite">
      {statusLine.icon ? <Ionicons name={statusLine.icon} size={16} color={AppTheme.dangerBright} />
        : <ActivityIndicator size="small" color={AppTheme.accentSoft} />}
      <Text style={styles.statusText}>{statusLine.text}</Text>
      <Pressable onPress={() => void stopAll()} accessibilityRole="button" accessibilityLabel={statusLine.stop ?? '取消'} hitSlop={8}>
        <Text style={styles.statusLink}>{statusLine.stop ?? '取消'}</Text>
      </Pressable>
    </View>}
    {!statusLine && pending.length > 0 && <View style={[styles.status, styles.statusPending]} accessibilityLiveRegion="polite">
      <Ionicons name="cloud-offline-outline" size={20} color={AppTheme.warning} />
      <View style={styles.pendingInfo}>
        <Text style={styles.pendingTitle}>{pending.length} 段錄音等網路轉成文字</Text>
        <Text style={styles.pendingHint}>已經存在手機裡。轉好的文字會放在「〔錄音…待轉文字〕」的位置。</Text>
      </View>
      <Pressable onPress={() => void convertPending()} accessibilityRole="button" accessibilityLabel="全部轉成文字"
        style={({ pressed }) => [styles.pendingButton, pressed && styles.pressed]}>
        <Text style={styles.pendingButtonText}>全部轉成文字</Text>
      </Pressable>
    </View>}

    <Animated.View style={[styles.toolbar, toolbarSpace]}>
      <ToolButton icon={status === 'recording' ? 'stop' : 'mic'} label={status === 'recording' ? '停止' : '語音輸入'}
        active={status === 'recording'} disabled={busy} onPress={() => void toggleRecording()} />
      <ToolButton icon="flash" label="快速輸入" disabled={status !== 'idle'} onPress={openQuickInput} />
      <ToolButton icon="sparkles" label="AI 整理" disabled={status !== 'idle'} onPress={() => void organize()} />
      <ToolButton icon="document-text-outline" label="生成日報" disabled={status !== 'idle'} onPress={() => void makeReport()} />
      <ToolButton icon="ellipsis-horizontal" label="更多" disabled={status !== 'idle'}
        onPress={() => { Keyboard.dismiss(); setMenuOpen(true); }} />
      {/* 鍵盤打開時，緊貼在鍵盤上方的最右邊，按了就收起鍵盤（打的字都會自動儲存） */}
      {typing && <ToolButton icon="chevron-down-circle-outline" label="收起鍵盤"
        onPress={() => Keyboard.dismiss()} />}
    </Animated.View>

    {aiResult && <View style={styles.layer}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => setAiResult(null)} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
        <Text style={styles.sheetTitle} accessibilityRole="header">AI 整理好了</Text>
        <Text style={styles.sheetHint}>看看整理後的內容，再決定要不要用。原本的內容都還在。</Text>
        {!!aiResult.title && <Text style={styles.sheetName}>建議名稱：{aiResult.title}{title.trim() ? '（你已經取好名稱，不會更改）' : ''}</Text>}
        <ScrollView style={styles.resultBox} contentContainerStyle={styles.resultContent}>
          <Text selectable style={styles.resultText}>{aiResult.text}</Text>
        </ScrollView>
        <Pressable onPress={() => applyAiResult('replace')} accessibilityRole="button" accessibilityLabel="改用整理後的內容"
          style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
          <Ionicons name="checkmark" size={20} color={AppTheme.textOnPrimary} />
          <Text style={styles.primaryText}>改用整理後的內容</Text>
        </Pressable>
        <View style={styles.sheetRow}>
          <Pressable onPress={() => applyAiResult('append')} accessibilityRole="button" accessibilityLabel="加在原文最後面"
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
            <Text style={styles.secondaryText}>加在原文最後面</Text>
          </Pressable>
          <Pressable onPress={() => setAiResult(null)} accessibilityRole="button" accessibilityLabel="不用了"
            style={({ pressed }) => [styles.secondary, pressed && styles.pressed]}>
            <Text style={styles.secondaryText}>不用了</Text>
          </Pressable>
        </View>
      </View>
    </View>}

    {menuOpen && <View style={styles.layer}>
      <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={() => setMenuOpen(false)} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
        <Text style={styles.sheetTitle} accessibilityRole="header">更多</Text>
        {([
          ['copy-outline', '複製全文', copyAll, false],
          ['share-outline', Platform.OS === 'web' ? '分享（複製全文）' : '分享到 LINE、Email…', shareAll, false],
          ...(pending.length ? [['mic-off-outline', `放棄還沒轉的 ${pending.length} 段錄音`, discardPending, true] as const] : []),
          ['trash-outline', '刪除這篇備忘錄', remove, true],
        ] as const).map(([icon, label, action, danger]) => <Pressable key={label} onPress={() => void action()}
          accessibilityRole="button" accessibilityLabel={label}
          style={({ pressed }) => [styles.menuItem, pressed && styles.pressed]}>
          <Ionicons name={icon} size={20} color={danger ? AppTheme.danger : AppTheme.accentSoft} />
          <Text style={[styles.menuText, danger && styles.menuDanger]}>{label}</Text>
        </Pressable>)}
        <Pressable onPress={() => setMenuOpen(false)} accessibilityRole="button" accessibilityLabel="關閉"
          style={({ pressed }) => [styles.secondary, styles.menuClose, pressed && styles.pressed]}>
          <Text style={styles.secondaryText}>關閉</Text>
        </Pressable>
      </View>
    </View>}

    <DateStripCalendarModal visible={calendarOpen} selectedDate={date} accentColor={AppTheme.accent}
      onSelect={value => { setDate(value); setCalendarOpen(false); }} onClose={() => setCalendarOpen(false)} />
    {quickFill.sheet}
  </Animated.View>;
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFillObject, zIndex: 100, backgroundColor: AppTheme.bg },
  top: {
    height: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8,
    borderBottomWidth: 1, borderColor: AppTheme.hairline, backgroundColor: AppTheme.surface,
  },
  back: { flexDirection: 'row', alignItems: 'center', minWidth: 76, minHeight: 44 },
  backText: { color: AppTheme.accent, fontSize: 16, fontWeight: '600' },
  topTitle: { flex: 1, textAlign: 'center', color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  save: {
    minWidth: 76, minHeight: 36, paddingHorizontal: 12, borderRadius: 18, flexDirection: 'row', gap: 5,
    alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.primaryFill,
  },
  saved: { backgroundColor: AppTheme.successSoft },
  saveText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '700' },
  savedText: { color: AppTheme.success },
  head: { paddingHorizontal: 16, paddingTop: 12, gap: 8 },
  title: {
    color: AppTheme.text, fontSize: 22, fontWeight: '700', paddingVertical: 6, paddingHorizontal: 0,
    borderBottomWidth: 1, borderColor: AppTheme.borderSoft,
  },
  meta: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  dateChip: {
    flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 10, borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  dateText: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  count: { color: AppTheme.textMuted, fontSize: 13 },
  undoBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 10, paddingHorizontal: 12,
    paddingVertical: 8, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  undoText: { flex: 1, color: AppTheme.accentSoft, fontSize: 13, fontWeight: '600' },
  undoLink: { color: AppTheme.text, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline' },
  body: {
    flex: 1, marginHorizontal: 16, marginTop: 10, marginBottom: 8, padding: 12, borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.inset, color: AppTheme.text, fontSize: 17, lineHeight: 26,
  },
  status: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginBottom: 8, paddingHorizontal: 12,
    paddingVertical: 9, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  statusRecording: { backgroundColor: AppTheme.dangerSoft },
  statusPending: { backgroundColor: AppTheme.warningSoft, alignItems: 'center' },
  pendingInfo: { flex: 1, gap: 2 },
  pendingTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  pendingHint: { color: AppTheme.textSecondary, fontSize: 12, lineHeight: 17 },
  pendingButton: {
    minHeight: 40, paddingHorizontal: 12, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.primaryFill,
  },
  pendingButtonText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '700' },
  statusText: { flex: 1, color: AppTheme.text, fontSize: 13, lineHeight: 18 },
  statusLink: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  toolbar: {
    flexDirection: 'row', gap: 5, paddingHorizontal: 8, paddingTop: 8,
    borderTopWidth: 1, borderColor: AppTheme.hairline, backgroundColor: AppTheme.surface,
  },
  tool: {
    flex: 1, minWidth: 0, minHeight: 54, paddingHorizontal: 2, borderRadius: AppTheme.radius.lg, alignItems: 'center', justifyContent: 'center', gap: 3,
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  toolActive: { backgroundColor: AppTheme.dangerStrong, borderColor: AppTheme.danger },
  toolText: { color: AppTheme.text, fontSize: 12, fontWeight: '700', maxWidth: '100%' },
  toolTextActive: { color: AppTheme.white },
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 5, justifyContent: 'flex-end', backgroundColor: AppTheme.overlay },
  sheet: {
    maxHeight: '88%', paddingHorizontal: 16, paddingTop: 16, gap: 10, backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.sheet, borderTopRightRadius: AppTheme.radius.sheet, borderWidth: 1, borderBottomWidth: 0, borderColor: AppTheme.borderMuted,
  },
  sheetTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  sheetHint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19 },
  sheetName: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '600' },
  resultBox: { flexGrow: 0, flexShrink: 1, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.inset },
  resultContent: { padding: 12 },
  resultText: { color: AppTheme.text, fontSize: 16, lineHeight: 25 },
  primary: {
    minHeight: 50, borderRadius: AppTheme.radius.lg, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.primaryFill,
  },
  primaryText: { color: AppTheme.textOnPrimary, fontSize: 16, fontWeight: '700' },
  sheetRow: { flexDirection: 'row', gap: 8 },
  secondary: {
    flex: 1, minHeight: 46, borderRadius: AppTheme.radius.lg, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  secondaryText: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  menuItem: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
  },
  menuText: { color: AppTheme.text, fontSize: 16, fontWeight: '600' },
  menuDanger: { color: AppTheme.danger },
  menuClose: { flex: 0, marginTop: 4 },
  pressed: { opacity: 0.75 },
  disabled: { opacity: 0.45 },
});
