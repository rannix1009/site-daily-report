import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, ReactNode } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { ENTRY_GROWING_INPUT, EntryChoiceGroup, EntryGrowingTextInput, EntrySheetTextInput } from './EntryComposerSheet';
import { EntryTimeField } from './EntryTimeField';
import { EntryVendorField, type EntryVendorFieldProps } from './EntryVendorField';
import { ReportDateStrip } from './ReportDateStrip';

export const ENTRY_FLOORS = ['B3', 'B2', 'B1', '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F', '10F', 'RF'];
export const ENTRY_FIELD_ORDER = ['category', 'priority', 'note', 'floor'];
type Choices = ComponentProps<typeof EntryChoiceGroup>['choices'];

type Props = {
  tags: Choices;
  /** Leave out to hide the priority group (memos have none). */
  priorities?: Choices;
  onManage: () => void;
  due: string | null;
  setDue: (value: string | null) => void;
  /** Caption of the date row: 期限 for a to-do, 日期 for when a memo's event happened. */
  dateLabel?: string;
  /** A deadline is optional; an event date always has a value. */
  dateClearable?: boolean;
  /** A memo's 發生時間, shown under the date; null means no time (the default). */
  time?: { value: string | null; onChange: (value: string | null) => void };
  /** A memo's 相關廠商, shown after the tags. */
  vendors?: EntryVendorFieldProps;
  note: string;
  setNote: (value: string) => void;
  quickNote: () => void;
  floor: string;
  setFloor: (value: string) => void;
  floorPresets?: string[];
  order?: string[];
};

export function EntryCreateFields({
  tags, priorities, onManage, due, setDue, dateLabel = '期限', dateClearable = true, time, vendors, note, setNote, quickNote,
  floor, setFloor, floorPresets = ENTRY_FLOORS, order = ENTRY_FIELD_ORDER,
}: Props) {
  const fields: Record<string, ReactNode> = {
    category: <EntryChoiceGroup title="標籤（可多選）" choices={tags} onManage={onManage} />,
    ...(priorities ? { priority: <EntryChoiceGroup title="優先度" single choices={priorities} /> } : {}),
    ...(vendors ? { vendor: <EntryVendorField {...vendors} /> } : {}),
    due: <>
      {/* 跟「備註」一樣：左邊標題、右邊動作，不會只剩右上角一個「清除」 */}
      <View style={styles.row}>
        <Text style={styles.label}>{dateLabel}</Text>
        {due && dateClearable && <Pressable accessibilityRole="button" accessibilityLabel={'清除' + dateLabel}
          onPress={() => setDue(null)} style={styles.clear} hitSlop={5}>
          <Text style={styles.link}>清除{dateLabel}</Text>
        </Pressable>}
      </View>
      <ReportDateStrip selectedDate={due} collapsible defaultCollapsed collapsedCaption={dateLabel}
        onSelectDate={date => setDue(dateClearable && due === date ? null : date)} footerText="" />
      {time ? <EntryTimeField value={time.value} onChange={time.onChange} /> : null}
    </>,
    note: <>
      <View style={styles.row}>
        <Text style={styles.label}>備註</Text>
        <Pressable style={styles.quick} accessibilityRole="button" accessibilityLabel="快速輸入備註"
          onPress={() => { Keyboard.dismiss(); quickNote(); }} hitSlop={6}>
          <Ionicons name="flash" size={15} color={c.accentSoft} /><Text style={styles.link}>快速輸入</Text>
        </Pressable>
      </View>
      <EntryGrowingTextInput accessibilityLabel="備註" style={[styles.input, styles.notes]} multiline
        textAlignVertical="top" maxLength={1000} placeholder="補充聯絡人、數量或注意事項…"
        placeholderTextColor={c.textDim} value={note} onChangeText={setNote} />
    </>,
    floor: <>
      <Text style={styles.label}>樓層</Text>
      <EntrySheetTextInput accessibilityLabel="樓層" style={styles.input} placeholder="例如 12F、B2 或機房層"
        placeholderTextColor={c.textDim} value={floor} onChangeText={setFloor} />
      {!!floorPresets.length && <ScrollView horizontal showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled" contentContainerStyle={styles.floors}>
        {floorPresets.map(value => <Pressable key={value} accessibilityRole="button"
          accessibilityState={{ selected: floor === value }} onPress={() => setFloor(value)}
          style={[styles.floor, floor === value && styles.selected]}>
          <Text style={floor === value ? styles.link : styles.label}>{value}</Text>
        </Pressable>)}
      </ScrollView>}
    </>,
  };
  // Retain a previously saved custom field order, inserting the common date
  // after priority (after the tags when there is no priority), and vendors
  // right after the tags.
  const keys = Array.from(new Set([...order, ...ENTRY_FIELD_ORDER])).filter(key => key in fields && key !== 'vendor');
  keys.splice(keys.indexOf(priorities ? 'priority' : 'category') + 1, 0, 'due');
  if (vendors) keys.splice(keys.indexOf('category') + 1, 0, 'vendor');
  return <View style={styles.sections}>
    {keys.map(key => <View key={key} style={styles.section}>{fields[key]}</View>)}
  </View>;
}

const styles = StyleSheet.create({
  sections: { gap: 9 },
  section: { borderRadius: 12, padding: 10, borderColor: c.border, borderWidth: 1, backgroundColor: c.card, gap: 7 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28 },
  label: { color: c.text, fontSize: 15, fontWeight: '700' },
  clear: { paddingVertical: 4 },
  quick: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  link: { color: c.accentSoft, fontSize: 15, fontWeight: '600' },
  input: { backgroundColor: c.inset, fontSize: 16, color: c.text, borderRadius: 10, padding: 10, minHeight: 44 },
  notes: { ...ENTRY_GROWING_INPUT },
  floors: { gap: 6 },
  floor: { paddingHorizontal: 12, minHeight: 38, backgroundColor: c.bg, borderRadius: 8, borderWidth: 1,
    borderColor: c.borderSoft, justifyContent: 'center' },
  selected: AppStyles.chipSelected,
});
