import React, { useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { AppSwitch } from '@/components/ui/app-switch';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, OUTDOOR_MODE } from '@/constants/app-theme';
import { saveOutdoorMode } from '@/constants/display-mode';
import { reloadApp } from '@/lib/appReload';

/** 切換戶外模式：存好設定後問要不要馬上重新開啟 App */
export function changeOutdoorMode(outdoor: boolean, onSaved?: (outdoor: boolean) => void) {
  if (!saveOutdoorMode(outdoor)) {
    Alert.alert('無法儲存設定', '請確認手機儲存空間後再試一次。');
    return;
  }
  onSaved?.(outdoor);
  if (outdoor === OUTDOOR_MODE) return;
  Alert.alert(outdoor ? '已開啟戶外模式' : '已關閉戶外模式', 'App 需要重新開啟一下才會套用新的顯示方式。資料不會受影響。', [
    { text: '稍後', style: 'cancel' },
    { text: '現在重新開啟', onPress: () => void reloadApp() },
  ]);
}

/** 設定頁：顯示方式（戶外模式） */
export function DisplayModeSettings({ showTitle = true }: { showTitle?: boolean } = {}) {
  const [outdoor, setOutdoor] = useState(OUTDOOR_MODE);
  return (
    <View>
      {showTitle && <Text style={styles.sectionTitle}>顯示方式</Text>}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <View style={styles.texts}>
            <Text style={styles.label}>戶外模式</Text>
            <Text style={styles.hint}>大太陽底下也看得清楚：字更白更大、底色更黑、按鈕更大，戴手套也好按。</Text>
          </View>
          <AppSwitch value={outdoor} onValueChange={value => changeOutdoorMode(value, setOutdoor)} accessibilityLabel="戶外模式" />
        </View>
        {outdoor !== OUTDOOR_MODE && <Text style={styles.pending}>重新開啟 App 後套用。</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 8, marginLeft: 4 },
  card: {
    borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border, borderCurve: 'continuous', padding: 13, gap: 8,
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flex: 1, gap: 3 },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  pending: { color: AppTheme.accentSoft, fontSize: 13 },
});
