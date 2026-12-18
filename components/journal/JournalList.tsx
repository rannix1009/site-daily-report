import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { AppTheme } from '@/constants/app-theme';
import { loadJournalRecordings } from '@/lib/journalRecordings';
import {
  countJournalChars, formatJournalDate, journalPreview, journalTitle, searchJournals, type MemoJournal,
} from '@/lib/memoJournalText';

const DOCK_HEIGHT = 76;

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
  /** 新的一篇（日期是今天） */
  onCreate: () => void;
}) {
  const [query, setQuery] = useState('');
  const shown = useMemo(() => searchJournals(journals, query), [journals, query]);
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
    <Pressable onPress={onCreate} accessibilityRole="button" accessibilityLabel="建立新的備忘錄"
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
    <View style={styles.searchRow}>
      <Ionicons name="search" size={15} color={AppTheme.textDim} />
      <TextInput style={styles.search} value={query} onChangeText={setQuery} placeholder="搜尋名稱或內容…"
        placeholderTextColor={AppTheme.textMuted} clearButtonMode="while-editing" accessibilityLabel="搜尋整篇備忘錄" />
    </View>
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
          accessibilityLabel={`${journalTitle(item)}，${formatJournalDate(item.date)}，${countJournalChars(item.body)} 字${recordings ? `，${recordings} 段錄音等網路轉成文字` : ''}，點一下打開`}
          style={({ pressed }) => [styles.card, item.date === today && styles.cardToday, pressed && styles.pressed]}>
          <View style={styles.cardTop}>
            <Text style={styles.cardTitle} numberOfLines={1}>{journalTitle(item)}</Text>
            {item.date === today && <Text style={styles.todayBadge}>今天</Text>}
            <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
          </View>
          <Text style={styles.cardMeta}>{formatJournalDate(item.date)}・{countJournalChars(item.body)} 字</Text>
          <Text style={[styles.cardPreview, !preview && styles.cardEmpty]} numberOfLines={2}>{preview || '（還沒有內容）'}</Text>
          {recordings > 0 && <View style={styles.waiting}>
            <Ionicons name="cloud-offline-outline" size={14} color={AppTheme.warning} />
            <Text style={styles.waitingText}>{recordings} 段錄音等網路轉成文字</Text>
          </View>}
        </Pressable>;
      }}
    />
    {dock}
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
  emptyTitle: { alignSelf: 'center', color: AppTheme.text, fontSize: 19, fontWeight: '700', marginBottom: 4 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { flex: 1, color: AppTheme.textSecondary, fontSize: 15, lineHeight: 21 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 4, paddingHorizontal: 12,
    minHeight: 40, borderRadius: 10, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  search: { flex: 1, color: AppTheme.text, fontSize: 15, paddingVertical: 8 },
  heading: { marginHorizontal: 16, marginTop: 12, marginBottom: 6, color: AppTheme.textSecondary, fontSize: 14, fontWeight: '700' },
  list: { paddingHorizontal: 16, gap: 10 },
  noMatch: { color: AppTheme.textMuted, fontSize: 14, textAlign: 'center', marginTop: 24 },
  card: {
    padding: 14, gap: 4, borderRadius: 14, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft,
  },
  cardToday: { borderColor: AppTheme.accentBorder },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { flex: 1, color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  todayBadge: {
    color: AppTheme.textOnPrimary, backgroundColor: AppTheme.accent, fontSize: 12, fontWeight: '700',
    paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, overflow: 'hidden',
  },
  cardMeta: { color: AppTheme.textMuted, fontSize: 13 },
  cardPreview: { color: AppTheme.textSecondary, fontSize: 14, lineHeight: 20 },
  cardEmpty: { color: AppTheme.textDim },
  waiting: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 4, paddingHorizontal: 8,
    paddingVertical: 3, borderRadius: 8, backgroundColor: AppTheme.warningSoft,
  },
  waitingText: { color: AppTheme.warning, fontSize: 12, fontWeight: '700' },
  dock: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 12,
    backgroundColor: AppTheme.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, borderTopWidth: 1,
    borderColor: AppTheme.borderMuted,
  },
  primary: {
    flex: 1, minHeight: 52, borderRadius: 14, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.primaryFill,
  },
  primaryText: { color: AppTheme.textOnPrimary, fontSize: 16, fontWeight: '700' },
  pressed: { opacity: 0.75 },
});
