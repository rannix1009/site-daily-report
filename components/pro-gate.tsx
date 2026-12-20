import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { type ReactNode } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme } from '@/constants/app-theme';
import { PRO_BENEFITS, PRO_ONLY_FEATURES, type ProFeatureId } from '@/constants/pro-plan';
import { useIsPro, useProSubscription } from '@/lib/subscription';

/** 專業版才能用的功能：免費版看到說明和「了解專業版」，資料都還在、不會被刪 */
export function ProGate({ feature, children }: { feature: ProFeatureId; children: ReactNode }) {
  const pro = useIsPro();
  const subscription = useProSubscription();
  if (pro) return <>{children}</>;
  // 還沒確認過訂閱狀態（剛打開 App）時先不鎖，避免已訂閱的人看到鎖住的畫面閃一下
  if (subscription.status === 'unknown') return <IosScreen><IosNavBar title={PRO_ONLY_FEATURES[feature].title} /></IosScreen>;
  return <ProLocked feature={feature} />;
}

function ProLocked({ feature }: { feature: ProFeatureId }) {
  const router = useRouter();
  const bottomInset = useIosBottomInset(24);
  const info = PRO_ONLY_FEATURES[feature];
  return (
    <IosScreen>
      <IosNavBar title={info.title} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: bottomInset }]}>
        <View style={s.hero}>
          <View style={s.heroIcon}><Ionicons name="lock-closed-outline" size={28} color={AppTheme.accent} /></View>
          <Text style={s.title}>「{info.title}」是專業版功能</Text>
          <Text style={s.body}>{info.description}</Text>
          <Text style={s.hint}>之前建立的資料都還保存在手機裡，升級後就能繼續使用。</Text>
        </View>
        <AppButton title="了解專業版" fullWidth onPress={() => router.push('/pro')} />
        <View style={s.card}>
          <Text style={s.cardTitle}>專業版還包括</Text>
          {PRO_BENEFITS.map(item => (
            <View key={item.title} style={s.row}>
              <Ionicons name="checkmark-circle" size={18} color={AppTheme.success} />
              <Text style={s.rowText}>{item.title}</Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </IosScreen>
  );
}

const s = StyleSheet.create({
  content: { padding: AppTheme.spacing.md, gap: AppTheme.spacing.md },
  hero: { alignItems: 'center', gap: 10, paddingVertical: AppTheme.spacing.lg },
  heroIcon: {
    width: 60, height: 60, borderRadius: 30, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  title: { color: AppTheme.text, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { color: AppTheme.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  hint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19, textAlign: 'center' },
  card: {
    borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border, borderCurve: 'continuous', padding: 13, gap: 10,
  },
  cardTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowText: { flex: 1, color: AppTheme.textSecondary, fontSize: 15 },
});
