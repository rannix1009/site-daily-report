import { Ionicons } from '@expo/vector-icons';
import React, { createRef, useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, { useAnimatedRef, useScrollViewOffset, useSharedValue } from 'react-native-reanimated';
import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { AppTheme as c } from '@/constants/app-theme';
import {
  formTemplateRowKey, loadFormTemplateRows, removeFormTemplate, renameFormTemplate, saveFormTemplateOrder, type FormTemplateRow,
} from '@/lib/formTemplateList';
import type { DragRowPosition } from '@/lib/sitePresetOrder';

type Props = {
  bottomInset: number;
  onImport: () => void;
  onOpen: (row: FormTemplateRow) => void;
  onEdit: (id: string) => void;
};
type Dialog = { action: 'rename' | 'delete'; row: FormTemplateRow };

export function FormTemplateLibrary({ bottomInset, onImport, onOpen, onEdit }: Props) {
  const [rows, setRows] = useState<FormTemplateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState('');
  const [dialogError, setDialogError] = useState('');
  const writing = useRef(false);
  const swipeRows = useRef(new Map<string, React.RefObject<SwipeableMethods | null>>());
  const openedSwipe = useRef<string | null>(null);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useScrollViewOffset(scrollRef);
  const contentHeight = useSharedValue(0);
  const positions = useSharedValue<DragRowPosition[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);

  useEffect(() => {
    let active = true;
    loadFormTemplateRows().then(list => {
      if (active) setRows(list);
    }).catch(() => {
      if (active) setError('無法載入範本清單。');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [retry]);

  const closeSwipe = useCallback(() => {
    const id = openedSwipe.current;
    openedSwipe.current = null;
    if (id) swipeRows.current.get(id)?.current?.close();
  }, []);
  const trackSwipe = (id: string) => {
    if (openedSwipe.current !== id) closeSwipe();
    openedSwipe.current = id;
  };
  const onDragActiveChange = useCallback((active: boolean) => {
    if (active) closeSwipe();
    setDragging(active);
  }, [closeSwipe]);

  const move = useCallback((from: number, to: number) => {
    const row = rows[from];
    if (writing.current || !row || !rows[to] || from === to) return;
    const next = [...rows];
    next.splice(from, 1);
    next.splice(to, 0, row);
    writing.current = true;
    setBusy(true);
    setError('');
    setRows(next);
    saveFormTemplateOrder(next).catch(() => {
      setRows(rows);
      setError('排序儲存失敗，已恢復原順序。');
    }).finally(() => {
      writing.current = false;
      setBusy(false);
    });
  }, [rows]);

  function openDialog(action: Dialog['action'], row: FormTemplateRow) {
    closeSwipe();
    setName(row.name);
    setDialogError('');
    setDialog({ action, row });
  }

  async function commitDialog() {
    if (!dialog || writing.current) return;
    const { action, row } = dialog;
    const id = formTemplateRowKey(row);
    writing.current = true;
    setBusy(true);
    setDialogError('');
    try {
      if (action === 'rename') {
        await renameFormTemplate(row, name);
        setRows(current => current.map(item => formTemplateRowKey(item) === id ? { ...item, name: name.trim() } : item));
      } else {
        await removeFormTemplate(row);
        swipeRows.current.delete(id);
        setRows(current => current.filter(item => formTemplateRowKey(item) !== id));
      }
      setDialog(null);
    } catch {
      setDialogError(action === 'rename' ? '無法儲存名稱，請再試一次。' : '無法刪除範本，請再試一次。');
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  return (
    <IosScreen>
      <IosNavBar mode="large" title="自訂表單" subtitle="自訂固定常用表單，輸出PDF或印出" />
      <Animated.ScrollView ref={scrollRef} scrollEnabled={!dragging} scrollEventThrottle={16}
        onContentSizeChange={(_, height) => { contentHeight.value = height; }}
        contentInsetAdjustmentBehavior="automatic" contentContainerStyle={[styles.page, { paddingBottom: bottomInset }]}>
        <Pressable style={[styles.card, styles.importCard]} accessibilityRole="button"
          accessibilityLabel="匯入表單，手動框選或 AI 辨識欄位"
          onPress={() => { if (!writing.current && !dragging) onImport(); }}>
          <View style={styles.badge}>
            <Ionicons name="document-attach-outline" size={22} color={c.accentSoft} />
          </View>
          <View style={styles.details}>
            <Text style={styles.title}>匯入表單</Text>
            <Text style={styles.subtitle}>匯入文件或拍攝紙本，手動框選或用 AI 辨識欄位</Text>
          </View>
          <Ionicons name="chevron-forward" size={19} color={c.accentSoft} />
        </Pressable>
        <View style={styles.list}>
          <Text accessibilityRole="header" style={styles.heading}>表單範本</Text>
          {rows.length > 0 && <Text style={styles.subtitle}>{Platform.OS === 'web'
            ? '左滑或點選「⋯」管理範本，拖曳左側把手可排序。'
            : '左滑可管理範本，長按左側把手可排序。'}</Text>}
          {loading && <ActivityIndicator accessibilityLabel="正在載入範本" color={c.accentSoft} />}
          {error ? <Text accessibilityRole="alert" style={styles.error}>{error}</Text> : null}
          {!loading && error && !rows.length && (
            <Pressable accessibilityRole="button" onPress={() => { setError(''); setLoading(true); setRetry(n => n + 1); }}>
              <Text style={styles.actionText}>重新載入</Text>
            </Pressable>
          )}
          {!loading && !error && !rows.length && <Text style={styles.subtitle}>匯入文件即可建立新範本。</Text>}
        </View>
        <View style={styles.list}>
          {rows.map((row, index) => {
            const id = formTemplateRowKey(row);
            let swipeRef = swipeRows.current.get(id);
            if (!swipeRef) {
              swipeRef = createRef<SwipeableMethods>();
              swipeRows.current.set(id, swipeRef);
            }
            return (
              <DraggableSettingsRow key={id} index={index} count={rows.length} moveLabel={row.name}
                estimatedRowHeight={64} positions={positions} scrollRef={scrollRef} scrollOffset={scrollOffset}
                scrollContentHeight={contentHeight} dropIndicator={dropIndicator} onMove={move}
                onDragActiveChange={onDragActiveChange} disabled={busy} accessibleMove pressDelay={Platform.OS === 'web' ? 0 : 180}
                rowStyle={styles.rowFrame} handleStyle={styles.handle}>
                <ReanimatedSwipeable
                  ref={swipeRef}
                  containerStyle={styles.swipeRow} enabled={!busy && !dragging}
                  friction={1.5} overshootRight={false} rightThreshold={42}
                  onSwipeableOpenStartDrag={() => trackSwipe(id)}
                  onSwipeableWillOpen={() => trackSwipe(id)}
                  onSwipeableClose={() => { if (openedSwipe.current === id) openedSwipe.current = null; }}
                  renderRightActions={() => (
                    <View style={styles.swipeActions}>
                      {row.kind === 'pdf' && <RowAction label="編輯欄位" name={row.name} icon="create-outline"
                        onPress={() => { closeSwipe(); onEdit(row.id); }} />}
                      <RowAction label="改名" name={row.name} icon="pencil-outline" onPress={() => openDialog('rename', row)} />
                      <RowAction label="刪除" name={row.name} icon="trash-outline" destructive onPress={() => openDialog('delete', row)} />
                    </View>
                  )}>
                  <View style={styles.rowFront}>
                    <Pressable accessibilityRole="button" accessibilityLabel={row.name}
                      style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]} onPress={() => {
                        if (openedSwipe.current) closeSwipe();
                        else if (!writing.current && !dragging) onOpen(row);
                      }}>
                      <View style={styles.badge}><Text style={styles.number}>{index + 1}</Text></View>
                      <View style={styles.details}>
                        <Text style={styles.title} numberOfLines={2}>{row.name}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={17} color={c.textMuted} />
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={'管理 ' + row.name} style={styles.more}
                      disabled={busy || dragging} onPress={() => {
                        trackSwipe(id);
                        swipeRef.current?.openRight();
                      }}>
                      <Ionicons name="ellipsis-horizontal" size={21} color={c.accentSoft} />
                    </Pressable>
                  </View>
                </ReanimatedSwipeable>
              </DraggableSettingsRow>
            );
          })}
        </View>
      </Animated.ScrollView>
      <Modal transparent visible={!!dialog} animationType="fade" onRequestClose={() => { if (!busy) setDialog(null); }}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {dialog && <View style={styles.dialog} accessibilityViewIsModal>
            <Text style={styles.heading}>{dialog.action === 'rename' ? '修改範本名稱' : '刪除「' + dialog.row.name + '」？'}</Text>
            {dialog.action === 'rename' ? (
              <TextInput autoFocus accessibilityLabel="範本名稱" value={name} onChangeText={setName} maxLength={80}
                editable={!busy} style={styles.input} returnKeyType="done"
                onSubmitEditing={() => { if (name.trim()) void commitDialog(); }} />
            ) : (
              <Text style={styles.subtitle}>{dialog.row.kind === 'builtIn'
                ? '此範本會從清單移除，已填寫的草稿會保留。'
                : '匯入的底稿與欄位設定會一併刪除。已匯出的 PDF 會保留。'}</Text>
            )}
            {!!dialogError && <Text accessibilityRole="alert" style={styles.error}>{dialogError}</Text>}
            <View style={styles.dialogActions}>
              <Pressable accessibilityRole="button" disabled={busy} style={styles.button} onPress={() => setDialog(null)}>
                <Text style={styles.title}>取消</Text>
              </Pressable>
              <Pressable accessibilityRole="button" style={[styles.button, styles.primary,
                (busy || (dialog.action === 'rename' && !name.trim())) && styles.pressed]}
                disabled={busy || (dialog.action === 'rename' && !name.trim())} onPress={() => void commitDialog()}>
                <Text style={dialog.action === 'delete' ? styles.error : styles.actionText}>
                  {dialog.action === 'delete' ? '刪除範本' : '儲存名稱'}
                </Text>
              </Pressable>
            </View>
          </View>}
        </KeyboardAvoidingView>
      </Modal>
    </IosScreen>
  );
}

function RowAction({ label, name, icon, destructive, onPress }: {
  label: string; name: string; icon: React.ComponentProps<typeof Ionicons>['name']; destructive?: boolean; onPress: () => void;
}) {
  const color = destructive ? c.dangerBright : c.accentSoft;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label + ' ' + name} style={styles.swipeAction} onPress={onPress}>
      <Ionicons name={icon} size={18} color={color} />
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 10 },
  list: { gap: 7 },
  heading: { color: c.text, fontSize: 17, fontWeight: '700' },
  card: { backgroundColor: c.card, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, borderRadius: 12 },
  importCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, backgroundColor: c.elevated, borderColor: c.accentSoft },
  rowFrame: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 12,
    borderColor: c.border, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  handle: { minWidth: 44, minHeight: 44, marginLeft: 2, marginRight: 8, backgroundColor: 'transparent' },
  swipeRow: { flex: 1, alignSelf: 'stretch' },
  rowFront: { flex: 1, flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, minHeight: 58 },
  rowMain: { flex: 1, minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  more: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  badge: { minWidth: 25, justifyContent: 'center', alignItems: 'center' },
  number: { color: c.accentSoft, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  details: { flex: 1, minWidth: 0 },
  title: { color: c.text, fontSize: 16, fontWeight: '600' },
  subtitle: { color: c.textSecondary, fontSize: 13, marginTop: 3 },
  swipeActions: { flexDirection: 'row', backgroundColor: c.inset },
  swipeAction: { alignItems: 'center', justifyContent: 'center', minWidth: 56, gap: 4, paddingHorizontal: 5 },
  actionText: { color: c.accentSoft, fontWeight: '600', fontSize: 14 },
  error: { color: c.dangerBright, fontSize: 14, fontWeight: '600' },
  pressed: { opacity: 0.6 },
  overlay: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 22, backgroundColor: c.overlay },
  dialog: { gap: 12, width: '100%', maxWidth: 430, padding: 16, borderRadius: 14, backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  input: { color: c.text, padding: 11, minHeight: 44, fontSize: 16, borderRadius: 9, borderWidth: 1, borderColor: c.border, backgroundColor: c.inset },
  dialogActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  button: { minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', alignItems: 'center', borderRadius: 9, borderWidth: 1, borderColor: c.border },
  primary: { backgroundColor: c.elevated, borderColor: c.accentSoft },
});
