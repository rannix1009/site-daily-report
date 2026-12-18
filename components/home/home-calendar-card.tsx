import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, StyleSheet, Text, View } from 'react-native';
import { DatePager, type DatePagerHandle } from '@/components/site/DatePager';
import { AppTheme as c } from '@/constants/app-theme';
import { useLocalToday } from '@/hooks/use-local-today';
import { addDays, formatSelectedDateFull, getLocalDateString, getMonthGrid } from '@/lib/dateUtils';
import { buildHomeSchedule, parseScheduleRows, type HomeScheduleItem } from '@/lib/homeSchedule';
import { TODO_STORAGE_KEY } from '@/lib/todoStorage';
import { VOICE_LOGS_STORAGE_KEY } from '@/lib/voiceLogStorage';

const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
const colors = { todo: c.accent, memo: c.tagPalette[7] };
const itemIcons = { todo: 'checkbox-outline', memo: 'mic-outline' } as const;
const asDate = (day: string) => new Date(day + 'T12:00:00');
const monthId = (date: Date) => date.getFullYear() * 12 + date.getMonth();
const shortDate = (day: string) => day.slice(5).replace('-', '/');

export function HomeCalendarCard() {
  const router = useRouter();
  const today = useLocalToday();
  const [open, setOpen] = useState(false);
  const [selection, setSelection] = useState<string | null>(null);
  const [month, setMonth] = useState<Date | null>(null);
  const [data, setData] = useState<{ todos: unknown[]; memos: unknown[]; failed: number }>();
  const pager = useRef<DatePagerHandle>(null);
  const selected = selection ?? today;
  const currentMonth = month ?? asDate(today);

  useFocusEffect(useCallback(() => {
    let live = true;
    let request = 0;
    async function refresh() {
      const version = ++request;
      const [todos, memos] = await Promise.allSettled([TODO_STORAGE_KEY, VOICE_LOGS_STORAGE_KEY].map(async key =>
        parseScheduleRows(await AsyncStorage.getItem(key))));
      if (!live || version !== request) return;
      setData({
        todos: todos.status === 'fulfilled' ? todos.value : [],
        memos: memos.status === 'fulfilled' ? memos.value : [],
        failed: Number(todos.status === 'rejected') + Number(memos.status === 'rejected'),
      });
    }
    void refresh();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { live = false; subscription.remove(); };
  }, []));

  const { byDate, upcoming } = useMemo(() => buildHomeSchedule(data?.todos ?? [], data?.memos ?? [], today), [data, today]);
  const dayItems = byDate.get(selected) ?? [];
  const dueLabel = upcoming?.date === today ? '今天到期'
    : upcoming?.date === getLocalDateString(addDays(asDate(today), 1)) ? '明天到期'
      : upcoming ? shortDate(upcoming.date) : '';
  const readMessage = !data ? '正在讀取行程…' : data.failed === 2 ? '暫時無法讀取行程。'
    : data.failed ? '部分行程暫時無法讀取。' : '';

  const moveMonth = useCallback((next: Date) => {
    setMonth(next);
    setSelection(monthId(next) === monthId(asDate(today)) ? today : getLocalDateString(next));
  }, [today]);

  function selectDate(day: Date) {
    setSelection(getLocalDateString(day));
    if (monthId(day) !== monthId(currentMonth)) setMonth(new Date(day.getFullYear(), day.getMonth(), 1));
  }

  function openItem(item: HomeScheduleItem) {
    if (item.kind === 'todo') router.push({ pathname: '/todo', params: { todoId: item.id } });
    else router.push({ pathname: '/voice_log', params: { memoId: item.id, fromCalendar: '1' } });
  }

  return <View style={styles.card}>
    <Pressable accessibilityRole="button" accessibilityLabel={open ? '收起首頁日曆' : '展開首頁日曆'}
      accessibilityState={{ expanded: open }} onPress={() => setOpen(value => !value)}
      style={({ pressed }) => [styles.header, pressed && styles.pressed]}>
      <View style={styles.badge}><Ionicons name="calendar-outline" size={19} color={c.accent} /></View>
      <Text style={[styles.title, styles.grow]}>日曆</Text>
      <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={17} color={c.accentSoft} />
    </Pressable>
    {open ? <View style={styles.expanded}>
      <View style={styles.monthHeader}>
        <Text accessibilityRole="header" style={[styles.title, styles.grow]}>
          {currentMonth.getFullYear()} 年 {currentMonth.getMonth() + 1} 月
        </Text>
        <Pressable accessibilityRole="button" accessibilityLabel="回到今天" style={styles.monthButton}
          onPress={() => { setMonth(null); setSelection(null); }}>
          <Text style={styles.dateAction}>今天</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="日曆上個月" style={styles.monthButton} onPress={() => pager.current?.move(-1)}>
          <Ionicons name="chevron-back" size={18} color={c.accent} />
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="日曆下個月" style={styles.monthButton} onPress={() => pager.current?.move(1)}>
          <Ionicons name="chevron-forward" size={18} color={c.accent} />
        </Pressable>
      </View>
      <View style={styles.week}>{weekdays.map(day => <Text key={day} style={styles.weekday}>{day}</Text>)}</View>
      <DatePager ref={pager} page={currentMonth} onPageChange={moveMonth} unit="month" renderPage={page => {
        const grid = getMonthGrid(page.getFullYear(), page.getMonth());
        return <View style={styles.grid}>{Array.from({ length: 6 }, (_, week) => (
          <View key={week} style={styles.week}>{grid.slice(week * 7, week * 7 + 7).map(day => {
            const key = getLocalDateString(day);
            const records = byDate.get(key);
            const chosen = key === selected;
            const isToday = key === today;
            return <Pressable key={key} accessibilityRole="button" accessibilityState={{ selected: chosen }}
              accessibilityLabel={formatSelectedDateFull(key) + (isToday ? '，今天' : '') + (records ? `，${records.length} 筆事項` : '')}
              onPress={() => selectDate(day)} style={[styles.day, isToday && styles.today, chosen && styles.selected]}>
              <Text style={[styles.dayNumber, day.getMonth() !== page.getMonth() && styles.adjacent, chosen && styles.activeNumber]}>
                {day.getDate()}
              </Text>
              <View style={styles.dayDots}>
                {records?.some(item => item.kind === 'todo') && <View style={[styles.dot, { backgroundColor: colors.todo }]} />}
                {records?.some(item => item.kind === 'memo') && <View style={[styles.dot, { backgroundColor: colors.memo }]} />}
              </View>
            </Pressable>;
          })}</View>
        ))}</View>;
      }} />
      <View style={styles.legend}>
        <View style={[styles.dot, { backgroundColor: colors.todo }]} /><Text style={styles.meta}>待辦事項</Text>
        <View style={[styles.dot, styles.memoDot, { backgroundColor: colors.memo }]} /><Text style={styles.meta}>語音備忘錄</Text>
      </View>
      <View style={styles.agenda}>
        <Text accessibilityRole="header" style={styles.title}>{formatSelectedDateFull(selected)}</Text>
        {!!readMessage && <Text accessibilityLiveRegion="polite" style={styles.meta}>{readMessage}</Text>}
        {!dayItems.length && !readMessage && <Text style={styles.meta}>這天沒有安排。</Text>}
        {dayItems.map(item => (
          <Pressable key={item.kind + ':' + item.id} accessibilityRole="button"
            accessibilityLabel={`查看${item.kind === 'todo' ? '待辦' : '備忘錄'} ${item.title}`}
            onPress={() => openItem(item)} style={({ pressed }) => [styles.item, pressed && styles.pressed]}>
            <Ionicons name={item.completed ? 'checkmark-done' : itemIcons[item.kind]} size={18} color={colors[item.kind]} />
            <View style={styles.grow}>
              <Text numberOfLines={2} style={[styles.itemTitle, item.completed && styles.completedTitle]}>{item.title}</Text>
              <Text style={styles.meta}>{item.kind === 'todo' ? '待辦事項' : '語音備忘錄'}
                {' · '}{item.deadline ? '期限' : '日期'}{item.completed ? ' · 已完成' : ''}</Text>
            </View>
            <Ionicons name="chevron-forward" size={15} color={c.textMuted} />
          </Pressable>
        ))}
      </View>
    </View> : upcoming ? (
      <Pressable accessibilityRole="button" accessibilityLabel={`查看下一筆待辦 ${dueLabel} ${upcoming.title}`}
        onPress={() => openItem(upcoming)} style={({ pressed }) => [styles.upcoming, pressed && styles.pressed]}>
        <View style={styles.dueBadge}><Text style={styles.dueText}>{dueLabel}</Text></View>
        <Text style={[styles.itemTitle, styles.grow]} numberOfLines={1}>{upcoming.title}</Text>
        <Ionicons name="chevron-forward" size={15} color={c.textMuted} />
      </Pressable>
    ) : <Text style={styles.empty}>{readMessage || '沒有即將到期的待辦。'}</Text>}
  </View>;
}

const styles = StyleSheet.create({
  card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: c.radius.lg, overflow: 'hidden' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46, paddingHorizontal: 12, paddingVertical: 6 },
  badge: { width: 31, height: 31, borderRadius: 8, backgroundColor: c.accentMuted, alignItems: 'center', justifyContent: 'center' },
  grow: { flex: 1, minWidth: 0 },
  title: { ...c.typography.footnote, color: c.text, fontWeight: '700' },
  upcoming: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, paddingHorizontal: 12, paddingVertical: 5 },
  dueBadge: { backgroundColor: c.accentMuted, borderRadius: c.radius.sm, paddingHorizontal: 7, paddingVertical: 4 },
  dueText: { color: c.accentSoft, fontWeight: '700', fontSize: 12 },
  itemTitle: { ...c.typography.footnote, color: c.text },
  completedTitle: { color: c.textMuted },
  meta: { ...c.typography.caption, color: c.textMuted },
  empty: { ...c.typography.footnote, color: c.textMuted, paddingHorizontal: 12, paddingBottom: 10 },
  pressed: { backgroundColor: c.accentMuted },
  expanded: { paddingHorizontal: 10, paddingBottom: 8, gap: 5 },
  monthHeader: { flexDirection: 'row', alignItems: 'center', paddingLeft: 3 },
  monthButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  dateAction: { ...c.typography.footnote, color: c.accentSoft },
  grid: { gap: 3 },
  week: { flexDirection: 'row', gap: 3 },
  weekday: { flex: 1, textAlign: 'center', color: c.textMuted, fontSize: 12, paddingBottom: 3 },
  day: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 42, borderRadius: 8,
    borderWidth: 1, borderColor: 'transparent', paddingVertical: 3 },
  today: { borderColor: c.accentMuted, backgroundColor: c.inset },
  selected: { borderColor: c.accent, backgroundColor: c.accentMuted },
  dayNumber: { color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  activeNumber: { color: c.accentSoft },
  adjacent: { color: c.textDim },
  dayDots: { flexDirection: 'row', alignItems: 'center', height: 8, gap: 3 },
  dot: { width: 5, height: 5, borderRadius: 3 },
  memoDot: { marginLeft: 9 },
  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5, paddingHorizontal: 3, paddingVertical: 4 },
  agenda: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border, gap: 4, paddingHorizontal: 3, paddingTop: 8 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44,
    backgroundColor: c.surface, padding: 7, borderRadius: c.radius.sm },
});
