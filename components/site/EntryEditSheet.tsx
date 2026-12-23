import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useGlobalContext } from '@/context/GlobalContext';
import { ENTRY_GROWING_INPUT, EntryChoiceGroup, EntryGrowingTextInput } from '@/components/site/EntryComposerSheet';
import { EntryTimeField } from '@/components/site/EntryTimeField';
import { EntryVendorField, type EntryVendorFieldProps } from '@/components/site/EntryVendorField';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { AppButton } from '@/components/ui/app-button';
import { AI_CHAT_MODEL } from '@/constants/ai-model';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { fetchAiChat } from '@/lib/aiProxy';

export function EntryEditSheet({ title, visible, blocked, saving, onClose, onSave, children }: {
  title: string; visible: boolean; blocked?: boolean; saving?: boolean;
  onClose: () => void; onSave: () => void; children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  const close = () => { if (!saving) { Keyboard.dismiss(); onClose(); } };
  return <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.sheet} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="關閉" onPress={close} disabled={saving} style={styles.close} hitSlop={8}>
            <Ionicons name="close" size={20} color={c.textSecondary} />
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
          style={styles.scroller} contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <View style={styles.action}><AppButton title="取消" variant="secondary" onPress={close} disabled={saving} /></View>
          <View style={styles.action}><AppButton title="儲存" loading={saving} disabled={blocked} onPress={() => {
            Keyboard.dismiss();
            onSave();
          }} /></View>
        </View>
      </View>
    </KeyboardAvoidingView>
  </Modal>;
}

function EditField({ children }: { children: ReactNode }) {
  return <View style={styles.field}>{children}</View>;
}

function EntryEditText({ title, value, onChangeText, maxLength, placeholder, short }: {
  title: string; value: string; onChangeText: (text: string) => void; maxLength?: number; placeholder?: string; short?: boolean;
}) {
  const Input = short ? TextInput : EntryGrowingTextInput;
  return <EditField>
    <Text style={styles.label}>{title}</Text>
    <Input accessibilityLabel={title} value={value} onChangeText={onChangeText} multiline={!short} maxLength={maxLength}
      placeholder={placeholder} placeholderTextColor={c.textMuted} style={[styles.textInput, short ? styles.shortInput : styles.growingInput]} />
  </EditField>;
}

function EntryEditDate({ title, value, onSelect, onClear, time }: {
  title: string; value: string | null; onSelect: (date: string) => void; onClear?: () => void;
  /** A memo's 發生時間, shown under the date. null means no time was recorded. */
  time?: { value: string | null; onChange: (value: string | null) => void };
}) {
  return <EditField>
    {/* 左邊標題、右邊「清除」，跟其他欄位一樣 */}
    <View style={styles.dateHeader}>
      <Text style={styles.label}>{title}</Text>
      {value && onClear && <Pressable accessibilityRole="button" accessibilityLabel={`清除${title}`}
        style={styles.dateClear} onPress={onClear} hitSlop={5}>
        <Text style={styles.link}>清除{title}</Text>
      </Pressable>}
    </View>
    <ReportDateStrip collapsible defaultCollapsed collapsedCaption={title} selectedDate={value}
      onSelectDate={onSelect} closeCalendarOnSelect footerText="" />
    {time ? <EntryTimeField value={time.value} onChange={time.onChange} /> : null}
  </EditField>;
}

export type EntryEditPhotos = {
  uris: string[]; limit: number; adding?: boolean;
  onAdd: () => void; onRemove: (uri: string) => void;
};

// Photos added or removed here only take effect when the sheet is saved.
function EntryEditPhotoField({ uris, limit, adding, onAdd, onRemove }: EntryEditPhotos) {
  const full = uris.length >= limit;
  return <EditField>
    <View style={styles.photoHeader}>
      <Text style={styles.label}>照片（{uris.length}/{limit}）</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="加照片" accessibilityState={{ disabled: full || adding }}
        disabled={full || adding} hitSlop={6} style={[styles.addPhoto, (full || adding) && styles.disabled]}
        onPress={() => { Keyboard.dismiss(); onAdd(); }}>
        <Ionicons name="camera-outline" size={17} color={c.accentSoft} />
        <Text style={styles.link}>{adding ? '加入中…' : full ? '已達上限' : '加照片'}</Text>
      </Pressable>
    </View>
    {uris.length ? <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.photoRow}>
      {uris.map((uri, index) => <View key={uri} style={styles.photoItem}>
        <Image source={{ uri }} style={styles.photo} contentFit="cover" accessibilityLabel={`照片 ${index + 1}`} />
        <Pressable style={styles.removePhoto} accessibilityRole="button" accessibilityLabel={`移除照片 ${index + 1}`}
          onPress={() => onRemove(uri)} hitSlop={6}>
          <Ionicons name="close" size={16} color={c.white} />
        </Pressable>
      </View>)}
    </ScrollView> : <Text style={styles.hint}>還沒有照片，可拍照或從相簿加入。</Text>}
  </EditField>;
}

export type EntryEditValues = { text: string; note: string; floor: string };

export function EntryEditFields({ source, values, calendar, onChange, tags, priorities, vendors, photos, maxLength }: {
  source: 'todo' | 'memo';
  values: EntryEditValues;
  calendar: ComponentProps<typeof EntryEditDate>;
  onChange: (change: Partial<EntryEditValues>) => void;
  tags: ComponentProps<typeof EntryChoiceGroup>['choices'];
  /** Leave out to hide the priority group (memos have none). */
  priorities?: ComponentProps<typeof EntryChoiceGroup>['choices'];
  /** A memo's 相關廠商, shown after the tags. */
  vendors?: EntryVendorFieldProps;
  photos?: EntryEditPhotos;
  maxLength?: number;
}) {
  return <>
    <EntryEditText title="內容" value={values.text} onChangeText={text => onChange({ text })} maxLength={maxLength} placeholder="輸入內容" />
    {photos && <EntryEditPhotoField {...photos} />}
    <EntryEditText title="備註" value={values.note} onChangeText={note => onChange({ note })} maxLength={1000} placeholder="可填寫補充說明" />
    <EntryEditDate {...calendar} />
    <EditField><EntryChoiceGroup title="標籤" choices={tags} /></EditField>
    {vendors && <EditField><EntryVendorField title="相關廠商" {...vendors} /></EditField>}
    {priorities && <EditField><EntryChoiceGroup title="優先度" choices={priorities} single /></EditField>}
    <EntryEditText title="樓層" value={values.floor} onChangeText={floor => onChange({ floor })} maxLength={40}
      placeholder="例如 12F、B2F 或機房層" short />
    <EntryEditAi source={source} text={values.text} maxLength={maxLength} onChange={text => onChange({ text })} />
  </>;
}

function EntryEditAi({ source: origin, text, maxLength, onChange }: { source: 'todo' | 'memo'; text: string; maxLength?: number; onChange: (text: string) => void }) {
  const { userVocabulary } = useGlobalContext();
  const [showSupplement, setShowSupplement] = useState(false);
  const [supplement, setSupplement] = useState('');
  const [busy, setBusy] = useState<'append' | 'correct' | null>(null);
  const [feedback, setFeedback] = useState('');
  const latestText = useRef(text);
  latestText.current = text;
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => { request.current?.abort(); }, []);

  const revise = async (mode: 'append' | 'correct') => {
    const source = text.trim();
    if (request.current || (mode === 'append' ? !supplement.trim() : !source)) return;
    Keyboard.dismiss();
    const controller = new AbortController();
    request.current = controller;
    setFeedback('');
    setBusy(mode);
    try {
      const instructions = mode === 'append'
        ? '將原有工地紀錄與使用者提供的補充說明整合，完整保留兩者的事實與待處理事項。'
        : '校正這段工地紀錄的錯字、標點與語序。';
      const response = await fetchAiChat({
        model: AI_CHAT_MODEL,
        messages: [
          { role: 'system', content: `${instructions} 保留人名、樓層、日期、編號及數量，不得補造事實。只輸出繁體中文完整內容，不加標題或解說。${maxLength ? `請控制在 ${maxLength} 字以內。` : ''}\n專有名詞：${userVocabulary.trim()}` },
          { role: 'user', content: mode === 'append' ? JSON.stringify({ 內容: source, 補充說明: supplement.trim() }) : source },
        ],
      }, { signal: controller.signal, feature: origin === 'todo'
        ? mode === 'append' ? 'todoAppend' : 'todoCorrect'
        : mode === 'append' ? 'memoAppend' : 'memoCorrect' });
      if (!response.ok) throw new Error('AI 暫時無法處理，請稍後再試。');
      const result = (await response.json())?.choices?.[0]?.message?.content;
      if (typeof result !== 'string' || !result.trim()) throw new Error('AI 沒有回傳可用的內容。');
      if (maxLength && result.trim().length > maxLength) throw new Error('AI 結果超過內容上限，請縮短補充說明後重試。');
      if (controller.signal.aborted) return;
      if (latestText.current !== text) {
        setFeedback('內容在處理期間已修改，請以最新內容再試一次。');
      } else {
        onChange(result.trim());
        if (mode === 'append') { setSupplement(''); setShowSupplement(false); }
        setFeedback('已套用到內容，確認後可儲存。');
      }
    } catch (error) {
      if (!controller.signal.aborted) setFeedback(error instanceof Error ? error.message : 'AI 處理失敗，請再試一次。');
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(null);
    }
  };

  return <>
    <View style={styles.aiActions}>
      <View style={styles.action}><AppButton title="AI 補充內容" variant="secondary" disabled={!!busy}
        icon={<Ionicons name="add-circle-outline" size={17} color={c.accentSoft} />}
        onPress={() => { setShowSupplement(value => !value); setFeedback(''); }} /></View>
      <View style={styles.action}><AppButton title="AI 校正" variant="secondary" disabled={!text.trim() || !!busy}
        icon={<Ionicons name="sparkles-outline" size={17} color={c.accentSoft} />}
        onPress={() => void revise('correct')} /></View>
    </View>
    {showSupplement && <EditField>
      <Text style={styles.label}>補充說明</Text>
      <TextInput accessibilityLabel="補充說明" value={supplement} onChangeText={setSupplement} multiline maxLength={1000}
        editable={!busy} placeholder="輸入要合併到內容的資訊" placeholderTextColor={c.textMuted} style={styles.textInput} />
      <AppButton title="套用補充" size="compact" disabled={!supplement.trim() || !!busy} onPress={() => void revise('append')} />
    </EditField>}
    {(busy !== null || feedback !== '') && <Text style={styles.feedback} accessibilityLiveRegion="polite">{busy ? 'AI 處理中…' : feedback}</Text>}
  </>;
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: c.overlay },
  sheet: { width: '100%', maxWidth: 580, maxHeight: '92%', flexShrink: 1, backgroundColor: c.surface,
    borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  header: { minHeight: 54, paddingLeft: 16, paddingRight: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: c.text, fontSize: 17, fontWeight: '700' },
  close: AppStyles.sheetCloseButton,
  scroller: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 14, paddingBottom: 12, gap: 8 },
  field: { gap: 6, borderWidth: 1, borderColor: c.border, borderRadius: 12, backgroundColor: c.card, padding: 9 },
  label: { color: c.text, fontSize: 15, fontWeight: '700' },
  textInput: { minHeight: 82, borderRadius: 10, padding: 10, backgroundColor: c.inset, color: c.text,
    fontSize: 16, textAlignVertical: 'top', borderWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  shortInput: { minHeight: 44, textAlignVertical: 'center' },
  growingInput: { ...ENTRY_GROWING_INPUT },
  link: { color: c.accentSoft, fontSize: 15, fontWeight: '700' },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  photoHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  addPhoto: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 4 },
  disabled: { opacity: 0.45 },
  photoRow: { gap: 8 },
  photoItem: { paddingTop: 3, paddingRight: 3 },
  photo: { width: 64, height: 64, borderRadius: 8, backgroundColor: c.bg },
  removePhoto: { position: 'absolute', top: 3, right: 3, backgroundColor: c.overlay, borderRadius: 12, padding: 3 },
  dateHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 28 },
  dateClear: { paddingVertical: 4 },
  aiActions: { flexDirection: 'row', gap: 8 },
  feedback: { color: c.textSecondary, fontSize: 13, lineHeight: 18 },
  footer: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  action: { flex: 1 },
});
