import { Ionicons } from '@expo/vector-icons';
import { useEffect, useReducer, useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { formatMemoTime, isMemoTime, memoTimeFrom } from '@/lib/memoDetails';

const HOUR_GROUPS = [
  { label: '上午', hours: Array.from({ length: 12 }, (_, hour) => hour) },
  { label: '下午', hours: Array.from({ length: 12 }, (_, hour) => hour + 12) },
];
const MINUTES = Array.from({ length: 12 }, (_, index) => index * 5);

type Props = {
  /** 'HH:mm', or null. */
  value: string | null;
  onChange: (value: string | null) => void;
  title?: string;
  /**
   * For a new memo: null means 「現在」, the time it is saved. Otherwise null
   * means no time was recorded, and the time can be cleared.
   */
  emptyMeansNow?: boolean;
};

/** A time row that looks like the collapsed date row, and opens into hour and minute buttons. */
export function EntryTimeField({ value, onChange, title = '發生時間', emptyMeansNow = false }: Props) {
  const [open, setOpen] = useState(false);
  const time = isMemoTime(value) ? value : null;
  const isNow = !time && emptyMeansNow;
  // While showing 「現在」, keep the shown clock time current.
  const [, tick] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (!isNow) return;
    const timer = setInterval(tick, 20_000);
    return () => clearInterval(timer);
  }, [isNow]);

  const shown = time ?? (emptyMeansNow ? formatMemoTime(new Date()) : '未設定');
  const [hour, minute] = time ? time.split(':').map(Number) : [null, null];
  const pickHour = (next: number) => onChange(memoTimeFrom(next, minute ?? 0));
  const pickMinute = (next: number) => onChange(memoTimeFrom(hour ?? new Date().getHours(), next));
  const pickNow = () => onChange(emptyMeansNow ? null : formatMemoTime(new Date()));

  return <View style={styles.container}>
    <View style={styles.row}>
      <TouchableOpacity style={styles.hit} onPress={() => setOpen(current => !current)} activeOpacity={0.75}
        accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={`${title}，${isNow ? '現在，' : ''}${shown}，點一下選擇時間`}>
        <View style={styles.iconWrap}>
          <Ionicons name="time" size={16} color={c.accentSoft} />
        </View>
        <View style={styles.textCol}>
          <Text style={styles.caption} numberOfLines={1}>
            {title}
            {isNow ? <Text style={styles.captionAccent}> · 現在</Text> : null}
          </Text>
          <Text style={[styles.value, !time && !emptyMeansNow && styles.valueEmpty]} numberOfLines={1}>{shown}</Text>
        </View>
      </TouchableOpacity>
      <TouchableOpacity onPress={() => setOpen(current => !current)} style={styles.toggle}
        accessibilityLabel={open ? '收起時間選擇' : '展開時間選擇'} accessibilityState={{ expanded: open }}
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.accentSoft} />
        <Text style={styles.toggleText}>{open ? '收起' : '展開'}</Text>
      </TouchableOpacity>
    </View>

    {open && <View style={styles.picker}>
      <View style={styles.quickRow}>
        <TimeChip label="現在" icon="locate-outline" selected={isNow} onPress={pickNow} wide />
        {!emptyMeansNow && time
          ? <TimeChip label="不記錄時間" icon="close-circle-outline" onPress={() => onChange(null)} wide />
          : null}
      </View>
      {HOUR_GROUPS.map(group => <View key={group.label} style={styles.group}>
        <Text style={styles.groupLabel}>{group.label}（點）</Text>
        <View style={styles.grid} accessibilityRole="radiogroup">
          {group.hours.map(item => <TimeChip key={item} label={String(item)} accessibilityLabel={`${item} 點`}
            selected={hour === item} onPress={() => pickHour(item)} />)}
        </View>
      </View>)}
      <View style={styles.group}>
        <Text style={styles.groupLabel}>分</Text>
        <View style={styles.grid} accessibilityRole="radiogroup">
          {MINUTES.map(item => <TimeChip key={item} label={String(item).padStart(2, '0')} accessibilityLabel={`${item} 分`}
            selected={minute === item} onPress={() => pickMinute(item)} />)}
        </View>
      </View>
    </View>}
  </View>;
}

function TimeChip({ label, accessibilityLabel, icon, selected = false, wide = false, onPress }: {
  label: string; accessibilityLabel?: string; icon?: ComponentProps<typeof Ionicons>['name'];
  selected?: boolean; wide?: boolean; onPress: () => void;
}) {
  return <Pressable onPress={onPress} accessibilityRole="radio" accessibilityLabel={accessibilityLabel ?? label}
    aria-checked={selected}
    style={({ pressed }) => [styles.chip, wide && styles.chipWide, selected && styles.chipSelected, pressed && styles.pressed]}>
    {icon ? <Ionicons name={icon} size={15} color={selected ? c.selectedText : c.textSecondary} /> : null}
    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
  </Pressable>;
}

// The row matches the collapsed date row (ReportDateStrip) so the two read as one block.
const styles = StyleSheet.create({
  container: { backgroundColor: c.bg, paddingBottom: 8 },
  row: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingTop: 4, gap: 8 },
  hit: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, minWidth: 0, paddingVertical: 4 },
  iconWrap: { width: 34, height: 34, borderRadius: 10, borderWidth: 1, borderColor: c.accentSoft,
    backgroundColor: c.card, alignItems: 'center', justifyContent: 'center' },
  textCol: { flex: 1, minWidth: 0 },
  caption: { fontSize: 12, fontWeight: '600', color: c.textMuted, marginBottom: 2 },
  captionAccent: { color: c.accentSoft },
  value: { fontSize: 15, fontWeight: '700', color: c.text, fontVariant: ['tabular-nums'] },
  valueEmpty: { color: c.textMuted, fontWeight: '600' },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: 2, marginLeft: 4, paddingHorizontal: 8, paddingVertical: 5,
    borderRadius: 999, borderWidth: 1, borderColor: c.accentSoft, backgroundColor: c.card, minHeight: 44 },
  toggleText: { fontSize: 12, fontWeight: '700', color: c.accentSoft },
  picker: { paddingHorizontal: 12, paddingTop: 10, gap: 10 },
  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  group: { gap: 6 },
  groupLabel: { fontSize: 12, fontWeight: '700', color: c.textMuted },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexBasis: '14%', flexGrow: 1, minHeight: 38, borderRadius: 8, borderWidth: 1, borderColor: c.borderSoft,
    backgroundColor: c.card, flexDirection: 'row', gap: 4, alignItems: 'center', justifyContent: 'center' },
  chipWide: { flexBasis: 'auto', flexGrow: 0, paddingHorizontal: 12 },
  chipSelected: AppStyles.chipSelected,
  chipText: { color: c.text, fontSize: 14, fontWeight: '600', fontVariant: ['tabular-nums'] },
  chipTextSelected: { color: c.selectedText, fontWeight: '700' },
  pressed: { opacity: 0.75 },
});
