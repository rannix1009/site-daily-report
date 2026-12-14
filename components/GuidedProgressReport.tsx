import { Ionicons } from '@expo/vector-icons';
import { KeyboardStickyView } from 'react-native-keyboard-controller';
import { IosNavBar, IosNavIconButton, useIosBottomInset } from '@/components/ios/IosNavBar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import React, { useCallback, useRef, useState } from 'react';
import { Alert, Keyboard, Modal, Platform, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import { AppTheme as c } from '@/constants/app-theme';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import Animated, { useAnimatedRef, useScrollViewOffset, useSharedValue } from 'react-native-reanimated';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { assignedWorkers, editItemField, formatGuide, itemValue, workColumns, type GuideItem, type GuideSection, type GuideTemplate, type GuideValues, type WorkColumn } from '@/lib/progressGuide';

export function ReportAction({ title, onPress, primary, disabled, label, selected }: {
  title: string; onPress: () => void; primary?: boolean; disabled?: boolean; label?: string; selected?: boolean;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label || title} disabled={disabled} aria-selected={selected} accessibilityState={{ disabled: !!disabled, selected }}
    onPress={onPress} style={({ pressed }) => [styles.action, primary && styles.primary, disabled && styles.disabled, pressed && styles.pressed]}>
    <Text style={[styles.actionText, primary && styles.primaryText]}>{title}</Text>
  </Pressable>;
}
export function ReportBackBar({ title, subtitle, back, backLabel = '返回', right, disabled, showHome = false }: {
  title: string; subtitle?: string; back: () => void; backLabel?: string; right?: React.ReactNode; disabled?: boolean; showHome?: boolean;
}) {
  return <IosNavBar title={title} subtitle={subtitle} right={right} showHome={showHome} leftExtra={
    <Pressable accessibilityRole="button" accessibilityLabel={backLabel} disabled={disabled} onPress={back} style={styles.back}>
      <Ionicons name="chevron-back" size={24} color={c.accentSoft} /><Text style={styles.actionText}>返回</Text>
    </Pressable>
  } />;
}

export function ReportOptions({ choose, edit, fill }: { choose: () => void; edit: () => void; fill: () => void }) {
  const [open, setOpen] = useState(false);
  const { top } = useSafeAreaInsets();
  const pending = useRef<(() => void) | null>(null);
  function select(action: () => void) {
    setOpen(false);
    if (Platform.OS === 'ios') pending.current = action;
    else action();
  }
  function completeDismissal() {
    const action = pending.current;
    pending.current = null;
    action?.();
  }
  const actions = [
    { label: '切換範本', icon: 'swap-horizontal-outline', action: choose },
    { label: '自訂範本', icon: 'create-outline', action: edit },
    { label: 'AI 自動填寫', icon: 'sparkles-outline', action: fill },
  ] as const;
  return <>
    <IosNavIconButton accessibilityLabel="回報選項" onPress={() => { Keyboard.dismiss(); setOpen(true); }}>
      <Ionicons name="ellipsis-horizontal-circle-outline" size={26} color={c.accentSoft} />
    </IosNavIconButton>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} onDismiss={completeDismissal}>
      <View style={styles.menuOverlay} accessibilityViewIsModal>
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="關閉回報選項" onPress={() => setOpen(false)} />
        <View style={[styles.menu, { top: top + 45 }]}>
          {actions.map(({ label, icon, action }) => <Pressable key={label} accessibilityRole="button"
            style={({ pressed }) => [styles.menuAction, pressed && styles.pressed]} onPress={() => select(action)}>
            <Ionicons name={icon} size={20} color={c.accentSoft} /><Text style={styles.menuLabel}>{label}</Text>
          </Pressable>)}
        </View>
      </View>
    </Modal>
  </>;
}

export function ReportFooter({ children }: React.PropsWithChildren) {
  const inset = useIosBottomInset();
  return <KeyboardStickyView offset={{ opened: inset - 6 }} style={[styles.footer, { paddingBottom: inset }]}>{children}</KeyboardStickyView>;
}

export function ReportPreview({ title, text, back, copy }: {
  title: string; text: string; back: () => void; copy: () => void;
}) {
  return <>
    <AppKeyboardAwareScrollView style={styles.scroll} contentContainerStyle={styles.page}>
      <Text style={styles.title}>{title}</Text>
      <Text selectable style={styles.preview}>{text}</Text>
    </AppKeyboardAwareScrollView>
    <ReportFooter><View style={styles.footerRow}>
      <ReportAction title="返回填寫" onPress={back} />
      <View style={styles.fill}><ReportAction primary title="複製回報文字" onPress={copy} /></View>
    </View></ReportFooter>
  </>;
}

function Field({ label, ...props }: TextInputProps & { label: string }) {
  return <View style={styles.field}><Text style={styles.fieldLabel}>{label}</Text>
    <ClearableTextInput accessibilityLabel={label} placeholderTextColor={c.textDim} style={[styles.input, props.multiline && styles.multiline]} {...props} />
  </View>;
}
function DisplayToggle({ label, value, onChange, enabledText = '顯示', disabledText = '隱藏' }: {
  label: string; value: boolean; onChange: (value: boolean) => void; enabledText?: string; disabledText?: string;
}) {
  return <View style={styles.toggleRow}>
    <View style={styles.fill}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Text style={styles.toggleStatus}>{value ? enabledText : disabledText}</Text>
    </View>
    <AppSwitch accessibilityLabel={label} value={value} onValueChange={onChange} />
  </View>;
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);
export type ReportPage = 'form' | 'preview' | 'settings';
type Props = {
  page: ReportPage; setPage: (page: ReportPage) => void;
  template: GuideTemplate; today: string; values: GuideValues; change: (key: keyof GuideValues, value: string) => void;
  extras: Record<string,string>; changeExtra: (id: string, value: string) => void;
  work: GuideItem[]; done: GuideItem[]; patch: (completed: boolean, update: (list: GuideItem[]) => GuideItem[]) => void;
  preview: string; copy: () => void; choose: () => void; autofill: () => void; save: (template: GuideTemplate) => Promise<void>;
};

export function TemplateEditor({ template, save, close, values, work, done, extras, today, isNew }: Pick<Props, 'template' | 'save' | 'values' | 'work' | 'done' | 'extras' | 'today'> & { close: () => void; isNew?: boolean }) {
  const personal = template.id.startsWith('personal_');
  const [name, setName] = useState(personal ? template.name : '我的' + template.name);
  const [guide, setGuide] = useState(template.guide);
  const [showPreview, setShowPreview] = useState(false);
  const [dragging, setDragging] = useState(false);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useScrollViewOffset(scrollRef);
  const contentHeight = useSharedValue(0);
  const positions = useSharedValue<{ y: number; height: number }[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  function changeSection(id: string, patch: Partial<GuideSection>) {
    setGuide(g => ({ ...g, sections: g.sections.map(s => s.id === id ? { ...s, ...patch } : s) }));
  }
  const move = useCallback((from: number, to: number) => {
    setGuide(g => {
      if (from === to || from < 0 || to < 0 || from >= g.sections.length || to >= g.sections.length) return g;
      const sections = [...g.sections];
      const [section] = sections.splice(from, 1);
      sections.splice(to, 0, section);
      return { ...g, sections };
    });
  }, []);
  async function commit(asCopy: boolean) {
    if (!name.trim() || guide.sections.some(s => s.enabled && !s.title.trim()) || !guide.sections.some(s => s.enabled)) {
      setError('請填寫範本與段落名稱，並保留至少一個段落。'); return;
    }
    if (guide.sections.some(s => s.enabled && s.kind === 'crew') && (!guide.managerLabel.trim() || !guide.workerLabel.trim())) {
      setError('請填寫兩個出工欄位的名稱。'); return;
    }
    setBusy(true);
    try {
      await save({ id: asCopy || !personal ? 'personal_' + uid() : template.id,
        name: asCopy && name.trim() === template.name ? name.trim() + '（副本）' : name.trim(), guide });
      close();
    } catch { setBusy(false); setError('儲存失敗，請再試一次。'); }
  }
  if (showPreview) return <>
    <ReportBackBar title="範本預覽" back={() => setShowPreview(false)} />
    <AppKeyboardAwareScrollView key="template-preview" style={styles.scroll} contentContainerStyle={styles.page}>
      <Text style={styles.title}>{name.trim() || '範本預覽'}</Text>
      {guide.showNames && !values.managerNames.trim() && guide.sections.some(section => section.kind === 'crew' && section.enabled) &&
        <Text style={styles.label}>目前回報還沒有填寫管理人員姓名。</Text>}
      <Text selectable style={styles.preview}>{formatGuide(guide, values, work, done, extras, today)}</Text>
    </AppKeyboardAwareScrollView>
    <ReportFooter><ReportAction primary title="返回編輯範本" onPress={() => setShowPreview(false)} /></ReportFooter>
  </>;
  return <>
    <ReportBackBar title="自訂範本" disabled={busy} back={close} />
    <AppKeyboardAwareScrollView key="template-editor" ref={scrollRef} style={styles.scroll} bottomOffset={64} disableScrollOnKeyboardHide
      scrollEnabled={!dragging} onContentSizeChange={(_, height) => { contentHeight.value = height; }} contentContainerStyle={styles.page}>
      <Field label="範本名稱" value={name} onChangeText={setName} />
      <View style={styles.card}><Text style={styles.heading}>回報標頭</Text>
        <View style={styles.row}>{(['daily', 'toolbox'] as const).map(kind => <ReportAction key={kind}
          primary={guide.kind === kind} title={kind === 'daily' ? '日期在前' : '工程名稱在前'}
          onPress={() => setGuide(g => ({ ...g, kind }))} />)}</View>
        {guide.kind === 'toolbox' && <Field label="會議名稱" value={guide.meetingTitle ?? '工具箱會議'}
          onChangeText={meetingTitle => setGuide(g => ({ ...g, meetingTitle }))} />}
      </View>
      <Text style={styles.heading}>回報段落</Text>
      <Text style={styles.label}>長按左側把手，再上下拖曳。</Text>
      <View style={styles.sectionList}>
        {guide.sections.map((section, index) => <DraggableSettingsRow key={section.id} index={index} count={guide.sections.length}
          estimatedRowHeight={120} positions={positions} dropIndicator={dropIndicator} scrollRef={scrollRef} scrollOffset={scrollOffset}
          scrollContentHeight={contentHeight} onMove={move} onDragActiveChange={setDragging}
          moveLabel={'段落 ' + section.title} containerStyle={styles.card} rowStyle={styles.sectionRow}>
          <View style={styles.sectionFields}>
            <ClearableTextInput accessibilityLabel={'第 ' + (index + 1) + ' 段名稱'} value={section.title}
              onChangeText={title => changeSection(section.id, { title })} style={styles.input}
              placeholder="段落名稱" placeholderTextColor={c.textDim} />
            <DisplayToggle label="在回報顯示" enabledText="顯示此段落" disabledText="隱藏此段落"
              value={section.enabled} onChange={enabled => changeSection(section.id, { enabled })} />
            {section.kind === 'custom' && <Pressable accessibilityRole="button" accessibilityLabel={'刪除段落 ' + section.title}
              style={styles.deleteSection} onPress={() => setGuide(g => ({ ...g, sections: g.sections.filter(s => s.id !== section.id) }))}>
              <Ionicons name="trash-outline" size={17} color={c.dangerBright} />
              <Text style={styles.deleteText}>刪除段落</Text>
            </Pressable>}
          </View>
        </DraggableSettingsRow>)}
      </View>
      <ReportAction title="＋ 新增文字段落" onPress={() => setGuide(g => ({ ...g, sections: [...g.sections, { id: uid(), kind: 'custom', title: '補充事項', enabled: true }] }))} />
      <View style={styles.card}>
        <Text style={styles.heading}>人數欄位</Text>
        <Field label="管理人員欄名" value={guide.managerLabel} onChangeText={managerLabel => setGuide(g => ({ ...g, managerLabel }))} />
        <Field label="總出工數欄名" value={guide.workerLabel} onChangeText={workerLabel => setGuide(g => ({ ...g, workerLabel }))} />
        <DisplayToggle label="附管理人員姓名" enabledText="顯示姓名欄，並列入回報" disabledText="只顯示管理人數"
          value={guide.showNames} onChange={showNames => setGuide(g => ({ ...g, showNames }))} />
      </View>
      <View style={styles.card}><Text style={styles.heading}>每個工項要填什麼？</Text>
        {(Object.keys(workColumns) as WorkColumn[]).map(key => <DisplayToggle key={key} label={workColumns[key]}
          value={guide.columns.includes(key)} onChange={enabled => setGuide(g => ({
            ...g, columns: enabled ? [...g.columns, key] : g.columns.filter(k => k !== key),
          }))} />)}
        {guide.columns.map(key => <Field key={key} label={workColumns[key] + '欄名'} value={guide.columnLabels?.[key] ?? workColumns[key]}
          onChangeText={label => setGuide(g => ({ ...g, columnLabels: { ...g.columnLabels, [key]: label } }))} />)}
      </View>
      {personal && !isNew && <ReportAction title="另存副本" disabled={busy} onPress={() => void commit(true)} />}
    </AppKeyboardAwareScrollView>
    <ReportFooter>
      {error ? <Text accessibilityRole="alert" style={styles.label}>{error}</Text> : null}
      <View style={styles.footerRow}>
        <ReportAction title="預覽範本" disabled={busy} onPress={() => { Keyboard.dismiss(); setShowPreview(true); }} />
        <View style={styles.fill}><ReportAction primary title={personal && !isNew ? '儲存變更' : '儲存我的範本'} disabled={busy} onPress={() => void commit(false)} /></View>
      </View>
    </ReportFooter>
  </>;
}

export function GuidedProgressReport(p: Props) {
  const { page, setPage } = p;
  const [returnPage, setReturnPage] = useState<ReportPage>('form');
  const [newNames, setNewNames] = useState({ work: '', completed: '' });
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const { guide } = p.template;
  const assigned = assignedWorkers(p.work);
  const valueField = (key: keyof GuideValues, label: string, props?: TextInputProps) =>
    <Field label={label} value={p.values[key]} onChangeText={s => p.change(key, props?.keyboardType === 'number-pad' ? s.replace(/\D/g, '') : s)} {...props} />;
  function workList(completed: boolean) {
    const list = completed ? p.done : p.work;
    const kind = completed ? 'completed' : 'work';
    const title = completed ? '已完成工作名稱' : '工項名稱';
    function add() {
      const name = newNames[kind].trim();
      if (!name) return;
      const item = { id: uid(), name, fields: [] };
      p.patch(completed, prev => [...prev, item]);
      setNewNames(v => ({ ...v, [kind]: '' }));
      setExpanded(previous => new Set(previous).add(item.id));
    }
    return <>
      {list.map((item, index) => {
        const edit = (fn: (item: GuideItem) => GuideItem) => p.patch(completed, prev => prev.map(i => i.id === item.id ? fn(i) : i));
        const quantity = itemValue(item, 'quantity').split('/');
        const summary = completed ? itemValue(item, 'quantity') : guide.columns.map(key => {
          const val = itemValue(item, key);
          if (!val) return '';
          return key === 'percent' ? val + '%' : key === 'workers' ? val + '人' : val;
        }).filter(Boolean).join(' · ');
        const open = expanded.has(item.id);
        return <View key={item.id} style={styles.item}>
          <Pressable accessibilityRole="button" aria-expanded={open} accessibilityState={{ expanded: open }}
            accessibilityLabel={(open ? '收合' : '展開') + item.name} onPress={() => {
              if (open) Keyboard.dismiss();
              setExpanded(previous => {
                const next = new Set(previous);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                return next;
              });
            }} style={({ pressed }) => [styles.itemHeader, pressed && styles.pressed]}>
            <View style={styles.fill}><Text style={styles.itemName}>{index + 1}. {item.name || '未命名工項'}</Text>
              {!open && summary ? <Text style={styles.label}>{summary}</Text> : null}
            </View>
            <View style={styles.disclosure}>
              <Text style={styles.disclosureText}>{open ? '收合' : '展開'}</Text>
              <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={22} color={c.text} />
            </View>
          </Pressable>
          {open && <>
            <Field label={(index + 1) + '. ' + title} value={item.name} onChangeText={name => edit(i => ({ ...i, name }))} />
            {completed ? <View style={styles.row}>{['已完成數量', '總數量'].map((label, j) => <View key={label} style={styles.half}>
              <Field label={label} keyboardType="number-pad" value={quantity[j] || ''} onChangeText={text => edit(i => {
                const [a = '', b = ''] = itemValue(i, 'quantity').split('/');
                const n = text.replace(/\D/g, '');
                return editItemField(i, 'quantity', j ? a + '/' + n : n + '/' + b);
              })} /></View>)}</View> : guide.columns.map(key => {
              if (key === 'due') {
                const savedDue = itemValue(item, key);
                const due = /^\d{4}-\d{2}-\d{2}$/.test(savedDue) ? savedDue : p.today;
                return <View key={key} style={styles.field}><Text style={styles.label}>{guide.columnLabels?.due?.trim() || workColumns.due}</Text>
                  <ReportDateStrip selectedDate={due} collapsedCaption={guide.columnLabels?.due?.trim() || workColumns.due}
                    collapsible defaultCollapsed onSelectDate={date => edit(i => editItemField(i, 'due', date))} />
                  {savedDue && savedDue !== due && <Text style={styles.label}>原填寫日期 {savedDue}</Text>}
                </View>;
              }
              return <Field key={key} label={(guide.columnLabels?.[key]?.trim() || workColumns[key]) + (key === 'percent' ? '（%）' : '（人）')}
                value={itemValue(item, key)} keyboardType="number-pad" onChangeText={text => {
                  const n = text.replace(/\D/g, '');
                  edit(i => editItemField(i, key, key === 'percent' && n ? String(Math.min(100, Number(n))) : n));
                }} />;
            })}
            <ReportAction title="移除" label={'移除' + item.name} onPress={() => Alert.alert('移除這項工作？', item.name, [
              { text: '取消', style: 'cancel' }, { text: '移除', style: 'destructive', onPress: () => p.patch(completed, prev => prev.filter(i => i.id !== item.id)) },
            ])} />
          </>}
        </View>;
      })}
      <Field label={'新增' + title} placeholder={completed ? '例：28F 單元吊裝' : '例：28F 單元打膠'} value={newNames[kind]}
        onChangeText={name => setNewNames(v => ({ ...v, [kind]: name }))} onSubmitEditing={add} />
      <ReportAction title={completed ? '＋ 加入已完成工作' : '＋ 加入工項'} disabled={!newNames[kind].trim()} onPress={add} />
    </>;
  }
  function finishEntry() {
    Keyboard.dismiss();
    for (const kind of ['work', 'completed'] as const) {
      const name = newNames[kind].trim();
      if (name) {
        const item = { id: uid(), name, fields: [] };
        p.patch(kind === 'completed', prev => [...prev, item]);
      }
    }
    setNewNames({ work: '', completed: '' });
  }
  const preview = () => { finishEntry(); setPage('preview'); };
  const choose = () => { finishEntry(); p.choose(); };
  const options = <ReportOptions fill={() => { finishEntry(); p.autofill(); }} choose={choose}
    edit={() => { finishEntry(); setReturnPage(page); setPage('settings'); }} />;
  const bar = <ReportBackBar title="進度回報" subtitle={p.template.name} back={choose} backLabel="返回選擇範本" right={options} showHome />;
  if (page === 'settings') return <TemplateEditor {...p} close={() => setPage(returnPage)} />;
  if (page === 'preview') return <>{bar}<ReportPreview title={p.template.name} text={p.preview} back={() => setPage('form')} copy={p.copy} /></>;
  return <>{bar}
    <AppKeyboardAwareScrollView style={styles.scroll} bottomOffset={56} disableScrollOnKeyboardHide contentContainerStyle={styles.page}>

      <View style={styles.card}>
        <Text style={styles.heading}>回報資料</Text>
        {valueField('reportTitle', '工地或工程名稱', { placeholder: '例：台北雙星' })}
        <ReportDateStrip selectedDate={p.values.date} onSelectDate={d => p.change('date', d)} collapsible />
        {valueField('weather', '天氣', { placeholder: '例：陰' })}
      </View>
      {guide.sections.filter(s => s.enabled).map(s => <View key={s.id} style={styles.card}>
        <Text style={styles.heading}>{s.title}</Text>
        {s.kind === 'crew' ? <>
          {valueField('managerCount', guide.managerLabel + '（人）', { keyboardType: 'number-pad' })}
          {guide.showNames && valueField('managerNames', '管理人員姓名', { placeholder: '例：玄修／靜傑' })}
          {valueField('actualWorkerCount', guide.workerLabel + '（人）', { keyboardType: 'number-pad', placeholder: '留空時加總各工項人數' })}
          {assigned !== undefined && <Text style={styles.label}>各工項合計 {assigned} 人{p.values.actualWorkerCount && Number(p.values.actualWorkerCount) !== assigned
            ? '，回報會採用手填的 ' + p.values.actualWorkerCount + ' 人。' : '。'}</Text>}
        </> : s.kind === 'work' || s.kind === 'completed' ? workList(s.kind === 'completed')
          : <Field label={s.title + '內容'} multiline placeholder="每行一項" value={s.kind === 'notes' ? p.values.notes : s.kind === 'todo' ? p.values.todoItems : p.extras[s.id] || ''}
            onChangeText={text => s.kind === 'notes' ? p.change('notes', text) : s.kind === 'todo' ? p.change('todoItems', text) : p.changeExtra(s.id, text)} />}
      </View>)}
    </AppKeyboardAwareScrollView>
    <ReportFooter><ReportAction primary title="預覽回報" onPress={preview} /></ReportFooter>
  </>;
}
const styles = StyleSheet.create({
  scroll: { flex: 1 }, fill: { flex: 1, minWidth: 0 },
  footer: { paddingHorizontal: 12, paddingTop: 5, gap: 4, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.surface },
  footerRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  page: { paddingHorizontal: 12, paddingVertical: 12, gap: 11 }, row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 5 },
  back: { minHeight: 44, flexDirection: 'row', alignItems: 'center' },
  title: { fontSize: 24, fontWeight: '800', color: c.text }, heading: { fontSize: 19, fontWeight: '700', color: c.text },
  card: { backgroundColor: c.card, borderRadius: 12, paddingHorizontal: 11, paddingVertical: 13, borderWidth: 1, borderColor: c.border, gap: 9 },
  field: { gap: 5 }, fieldLabel: { color: c.text, fontSize: 15, fontWeight: '700' }, label: { color: c.textSecondary, fontSize: 15 }, half: { flex: 1, minWidth: 90 },
  sectionList: { gap: 8 },
  sectionRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  sectionFields: { flex: 1, minWidth: 0, gap: 4 },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  toggleStatus: { color: c.textMuted, fontSize: 13, marginTop: 2 },
  deleteSection: { alignSelf: 'flex-start', minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 5 },
  deleteText: { color: c.dangerBright, fontWeight: '600' },
  input: { color: c.text, fontSize: 16, borderRadius: 9, backgroundColor: c.inset, padding: 10, borderWidth: 1, borderColor: c.border, minHeight: 44 },
  multiline: { minHeight: 58, textAlignVertical: 'top' },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 10, alignItems: 'center', backgroundColor: c.elevated },
  menuOverlay: { flex: 1, backgroundColor: c.overlay },
  menu: { position: 'absolute', right: 12, minWidth: 176, backgroundColor: c.surface, borderColor: c.border, borderWidth: 1, borderRadius: 12, padding: 4 },
  menuAction: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  menuLabel: { color: c.text, fontSize: 16, fontWeight: '600' },
  actionText: { color: c.accentSoft, fontSize: 15, fontWeight: '600' }, primary: { backgroundColor: c.primaryFill },
  primaryText: { color: c.textOnPrimary }, disabled: { opacity: 0.45 }, pressed: { opacity: 0.75 },
  itemHeader: { flexDirection: 'row', alignItems: 'center', minHeight: 44, gap: 8 },
  disclosure: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 4,
    backgroundColor: c.elevated, borderWidth: 1, borderColor: c.accentSoft, borderRadius: 8 },
  disclosureText: { color: c.text, fontWeight: '700', fontSize: 14 },
  itemName: { fontSize: 17, fontWeight: '600', color: c.text },
  item: { gap: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, paddingVertical: 5 },
  preview: { color: c.text, backgroundColor: c.card, borderRadius: 12, padding: 15, fontSize: 16, lineHeight: 25 },
});
