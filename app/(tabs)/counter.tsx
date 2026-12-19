import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useIsFocused } from '@react-navigation/native';
import { requireOptionalNativeModule } from 'expo';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';

import { IosNavBar, IosNavTextButton, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c, colorWithAlpha } from '@/constants/app-theme';
import { AppStyles } from '@/constants/app-styles';
import { showToast } from '@/lib/toast';
import {
  changeCount, COUNTER_STEPS, COUNTER_UNITS, counterSummaryText, counterTapLine, counterTaps, counterTapsText, createCounter,
  MAX_COUNTER_LOG, MAX_COUNTERS, parseCounterStore, reachedTarget, recentDays, resetCount, TAP_COUNTER_KEY, todayCount, undoLast,
  type CounterCopyMode, type CounterCopyRange, type CounterStore, type TapCounter,
} from '@/lib/tapCounter';

// 計數時螢幕不要自動變暗鎖定（只在這頁開著時）
const keepAwake = Platform.OS === 'ios' ? requireOptionalNativeModule<{
  activate: (tag: string) => Promise<boolean>; deactivate: (tag: string) => Promise<boolean>;
}>('ExpoKeepAwake') : null;
const time = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

function confirm(title: string, message: string, action: string) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n' + message));
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: action, style: 'destructive', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

export default function CounterScreen() {
  const focused = useIsFocused();
  const bottom = useIosBottomInset(12);
  const [store, setStore] = useState<CounterStore | null>(null);
  const [editing, setEditing] = useState<TapCounter | null>(null);
  const [showLog, setShowLog] = useState(false);
  const [showCopy, setShowCopy] = useState(false);
  const [notice, setNotice] = useState('');
  const latest = useRef<CounterStore | null>(null);

  useEffect(() => {
    let active = true;
    void AsyncStorage.getItem(TAP_COUNTER_KEY).catch(() => null).then(raw => {
      if (!active) return;
      const loaded = parseCounterStore(raw);
      latest.current = loaded;
      setStore(loaded);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!focused || !keepAwake) return;
    const module = keepAwake;
    const tag = 'site-tap-counter-' + Date.now();
    const activation = module.activate(tag).catch(() => false);
    return () => { void activation.then(active => active && module.deactivate(tag)).catch(() => {}); };
  }, [focused]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 2500);
    return () => clearTimeout(timer);
  }, [notice]);

  const save = (next: CounterStore) => {
    latest.current = next;
    setStore(next);
    void AsyncStorage.setItem(TAP_COUNTER_KEY, JSON.stringify(next)).catch(() => setNotice('儲存失敗，請確認手機空間'));
  };
  const updateCounter = (id: string, change: (counter: TapCounter) => TapCounter) => {
    const current = latest.current;
    if (!current) return;
    save({ ...current, counters: current.counters.map(counter => counter.id === id ? change(counter) : counter) });
  };

  if (!store) return <IosScreen><IosNavBar title="點擊計數器" /></IosScreen>;
  const counter = store.counters.find(item => item.id === store.selectedId) ?? store.counters[0];
  const today = todayCount(counter);
  const last = counter.log[counter.log.length - 1];
  const percent = counter.target ? Math.min(100, Math.floor(counter.count / counter.target * 100)) : null;

  const tap = (direction: 1 | -1) => {
    const before = counter;
    const after = changeCount(before, direction * before.step);
    if (after === before) return;
    updateCounter(before.id, () => after);
    if (reachedTarget(before, after)) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      setNotice(`已達到目標 ${after.target} ${after.unit}！`);
    } else {
      void Haptics.impactAsync(direction > 0 ? Haptics.ImpactFeedbackStyle.Medium : Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
  };
  const reset = async () => {
    if (!counter.count || !await confirm(`把「${counter.name}」歸零？`, '今天的每日紀錄會保留；按「復原」可以救回來。', '歸零')) return;
    updateCounter(counter.id, resetCount);
    setNotice('已歸零，按「復原」可以救回來');
  };
  const undo = () => {
    if (!last) return;
    updateCounter(counter.id, undoLast);
    setNotice(last.kind === 'reset' ? `已復原歸零，回到 ${last.delta * -1}` : '已復原上一步');
  };
  const copyText = async (text: string) => {
    const ok = await Clipboard.setStringAsync(text).catch(() => false);
    if (ok) { setShowCopy(false); showToast('已複製，可以貼到 LINE'); }
    else showToast('複製失敗，請再試一次', 'error');
  };
  const copySheet = showCopy && <CopySheet counter={counter} mode={store.copyMode ?? 'result'} range={store.copyRange ?? 'today'}
    onChange={(copyMode, copyRange) => save({ ...(latest.current ?? store), copyMode, copyRange })}
    onCopy={text => void copyText(text)} onClose={() => setShowCopy(false)} />;
  const addCounter = () => {
    if (store.counters.length >= MAX_COUNTERS) { setNotice(`最多 ${MAX_COUNTERS} 個計數器`); return; }
    const created = createCounter('計數器 ' + (store.counters.length + 1));
    save({ ...store, selectedId: created.id, counters: [...store.counters, created] });
    setEditing(created);
  };

  return (
    <IosScreen>
      <IosNavBar title="點擊計數器" right={
        <IosNavTextButton label="複製" accessibilityLabel="複製到 LINE：目前結果或每一次的時間" onPress={() => setShowCopy(true)} />} />
      <View style={[s.body, { paddingBottom: bottom }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.tabsScroll} contentContainerStyle={s.tabs}>
          {store.counters.map(item => {
            const selected = item.id === counter.id;
            return <Pressable key={item.id} style={[s.tab, selected && s.tabSelected]} accessibilityRole="tab"
              accessibilityState={{ selected }} onPress={() => save({ ...store, selectedId: item.id })}
              onLongPress={() => setEditing(item)}>
              <Text style={[s.tabText, selected && s.tabTextSelected]} numberOfLines={1}>{item.name}</Text>
              <Text style={[s.tabCount, selected && s.tabTextSelected]}>{item.count}</Text>
            </Pressable>;
          })}
          <Pressable style={s.addTab} onPress={addCounter} accessibilityRole="button" accessibilityLabel="新增計數器">
            <Ionicons name="add" size={18} color={c.accent} /><Text style={s.addTabText}>新增</Text>
          </Pressable>
        </ScrollView>

        <Pressable style={s.titleRow} onPress={() => setEditing(counter)} accessibilityRole="button"
          accessibilityLabel={`修改 ${counter.name} 的設定`}>
          <Text style={s.title} numberOfLines={1}>{counter.name}</Text>
          <Ionicons name="settings-outline" size={18} color={c.textMuted} />
        </Pressable>
        <Text style={s.count} accessibilityLiveRegion="polite" adjustsFontSizeToFit numberOfLines={1}>
          {counter.count}<Text style={s.unit}> {counter.unit}</Text>
        </Text>
        {percent !== null && <View style={s.targetWrap}>
          <View style={s.bar}><View style={[s.barFill, { width: `${percent}%` }, percent >= 100 && s.barDone]} /></View>
          <Text style={s.meta}>目標 {counter.target} {counter.unit}・完成 {percent}%{percent < 100 ? `・還差 ${counter.target! - counter.count}` : ''}</Text>
        </View>}
        <Text style={s.meta}>今天 {today > 0 ? '+' : ''}{today}{last ? `・最後一次 ${time.format(last.at)}` : ''}{counter.step > 1 ? `・每次 +${counter.step}` : ''}</Text>
        {!!notice && <Text style={s.notice} accessibilityLiveRegion="polite">{notice}</Text>}

        <Pressable style={({ pressed }) => [s.plus, pressed && s.plusPressed]} onPress={() => tap(1)}
          accessibilityRole="button" accessibilityLabel={`加 ${counter.step}，目前 ${counter.count} ${counter.unit}`}>
          <Ionicons name="add" size={64} color={c.textOnPrimary} />
          <Text style={s.plusText}>點一下 +{counter.step}</Text>
        </Pressable>

        <View style={s.row}>
          <SmallButton icon="remove" label={`-${counter.step}`} onPress={() => tap(-1)} disabled={!counter.count} />
          <SmallButton icon="arrow-undo" label="復原" onPress={undo} disabled={!last} />
          <SmallButton icon="refresh" label="歸零" onPress={() => void reset()} disabled={!counter.count} />
          <SmallButton icon="list" label="紀錄" onPress={() => setShowLog(true)} />
        </View>
      </View>

      {editing && <CounterSettings counter={store.counters.find(item => item.id === editing.id) ?? editing}
        canDelete={store.counters.length > 1}
        onClose={() => setEditing(null)}
        onSave={next => { updateCounter(next.id, () => next); setEditing(null); }}
        onDelete={async () => {
          if (!await confirm(`刪除「${editing.name}」？`, '這個計數器和它的紀錄都會刪除，無法復原。', '刪除')) return;
          const counters = store.counters.filter(item => item.id !== editing.id);
          save({ ...store, counters, selectedId: counters[0].id });
          setEditing(null);
        }} />}

      <Modal visible={showLog} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setShowLog(false)}>
        <View style={s.sheet}>
          <View style={s.sheetHead}>
            <Text style={s.sheetTitle}>{counter.name}的紀錄</Text>
            <Pressable onPress={() => setShowLog(false)} hitSlop={10} accessibilityRole="button"><Text style={s.done}>完成</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={s.sheetBody}>
            <Text style={s.section}>每天的數量</Text>
            {recentDays(counter).length ? recentDays(counter).map(([day, value]) =>
              <View key={day} style={s.logRow}><Text style={s.logText}>{day.replace(/-/g, '/')}</Text>
                <Text style={s.logValue}>{value > 0 ? '+' : ''}{value} {counter.unit}</Text></View>)
              : <Text style={s.empty}>還沒有紀錄</Text>}
            <Text style={s.section}>最近的點擊</Text>
            {counter.log.length ? counter.log.slice(-40).reverse().map((entry, index) =>
              <View key={entry.at + '-' + index} style={s.logRow}>
                <Text style={s.logText}>{new Date(entry.at).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' })} {time.format(entry.at)}</Text>
                <Text style={s.logValue}>{entry.kind === 'reset' ? '歸零' : (entry.delta > 0 ? '+' : '') + entry.delta} → {entry.total}</Text>
              </View>) : <Text style={s.empty}>還沒有紀錄</Text>}
          </ScrollView>
          <View style={s.sheetFoot}><AppButton title="複製到 LINE" onPress={() => setShowCopy(true)} fullWidth /></View>
        </View>
        {/* 從紀錄裡打開時，疊在紀錄上面 */}
        {showLog && copySheet}
      </Modal>
      {!showLog && copySheet}
    </IosScreen>
  );
}

/** 複製到 LINE：先選要複製什麼，下面直接看到會貼上的文字 */
function CopySheet({ counter, mode, range, onChange, onCopy, onClose }: {
  counter: TapCounter; mode: CounterCopyMode; range: CounterCopyRange;
  onChange: (mode: CounterCopyMode, range: CounterCopyRange) => void; onCopy: (text: string) => void; onClose: () => void;
}) {
  const todayTaps = counterTaps(counter, 'today').length;
  const allTaps = counterTaps(counter, 'all').length;
  const text = mode === 'result' ? counterSummaryText(counter) : counterTapsText(counter, range);
  const example = counterTapLine(counter, 1, Date.now());
  const option = (label: string, detail: string, selected: boolean, onPress: () => void) =>
    <Pressable key={label} style={[s.option, selected && s.optionSelected]} onPress={onPress} accessibilityRole="radio"
      accessibilityState={{ selected }} accessibilityLabel={label + '，' + detail}>
      <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? c.selectedText : c.textMuted} />
      <View style={s.optionTexts}>
        <Text style={[s.optionTitle, selected && s.chipTextSelected]}>{label}</Text>
        <Text style={s.optionDetail}>{detail}</Text>
      </View>
    </Pressable>;
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <View style={s.sheet}>
      <View style={s.sheetHead}>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button"><Text style={s.cancel}>取消</Text></Pressable>
        <Text style={s.sheetTitle}>複製到 LINE</Text>
        <View style={s.headSpacer} />
      </View>
      <ScrollView contentContainerStyle={s.sheetBody}>
        <Text style={s.section}>要複製什麼</Text>
        {option('目前結果', `${counter.name}：${counter.count} ${counter.unit}`, mode === 'result', () => onChange('result', range))}
        {option('每一次的時間', `一次一行，例如「${example}」`, mode === 'times', () => onChange('times', range))}
        {mode === 'times' && <>
          <Text style={s.section}>哪些紀錄</Text>
          <View style={s.chips}>
            {([['today', `今天（${todayTaps} 筆）`], ['all', `全部紀錄（${allTaps} 筆）`]] as const).map(([key, label]) =>
              <Pressable key={key} style={[s.chip, range === key && s.chipSelected]} onPress={() => onChange('times', key)}
                accessibilityRole="radio" accessibilityState={{ selected: range === key }}>
                <Text style={[s.chipText, range === key && s.chipTextSelected]}>{label}</Text>
              </Pressable>)}
          </View>
          <Text style={s.hint}>「第幾」後面接的是單位，名稱和單位可以在計數器設定改（例如名稱「單元吊裝」、單位「吊」）。按「-1」修正時，多算的那幾次會一起拿掉；每個計數器保留最近 {MAX_COUNTER_LOG} 筆。</Text>
        </>}
        <Text style={s.section}>會貼上的文字</Text>
        <View style={s.preview}>
          {text ? <Text selectable style={s.previewText}>{text}</Text>
            : <Text style={s.empty}>{range === 'today' ? '今天還沒有點擊紀錄，按「點一下 +1」之後就會出現' : '還沒有點擊紀錄'}</Text>}
        </View>
      </ScrollView>
      <View style={s.sheetFoot}><AppButton title="複製" onPress={() => onCopy(text)} disabled={!text} fullWidth /></View>
    </View>
  </Modal>;
}

function SmallButton({ icon, label, onPress, disabled }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; label: string; onPress: () => void; disabled?: boolean;
}) {
  return <Pressable style={({ pressed }) => [s.small, pressed && s.smallPressed, disabled && s.disabled]} onPress={onPress}
    disabled={disabled} accessibilityRole="button" accessibilityLabel={label}>
    <Ionicons name={icon} size={22} color={c.accent} /><Text style={s.smallText}>{label}</Text>
  </Pressable>;
}

function CounterSettings({ counter, canDelete, onClose, onSave, onDelete }: {
  counter: TapCounter; canDelete: boolean; onClose: () => void; onSave: (counter: TapCounter) => void; onDelete: () => void;
}) {
  const [name, setName] = useState(counter.name);
  const [unit, setUnit] = useState(counter.unit);
  const [step, setStep] = useState(counter.step);
  const [target, setTarget] = useState(counter.target ? String(counter.target) : '');
  const targetNumber = Number.parseInt(target.replace(/\D/g, ''), 10);
  const save = () => onSave({ ...counter, name: name.trim() || counter.name, unit: unit.trim() || '次', step,
    target: Number.isFinite(targetNumber) && targetNumber > 0 ? targetNumber : null });
  const chip = (label: string, selected: boolean, onPress: () => void) =>
    <Pressable key={label} style={[s.chip, selected && s.chipSelected]} onPress={onPress} accessibilityRole="radio"
      accessibilityState={{ selected }}><Text style={[s.chipText, selected && s.chipTextSelected]}>{label}</Text></Pressable>;
  return <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
    <KeyboardAvoidingView style={s.sheet} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.sheetHead}>
        <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button"><Text style={s.cancel}>取消</Text></Pressable>
        <Text style={s.sheetTitle}>計數器設定</Text>
        <Pressable onPress={save} hitSlop={10} accessibilityRole="button"><Text style={s.done}>儲存</Text></Pressable>
      </View>
      <ScrollView contentContainerStyle={s.sheetBody} keyboardShouldPersistTaps="handled">
        <Text style={s.section}>名稱</Text>
        <TextInput style={s.input} value={name} onChangeText={setName} maxLength={20} placeholder="例如：單元吊裝、進場車次"
          placeholderTextColor={c.textDim} accessibilityLabel="計數器名稱" />
        <Text style={s.section}>單位</Text>
        <View style={s.chips}>{COUNTER_UNITS.map(item => chip(item, unit === item, () => setUnit(item)))}</View>
        <TextInput style={s.input} value={unit} onChangeText={setUnit} maxLength={4} placeholder="或自己輸入單位"
          placeholderTextColor={c.textDim} accessibilityLabel="自訂單位" />
        <Text style={s.hint}>複製「每一次的時間」會是：{counterTapLine({ name: name.trim() || counter.name, unit: unit.trim() || '次' }, 1, Date.now())}</Text>
        <Text style={s.section}>每點一下加</Text>
        <View style={s.chips}>{COUNTER_STEPS.map(item => chip(String(item), step === item, () => setStep(item)))}</View>
        <Text style={s.section}>目標數量（可以不填）</Text>
        <TextInput style={s.input} value={target} onChangeText={setTarget} keyboardType="number-pad" maxLength={7}
          placeholder="例如 144，到了會震動提醒" placeholderTextColor={c.textDim} accessibilityLabel="目標數量" />
        {canDelete && <AppButton title="刪除這個計數器" variant="destructive" onPress={onDelete} fullWidth />}
      </ScrollView>
    </KeyboardAvoidingView>
  </Modal>;
}

const s = StyleSheet.create({
  body: { flex: 1, paddingHorizontal: 16, paddingTop: 10, gap: 8 },
  tabsScroll: { flexGrow: 0 },
  tabs: { gap: 8, paddingRight: 8 },
  tab: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, maxWidth: 180, paddingHorizontal: 12,
    borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  tabSelected: { backgroundColor: c.selectedFill, borderColor: c.selectedBorder },
  tabText: { flexShrink: 1, color: c.textSecondary, fontSize: 15, fontWeight: '600' },
  tabCount: { color: c.textMuted, fontSize: 15, fontVariant: ['tabular-nums'] },
  tabTextSelected: { color: c.selectedText },
  addTab: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 40, paddingHorizontal: 12, borderRadius: 12,
    borderWidth: 1, borderColor: c.accentBorder, borderStyle: 'dashed' },
  addTabText: { color: c.accent, fontSize: 15, fontWeight: '600' },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, marginTop: 6, minHeight: 36 },
  title: { color: c.text, fontSize: 20, fontWeight: '700', flexShrink: 1 },
  count: { color: c.text, fontSize: 96, fontWeight: '800', textAlign: 'center', fontVariant: ['tabular-nums'], lineHeight: 110 },
  unit: { fontSize: 28, fontWeight: '600', color: c.textSecondary },
  targetWrap: { gap: 6 },
  bar: { height: 10, borderRadius: 5, backgroundColor: c.inset, overflow: 'hidden' },
  barFill: { height: '100%', backgroundColor: c.accent },
  barDone: { backgroundColor: c.success },
  meta: { color: c.textMuted, fontSize: 15, textAlign: 'center', fontVariant: ['tabular-nums'] },
  notice: { color: c.accentSoft, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  plus: { flex: 1, minHeight: 180, marginTop: 6, borderRadius: 24, backgroundColor: c.primaryFill,
    alignItems: 'center', justifyContent: 'center', gap: 4 },
  plusPressed: { backgroundColor: colorWithAlpha('#FFFFFF', 0.85), transform: [{ scale: 0.985 }] },
  plusText: { color: c.textOnPrimary, fontSize: 20, fontWeight: '800' },
  row: { flexDirection: 'row', gap: 8 },
  small: { flex: 1, minHeight: 62, borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.border,
    alignItems: 'center', justifyContent: 'center', gap: 2 },
  smallPressed: { backgroundColor: c.elevated },
  smallText: { color: c.text, fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.4 },
  sheet: { flex: 1, backgroundColor: c.surface },
  sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, gap: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.hairline },
  sheetTitle: { flex: 1, color: c.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  cancel: { color: c.textSecondary, fontSize: 16 },
  done: { color: c.accent, fontSize: 16, fontWeight: '700' },
  sheetBody: { padding: 16, gap: 10 },
  sheetFoot: { padding: 16, paddingBottom: 30 },
  section: { ...AppStyles.sectionTitle, marginTop: 6 },
  input: { minHeight: c.control.fieldHeight, borderRadius: 12, borderWidth: 1, borderColor: c.controlBorder,
    backgroundColor: c.inset, color: c.text, fontSize: 17, paddingHorizontal: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { minWidth: 48, minHeight: 40, paddingHorizontal: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  chipSelected: { backgroundColor: c.selectedFill, borderColor: c.selectedBorder },
  chipText: { color: c.textSecondary, fontSize: 16, fontWeight: '600' },
  chipTextSelected: { color: c.selectedText },
  logRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.hairline },
  logText: { color: c.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  logValue: { color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  empty: { color: c.textMuted, fontSize: 15 },
  headSpacer: { width: 34 },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, paddingHorizontal: 12, paddingVertical: 8,
    borderRadius: 12, backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  optionSelected: { backgroundColor: c.selectedFill, borderColor: c.selectedBorder },
  optionTexts: { flex: 1, gap: 2 },
  optionTitle: { color: c.text, fontSize: 17, fontWeight: '600' },
  optionDetail: { color: c.textMuted, fontSize: 13 },
  preview: { borderRadius: 12, backgroundColor: c.inset, borderWidth: 1, borderColor: c.border, padding: 12, minHeight: 60 },
  previewText: { color: c.text, fontSize: 15, lineHeight: 22, fontVariant: ['tabular-nums'] },
});
