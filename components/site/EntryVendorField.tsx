import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Keyboard, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '@/components/ui/app-button';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { MEMO_VENDOR_MAX_LENGTH } from '@/lib/memoDetails';
import { EntryChoiceGroup } from './EntryComposerSheet';

/** Vendors have no color of their own; selected ones use the app's usual yellow selection. */
const VENDOR_COLOR = c.selectedText;

export type EntryVendorFieldProps = {
  /** The saved vendor list. Vendors already on the entry are shown even if removed from the list. */
  options: string[];
  selected: string[];
  onToggle: (name: string) => void;
  /** Adds a vendor to the list and selects it; returns why it could not be added, or null. */
  onAdd: (name: string) => string | null;
  onManage?: () => void;
  title?: string;
};

export function EntryVendorField({ options, selected, onToggle, onAdd, onManage, title = '相關廠商（可多選）' }: EntryVendorFieldProps) {
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const names = Array.from(new Set([...options, ...selected]));

  const closeAdd = () => { setAdding(false); setName(''); setError(''); };
  const submit = () => {
    const problem = onAdd(name);
    if (problem) { setError(problem); return; }
    closeAdd();
  };

  return <View style={styles.wrap}>
    <EntryChoiceGroup title={title} icon="business-outline" onManage={onManage} manageLabel="管理廠商"
      choices={names.map(vendor => ({
        key: vendor, label: vendor, color: VENDOR_COLOR, selected: selected.includes(vendor), onPress: () => onToggle(vendor),
      }))}
      trailing={adding ? null : <Pressable accessibilityRole="button" accessibilityLabel="新增廠商" onPress={() => setAdding(true)}
        style={({ pressed }) => [styles.addChip, pressed && styles.pressed]}>
        <Ionicons name="add" size={16} color={c.accentSoft} />
        <Text style={styles.addText}>新增</Text>
      </Pressable>} />
    {adding ? <View style={styles.addRow}>
      <TextInput autoFocus accessibilityLabel="新廠商名稱" style={styles.input} value={name} maxLength={MEMO_VENDOR_MAX_LENGTH}
        placeholder="例如：大成機電、帷幕" placeholderTextColor={c.textDim} returnKeyType="done"
        onChangeText={text => { setName(text); if (error) setError(''); }} onSubmitEditing={submit} />
      <AppButton title="加入" size="compact" disabled={!name.trim()} onPress={submit} />
      <Pressable accessibilityRole="button" accessibilityLabel="取消新增廠商" onPress={() => { Keyboard.dismiss(); closeAdd(); }}
        style={styles.cancel} hitSlop={6}>
        <Text style={styles.cancelText}>取消</Text>
      </Pressable>
    </View> : null}
    {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
    {!names.length && !adding ? <Text style={styles.hint}>還沒有常用廠商，按「新增」加入。</Text> : null}
  </View>;
}

/** Bottom panel for filtering the memo list by vendor. */
export function VendorFilterSheet({ visible, options, counts, selected, onSelect, onClose }: {
  visible: boolean;
  options: string[];
  counts: Record<string, number>;
  selected: string | null;
  onSelect: (vendor: string | null) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const choose = (vendor: string | null) => { onSelect(vendor); onClose(); };
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={styles.root}>
      <Pressable style={StyleSheet.absoluteFill} accessibilityRole="button" accessibilityLabel="關閉廠商篩選" onPress={onClose} />
      <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 12) }]} accessibilityViewIsModal>
        <View style={styles.header}>
          <Text accessibilityRole="header" style={styles.title}>依廠商篩選</Text>
          <Pressable accessibilityRole="button" accessibilityLabel="關閉" onPress={onClose} style={styles.close} hitSlop={8}>
            <Ionicons name="close" size={20} color={c.textSecondary} />
          </Pressable>
        </View>
        <ScrollView style={styles.scroller} contentContainerStyle={styles.content}>
          <Text style={styles.hint}>只顯示有記錄這個廠商的備忘錄。</Text>
          <View style={styles.filterChoices} accessibilityRole="radiogroup">
            <FilterChip label="全部廠商" selected={selected === null} onPress={() => choose(null)} />
            {options.map(vendor => <FilterChip key={vendor} label={vendor} count={counts[vendor] ?? 0}
              selected={selected === vendor} onPress={() => choose(vendor)} />)}
          </View>
          {!options.length ? <Text style={styles.hint}>還沒有廠商。新增或編輯備忘錄時，可以在「相關廠商」加入。</Text> : null}
        </ScrollView>
      </View>
    </View>
  </Modal>;
}

function FilterChip({ label, count, selected, onPress }: { label: string; count?: number; selected: boolean; onPress: () => void }) {
  return <Pressable onPress={onPress} accessibilityRole="radio" aria-checked={selected}
    accessibilityLabel={count === undefined ? label : `${label}，${count} 筆`}
    style={({ pressed }) => [styles.filterChip, selected && styles.filterChipSelected, pressed && styles.pressed]}>
    <Ionicons name={selected ? 'checkmark' : count === undefined ? 'apps-outline' : 'business-outline'} size={15}
      color={selected ? c.selectedText : c.textSecondary} />
    <Text style={[styles.filterChipText, selected && styles.filterChipTextSelected]}>{label}</Text>
    {count !== undefined ? <Text style={styles.count}>{count}</Text> : null}
  </Pressable>;
}

const styles = StyleSheet.create({
  wrap: { gap: 7 },
  addChip: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 9, borderRadius: 8,
    borderWidth: 1, borderStyle: 'dashed', borderColor: c.accentSoft, backgroundColor: c.accentMuted },
  addText: { color: c.accentSoft, fontSize: 13, fontWeight: '700' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  input: { flex: 1, minWidth: 0, minHeight: 44, borderRadius: 10, paddingHorizontal: 10, backgroundColor: c.inset,
    color: c.text, fontSize: 16 },
  cancel: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 4 },
  cancelText: { color: c.textSecondary, fontSize: 15, fontWeight: '600' },
  error: { color: c.danger, fontSize: 13, lineHeight: 18 },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  pressed: { opacity: 0.75 },
  root: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: c.overlay },
  sheet: { width: '100%', maxWidth: 580, maxHeight: '70%', backgroundColor: c.surface,
    borderTopLeftRadius: 24, borderTopRightRadius: 24 },
  header: { minHeight: 54, paddingLeft: 16, paddingRight: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: c.text, fontSize: 17, fontWeight: '700' },
  close: AppStyles.sheetCloseButton,
  scroller: { flexGrow: 0 },
  content: { paddingHorizontal: 16, paddingBottom: 8, gap: 10 },
  filterChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  filterChip: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 11, borderRadius: 10,
    borderWidth: 1, borderColor: c.borderSoft, backgroundColor: c.card },
  filterChipSelected: AppStyles.chipSelected,
  filterChipText: { color: c.text, fontSize: 15, fontWeight: '600' },
  filterChipTextSelected: { color: c.selectedText, fontWeight: '700' },
  count: { color: c.textMuted, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
});
