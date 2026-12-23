import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppCard } from '@/components/ui/app-card';
import { AppTheme as c } from '@/constants/app-theme';
import { aiAllowances, FREE_LIMITS, minutesText, pdfQuota, transcribeQuota, type Quota } from '@/constants/pro-plan';
import { useIsPro } from '@/lib/subscription';
import { usageLoaded, useUsage } from '@/lib/usageQuota';

type MeterProps = {
  icon: keyof typeof Ionicons.glyphMap;
  title: string;
  /** 右邊的大字，例如「還剩 3 次」 */
  value: string;
  /** 0～1：還剩多少比例；長條跟著變短，用完變紅 */
  left: number;
  note: string;
};

function Meter({ icon, title, value, left, note }: MeterProps) {
  const ratio = Math.max(0, Math.min(1, left));
  const empty = ratio <= 0;
  return <View style={styles.meter} accessible accessibilityLabel={`${title}，${value}。${note}`}>
    <View style={styles.row}>
      <Ionicons name={icon} size={18} color={empty ? c.danger : c.accent} />
      <Text style={[styles.title, styles.fill]}>{title}</Text>
      <Text style={[styles.value, empty && styles.danger]}>{value}</Text>
    </View>
    <View style={styles.track}>
      <View style={[styles.bar, { width: `${Math.round(ratio * 100)}%` }, empty && styles.barEmpty]} />
    </View>
    <Text style={styles.note}>{note}</Text>
  </View>;
}

const times = (q: Quota, unit: string) => `還剩 ${q.left} ${unit}`;
const ratio = (q: Quota) => (q.limit > 0 ? q.left / q.limit : 0);

/** 每個人都看得到的「AI 剩餘次數」：只有次數和分鐘，不顯示 API 費用 */
export function AiQuotaSettings() {
  const router = useRouter();
  const pro = useIsPro();
  const usage = useUsage();
  if (!usageLoaded()) return <Text style={styles.note}>讀取中…</Text>;
  const info = aiAllowances(usage, pro);
  const voice = transcribeQuota(usage, pro);
  const pdf = pdfQuota(usage, pro);
  const budgetUsed = info.budget.limit > 0 ? Math.min(100, Math.round(info.budget.used / info.budget.limit * 100)) : 0;
  return <View style={styles.wrap}>
    <View style={styles.row}>
      <Text style={[styles.plan, styles.fill]}>{pro ? '專業版使用中' : '免費版'}</Text>
      {info.blocked && <Text style={[styles.value, styles.danger]}>AI 暫停中</Text>}
    </View>
    <AppCard style={styles.card}>
      <Meter icon="sunny-outline" title="今天的 AI" value={times(info.daily, '次')} left={ratio(info.daily)}
        note={`每天 ${info.daily.limit} 次，台灣時間半夜 12 點恢復。`} />
      <Meter icon="calendar-outline" title="本週的 AI" value={times(info.weekly, '次')} left={ratio(info.weekly)}
        note={`每週 ${info.weekly.limit} 次，每週一恢復。`} />
      <Meter icon="mic-outline" title="本月語音轉文字" value={'還剩 ' + minutesText(voice.left)} left={ratio(voice)}
        note={`每月 ${Math.round(voice.limit / 60)} 分鐘，每月 1 日恢復。`} />
      <Meter icon="document-text-outline" title="本月文字與圖片處理量" value={`還剩 ${100 - budgetUsed}%`} left={1 - budgetUsed / 100}
        note="長篇文字和照片用得比較多，用滿就暫停到下個月 1 日。" />
      {pro && info.enhanced.limit > 0 && <Meter icon="sparkles-outline" title="本週自動加強" value={times(info.enhanced, '次')}
        left={ratio(info.enhanced)} note="表單、日報填寫等精細工作會優先用加強版 AI，用完改用一般處理。「貼上日報，辨識卡片」一律用加強版，不扣這個次數。" />}
      {!pro && <Meter icon="images-outline" title="本月建立 PDF" value={times(pdf, '份')} left={ratio(pdf)}
        note={`免費版每月 ${FREE_LIMITS.pdfPerMonth} 份，專業版不限。`} />}
    </AppCard>
    <Text style={styles.note}>
      {pro ? '同一訂閱的所有裝置與工地共用額度。這裡只估算本機用量，實際剩餘額度以伺服器為準。' : '這台手機的所有工地共用額度。'}
      每次 AI 回覆成功才算一次。本機搜尋、選單捷徑和天氣查詢不用次數。
    </Text>
    {!pro && <AppButton title="看看專業版" onPress={() => router.push('/pro')}
      icon={<Ionicons name="sparkles-outline" size={19} color={c.textOnPrimary} />} />}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  card: { gap: 4, padding: 15 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  fill: { flex: 1, minWidth: 0 },
  plan: { ...c.typography.headline, color: c.accentSoft },
  meter: { gap: 6, paddingVertical: 10 },
  title: { ...c.typography.headline, color: c.text },
  value: { ...c.typography.subheadline, fontWeight: '700', color: c.accentSoft },
  danger: { color: c.danger },
  track: { height: 8, borderRadius: 999, backgroundColor: c.inset, overflow: 'hidden' },
  bar: { height: 8, borderRadius: 999, backgroundColor: c.accent },
  barEmpty: { backgroundColor: c.danger },
  note: { ...c.typography.footnote, color: c.textMuted },
});
