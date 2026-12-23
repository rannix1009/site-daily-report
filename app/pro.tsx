import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { IosNavBackButton, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme } from '@/constants/app-theme';
import {
  CHAT_ALLOWANCE_TEXT, FREE_LIMITS, PRO_BENEFITS, TERMS_OF_USE_URL, aiAllowances, minutesText, pdfQuota, transcribeQuota,
  type ProProductId,
} from '@/constants/pro-plan';
import {
  buyPro, canPurchasePro, lastPurchaseErrorMessage, loadProOffers, openManageSubscriptions, restorePro,
  useIsPro, useProSubscription, type ProOffer,
} from '@/lib/subscription';
import { showToast } from '@/lib/toast';
import { useUsage } from '@/lib/usageQuota';

const periodText = (offer: ProOffer) => (offer.period === 'year' ? '年' : '月');

/** 年訂換算每月多少錢，例如 NT$1,290 → 約 NT$108／月 */
function perMonthText(offer: ProOffer): string | null {
  if (offer.period !== 'year' || !offer.price) return null;
  const monthly = Math.round(offer.price / 12).toLocaleString('zh-TW');
  const replaced = offer.displayPrice.replace(/[\d][\d,.]*/, monthly);
  return replaced === offer.displayPrice ? null : `約 ${replaced}／月`;
}

function dateText(ms: number) {
  return new Date(ms).toLocaleDateString('zh-TW', { year: 'numeric', month: 'long', day: 'numeric' });
}

export default function ProScreen() {
  const router = useRouter();
  const bottomInset = useIosBottomInset(24);
  const pro = useIsPro();
  const subscription = useProSubscription();
  const usage = useUsage();
  const [offers, setOffers] = useState<ProOffer[]>([]);
  const [trialEligible, setTrialEligible] = useState(false);
  const [loading, setLoading] = useState(canPurchasePro);
  const [loadFailed, setLoadFailed] = useState(false);
  const [selected, setSelected] = useState<ProProductId | null>(null);
  const [busy, setBusy] = useState<'buy' | 'restore' | null>(null);

  const load = useCallback(async () => {
    if (!canPurchasePro) return;
    setLoading(true);
    setLoadFailed(false);
    try {
      const result = await loadProOffers();
      setOffers(result.offers);
      setTrialEligible(result.trialEligible);
      setSelected(current => current ?? result.offers[0]?.id ?? null);
      setLoadFailed(!result.offers.length);
    } catch {
      setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const offer = offers.find(item => item.id === selected) ?? null;
  const trialDays = trialEligible ? offer?.freeTrialDays ?? null : null;

  const buy = async () => {
    if (!offer) return;
    setBusy('buy');
    try {
      const outcome = await buyPro(offer.id);
      if (outcome === 'purchased') showToast('已升級專業版，謝謝你的支持！', 'success');
      else if (outcome === 'pending') Alert.alert('等待核准', '這筆購買需要核准（例如家人共享要家長同意），核准後會自動開啟專業版。');
      else if (outcome === 'failed') Alert.alert('購買沒有完成', lastPurchaseErrorMessage() || '請確認網路後再試一次，沒有完成的購買不會扣款。');
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    setBusy('restore');
    try {
      const ok = await restorePro();
      showToast(ok ? '已恢復專業版' : '這個 Apple 帳號沒有有效的專業版訂閱', ok ? 'success' : 'error');
    } finally {
      setBusy(null);
    }
  };

  const goBack = () => (router.canGoBack() ? router.back() : router.replace('/'));

  const ai = aiAllowances(usage, pro);
  const budgetLeft = Math.ceil(100 * ai.budget.left / ai.budget.limit);
  const voice = transcribeQuota(usage, pro);
  const pdf = pdfQuota(usage, pro);

  return (
    <IosScreen>
      <Stack.Screen options={{ title: '專業版' }} />
      <IosNavBar
        title="專業版"
        showHome={false}
        leftExtra={<IosNavBackButton label="返回" accessibilityLabel="返回上一頁" onPress={goBack} />}
      />
      <ScrollView
        style={s.container}
        contentContainerStyle={[s.content, { paddingBottom: bottomInset }]}
        contentInsetAdjustmentBehavior="never"
      >
        <View style={s.hero}>
          <View style={s.heroIcon}><Ionicons name="sparkles" size={28} color={AppTheme.accent} /></View>
          <Text style={s.title}>{pro ? '你正在使用專業版' : '升級工地管理專業版'}</Text>
          <Text style={s.subtitle}>
            {pro
              ? subscription.expiresAt ? `目前的訂閱期間到 ${dateText(subscription.expiresAt)}，到期會自動續訂（除非你取消）。` : '謝謝你的支持！'
              : '增加 AI 和語音用量，解鎖月底統計、材料管控和自訂表單。'}
          </Text>
        </View>

        <View style={s.card}>
          {PRO_BENEFITS.map((item, index) => (
            <View key={item.title} style={[s.benefit, index > 0 && s.divider]}>
              <View style={s.benefitIcon}>
                <Ionicons name={item.icon as keyof typeof Ionicons.glyphMap} size={18} color={AppTheme.accent} />
              </View>
              <View style={s.grow}>
                <Text style={s.benefitTitle}>{item.title}</Text>
                <Text style={s.benefitDetail}>{item.detail}</Text>
              </View>
            </View>
          ))}
          <Text style={s.usage}>{CHAT_ALLOWANCE_TEXT}</Text>
          <Text style={s.usage}>每次成功請求計 1 次，週月報按批次、表單按頁計算。語音轉文字另計，若再整理或翻譯會使用 AI 次數。</Text>
        </View>

        {pro ? (
          <AppButton title="管理訂閱" variant="secondary" fullWidth onPress={() => void openManageSubscriptions()} />
        ) : !canPurchasePro ? (
          <Text style={s.notice}>請在 iPhone 的「工地管理」App 裡訂閱。</Text>
        ) : loading ? (
          <ActivityIndicator color={AppTheme.accent} accessibilityLabel="正在讀取訂閱方案" style={s.loading} />
        ) : loadFailed ? (
          <View style={s.failed}>
            <Text style={s.notice}>暫時讀不到訂閱方案，請確認網路後再試一次。</Text>
            <AppButton title="重新讀取" variant="secondary" size="compact" onPress={() => void load()} />
          </View>
        ) : (
          <View style={s.plans} accessibilityRole="radiogroup">
            {offers.map(item => {
              const active = item.id === selected;
              const perMonth = perMonthText(item);
              return (
                <Pressable
                  key={item.id}
                  style={[s.plan, active && s.planActive]}
                  onPress={() => setSelected(item.id)}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  accessibilityLabel={`${item.period === 'year' ? '年訂' : '月訂'} ${item.displayPrice}／${periodText(item)}`}
                >
                  <Ionicons name={active ? 'radio-button-on' : 'radio-button-off'} size={22} color={active ? AppTheme.accent : AppTheme.textMuted} />
                  <View style={s.grow}>
                    <View style={s.planHead}>
                      <Text style={s.planName}>{item.period === 'year' ? '年訂' : '月訂'}</Text>
                      {item.period === 'year' && <Text style={s.badge}>最划算</Text>}
                    </View>
                    {perMonth && <Text style={s.planDetail}>{perMonth}</Text>}
                  </View>
                  <Text style={s.planPrice}>{item.displayPrice}／{periodText(item)}</Text>
                </Pressable>
              );
            })}
          </View>
        )}

        {!pro && canPurchasePro && offer && (
          <>
            <AppButton
              title={trialDays ? `免費試用 ${trialDays} 天` : `訂閱 ${offer.displayPrice}／${periodText(offer)}`}
              fullWidth
              loading={busy === 'buy'}
              disabled={busy !== null}
              onPress={() => void buy()}
            />
            <Text style={s.terms}>
              {trialDays
                ? `前 ${trialDays} 天免費，試用結束後每${periodText(offer)} ${offer.displayPrice}，自動續訂。試用期間取消不會收費。`
                : `每${periodText(offer)} ${offer.displayPrice}，自動續訂。`}
            </Text>
          </>
        )}

        {/* 已訂閱也留著「恢復購買」：換手機、重新安裝或狀態沒更新時可以重新讀取 */}
        {canPurchasePro && (
          <AppButton title="恢復購買" variant="plain" fullWidth loading={busy === 'restore'} disabled={busy !== null}
            onPress={() => void restore()} />
        )}

        <View style={s.card}>
          <Text style={s.cardTitle}>你的用量</Text>
          <Text style={s.usage}>本週 AI 剩 {ai.weekly.left}／{ai.weekly.limit} 次，今天還能用 {ai.available} 次</Text>
          {pro && <Text style={s.usage}>其中自動加強剩 {ai.enhanced.left}／{ai.enhanced.limit} 次，用完後改用一般處理</Text>}
          <Text style={s.usage}>本月文字與圖片用量剩 {budgetLeft}%</Text>
          <Text style={s.usage}>同一台裝置的所有工地共用額度。自動加強會優先用於辨識表單與模板、填寫日報和較長的翻譯。</Text>
          <Text style={s.usage}>台灣時間凌晨 0 點重算，每週一及每月 1 日分別恢復週、月額度。</Text>
          <Text style={s.usage}>這個月的語音轉文字：還剩 {minutesText(voice.left)}（每月 {minutesText(voice.limit)}）</Text>
          {!pro && <Text style={s.usage}>這個月的 PDF：已建立 {pdf.used} 份，還能建立 {pdf.left} 份（每月 {FREE_LIMITS.pdfPerMonth} 份）</Text>}
        </View>

        <Text style={s.legal}>
          {'訂閱會自動續訂，除非在目前期間結束前至少 24 小時取消。付款會在確認購買時從你的 Apple 帳號扣款，續訂費用會在期間結束前 24 小時內扣款。'
            + '可以隨時到 iPhone「設定」›（你的名字）›「訂閱」管理或取消。'}
        </Text>
        <View style={s.links}>
          <Pressable onPress={() => void Linking.openURL(TERMS_OF_USE_URL)} accessibilityRole="link" hitSlop={8}>
            <Text style={s.link}>使用條款（EULA）</Text>
          </Pressable>
          <Text style={s.linkDot}>·</Text>
          <Pressable onPress={() => router.push('/privacy')} accessibilityRole="link" hitSlop={8}>
            <Text style={s.link}>隱私權政策</Text>
          </Pressable>
        </View>
      </ScrollView>
    </IosScreen>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppTheme.bg },
  content: { padding: AppTheme.spacing.md, gap: AppTheme.spacing.md },
  grow: { flex: 1 },
  hero: { alignItems: 'center', gap: 10, paddingTop: AppTheme.spacing.sm },
  heroIcon: {
    width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  title: { color: AppTheme.text, fontSize: 22, fontWeight: '700', textAlign: 'center' },
  subtitle: { color: AppTheme.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  card: {
    borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border, borderCurve: 'continuous', padding: 13, gap: 8,
  },
  cardTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  benefit: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 6 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.hairline },
  benefitIcon: {
    width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  benefitTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  benefitDetail: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19 },
  plans: { gap: 10 },
  plan: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, paddingHorizontal: 13,
    borderRadius: AppTheme.radius.lg, borderWidth: 1, borderColor: AppTheme.borderSoft, backgroundColor: AppTheme.card,
    borderCurve: 'continuous',
  },
  planActive: { borderColor: AppTheme.accent, backgroundColor: AppTheme.selectedFill },
  planHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  planName: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  badge: {
    color: AppTheme.textOnPrimary, backgroundColor: AppTheme.accent, fontSize: 11, fontWeight: '700',
    paddingHorizontal: 6, paddingVertical: 2, borderRadius: AppTheme.radius.sm, overflow: 'hidden',
  },
  planDetail: { color: AppTheme.textMuted, fontSize: 13, marginTop: 2 },
  planPrice: { color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  terms: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  notice: { color: AppTheme.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  failed: { alignItems: 'center', gap: 10 },
  loading: { paddingVertical: AppTheme.spacing.lg },
  usage: { color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  legal: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  links: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 },
  link: { color: AppTheme.accent, fontSize: 13, fontWeight: '600' },
  linkDot: { color: AppTheme.textMuted, fontSize: 13 },
});
