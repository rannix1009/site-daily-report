import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@/lib/projectStorage';
import { useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Pressable, Share, StyleSheet, Text, TextInput, View } from 'react-native';

import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import { AppButton } from '@/components/ui/app-button';
import { AppCard } from '@/components/ui/app-card';
import { AI_CHAT_MODEL } from '@/constants/ai-model';
import { AppTheme as c } from '@/constants/app-theme';
import { askAiConsent } from '@/lib/aiConsent';
import { ensureAiConfigured, fetchAiChat } from '@/lib/aiProxy';
import { explainAiError } from '@/lib/aiErrorText';
import { isProLimitError } from '@/lib/proUpsell';
import { dailyReportStorage } from '@/lib/daily-report/storage';
import { getLocalDateString } from '@/lib/dateUtils';
import {
  buildSummaryMessages, collectSummarySource, periodFacts, summaryBatches, summarizeBatches,
  isSummaryPeriod, parseSavedSummaries, periodRange,
  SUMMARY_HISTORY_KEY, SUMMARY_PERIODS, summarySourceCount, type SavedSummary, type SummaryPeriod,
} from '@/lib/periodSummary';
import { MEMO_JOURNALS_STORAGE_KEY } from '@/lib/memoJournalStorage';
import { assertAiAllowed, availableAiRequests } from '@/lib/usageQuota';
import { TODO_STORAGE_KEY } from '@/lib/todoStorage';
import { VOICE_LOGS_STORAGE_KEY } from '@/lib/voiceLogStorage';

const MAX_SAVED_SUMMARIES = 30;
const PERIODS = Object.keys(SUMMARY_PERIODS) as SummaryPeriod[];

function parseList(raw: string | null): unknown[] {
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) return parsed;
  } catch { /* 下方統一提示，避免把讀取錯誤當成零筆 */ }
  throw new Error('無法完整讀取備忘錄或待辦，請先檢查本機資料。');
}

/** 讀取這段期間的正式日報、語音備忘錄與待辦。 */
async function gather(period: SummaryPeriod) {
  const now = new Date();
  const range = periodRange(period, now);
  const [records, memos, todos, journals] = await Promise.all([
    dailyReportStorage.loadReports(),
    AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY).then(parseList),
    AsyncStorage.getItem(TODO_STORAGE_KEY).then(parseList),
    AsyncStorage.getItem(MEMO_JOURNALS_STORAGE_KEY).then(parseList),
  ]);
  const source = collectSummarySource({ records, memos, todos, journals }, range, getLocalDateString(now));
  const batches = summaryBatches(source);
  return { range, source, batches, records, counts: {
    reports: source.reports.length, memos: source.memos.length, todos: source.todos.length, batches: batches.length,
  } };
}

function aiErrorMessage(status: number) {
  if (status === 429) return 'AI 使用量已達上限，請稍後再試。';
  if (status === 401 || status === 403) return 'AI 服務授權失敗。';
  return '目前無法產生報告，請稍後再試。';
}

export default function SummaryReportScreen() {
  const router = useRouter();
  const { aiAutoFill } = useLocalSearchParams<{ aiAutoFill?: string }>();
  const bottom = useIosBottomInset(24);
  const [period, setPeriod] = useState<SummaryPeriod>('thisWeek');
  const [counts, setCounts] = useState<{ reports: number; memos: number; todos: number; batches: number } | null>(null);
  const [text, setText] = useState('');
  const [title, setTitle] = useState('');
  const [generating, setGenerating] = useState(false);
  const [status, setStatus] = useState('');
  const [saved, setSaved] = useState<SavedSummary[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const range = periodRange(period, new Date());

  const refreshCounts = useCallback((value: SummaryPeriod) => {
    let active = true;
    setCounts(null);
    gather(value).then(result => {
      if (active) setCounts(result.counts);
    }).catch(() => { if (active) setStatus('無法讀取資料，請再試一次。'); });
    return () => { active = false; };
  }, []);
  useFocusEffect(useCallback(() => refreshCounts(period), [period, refreshCounts]));

  useEffect(() => {
    AsyncStorage.getItem(SUMMARY_HISTORY_KEY).then(raw => setSaved(parseSavedSummaries(raw))).catch(() => {});
    return () => abortRef.current?.abort();
  }, []);

  // 首頁 AI 總機說「整理這週」之類的話時，帶入要整理的期間。
  const handledAutoFill = useRef<string | null>(null);
  useEffect(() => {
    if (typeof aiAutoFill !== 'string' || !aiAutoFill) {
      handledAutoFill.current = null;
      return;
    }
    if (handledAutoFill.current === aiAutoFill) return;
    handledAutoFill.current = aiAutoFill;
    router.setParams({ aiAutoFill: '' });
    try {
      const data: unknown = JSON.parse(aiAutoFill);
      const value = data && typeof data === 'object' ? (data as { period?: unknown }).period : undefined;
      if (isSummaryPeriod(value)) setPeriod(value);
    } catch {
      // 格式不對就維持本週。
    }
  }, [aiAutoFill, router]);

  const persist = (items: SavedSummary[]) => {
    setSaved(items);
    AsyncStorage.setItem(SUMMARY_HISTORY_KEY, JSON.stringify(items)).catch(() => {
      setStatus('報告已產生，但無法存到紀錄中。');
    });
  };

  const generate = async () => {
    if (abortRef.current) return;
    setStatus('');
    try {
      ensureAiConfigured();
    } catch (error) {
      Alert.alert('無法使用 AI', error instanceof Error ? error.message : '請先設定 AI 服務。');
      return;
    }
    const controller = new AbortController();
    abortRef.current = controller;
    setGenerating(true);
    try {
      const { range: current, source, batches, records, counts: latest } = await gather(period);
      setCounts(latest);
      if (!summarySourceCount(source)) {
        Alert.alert('這段期間沒有資料', '請先儲存正式日報、語音備忘錄或待辦，再產生報告。');
        return;
      }
      const remaining = await availableAiRequests();
      if (!remaining) await assertAiAllowed();
      if (batches.length > remaining) {
        setStatus('需要 ' + batches.length + ' 次 AI 整理，目前可用 ' + remaining + ' 次。這次沒有送出資料。');
        return;
      }
      const facts = periodFacts(records, current);
      if (controller.signal.aborted || !(await askAiConsent())) return;
      const content = await summarizeBatches(batches, current, facts, controller.signal, async (batch, i) => {
        setStatus('正在整理第 ' + (i + 1) + ' / ' + batches.length + ' 批資料…');
        const response = await fetchAiChat({
          model: AI_CHAT_MODEL, messages: buildSummaryMessages(batch, current), response_format: { type: 'json_object' },
        }, { signal: controller.signal, feature: current.kind === '週報' ? 'week' : 'month' });
        if (!response.ok) throw new Error(aiErrorMessage(response.status));
        return (await response.json())?.choices?.[0];
      });
      if (controller.signal.aborted) throw new Error('已停止');
      const label = current.label + current.kind;
      setText(content.trim());
      setTitle(label);
      persist([{ id: String(Date.now()), createdAt: Date.now(), label, kind: current.kind, text: content.trim() },
        ...saved].slice(0, MAX_SAVED_SUMMARIES));
      setStatus('已產生報告，可以修改文字後複製或分享。');
    } catch (error) {
      if (controller.signal.aborted) {
        setStatus('已停止產生報告。');
        return;
      }
      // 免費 AI 次數用完時，已經顯示「了解專業版」的提示，不再多跳一個錯誤視窗
      if (isProLimitError(error)) {
        setStatus(error instanceof Error ? error.message : 'AI 用量已達上限。');
        return;
      }
      setStatus('未完成，沒有儲存部分報告。');
      Alert.alert('無法產生報告', explainAiError(error));
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      setGenerating(false);
    }
  };

  const copy = async () => {
    await Clipboard.setStringAsync(text);
    setStatus('已複製，可以貼到 LINE。');
  };
  const share = () => {
    Share.share({ message: text }).catch(() => setStatus('無法開啟分享。'));
  };
  const remove = (item: SavedSummary) => {
    Alert.alert('刪除這份報告？', item.label, [
      { text: '取消', style: 'cancel' },
      { text: '刪除', style: 'destructive', onPress: () => persist(saved.filter(entry => entry.id !== item.id)) },
    ]);
  };

  return <IosScreen>
    <IosNavBar title="AI 週報／月報" />
    <AppKeyboardAwareScrollView bottomOffset={22} style={styles.scroll}
      contentContainerStyle={[styles.content, { paddingBottom: c.spacing.xl }]}>
      <AppCard style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>要整理哪一段時間？</Text>
        <View style={styles.periods} accessibilityRole="radiogroup">
          {PERIODS.map(item => {
            const selected = item === period;
            return <Pressable key={item} accessibilityRole="radio" accessibilityState={{ selected, disabled: generating }}
              disabled={generating} onPress={() => setPeriod(item)}
              style={({ pressed }) => [styles.period, selected && styles.periodSelected, pressed && styles.pressed]}>
              <Text style={[styles.periodText, selected && styles.periodTextSelected]}>{SUMMARY_PERIODS[item]}</Text>
            </Pressable>;
          })}
        </View>
        <Text style={styles.range}>{range.start} 至 {range.end}</Text>
        <View style={styles.counts}>
          <Count icon="document-text-outline" label="正式日報" value={counts?.reports} />
          <Count icon="mic-outline" label="備忘錄" value={counts?.memos} />
          <Count icon="checkbox-outline" label="待辦" value={counts?.todos} />
        </View>
        <Text style={styles.hint}>AI 會讀取這段期間的正式日報、備忘錄（含整篇）和待辦。出工與完成數量依正式日報計算，草稿不列入。</Text>
        {!!counts?.batches && <Text style={styles.hint}>預計使用 {counts.batches} 次 AI 整理。{counts.batches > 1 ? '中途停止時，已完成的請求仍計入用量。' : ''}</Text>}
        {!!status && <Text accessibilityLiveRegion="polite" style={styles.status}>{status}</Text>}
      </AppCard>

      {!!text && <AppCard style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>{title || '報告內容'}</Text>
        <TextInput value={text} onChangeText={setText} multiline scrollEnabled={false} style={styles.result}
          accessibilityLabel="報告內容，可以修改" placeholderTextColor={c.textDim} />
        <View style={styles.actions}>
          <View style={styles.action}><AppButton title="複製" variant="secondary" onPress={() => { void copy(); }} fullWidth /></View>
          <View style={styles.action}><AppButton title="分享" onPress={share} fullWidth /></View>
        </View>
      </AppCard>}

      {saved.length > 0 && <AppCard style={styles.card}>
        <Text accessibilityRole="header" style={styles.heading}>之前產生的報告</Text>
        {saved.map(item => <View key={item.id} style={styles.savedRow}>
          <Pressable accessibilityRole="button" accessibilityLabel={'開啟 ' + item.label}
            style={({ pressed }) => [styles.savedOpen, pressed && styles.pressed]}
            onPress={() => { setText(item.text); setTitle(item.label); setStatus(''); }}>
            <Text style={styles.savedTitle} numberOfLines={1}>{item.label}</Text>
            <Text style={styles.savedDate}>{new Date(item.createdAt).toLocaleString('zh-TW', { hour12: false })}</Text>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={'刪除 ' + item.label} hitSlop={6}
            style={styles.savedDelete} disabled={generating} onPress={() => remove(item)}>
            <Ionicons name="trash-outline" size={18} color={c.danger} />
          </Pressable>
        </View>)}
      </AppCard>}
    </AppKeyboardAwareScrollView>
    {/* 主要按鈕和其他頁一樣：固定在最下面、整排寬 */}
    <View style={[styles.footer, { paddingBottom: bottom }]}>
      {generating && <View style={styles.action}>
        <AppButton title="停止" variant="secondary" onPress={() => abortRef.current?.abort()} fullWidth />
      </View>}
      <View style={styles.footerMain}>
        <AppButton title={generating ? '整理中…' : '產生' + range.kind} loading={generating} onPress={() => { void generate(); }}
          icon={<Ionicons name="sparkles-outline" size={18} color={c.textOnPrimary} />} fullWidth />
      </View>
    </View>
  </IosScreen>;
}

function Count({ icon, label, value }: { icon: 'document-text-outline' | 'mic-outline' | 'checkbox-outline'; label: string; value?: number }) {
  return <View style={styles.count} accessible accessibilityLabel={`${label} ${value ?? '讀取中'}`}>
    <Ionicons name={icon} size={18} color={c.accentSoft} />
    <Text style={styles.countValue}>{value ?? '…'}</Text>
    <Text style={styles.countLabel}>{label}</Text>
  </View>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { padding: c.spacing.md, gap: c.spacing.md, maxWidth: 760, width: '100%', alignSelf: 'center' },
  card: { gap: c.spacing.sm },
  footer: {
    flexDirection: 'row', gap: c.spacing.xs, paddingHorizontal: c.spacing.md, paddingTop: c.spacing.xs,
    backgroundColor: c.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border,
  },
  footerMain: { flex: 2 },
  heading: { ...c.typography.headline, color: c.text },
  periods: { flexDirection: 'row', gap: c.spacing.xs },
  period: {
    flex: 1, minHeight: c.control.minimumHitSize, alignItems: 'center', justifyContent: 'center',
    borderRadius: c.radius.md, borderCurve: 'continuous', backgroundColor: c.inset,
    borderWidth: 1, borderColor: c.borderSoft,
  },
  periodSelected: { backgroundColor: c.accentMuted, borderColor: c.accentSoft },
  periodText: { ...c.typography.subheadline, color: c.textMuted, fontWeight: '600' },
  periodTextSelected: { color: c.accentSoft, fontWeight: '700' },
  pressed: { opacity: 0.7 },
  range: { ...c.typography.footnote, color: c.textMuted, fontVariant: ['tabular-nums'] },
  counts: { flexDirection: 'row', gap: c.spacing.xs },
  count: {
    flex: 1, alignItems: 'center', gap: 2, paddingVertical: c.spacing.xs,
    borderRadius: c.radius.md, borderCurve: 'continuous', backgroundColor: c.inset,
  },
  countValue: { ...c.typography.title3, color: c.text, fontVariant: ['tabular-nums'] },
  countLabel: { ...c.typography.caption, color: c.textMuted },
  hint: { ...c.typography.footnote, color: c.textMuted },
  status: { ...c.typography.footnote, color: c.accentSoft },
  result: {
    ...c.typography.callout, color: c.text, minHeight: 200, textAlignVertical: 'top',
    padding: c.spacing.sm, borderRadius: c.radius.md, borderCurve: 'continuous', backgroundColor: c.inset,
  },
  actions: { flexDirection: 'row', gap: c.spacing.xs },
  action: { flex: 1 },
  savedRow: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xs },
  savedOpen: { flex: 1, minHeight: c.control.minimumHitSize, justifyContent: 'center', borderRadius: c.radius.sm },
  savedTitle: { ...c.typography.subheadline, color: c.text, fontWeight: '600' },
  savedDate: { ...c.typography.caption, color: c.textMuted, fontVariant: ['tabular-nums'] },
  savedDelete: { width: c.control.minimumHitSize, height: c.control.minimumHitSize, alignItems: 'center', justifyContent: 'center' },
});
