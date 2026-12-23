import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppCard } from '@/components/ui/app-card';
import { AppTheme as c } from '@/constants/app-theme';
import { AI_FEATURES, addTotals, emptyTotals, type AiFeature, type AiTotals } from '@/lib/aiMeter';
import { readDeviceUsage } from '@/lib/deviceAiUsage';

const periods = { today: '今天', month: '本月', last: '上月' } as const;
type Period = keyof typeof periods;
type Usage = Awaited<ReturnType<typeof readDeviceUsage>>;

function price(row: AiTotals) {
  if (row.calls > 0 && row.unpriced === row.calls) return '未計價';
  if (row.nanoUsd === 0) return 'US$0';
  if (row.nanoUsd > 0 && row.nanoUsd < 1000) return '< US$0.000001';
  return 'US$' + (row.nanoUsd / 1e9).toFixed(6);
}

function details(row: AiTotals) {
  const tokens = row.input + row.output;
  const items = [row.calls + ' 次'];
  if (tokens) items.push('輸入 ' + row.input.toLocaleString() + '（含快取 ' + row.cached.toLocaleString() + '）', '輸出 ' + row.output.toLocaleString() + ' tokens');
  if (row.seconds) items.push('語音 ' + Math.floor(row.seconds / 60) + ' 分 ' + row.seconds % 60 + ' 秒');
  if (row.estimated) items.push(row.estimated + ' 次時長為估算');
  if (row.unpriced) items.push(row.unpriced + ' 次未計價');
  return items.join(' · ');
}

export function AiUsageSettings() {
  const [period, setPeriod] = useState<Period>('month');
  const [data, setData] = useState<Usage | null>(null);
  const [failed, setFailed] = useState(false);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    readDeviceUsage().then(next => { if (active) setData(next); })
      .catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [refresh]);
  const group = data?.[period] ?? {};
  const rows = (Object.keys(AI_FEATURES) as AiFeature[]).flatMap(key => {
    const value = group[key];
    return value ? [{ key, value }] : [];
  }).sort((a, b) => b.value.nanoUsd - a.value.nanoUsd || b.value.calls - a.value.calls);
  const total = rows.reduce((sum, row) => addTotals(sum, row.value), emptyTotals());
  return <View style={styles.wrap}>
    <View style={styles.switcher}>
      {(Object.keys(periods) as Period[]).map(key => <View key={key} style={styles.fill}>
        <AppButton fullWidth size="compact" title={periods[key]} onPress={() => setPeriod(key)}
          selected={period === key} />
      </View>)}
    </View>
    {failed || !data ? <Text style={styles.body}>{failed ? '讀取用量失敗，請重新整理。' : '讀取中…'}</Text>
      : <AppCard style={styles.card}>
        <Text style={styles.heading}>{periods[period]}預估 API 成本</Text>
        <Text style={styles.amount}>{price(total)}</Text>
        <Text style={styles.body}>{total.calls ? details(total) : '這段期間本機還沒有使用紀錄。'}</Text>
        {rows.map(({ key, value }) => <View key={key} style={styles.detail}>
          <View style={styles.row}>
            <Text style={[styles.heading, styles.fill]}>{AI_FEATURES[key]}</Text>
            <Text style={styles.price}>{price(value)}</Text>
          </View>
          <Text style={styles.body}>{details(value)}</Text>
        </View>)}
      </AppCard>}
    <Text style={styles.body}>一般處理使用 GPT-6 Luna。「貼上日報，辨識卡片」和自訂表單的「AI 辨識這一頁」固定使用 GPT-6.1 Terra。專業版有加強額度時，日報填寫與較長的翻譯可自動使用 GPT-6.1 Terra。語音轉文字使用 GPT-Transcribe。</Text>
    <Text style={styles.body}>按台灣時間統計這台裝置所有工地的成功請求。以 API 用量和公開費率估算，缺少資料的費用未列入。實際金額以服務商帳單為準，這裡不會向你扣款。</Text>
    <AppButton title="重新整理" variant="secondary" size="compact" onPress={() => setRefresh(n => n + 1)} />
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  switcher: { flexDirection: 'row', gap: 8 },
  fill: { flex: 1 },
  card: { gap: 6, padding: 15 },
  heading: { ...c.typography.headline, color: c.text },
  amount: { ...c.typography.title1, color: c.accentSoft },
  body: { ...c.typography.subheadline, color: c.textMuted },
  price: { ...c.typography.subheadline, color: c.accentSoft },
  detail: { gap: 5, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, paddingTop: 12, marginTop: 6 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
});
