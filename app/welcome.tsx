import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { changeOutdoorMode } from '@/components/display-mode-settings';
import { AppButton } from '@/components/ui/app-button';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppTheme as c, OUTDOOR_MODE } from '@/constants/app-theme';
import { applyOnboarding, markOnboardingDone, splitBuildings, TRADES, type Trade } from '@/lib/onboarding';

type IconName = React.ComponentProps<typeof Ionicons>['name'];
const FEATURES: [IconName, string, string][] = [
  ['document-text-outline', '施工日報', '填好後一鍵複製，直接貼到 LINE 群組'],
  ['camera-outline', '相機回報', '拍照自動加上日期、棟別、工項浮水印'],
  ['mic-outline', '語音備忘錄＋待辦', '用講的記事情，到期會提醒'],
  ['images-outline', '工地影像資料庫', '整理工地照片，以圖搜圖、排成 PDF'],
];
const STEPS = 4;

/** 新手引導：第一次打開 App 時出現，設定頁也可以再打開 */
export default function WelcomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const [step, setStep] = useState(0);
  const [trade, setTrade] = useState<Trade | null>(null);
  const [projectName, setProjectName] = useState('');
  const [buildingText, setBuildingText] = useState('');
  const [outdoor, setOutdoor] = useState(OUTDOOR_MODE);
  const [busy, setBusy] = useState(false);
  const buildings = splitBuildings(buildingText);

  const close = (target?: '/daily_report') => {
    if (router.canGoBack()) router.back();
    if (target) setTimeout(() => router.push(target), 50);
    else if (!router.canGoBack()) router.replace('/');
  };
  const skip = () => {
    void markOnboardingDone('skipped');
    close();
  };
  const finish = async () => {
    setBusy(true);
    try {
      await applyOnboarding({ trade: trade ?? 'other', projectName, buildings });
      setStep(3);
    } catch {
      Alert.alert('儲存失敗', '請再試一次。');
    } finally {
      setBusy(false);
    }
  };

  const body = (() => {
    if (step === 0) return <>
      <View style={s.hero}><Ionicons name="construct" size={40} color={c.accent} /></View>
      <Text style={s.title}>歡迎使用工地管理</Text>
      <Text style={s.lead}>花 1 分鐘設定你的工地，之後拍照、寫日報都會自動帶入。</Text>
      <View style={s.features}>{FEATURES.map(([icon, title, detail]) => <View key={title} style={s.feature}>
        <View style={s.featureIcon}><Ionicons name={icon} size={22} color={c.accent} /></View>
        <View style={s.flex}><Text style={s.featureTitle}>{title}</Text><Text style={s.featureDetail}>{detail}</Text></View>
      </View>)}</View>
    </>;
    if (step === 1) return <>
      <Text style={s.title}>你做哪一種工程？</Text>
      <Text style={s.lead}>會幫你準備常用的工項和材料名稱，之後都可以在「預設值設定」修改。</Text>
      <View style={s.options}>{(Object.keys(TRADES) as Trade[]).map(key => {
        const selected = trade === key;
        return <Pressable key={key} style={[s.option, selected && s.optionSelected]} onPress={() => setTrade(key)}
          accessibilityRole="radio" accessibilityState={{ selected }}>
          <View style={s.flex}>
            <Text style={[s.optionTitle, selected && s.optionTitleSelected]}>{TRADES[key].label}</Text>
            <Text style={s.optionDetail}>{TRADES[key].detail}</Text>
          </View>
          <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selected ? c.accent : c.textMuted} />
        </Pressable>;
      })}</View>
    </>;
    if (step === 2) return <>
      <Text style={s.title}>你的工地</Text>
      <Text style={s.lead}>會顯示在照片浮水印和日報上。</Text>
      <Text style={s.label}>工地專案名稱</Text>
      <TextInput style={s.input} value={projectName} onChangeText={setProjectName} placeholder="例如：信義區住宅新建工程"
        placeholderTextColor={c.textDim} maxLength={40} returnKeyType="next" accessibilityLabel="工地專案名稱" />
      <Text style={s.label}>棟別（可以不填）</Text>
      <TextInput style={s.input} value={buildingText} onChangeText={setBuildingText} placeholder="例如：A棟 B棟（用空白或逗號分開）"
        placeholderTextColor={c.textDim} maxLength={120} accessibilityLabel="棟別" />
      {buildings.length > 0 && <View style={s.chips}>{buildings.map(item =>
        <View key={item} style={s.chip}><Text style={s.chipText}>{item}</Text></View>)}</View>}
      <View style={s.outdoorRow}>
        <View style={s.flex}>
          <Text style={s.featureTitle}>戶外模式</Text>
          <Text style={s.featureDetail}>大太陽底下也看得清楚：字更白更大、按鈕更大。</Text>
        </View>
        <AppSwitch value={outdoor} onValueChange={value => changeOutdoorMode(value, setOutdoor)} accessibilityLabel="戶外模式" />
      </View>
    </>;
    const preset = TRADES[trade ?? 'other'];
    return <>
      <View style={s.hero}><Ionicons name="checkmark-done" size={40} color={c.success} /></View>
      <Text style={s.title}>設定好了！</Text>
      <View style={s.summary}>
        {!!projectName.trim() && <Text style={s.summaryText}>・專案名稱：{projectName.trim()}</Text>}
        {buildings.length > 0 && <Text style={s.summaryText}>・棟別：{buildings.join('、')}</Text>}
        <Text style={s.summaryText}>・常用工項：{preset.workTypes.join('、')}</Text>
        <Text style={s.summaryText}>・建議日報模板：「{preset.template}」</Text>
      </View>
      <Text style={s.lead}>建議從「施工日報」開始：選好模板、填今天的內容，按「複製全部文字」就能貼到 LINE。</Text>
    </>;
  })();

  const footer = step === 0
    ? <AppButton title="開始設定（約 1 分鐘）" onPress={() => setStep(1)} fullWidth />
    : step === 1
      ? <AppButton title="下一步" onPress={() => setStep(2)} disabled={!trade} fullWidth />
      : step === 2
        ? <AppButton title="完成設定" onPress={() => void finish()} loading={busy} disabled={busy} fullWidth />
        : <>
          <AppButton title="寫第一份施工日報" onPress={() => close('/daily_report')} fullWidth />
          <AppButton title="回到首頁" variant="secondary" onPress={() => close()} fullWidth />
        </>;

  return (
    <KeyboardAvoidingView style={s.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={[s.top, { paddingTop: insets.top + 8 }]}>
        {step > 0 && step < 3
          ? <Pressable onPress={() => setStep(step - 1)} hitSlop={10} accessibilityRole="button" style={s.topButton}>
            <Ionicons name="chevron-back" size={20} color={c.accent} /><Text style={s.topText}>上一步</Text></Pressable>
          : <View style={s.topButton} />}
        <View style={s.dots}>{Array.from({ length: STEPS }, (_, index) =>
          <View key={index} style={[s.dot, index === step && s.dotActive]} />)}</View>
        {step < 3
          ? <Pressable onPress={skip} hitSlop={10} accessibilityRole="button" style={[s.topButton, s.right]}>
            <Text style={s.topText}>略過</Text></Pressable>
          : <View style={s.topButton} />}
      </View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">{body}</ScrollView>
      <View style={[s.footer, { paddingBottom: insets.bottom + 12 }]}>{footer}</View>
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg },
  flex: { flex: 1 },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 8 },
  topButton: { minWidth: 72, minHeight: 40, flexDirection: 'row', alignItems: 'center' },
  right: { justifyContent: 'flex-end' },
  topText: { color: c.accent, fontSize: 16, fontWeight: '600' },
  dots: { flexDirection: 'row', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.borderMuted },
  dotActive: { width: 22, backgroundColor: c.accent },
  content: { padding: 22, gap: 14, flexGrow: 1 },
  hero: { alignSelf: 'center', width: 76, height: 76, borderRadius: 24, backgroundColor: c.accentMuted,
    alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  title: { color: c.text, fontSize: 28, fontWeight: '800', textAlign: 'center' },
  lead: { color: c.textSecondary, fontSize: 15, lineHeight: 23, textAlign: 'center' },
  features: { gap: 10, marginTop: 6 },
  feature: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12, borderRadius: 12, backgroundColor: c.card },
  featureIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: c.inset, alignItems: 'center', justifyContent: 'center' },
  featureTitle: { color: c.text, fontSize: 16, fontWeight: '700' },
  featureDetail: { color: c.textMuted, fontSize: 13, lineHeight: 19, marginTop: 2 },
  options: { gap: 10 },
  option: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12,
    backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  optionSelected: { borderColor: c.selectedBorder, backgroundColor: c.selectedFill },
  optionTitle: { color: c.text, fontSize: 17, fontWeight: '700' },
  optionTitleSelected: { color: c.selectedText },
  optionDetail: { color: c.textMuted, fontSize: 13, marginTop: 2 },
  label: { color: c.text, fontSize: 15, fontWeight: '700', marginTop: 6 },
  input: { minHeight: c.control.fieldHeight, borderRadius: 12, borderWidth: 1, borderColor: c.controlBorder,
    backgroundColor: c.inset, color: c.text, fontSize: 17, paddingHorizontal: 14 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: c.accentMuted, borderWidth: 1, borderColor: c.accentBorder },
  chipText: { color: c.accentSoft, fontSize: 15, fontWeight: '600' },
  outdoorRow: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 12, backgroundColor: c.card, marginTop: 10 },
  summary: { gap: 6, padding: 14, borderRadius: 12, backgroundColor: c.card },
  summaryText: { color: c.text, fontSize: 15, lineHeight: 22 },
  footer: { paddingHorizontal: 22, paddingTop: 10, gap: 10, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.hairline },
});
