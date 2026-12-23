import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTheme as c } from '@/constants/app-theme';
import { TimeWheelPickerModal } from '@/components/ui/time-wheel-picker';
import { clockNow, clockSegments, CLOCK_DEFAULT, formatClock, formatSample, laterTime, timeSettings, TIME_JOINS, TIME_BRACKETS,
  TIME_LISTS, validClock, type TimeFormat } from '@/lib/timeFormat';
import storage from '@/lib/projectStorage';

export function SettingGroup({ title, summary, icon, children }: {
  title: string; summary?: string; icon: keyof typeof Ionicons.glyphMap; children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return <View style={s.group}>
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityState={{ expanded: open }}
      onPress={() => setOpen(!open)} style={s.bar}>
      <Ionicons name={icon} color={c.accent} size={20} />
      <Text style={[s.title, { flex: 1 }]}>{title}</Text>
      {!open && !!summary && <Text numberOfLines={1} style={[s.note, { maxWidth: '45%' }]}>{summary}</Text>}
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={c.accent} />
    </Pressable>
    {open && <View style={s.body}>{children}</View>}
  </View>;
}

function Option({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: active }} onPress={onPress}
    style={[s.pill, active && s.checked]}>
    <Text style={[s.note, active && { color: c.accent, fontWeight: '700' }]}>{label}</Text>
  </Pressable>;
}

function Mode({ range, change }: { range: boolean; change: (range: boolean) => void }) {
  return <View style={s.row} accessibilityRole="radiogroup">
    <Option label="單獨時間" active={!range} onPress={() => change(false)} />
    <Option label="時間區間" active={range} onPress={() => change(true)} />
  </View>;
}

const listLabel = (list: typeof TIME_LISTS[number]) => list === ' ' ? '空格' : list.trim();
/** 多段時間的預覽：08:00 - 12:00、13:00 - 17:00 */
const multipleSample = (format: TimeFormat) => formatClock(format.range ? '08:00-12:00,13:00-17:00' : '08:00,13:00', format);

/** multiple：施工日報的時間卡片可以填好幾段，多一個「多段時間之間」的符號 */
export function ClockFormatSettings({ value, change, multiple = false }: {
  value: TimeFormat; change: (next: TimeFormat) => void; multiple?: boolean;
}) {
  return <View style={{ gap: 10 }}>
    <Mode range={value.range} change={range => change({ ...value, range })} />
    <View style={s.row}>
      {[true, false].map(colon => <Option key={String(colon)} label={colon ? '17:00' : '1700'} active={value.colon === colon}
        onPress={() => change({ ...value, colon })} />)}
    </View>
    {value.range && <>
      <Text style={s.note}>區間連接符號</Text>
      <View style={s.row}>{TIME_JOINS.map(join => <Option key={join} active={value.join === join}
        label={formatSample({ ...value, bracket: 'none', join })} onPress={() => change({ ...value, join })} />)}</View>
    </>}
    <Text style={s.note}>外框</Text>
    <View style={s.row}>
      {(Object.keys(TIME_BRACKETS) as TimeFormat['bracket'][]).map(bracket => <Option key={bracket}
        label={bracket === 'none' ? '無' : TIME_BRACKETS[bracket].join(' ')} active={value.bracket === bracket}
        onPress={() => change({ ...value, bracket })} />)}
    </View>
    {multiple && <>
      <Text style={s.note}>好幾段時間之間</Text>
      <View style={s.row}>{TIME_LISTS.map(list => <Option key={list} active={(value.list ?? '、') === list}
        label={listLabel(list)} onPress={() => change({ ...value, list })} />)}</View>
    </>}
    <Text style={s.preview}>預覽　{formatSample(value)}</Text>
    {multiple && <Text style={s.preview}>多段　{multipleSample(value)}</Text>}
  </View>;
}

/** 再加一段：接在上一段的結束時間後面，沒有就用現在時間 */
function nextPeriod(last: string, range: boolean) {
  const [from = '', to = ''] = last.split('-');
  const end = range ? to : from;
  const start = validClock(end) ? (range ? end : laterTime(end)) : clockNow();
  return range ? start + '-' + laterTime(start) : start;
}

/**
 * 選時間：一段（單獨時間或開始～結束）。multiple 時可以按「＋ 新增時段」填好幾段，
 * 例如上午 08:00-12:00、下午 13:00-17:00；資料用逗號隔開。
 */
export function TimeFields({ format, value, change, label, multiple = false }: {
  format: TimeFormat; value: string; change: (value: string, index?: number) => void; label?: string; multiple?: boolean;
}) {
  const [picker, setPicker] = useState<{ period: number; end: boolean }>();
  const periods = multiple ? clockSegments(value) : [value];
  const pieces = periods.map(period => {
    const [from = '', to = ''] = period.split('-');
    return { from, to, times: format.range ? [from, to] : [from] };
  });
  const join = (next: string[]) => next.join(',');
  const write = (period: number, end: boolean, time: string) => {
    const { from, to } = pieces[period];
    const piece = !format.range ? time : end ? from + '-' + time : time + '-' + to;
    change(join(periods.map((item, index) => index === period ? piece : item)), end ? 1 : 0);
  };
  const several = multiple && periods.length > 1;
  const unit = format.range ? '時段' : '時間';
  const chosen = picker && pieces[picker.period];
  return <View style={{ gap: 8 }}>
    {!!label && <View style={s.row}>
      <Text style={[s.title, { flex: 1 }]}>{label}</Text>
      {!!value && <Pressable accessibilityRole="button" hitSlop={8} onPress={() => change('')}><Text style={s.note}>清除</Text></Pressable>}
    </View>}
    {pieces.map((piece, period) => <View key={period} style={[s.row, s.period]}>
      {several && <Text style={[s.note, s.periodNumber]}>{period + 1}</Text>}
      {piece.times.map((time, index) => {
        const title = !format.range ? '時間' : index ? '結束' : '開始';
        const name = (several ? '第 ' + (period + 1) + ' 段' : '') + title;
        return <Pressable key={title} accessibilityRole="button" accessibilityLabel={name + (time || '未選擇')}
          style={s.time} onPress={() => setPicker({ period, end: index === 1 })}>
          <Text style={s.note}>{title}</Text>
          <Text style={s.title}>{time || '選擇'}</Text>
          <Ionicons name="chevron-down" color={c.accent} size={15} />
        </Pressable>;
      })}
      {several && <Pressable accessibilityRole="button" accessibilityLabel={'刪除第 ' + (period + 1) + ' 段' + unit} hitSlop={4}
        style={s.remove} onPress={() => change(join(periods.filter((_, index) => index !== period)))}>
        <Ionicons name="close" size={18} color={c.textMuted} />
      </Pressable>}
    </View>)}
    {pieces.map(({ from, to }, period) => format.range && !!from && !!to && to < from
      ? <Text key={'night' + period} style={s.note}>{several ? '第 ' + (period + 1) + ' 段' : ''}結束時間在隔天</Text> : null)}
    {multiple && <Pressable accessibilityRole="button" accessibilityLabel={'新增一段' + unit}
      style={({ pressed }) => [s.add, pressed && { opacity: 0.7 }]}
      onPress={() => change(value ? join([...periods, nextPeriod(periods[periods.length - 1], format.range)]) : nextPeriod('', format.range))}>
      <Ionicons name="add" size={18} color={c.accent} />
      <Text style={s.addText}>新增{unit}</Text>
    </Pressable>}
    <View style={s.row}>
      <Text style={[s.preview, { flex: 1 }]}>{formatClock(value, format) || (value ? (format.range ? '請選好起訖時間' : '請選好時間') : '尚未選擇')}</Text>
      {!!label && !several && <Pressable accessibilityRole="button" style={s.pill} onPress={() => write(0, false, clockNow())}>
        <Text style={s.note}>{format.range ? '現在開始' : '現在'}</Text></Pressable>}
    </View>
    {picker && chosen && <TimeWheelPickerModal title={!format.range ? '選擇時間' : picker.end ? '結束時間' : '開始時間'}
      initialTime={(picker.end ? chosen.to : chosen.from) || (picker.end && chosen.from ? laterTime(chosen.from) : clockNow())}
      onSelect={v => write(picker.period, picker.end, v)} onClose={() => setPicker(undefined)} />}
  </View>;
}

export function useClockFormat(scope: 'fast' | 'camera') {
  const key = 'site-clock-v1/' + scope;
  const [format, setFormat] = useState(CLOCK_DEFAULT);
  const [error, setError] = useState('');
  const revision = useRef(0);
  const pending = useRef(Promise.resolve());
  useEffect(() => {
    const before = revision.current;
    let live = true;
    void storage.getItem(key).then(raw => { if (live && before === revision.current && raw) setFormat(timeSettings(JSON.parse(raw))); })
      .catch(() => { if (live && before === revision.current) setError('未能讀取時間格式，暫用預設值。'); });
    return () => { live = false; };
  }, [key]);
  const save = async (next: TimeFormat) => {
    const current = ++revision.current;
    setFormat(next);
    const write = pending.current.then(() => storage.setItem(key, JSON.stringify(next)));
    pending.current = write.catch(() => {});
    try {
      await write;
      if (current === revision.current) setError('');
      return true;
    } catch {
      if (current === revision.current) setError('時間格式無法儲存，請重試。');
      return false;
    }
  };
  return { format, save, error };
}

export function useTimeEntry(preference = CLOCK_DEFAULT) {
  const [start, setStart] = useState(() => clockNow());
  const [chosenEnd, setChosenEnd] = useState<string>();
  const end = chosenEnd ?? laterTime(start);
  const [range, setRange] = useState(preference.range);
  useEffect(() => setRange(preference.range), [preference]);
  const format = { ...preference, range };
  const raw = range ? start + '-' + end : start;
  const controls = <>
    <Mode range={range} change={setRange} />
    <TimeFields format={format} value={raw} change={(value, index) => {
      const [a, b] = value.split('-');
      setStart(a);
      if (b && index === 1) setChosenEnd(b);
    }} />
  </>;
  return { controls, text: formatClock(raw, format), range, now: () => {
    const now = clockNow();
    setStart(now);
    return formatClock(now, { ...format, range: false });
  } };
}

const s = StyleSheet.create({
  group: { backgroundColor: c.card, borderRadius: c.radius.lg, marginVertical: 4 },
  bar: { paddingHorizontal: 12, minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 10 },
  body: { paddingHorizontal: 10, paddingBottom: 12, gap: 8 },
  title: { ...c.typography.headline, color: c.text },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  note: { color: c.textMuted, ...c.typography.subheadline },
  preview: { color: c.accentSoft, ...c.typography.headline, fontVariant: ['tabular-nums'] },
  pill: { minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12, borderColor: c.border,
    borderWidth: 1, borderRadius: c.radius.md },
  checked: { borderColor: c.accent, backgroundColor: c.bg },
  period: { flexWrap: 'nowrap' },
  periodNumber: { width: 18, textAlign: 'center', fontVariant: ['tabular-nums'] },
  remove: { width: 40, height: 44, alignItems: 'center', justifyContent: 'center' },
  add: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, borderRadius: c.radius.md,
    borderWidth: 1, borderStyle: 'dashed', borderColor: c.accent },
  addText: { color: c.accent, ...c.typography.subheadline, fontWeight: '600' },
  time: { flexGrow: 1, flexShrink: 1, minHeight: 46, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center',
    borderRadius: c.radius.md, backgroundColor: c.bg, borderWidth: 1, borderColor: c.border, paddingHorizontal: 6 },
});
