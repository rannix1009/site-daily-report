import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Alert, Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { AppSwitch } from '@/components/ui/app-switch';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  DEFAULT_WEATHER_ALERT_SETTINGS, enableWeatherNotices, loadWeatherAlertSettings, saveWeatherAlertSettings,
  WEATHER_ALERT_LIMITS, type WeatherAlertSettings,
} from '@/lib/weatherAlerts';

type LimitKey = keyof typeof WEATHER_ALERT_LIMITS;

/** 設定頁：施工天氣提醒（門檻和通知） */
export function WeatherAlertSettingsSection({ showTitle = true }: { showTitle?: boolean } = {}) {
  const [settings, setSettings] = useState<WeatherAlertSettings | null>(null);
  useEffect(() => {
    let active = true;
    void loadWeatherAlertSettings().then(value => { if (active) setSettings(value); });
    return () => { active = false; };
  }, []);
  if (!settings) return null;

  const change = (next: WeatherAlertSettings) => {
    setSettings(next);
    void saveWeatherAlertSettings(next).catch(() => Alert.alert('儲存失敗', '請再試一次。'));
  };
  const toggleNotify = async (value: boolean) => {
    const result = await enableWeatherNotices(value, settings);
    if (result === 'ok') { setSettings({ ...settings, notify: value }); return; }
    if (result === 'unsupported') Alert.alert('這裡不能發通知', '請在 iPhone App 裡打開天氣通知。');
    else Alert.alert('沒有通知權限', '請到 iPhone「設定」→「工地管理」→「通知」打開允許通知。', [
      { text: '取消', style: 'cancel' },
      { text: '開啟設定', onPress: () => void Linking.openSettings() },
    ]);
  };
  const stepper = (key: LimitKey) => {
    const limit = WEATHER_ALERT_LIMITS[key];
    const value = settings[key];
    const set = (next: number) => change({ ...settings, [key]: Math.min(limit.max, Math.max(limit.min, next)) });
    return <View key={key} style={styles.stepRow}>
      <Text style={styles.stepLabel}>{limit.label}達到</Text>
      <Pressable style={[styles.stepButton, value <= limit.min && styles.disabled]} disabled={value <= limit.min}
        onPress={() => set(value - limit.step)} accessibilityRole="button" accessibilityLabel={`${limit.label}門檻減少`}>
        <Ionicons name="remove" size={18} color={AppTheme.accent} />
      </Pressable>
      <Text style={styles.stepValue} accessibilityLiveRegion="polite">{value} {limit.unit}</Text>
      <Pressable style={[styles.stepButton, value >= limit.max && styles.disabled]} disabled={value >= limit.max}
        onPress={() => set(value + limit.step)} accessibilityRole="button" accessibilityLabel={`${limit.label}門檻增加`}>
        <Ionicons name="add" size={18} color={AppTheme.accent} />
      </Pressable>
    </View>;
  };
  const changed = (['wind', 'gust', 'rain', 'heat'] as const).some(key => settings[key] !== DEFAULT_WEATHER_ALERT_SETTINGS[key]);

  return (
    <View>
      {showTitle && <Text style={styles.sectionTitle}>施工天氣提醒</Text>}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.texts}>
            <Text style={styles.label}>在首頁天氣卡片顯示提醒</Text>
            <Text style={styles.hint}>強風、雷雨、可能下雨或高溫時，提醒你調整吊裝、高空和室外作業。</Text>
          </View>
          <AppSwitch value={settings.enabled} onValueChange={value => change({ ...settings, enabled: value })}
            accessibilityLabel="在首頁天氣卡片顯示提醒" />
        </View>
        {settings.enabled && <>
          <View style={styles.switchRow}>
            <View style={styles.texts}>
              <Text style={styles.label}>用通知提醒明天的天氣</Text>
              <Text style={styles.hint}>明天有狀況時，今天 18:00 和明天 06:30 各提醒一次。要先打開首頁看過天氣，才會排好通知。</Text>
            </View>
            <AppSwitch value={settings.notify} onValueChange={value => void toggleNotify(value)} accessibilityLabel="用通知提醒明天的天氣" />
          </View>
          <Text style={styles.subTitle}>什麼時候提醒</Text>
          {(['wind', 'gust', 'rain', 'heat'] as const).map(stepper)}
          {changed && <Pressable onPress={() => change({ ...DEFAULT_WEATHER_ALERT_SETTINGS, enabled: settings.enabled, notify: settings.notify })}
            accessibilityRole="button"><Text style={styles.link}>恢復建議值</Text></Pressable>}
          <Text style={styles.hint}>建議值：平均風速 10 m/s 或陣風 15 m/s 以上不宜吊裝和高空作業。實際請依工地的施工計畫和安全規定。</Text>
        </>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 8, marginLeft: 4 },
  card: {
    borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border, borderCurve: 'continuous', padding: 13, gap: 10,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flex: 1, gap: 3 },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  subTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700', marginTop: 4 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  stepLabel: { flex: 1, color: AppTheme.textSecondary, fontSize: 15 },
  stepButton: {
    width: 38, height: 38, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border,
  },
  stepValue: { minWidth: 72, textAlign: 'center', color: AppTheme.text, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  disabled: { opacity: 0.4 },
  link: { color: AppTheme.accent, fontSize: 15, fontWeight: '600', paddingVertical: 4 },
});
