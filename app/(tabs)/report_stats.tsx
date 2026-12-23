import { ProGate } from '@/components/pro-gate';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@/lib/projectStorage';
import { useFocusEffect } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c } from '@/constants/app-theme';
import { AppStyles } from '@/constants/app-styles';
import { shareCsv } from '@/lib/csvShare';
import { getLocalDateString } from '@/lib/dateUtils';
import type { DailyReport } from '@/lib/daily-report/model';
import {
  formatNumber, latestFormalReports, money, peopleCsv, peopleStats, quantityCsv, quantityStats, priceFor, shiftMonth,
} from '@/lib/daily-report/stats';
import { dailyReportStorage } from '@/lib/daily-report/storage';

const PRICES_KEY = 'site-daily-report.unit-prices.v1';
type Tab = 'people' | 'progress';

function parsePrices(raw: string | null): Record<string, number> {
  try {
    const data = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    return Object.fromEntries(Object.entries(data).filter((entry): entry is [string, number] =>
      typeof entry[1] === 'number' && Number.isFinite(entry[1]) && entry[1] >= 0));
  } catch {
    return {};
  }
}

const monthLabel = (month: string) => month.replace('-', ' 年 ') + ' 月';
const dayLabel = (date: string) => {
  const day = new Date(date + 'T12:00:00');
  return `${day.getMonth() + 1}/${day.getDate()}（${'日一二三四五六'[day.getDay()]}）`;
};

/** 出工人數統計，以及進度與估驗數量（都從正式日報算出來） */
/** 專業版功能：免費版會看到說明和「了解專業版」 */
export default function ReportStatsScreenRoute() {
  return <ProGate feature="report_stats"><ReportStatsScreen /></ProGate>;
}

function ReportStatsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ tab?: string }>();
  const bottom = useIosBottomInset(16);
  const [tab, setTab] = useState<Tab>(params.tab === 'progress' ? 'progress' : 'people');
  const [month, setMonth] = useState(() => getLocalDateString(new Date()).slice(0, 7));
  const [reports, setReports] = useState<DailyReport[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [source, setSource] = useState('');
  const [prices, setPrices] = useState<Record<string, number>>({});
  const [open, setOpen] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [priceDrafts, setPriceDrafts] = useState<Record<string, string>>({});

  useFocusEffect(useCallback(() => {
    let active = true;
    setFailed(false);
    void Promise.all([dailyReportStorage.loadReports(), AsyncStorage.getItem(PRICES_KEY).catch(() => null)])
      .then(([saved, rawPrices]) => {
        if (!active) return;
        setReports(latestFormalReports(saved));
        setPrices(parsePrices(rawPrices));
      })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, []));

  const sources = useMemo(() => [...new Map(reports?.map(r => [r.template.id, r.template.name]))], [reports]);
  const selected = useMemo(() => source ? reports?.filter(r => r.template.id === source) : reports, [reports, source]);
  const people = useMemo(() => selected ? peopleStats(selected, month) : null, [selected, month]);
  const quantities = useMemo(() => selected ? quantityStats(selected, month) : [], [selected, month]);
  const thisMonth = getLocalDateString(new Date()).slice(0, 7);

  const setPrice = (label: string, text: string) => {
    const value = Number.parseFloat(text.replace(/[^\d.]/g, ''));
    const next = { ...prices };
    if (Number.isFinite(value) && value > 0) next[label] = value;
    else next[label] = 0;
    setPrices(next);
    void AsyncStorage.setItem(PRICES_KEY, JSON.stringify(next)).catch(() => Alert.alert('單價儲存失敗', '請檢查手機剩餘空間。'));
  };
  /** 打完單價（離開輸入框或按完成）才存 */
  const commitPrice = (label: string) => {
    const draft = priceDrafts[label];
    if (draft === undefined) return;
    setPrice(label, draft);
    setPriceDrafts(({ [label]: _done, ...rest }) => rest);
  };
  const exportCsv = async () => {
    setExporting(true);
    try {
      if (tab === 'people' && people) await shareCsv(`出工人數統計_${month}.csv`, peopleCsv(people));
      else await shareCsv(`進度與估驗數量_${month}.csv`, quantityCsv(quantities, prices, month));
    } catch (error) {
      Alert.alert('匯出失敗', String((error as Error)?.message || error));
    } finally {
      setExporting(false);
    }
  };

  const periodMoney = quantities.reduce((sum, row) => sum + (money(row.period * (priceFor(row, prices) ?? 0))), 0);
  const doneMoney = quantities.reduce((sum, row) => sum + (money(row.done * (priceFor(row, prices) ?? 0))), 0);
  const hasData = tab === 'people' ? !!people && (people.rows.length > 0 || people.labor > 0 || people.assignments > 0) : quantities.length > 0;

  const emptyText = tab === 'people'
    ? '這個月的正式日報裡沒有找到人數。請在模板的人數卡片指定「實際出工」或「管理人員」。'
    : '這個月的正式日報裡沒有找到「完成數量」（例如 135/144）。在日報的「已完成工作」填完成數量，這裡就會自動統計。';

  return (
    <IosScreen>
      <IosNavBar title="出工與進度統計" />
      <View style={s.segment} accessibilityRole="tablist">
        {([['people', '出工人數'], ['progress', '進度與估驗']] as const).map(([key, label]) => {
          const selected = tab === key;
          return <Pressable key={key} style={[s.segmentItem, selected && s.segmentSelected]} onPress={() => { setTab(key); setOpen(null); }}
            accessibilityRole="tab" accessibilityState={{ selected }}>
            <Text style={[s.segmentText, selected && s.segmentTextSelected]}>{label}</Text>
          </Pressable>;
        })}
      </View>
      <View style={s.monthRow}>
        <Pressable style={s.monthButton} onPress={() => setMonth(shiftMonth(month, -1))} accessibilityRole="button" accessibilityLabel="上個月">
          <Ionicons name="chevron-back" size={22} color={c.accent} />
        </Pressable>
        <Text style={s.month}>{monthLabel(month)}</Text>
        <Pressable style={[s.monthButton, month >= thisMonth && s.disabled]} disabled={month >= thisMonth}
          onPress={() => setMonth(shiftMonth(month, 1))} accessibilityRole="button" accessibilityLabel="下個月">
          <Ionicons name="chevron-forward" size={22} color={c.accent} />
        </Pressable>
      </View>

      {failed ? <View style={s.center}><Text style={s.empty}>讀取日報失敗，請回上一頁再試一次。</Text></View>
        : !reports ? <View style={s.center}><ActivityIndicator color={c.accent} /></View>
        : <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottom + 70 }]} keyboardShouldPersistTaps="handled">
          {sources.length > 1 && <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
            {[['', '全部模板'], ...sources].map(([id, title]) => <AppButton key={id} title={title} size="compact"
              selected={source === id} onPress={() => { setSource(id); setOpen(null); }} />)}
          </ScrollView>}
          {tab === 'people' && people && <View style={s.card}>
            <Text style={s.rowTitle}>實際出工 {formatNumber(people.workers)} ＋ 管理 {formatNumber(people.managers)} 人日</Text>
            <Text style={s.hint}>另列工項分配 {formatNumber(people.assignments)} 人次、人工 {formatNumber(people.labor)} 工，均不計入人日。</Text>
            {!!people.overlaps.length && <Text style={[s.hint, { color: c.warning }]}>有 {people.overlaps.length} 天多份模板填了人數。每日取最後儲存的出工紀錄，可在上方切換模板核對。</Text>}
          </View>}
          {!hasData && <View style={s.emptyCard}>
            <Ionicons name="bar-chart-outline" size={34} color={c.textMuted} />
            <Text style={s.empty}>{emptyText}</Text>
            <Text style={s.hint}>只統計「儲存正式日報」後的日報，草稿不算。</Text>
            <AppButton title="前往施工日報" size="compact" variant="secondary" onPress={() => router.push('/daily_report')} />
          </View>}

          {tab === 'people' && people && people.rows.length > 0 && <>
            <View style={s.summary}>
              <Summary value={formatNumber(people.total)} label="本月總人日" />
              <Summary value={String(people.dates.length)} label="有出工的天數" />
              <Summary value={people.dates.length ? formatNumber(Math.round(people.total / people.dates.length * 10) / 10) : '0'} label="平均每天人數" />
            </View>
            <Text style={s.section}>依工種／廠商（點一下看每天）</Text>
            {people.rows.map(row => {
              const expanded = open === row.label;
              return <View key={row.label} style={s.card}>
                <Pressable style={s.rowHead} onPress={() => setOpen(expanded ? null : row.label)} accessibilityRole="button"
                  accessibilityState={{ expanded }}>
                  <View style={s.flex}>
                    <Text style={s.rowTitle} numberOfLines={2}>{row.label}</Text>
                    <Text style={s.rowMeta}>出工 {row.days} 天・平均每天 {formatNumber(Math.round(row.total / row.days * 10) / 10)} 人</Text>
                  </View>
                  <Text style={s.rowValue}>{formatNumber(row.total)}<Text style={s.rowUnit}> 人日</Text></Text>
                  <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.textMuted} />
                </Pressable>
                {expanded && <View style={s.days}>{Object.entries(row.byDate).sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) =>
                  <View key={date} style={s.dayRow}><Text style={s.dayText}>{dayLabel(date)}</Text><Text style={s.dayValue}>{formatNumber(count)} 人</Text></View>)}</View>}
              </View>;
            })}
            <Text style={s.section}>每天合計</Text>
            <View style={s.card}>{people.dates.map(date => {
              const max = Math.max(...people.dates.map(item => people.dateTotals[item]));
              return <View key={date} style={s.barRow}>
                <Text style={s.barDate}>{dayLabel(date)}</Text>
                <View style={s.barTrack}><View style={[s.barFill, { width: `${Math.max(4, people.dateTotals[date] / max * 100)}%` }]} /></View>
                <Text style={s.barValue}>{formatNumber(people.dateTotals[date])}</Text>
              </View>;
            })}</View>
          </>}

          {tab === 'progress' && quantities.length > 0 && <>
            <View style={s.summary}>
              <Summary value={String(quantities.length)} label="工項" />
              <Summary value={periodMoney ? '$' + formatNumber(periodMoney) : '—'} label="本期估驗金額" />
              <Summary value={doneMoney ? '$' + formatNumber(doneMoney) : '—'} label="累計金額" />
            </View>
            <Text style={s.hint}>日報裡的完成數量是「累計」（例如 135/144）。本期完成＝這個月最後一次的累計－上個月最後一次的累計。輸入單價就會算出估驗金額。</Text>
            {quantities.map(row => {
              const price = priceFor(row, prices);
              return <View key={row.key} style={s.card}>
                {row.conflict && <Text style={[s.hint, { color: c.warning }]}>同名工項重複或累計有變動，請核對。相同位置取最後紀錄，分樓層請在日報填「統計位置」。</Text>}
                <View style={s.rowHead}>
                  <Text style={[s.rowTitle, s.flex]} numberOfLines={2}>{row.label}</Text>
                  <Text style={s.percent}>{Math.floor(row.percent)}%</Text>
                </View>
                <View style={s.barTrack}><View style={[s.barFill, { width: `${row.percent}%` }, row.percent >= 100 && s.barDone]} /></View>
                <View style={s.grid}>
                  <Cell label="總數量" value={formatNumber(row.total) + row.unit} />
                  <Cell label="上期累計" value={formatNumber(row.before) + row.unit} />
                  <Cell label="本期完成" value={formatNumber(row.period) + row.unit} strong />
                  <Cell label="累計完成" value={formatNumber(row.done) + row.unit} />
                </View>
                <View style={s.priceRow}>
                  <Text style={s.priceLabel}>單價</Text>
                  <TextInput style={s.priceInput} value={priceDrafts[row.key] ?? (price ? String(price) : '')} keyboardType="decimal-pad"
                    placeholder="輸入單價" placeholderTextColor={c.textDim} returnKeyType="done"
                    onChangeText={text => setPriceDrafts(drafts => ({ ...drafts, [row.key]: text }))}
                    onBlur={() => commitPrice(row.key)} onSubmitEditing={() => commitPrice(row.key)}
                    accessibilityLabel={`${row.label} 的單價`} />
                  <Text style={s.priceMoney}>{price ? '本期 $' + formatNumber(money(row.period * price)) : ''}</Text>
                </View>
                <Text style={s.rowMeta}>最後填報：{dayLabel(row.lastDate)}</Text>
              </View>;
            })}
          </>}
        </ScrollView>}

      {hasData && <View style={[s.footer, { paddingBottom: bottom }]}>
        <AppButton title={tab === 'people' ? '匯出 Excel（出工人數）' : '匯出 Excel（估驗數量表）'} onPress={() => void exportCsv()}
          loading={exporting} disabled={exporting} fullWidth
          icon={<Ionicons name="share-outline" size={19} color={c.textOnPrimary} />} />
      </View>}
    </IosScreen>
  );
}

function Summary({ value, label }: { value: string; label: string }) {
  return <View style={s.summaryItem}>
    <Text style={s.summaryValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
    <Text style={s.summaryLabel}>{label}</Text>
  </View>;
}

function Cell({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return <View style={s.cell}>
    <Text style={s.cellLabel}>{label}</Text>
    <Text style={[s.cellValue, strong && s.cellStrong]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
  </View>;
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  segment: { flexDirection: 'row', margin: 16, marginBottom: 6, padding: 4, borderRadius: 12, backgroundColor: c.inset, gap: 4 },
  segmentItem: { flex: 1, minHeight: 38, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: { backgroundColor: c.selectedFill, borderWidth: 1, borderColor: c.selectedBorder },
  segmentText: { color: c.textSecondary, fontSize: 15, fontWeight: '600' },
  segmentTextSelected: { color: c.selectedText },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 16 },
  monthButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  month: { color: c.text, fontSize: 17, fontWeight: '700', minWidth: 130, textAlign: 'center', fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.35 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  content: { padding: 16, paddingTop: 6, gap: 10 },
  emptyCard: { alignItems: 'center', gap: 10, padding: 20, borderRadius: 16, backgroundColor: c.card },
  empty: { color: c.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 19 },
  summary: { flexDirection: 'row', gap: 8 },
  summaryItem: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: c.card, gap: 2 },
  summaryValue: { color: c.text, fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  summaryLabel: { color: c.textMuted, fontSize: 12 },
  section: { ...AppStyles.sectionTitle, marginTop: 6 },
  card: { padding: 12, borderRadius: 12, backgroundColor: c.card, gap: 8 },
  rowHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  rowTitle: { color: c.text, fontSize: 16, fontWeight: '700' },
  rowMeta: { color: c.textMuted, fontSize: 12, marginTop: 2 },
  rowValue: { color: c.text, fontSize: 20, fontWeight: '800', fontVariant: ['tabular-nums'] },
  rowUnit: { fontSize: 13, fontWeight: '600', color: c.textSecondary },
  days: { gap: 2, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.hairline, paddingTop: 6 },
  dayRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 },
  dayText: { color: c.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  dayValue: { color: c.text, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  barRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  barDate: { width: 72, color: c.textSecondary, fontSize: 13, fontVariant: ['tabular-nums'] },
  barTrack: { flex: 1, height: 10, borderRadius: 5, backgroundColor: c.inset, overflow: 'hidden' },
  barFill: { height: '100%', borderRadius: 8, backgroundColor: c.accent },
  barDone: { backgroundColor: c.success },
  barValue: { width: 40, textAlign: 'right', color: c.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  percent: { color: c.accentSoft, fontSize: 17, fontWeight: '800', fontVariant: ['tabular-nums'] },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  cell: { flexBasis: '48%', flexGrow: 1, padding: 8, borderRadius: 10, backgroundColor: c.inset },
  cellLabel: { color: c.textMuted, fontSize: 12 },
  cellValue: { color: c.text, fontSize: 16, fontWeight: '700', fontVariant: ['tabular-nums'] },
  cellStrong: { color: c.accentSoft },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  priceLabel: { color: c.textSecondary, fontSize: 15, fontWeight: '600' },
  priceInput: { width: 110, minHeight: 40, borderRadius: 10, borderWidth: 1, borderColor: c.controlBorder,
    backgroundColor: c.inset, color: c.text, fontSize: 16, paddingHorizontal: 10 },
  priceMoney: { flex: 1, textAlign: 'right', color: c.accentSoft, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  footer: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.hairline, backgroundColor: c.bg },
});
