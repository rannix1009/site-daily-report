import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { Keyboard, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { ReportAction, TemplateEditor } from '@/components/GuidedProgressReport';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import { IosNavBar, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme as c } from '@/constants/app-theme';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';
import type { GuideTemplate } from '@/lib/progressGuide';

type EditorData = Pick<React.ComponentProps<typeof TemplateEditor>, 'values' | 'work' | 'done' | 'extras' | 'today' | 'save'>;
type Props = EditorData & {
  templates: { id: string; name: string }[];
  selected: string;
  select: (id: string) => void;
  updateList: (id: string, action: 'up' | 'down' | 'delete' | 'restore') => Promise<void>;
  generate: (sample: string, signal: AbortSignal) => Promise<GuideTemplate>;
};

export function ProgressTemplatePicker({ templates, selected, select, generate, updateList, ...editor }: Props) {
  const [sample, setSample] = useState('');
  const [draft, setDraft] = useState<GuideTemplate | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  const inset = useIosBottomInset(8);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [listBusy, setListBusy] = useState(false);
  const swipedRow = useRef<string | null>(null);
  useFocusEffect(useCallback(() => () => {
    request.current?.abort();
    request.current = null;
    setBusy(false);
  }, []));

  async function recognize() {
    if (request.current || !sample.trim()) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    request.current = controller;
    setError('');
    setBusy(true);
    try {
      const result = await generate(sample.trim(), controller.signal);
      if (!controller.signal.aborted) setDraft(result);
    } catch (err) {
      if (!controller.signal.aborted) setError(err instanceof Error && err.name !== 'AbortError'
        ? err.message : 'AI 服務未及回應，請再試一次。');
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }

  async function update(id: string, action: 'up' | 'down' | 'delete' | 'restore') {
    if (listBusy) return;
    setListBusy(true);
    setError('');
    try { await updateList(id, action); }
    catch { setError('範本清單儲存失敗，請再試一次。'); }
    finally { setListBusy(false); setDeleteTarget(null); }
  }

  if (draft) return <TemplateEditor template={draft} isNew {...editor} close={() => setDraft(null)} />;
  return <>
    <IosNavBar title="切換範本" />
    <AppKeyboardAwareScrollView style={styles.scroll} contentContainerStyle={[styles.page, { paddingBottom: inset }]}>
      <View style={styles.list}>{templates.map((t, index) => {
        const current = t.id === selected;
        return <ReanimatedSwipeable key={t.id} overshootRight={false} friction={1.5}
          onSwipeableOpenStartDrag={() => { swipedRow.current = t.id; }}
          onSwipeableWillOpen={() => { swipedRow.current = t.id; }}
          onSwipeableClose={() => { if (swipedRow.current === t.id) swipedRow.current = null; }}
          renderRightActions={(_, __, swipe) =>
          <View style={styles.swipeActions}>
            {([['up', '上移', index === 0], ['down', '下移', index === templates.length - 1], ['delete', '刪除', false]] as const).map(([action, label, disabled]) =>
              <Pressable key={action} accessibilityRole="button" accessibilityLabel={label + t.name} disabled={disabled || listBusy}
                style={[styles.swipeButton, (disabled || listBusy) && styles.inactive]} onPress={() => {
                  swipe.close();
                  if (action === 'delete') setDeleteTarget(t);
                  else void update(t.id, action);
                }}>
                <Text style={action === 'delete' ? styles.error : styles.activeText}>{label}</Text>
              </Pressable>)}
          </View>}>
          <Pressable accessibilityRole="button" accessibilityLabel={t.name} aria-selected={current}
          accessibilityState={{ selected: current }} onPress={() => { if (swipedRow.current !== t.id && !listBusy) select(t.id); }}
          style={({ pressed }) => [styles.item, index > 0 && styles.divider, current && styles.selected, pressed && styles.pressed]}>
          <Text style={styles.number}>{index + 1}.</Text>
          <Text style={styles.name}>{t.name}</Text>
          {current && <Text style={styles.activeText}>使用中</Text>}
          <Ionicons name={current ? 'checkmark-circle' : 'chevron-forward'} size={19} color={current ? c.accentSoft : c.textMuted} />
        </Pressable></ReanimatedSwipeable>;
      })}</View>
      {!templates.length && <ReportAction title="恢復內建範本" onPress={() => void update('', 'restore')} />}
      <View style={styles.card}>
        <Text style={styles.title}>用 AI 建立範本</Text>
        <ClearableTextInput multiline accessibilityLabel="回報格式" editable={!busy}
          value={sample} onChangeText={text => { setSample(text); setError(''); }}
          placeholder="貼上你平常使用的回報格式" placeholderTextColor={c.textMuted} style={styles.input} />
        {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
        <ReportAction primary title={busy ? '正在辨識格式…' : '產生我的範本'} disabled={busy || !sample.trim()} onPress={() => void recognize()} />
      </View>
    </AppKeyboardAwareScrollView>
    <Modal transparent animationType="fade" visible={!!deleteTarget} onRequestClose={() => setDeleteTarget(null)}>
      <View style={styles.confirmOverlay}><View style={styles.card}>
        <Text style={styles.title}>刪除「{deleteTarget?.name}」？</Text>
        <ReportAction title="刪除範本" disabled={listBusy} onPress={() => { if (deleteTarget) void update(deleteTarget.id, 'delete'); }} />
        <ReportAction title="取消" disabled={listBusy} onPress={() => setDeleteTarget(null)} />
      </View></View>
    </Modal>
  </>;
}
const styles = StyleSheet.create({
  scroll: { flex: 1 }, page: { padding: 12, gap: 12 },
  list: { backgroundColor: c.card, borderRadius: 12, borderColor: c.border, borderWidth: 1, overflow: 'hidden' },
  item: { minHeight: 50, backgroundColor: c.card, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 8, gap: 8 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
  number: { color: c.textMuted, fontSize: 15, minWidth: 22, fontVariant: ['tabular-nums'] },
  name: { flex: 1, color: c.text, fontWeight: '600', fontSize: 16 }, selected: { backgroundColor: c.elevated },
  activeText: { fontSize: 13, color: c.accentSoft }, pressed: { opacity: 0.72 },
  card: { padding: 12, gap: 8, borderWidth: 1, borderRadius: 12, borderColor: c.border, backgroundColor: c.card },
  title: { color: c.text, fontSize: 17, fontWeight: '700' },
  input: { color: c.text, backgroundColor: c.inset, minHeight: 94, fontSize: 16, padding: 10, borderRadius: 8, textAlignVertical: 'top' },
  swipeActions: { flexDirection: 'row', backgroundColor: c.inset },
  swipeButton: { width: 52, justifyContent: 'center', alignItems: 'center' },
  inactive: { opacity: 0.35 }, confirmOverlay: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: c.overlay },
  error: { color: c.dangerBright, fontSize: 14 },
});
