import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { DateStripCalendarModal } from '@/components/site/ReportDateStrip';
import { AppTheme } from '@/constants/app-theme';
import { AppStyles } from '@/constants/app-styles';
import { loadJournalRecordings } from '@/lib/journalRecordings';
import {
  countJournalChars, formatJournalDate, formatJournalShortDate, journalPreview, journalTitle, searchJournals, type MemoJournal,
} from '@/lib/memoJournalText';

const DOCK_HEIGHT = 76;

/** 問要不要做某件事（網頁版用瀏覽器的確認視窗） */
function ask(title: string, message: string, action: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: '取消', style: 'cancel' }, { text: action, onPress: onYes }]);
}

/** 「整篇備忘錄」的清單：搜尋、一篇一張卡片，下面只有一顆「建立新的備忘錄」（今天那篇從清單點開） */
export function JournalList({ journals, loaded, today, bottomInset, editing, onOpen, onCreate }: {
  journals: MemoJournal[];
  loaded: boolean;
  /** 今天的日期 YYYY-MM-DD */
  today: string;
  bottomInset: number;
  /** 有一篇打開著；關起來時重新算每篇還沒轉的錄音 */
  editing: boolean;
  onOpen: (journal: MemoJournal) => void;
  /** 新的一篇（沒給日期就是今天） */
  onCreate: (date?: string) => void;
}) {
  const [query, setQuery] = useState('');
  /** 從月曆選了一天、那天有好幾篇：清單只顯示那一天 */
  const [day, setDay] = useState<string | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const shown = useMemo(() => {
    const found = searchJournals(journals, query);
    return day ? found.filter(journal => journal.date === day) : found;
  }, [journals, query, day]);
  /** 月曆上有備忘錄的日子會有小圓點 */
  const journalDays = useMemo(() => new Set(journals.map(journal => journal.date)), [journals]);
  useEffect(() => {
    if (day && !journalDays.has(day)) setDay(null);
  }, [day, journalDays]);

  /** 月曆選了一天：只有一篇就直接打開；好幾篇就只列出那天的；沒有就問要不要建立 */
  const pickDay = (date: string) => {
    setCalendarOpen(false);
    const matches = journals.filter(journal => journal.date === date);
    if (matches.length === 1) {
      setDay(null);
      onOpen(matches[0]);
      return;
    }
    if (matches.length > 1) {
      setQuery('');
      setDay(date);
      return;
    }
    // 等月曆關好再跳出詢問（iPhone 上同時開兩個視窗會看不到）
    setTimeout(() => ask(`${formatJournalDate(date)} 還沒有備忘錄`, '要建立這一天的備忘錄嗎？', '建立',
      () => onCreate(date)), Platform.OS === 'ios' ? 450 : 0);
  };
  /** 每一篇還有幾段錄音等網路轉成文字 */
  const [waiting, setWaiting] = useState<Record<string, number>>({});
  useEffect(() => {
    if (editing) return;
    let active = true;
    loadJournalRecordings().then(list => {
      if (!active) return;
      const counts: Record<string, number> = {};
      for (const item of list) counts[item.journalId] = (counts[item.journalId] ?? 0) + 1;
      setWaiting(counts);
    }).catch(() => {});
    return () => { active = false; };
  }, [journals, editing]);

  const dock = <View style={[styles.dock, { paddingBottom: bottomInset }]}>
    <Pressable onPress={() => onCreate()} accessibilityRole="button" accessibilityLabel="建立新的備忘錄"
      style={({ pressed }) => [styles.primary, pressed && styles.pressed]}>
      <Ionicons name="add" size={22} color={AppTheme.textOnPrimary} />
      <Text style={styles.primaryText}>建立新的備忘錄</Text>
    </Pressable>
  </View>;

  if (!loaded) return <View style={styles.center}><ActivityIndicator color={AppTheme.accentSoft} /></View>;

  if (!journals.length) return <View style={styles.fill}>
    <View style={[styles.empty, { paddingBottom: DOCK_HEIGHT + bottomInset }]}>
      <View style={styles.emptyIcon}><Ionicons name="document-text-outline" size={30} color={AppTheme.accentSoft} /></View>
      <Text style={styles.emptyTitle}>把今天的事寫成一整篇</Text>
      {[
        ['create-outline', '像寫日記一樣自由打字，想到什麼寫什麼'],
        ['mic-outline', '不想打字就按「語音輸入」用說的'],
        ['sparkles-outline', '寫完按「AI 整理」，自動分段、修正錯字'],
        ['document-text-outline', '一鍵把內容變成今天的「工作日誌」'],
      ].map(([icon, text]) => <View key={text} style={styles.feature}>
        <Ionicons name={icon as React.ComponentProps<typeof Ionicons>['name']} size={18} color={AppTheme.accentSoft} />
        <Text style={styles.featureText}>{text}</Text>
      </View>)}
    </View>
    {dock}
  </View>;

  return <View style={styles.fill}>
    <View style={styles.searchBar}>
      <View style={styles.searchRow}>
        <Ionicons name="search" size={15} color={AppTheme.textDim} />
        <TextInput style={styles.search} value={query} onChangeText={setQuery} placeholder="搜尋名稱或內容…"
          placeholderTextColor={AppTheme.textMuted} clearButtonMode="while-editing" accessibilityLabel="搜尋整篇備忘錄" />
      </View>
      <Pressable onPress={() => setCalendarOpen(true)} accessibilityRole="button" accessibilityLabel="用月曆找某一天的備忘錄"
        style={({ pressed }) => [styles.calendarButton, day && styles.calendarButtonActive, pressed && styles.pressed]}>
        <Ionicons name="calendar-outline" size={18} color={AppTheme.accentSoft} />
        <Text style={styles.calendarButtonText}>月曆</Text>
      </Pressable>
    </View>
    {day && <View style={styles.dayFilter}>
      <Ionicons name="calendar" size={15} color={AppTheme.accentSoft} />
      <Text style={styles.dayFilterText} numberOfLines={1}>只顯示 {formatJournalDate(day)} 的備忘錄</Text>
      <Pressable onPress={() => setDay(null)} accessibilityRole="button" accessibilityLabel="顯示全部備忘錄" hitSlop={8}
        style={({ pressed }) => [styles.dayFilterClear, pressed && styles.pressed]}>
        <Text style={styles.dayFilterClearText}>看全部</Text>
      </Pressable>
    </View>}
    <Text style={styles.heading}>整篇備忘錄（{shown.length}）</Text>
    <FlatList
      data={shown}
      keyExtractor={item => item.id}
      contentContainerStyle={[styles.list, { paddingBottom: DOCK_HEIGHT + bottomInset + 16 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListEmptyComponent={<Text style={styles.noMatch}>找不到符合「{query.trim()}」的備忘錄</Text>}
      renderItem={({ item }) => {
        const preview = journalPreview(item.body);
        const recordings = waiting[item.id] ?? 0;
        return <Pressable onPress={() => onOpen(item)} accessibilityRole="button"
          accessibilityLabel={`${formatJournalDate(item.date)}，${journalTitle(item)}，${countJournalChars(item.body)} 字${recordings ? `，${recordings} 段錄音等網路轉成文字` : ''}，點一下打開`}
          style={({ pressed }) => [styles.card, item.date === today && styles.cardToday, pressed && styles.pressed]}>
          {/* 先日期、再標題；沒取名稱的只寫「備忘錄」，不會和日期重複 */}
          <View style={styles.cardTop}>
            <Text style={styles.cardDate}>{formatJournalShortDate(item.date, today)}</Text>
            <Text style={[styles.cardTitle, !item.title.trim() && styles.cardTitleDefault]} numberOfLines={1}>
              {item.title.trim() || '備忘錄'}
            </Text>
            {item.date === today && <Text style={styles.todayBadge}>今天</Text>}
            <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
          </View>
          <Text style={styles.cardMeta}>{countJournalChars(item.body)} 字</Text>
          <Text style={[styles.cardPreview, !preview && styles.cardEmpty]} numberOfLines={2}>{preview || '（還沒有內容）'}</Text>
          {recordings > 0 && <View style={styles.waiting}>
            <Ionicons name="cloud-offline-outline" size={14} color={AppTheme.warning} />
            <Text style={styles.waitingText}>{recordings} 段錄音等網路轉成文字</Text>
          </View>}
        </Pressable>;
      }}
    />
    {dock}
    <DateStripCalendarModal visible={calendarOpen} selectedDate={day ?? today} accentColor={AppTheme.accent}
      title="用月曆找備忘錄" hint="有小圓點的日子有備忘錄。點一天就會打開那天的備忘錄；沒有的話可以直接建立。"
      markedDates={journalDays} markedLabel="有備忘錄" onSelect={pickDay} onClose={() => setCalendarOpen(false)} />
  </View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  empty: { flex: 1, justifyContent: 'center', paddingHorizontal: 28, gap: 12 },
  emptyIcon: {
    alignSelf: 'center', width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  emptyTitle: { alignSelf: 'center', color: AppTheme.text, fontSize: 20, fontWeight: '700', marginBottom: 4 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { flex: 1, color: AppTheme.textSecondary, fontSize: 15, lineHeight: 21 },
  searchBar: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 4 },
  searchRow: {
    flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12,
    minHeight: 44, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  calendarButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: 12, borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  calendarButtonActive: { borderColor: AppTheme.accentBorder, backgroundColor: AppTheme.accentMuted },
  calendarButtonText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  dayFilter: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 8, paddingLeft: 12,
    paddingRight: 6, minHeight: 40, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  dayFilterText: { flex: 1, color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  dayFilterClear: { minHeight: 32, paddingHorizontal: 10, borderRadius: AppTheme.radius.sm, justifyContent: 'center', backgroundColor: AppTheme.card },
  dayFilterClearText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  search: { flex: 1, color: AppTheme.text, fontSize: 15, paddingVertical: 8 },
  heading: { ...AppStyles.sectionTitle, marginHorizontal: 16, marginTop: 12, marginBottom: 6 },
  list: { paddingHorizontal: 16, gap: 10 },
  noMatch: { color: AppTheme.textMuted, fontSize: 15, textAlign: 'center', marginTop: 24 },
  card: {
    padding: 14, gap: 4, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  cardToday: { borderColor: AppTheme.accentBorder },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardDate: { color: AppTheme.accentSoft, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cardTitle: { flex: 1, color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  cardTitleDefault: { color: AppTheme.textSecondary, fontWeight: '600' },
  todayBadge: {
    color: AppTheme.textOnPrimary, backgroundColor: AppTheme.accent, fontSize: 12, fontWeight: '700',
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: AppTheme.radius.sm, overflow: 'hidden',
  },
  cardMeta: { color: AppTheme.textMuted, fontSize: 13 },
  cardPreview: { color: AppTheme.textSecondary, fontSize: 15, lineHeight: 21 },
  cardEmpty: { color: AppTheme.textDim },
  waiting: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 8,
    paddingVertical: 3, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.warningSoft,
  },
  waitingText: { color: AppTheme.warning, fontSize: 12, fontWeight: '700' },
  dock: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12,
    backgroundColor: AppTheme.surface, borderTopLeftRadius: AppTheme.radius.sheet, borderTopRightRadius: AppTheme.radius.sheet, borderTopWidth: 1,
    borderColor: AppTheme.borderMuted,
  },
  primary: {
    flex: 1, minHeight: AppTheme.control.buttonHeight, borderRadius: AppTheme.radius.lg, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.primaryFill,
  },
  primaryText: { color: AppTheme.textOnPrimary, fontSize: 17, fontWeight: '700' },
  pressed: { opacity: 0.75 },
});
