import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppTheme as c } from '@/constants/app-theme';
import {
  addFloorRange, floorSelected, formatFloor, formatFloors, formatFloorSegment, parseFloors, removeFloorSegment, toggleFloor,
  type FloorFormat,
} from '@/lib/floorFormat';
import { styles } from './ui';

const PAGE = 10;
const COLUMNS = 5;
type Mode = 'pick' | 'range';

/**
 * 樓層卡片：上面選「複選樓層」或「選擇區間」，下面是樓層表（每頁 10 層，1–10F、11–20F…）。
 * 複選：點一下加入、再點一下拿掉。區間：先點起點、再點終點，中間的樓層整段加入。
 * 兩種可以混著用，例如 3F、5F~7F、12F；已選的樓層在下面列出，點 × 拿掉。
 */
export function FloorPicker({ label, required, value, format, change }: {
  label: string; required?: boolean; value: string; format: FloorFormat; change: (value: string) => void;
}) {
  const segments = parseFloors(value) ?? [];
  const [mode, setMode] = useState<Mode>('pick');
  const [anchor, setAnchor] = useState<number>();
  const pages = Math.max(1, Math.ceil(format.max / PAGE));
  const [page, setPage] = useState(() => Math.min(pages - 1, Math.floor(((segments[0]?.from ?? 1) - 1) / PAGE)));
  const shownPage = Math.min(page, pages - 1);
  const floors = Array.from({ length: Math.min(PAGE, format.max - shownPage * PAGE) }, (_, index) => shownPage * PAGE + index + 1);
  const text = formatFloors(value, format);

  function choose(next: Mode) {
    setMode(next);
    setAnchor(undefined);
  }
  function press(floor: number) {
    if (mode === 'pick') return change(toggleFloor(value, floor));
    if (anchor === undefined) return setAnchor(floor);
    setAnchor(undefined);
    if (anchor !== floor) change(addFloorRange(value, anchor, floor));
  }
  const hint = mode === 'pick' ? '點樓層加入，再點一下拿掉，可以選好幾層。'
    : anchor === undefined ? '先點起點樓層，再點終點樓層，中間整段加入。'
      : '起點 ' + formatFloor(anchor, format) + '，請點終點樓層（點同一層取消）。';

  return <View style={styles.field}>
    <View style={styles.row}>
      <Text style={[styles.label, styles.grow]}>{label}{required && <Text style={styles.required}> ＊</Text>}</Text>
      {!!value && <Pressable accessibilityRole="button" accessibilityLabel={'清除' + label} hitSlop={8}
        style={local.clear} onPress={() => { setAnchor(undefined); change(''); }}>
        <Text style={styles.hint}>清除</Text>
      </Pressable>}
    </View>
    <View style={local.modes} accessibilityRole="radiogroup">
      {([['pick', '複選樓層', 'checkmark-done-outline'], ['range', '選擇區間', 'swap-vertical-outline']] as const).map(([id, name, icon]) =>
        <Pressable key={id} accessibilityRole="radio" aria-checked={mode === id} onPress={() => choose(id)}
          style={[styles.choice, local.mode, mode === id && styles.selectedChoice]}>
          <Ionicons name={icon} size={16} color={mode === id ? c.selectedText : c.accent} />
          <Text style={[styles.choiceLabel, mode === id && styles.selectedChoiceLabel]}>{name}</Text>
        </Pressable>)}
    </View>
    <Text style={[styles.hint, anchor !== undefined && local.anchorHint]} accessibilityLiveRegion="polite">{hint}</Text>
    {pages > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={local.pages}
      keyboardShouldPersistTaps="handled">
      {Array.from({ length: pages }, (_, index) => {
        const first = index * PAGE + 1;
        const last = Math.min(format.max, first + PAGE - 1);
        const active = index === shownPage;
        const marked = segments.some(segment => segment.from <= last && segment.to >= first);
        return <Pressable key={index} accessibilityRole="tab" aria-selected={active}
          accessibilityLabel={first + ' 到 ' + last + ' 樓' + (marked ? '，有選樓層' : '')}
          onPress={() => setPage(index)} style={[local.page, active && local.pageActive]}>
          <Text style={[local.pageText, active && local.pageTextActive]}>{first}–{last}F</Text>
          {marked && <View style={[local.dot, active && local.dotActive]} />}
        </Pressable>;
      })}
    </ScrollView>}
    <View style={local.grid}>
      {floors.map(floor => {
        const checked = floorSelected(segments, floor);
        const start = anchor === floor;
        return <Pressable key={floor} accessibilityRole={mode === 'pick' ? 'checkbox' : 'button'} aria-checked={checked}
          accessibilityLabel={floor + ' 樓' + (start ? '，區間起點' : '')}
          onPress={() => press(floor)}
          style={({ pressed }) => [local.floor, checked && styles.selectedChoice, start && local.anchor, pressed && local.pressed]}>
          <Text style={[local.floorText, checked && styles.selectedChoiceLabel]}>{formatFloor(floor, format)}</Text>
          {start && <Text style={local.anchorTag}>起</Text>}
        </Pressable>;
      })}
      {Array.from({ length: (COLUMNS - (floors.length % COLUMNS)) % COLUMNS }, (_, index) =>
        <View key={'blank' + index} style={local.blank} />)}
    </View>
    {segments.length > 0 && <View style={local.chosen}>
      {segments.map((segment, index) => {
        const name = formatFloorSegment(segment, format);
        return <Pressable key={segment.from + '-' + segment.to} accessibilityRole="button" accessibilityLabel={'拿掉 ' + name}
          onPress={() => change(removeFloorSegment(value, index))} style={({ pressed }) => [local.tag, pressed && local.pressed]}>
          <Text style={local.tagText}>{name}</Text>
          <Ionicons name="close" size={14} color={c.textMuted} />
        </Pressable>;
      })}
    </View>}
    <Text style={local.preview}>{text || '尚未選擇樓層'}</Text>
  </View>;
}

const local = StyleSheet.create({
  clear: { minHeight: 32, justifyContent: 'center' },
  modes: { flexDirection: 'row', gap: c.spacing.xs },
  mode: { flex: 1, justifyContent: 'center' },
  anchorHint: { color: c.accent, fontWeight: '600' },
  pages: { gap: 6, paddingVertical: 2 },
  page: { minHeight: 36, paddingHorizontal: 10, borderRadius: c.radius.sm, borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border, flexDirection: 'row', alignItems: 'center', gap: 4 },
  pageActive: { borderColor: c.accent, backgroundColor: c.accentMuted },
  pageText: { ...c.typography.footnote, color: c.textMuted, fontWeight: '600', fontVariant: ['tabular-nums'] },
  pageTextActive: { color: c.accent },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: c.textMuted },
  dotActive: { backgroundColor: c.accent },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  floor: { flexBasis: '18%', flexGrow: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    borderRadius: c.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.inset },
  blank: { flexBasis: '18%', flexGrow: 1 },
  anchor: { borderWidth: 2, borderColor: c.accent, backgroundColor: c.accentMuted },
  pressed: { opacity: 0.7 },
  floorText: { ...c.typography.subheadline, color: c.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  anchorTag: { position: 'absolute', top: 2, right: 5, fontSize: 11, fontWeight: '700', color: c.accent },
  chosen: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, borderRadius: 17,
    borderWidth: StyleSheet.hairlineWidth, borderColor: c.accent, backgroundColor: c.accentMuted },
  tagText: { ...c.typography.footnote, color: c.text, fontWeight: '600', fontVariant: ['tabular-nums'] },
  preview: { ...c.typography.headline, color: c.accentSoft, fontVariant: ['tabular-nums'] },
});
