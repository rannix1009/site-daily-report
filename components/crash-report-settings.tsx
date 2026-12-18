import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  clearCrashReports, crashReportsText, readCrashReports, setCrashReportSending, subscribeCrashReports,
} from '@/lib/crashReport';
import { showToast } from '@/lib/toast';

/** 設定頁：錯誤回報（自動傳送開關、錯誤紀錄） */
export function CrashReportSettings({ showTitle = true }: { showTitle?: boolean } = {}) {
  const [store, setStore] = useState(readCrashReports);
  useEffect(() => subscribeCrashReports(() => setStore(readCrashReports())), []);
  const { send, reports } = store;
  const latest = reports[0];

  const copy = async () => {
    const ok = await Clipboard.setStringAsync(crashReportsText(reports)).catch(() => false);
    showToast(ok ? '已複製錯誤紀錄，可以貼到 LINE 或 Email 傳給開發者' : '複製失敗，請再試一次', ok ? 'success' : 'error');
  };
  const clear = () => Alert.alert('清除錯誤紀錄？', '只會刪除這裡的錯誤紀錄，不會動到你的日報和其他資料。', [
    { text: '取消', style: 'cancel' },
    { text: '清除', style: 'destructive', onPress: clearCrashReports },
  ]);

  return (
    <View>
      {showTitle && <Text style={styles.sectionTitle}>錯誤回報</Text>}
      <View style={styles.card}>
        <View style={styles.switchRow}>
          <Text style={styles.label}>自動傳送錯誤報告給開發者</Text>
          <AppSwitch value={send} onValueChange={setCrashReportSending} accessibilityLabel="自動傳送錯誤報告給開發者" />
        </View>
        <Text style={styles.hint}>
          App 出錯或當掉時，只會傳送「哪個畫面、哪裡出錯」、App 版本和手機系統版本，幫助開發者修正問題。不會傳送你的日報、待辦、照片或錄音。
        </Text>
        <View style={styles.statusRow}>
          <Ionicons name={reports.length ? 'bug-outline' : 'checkmark-circle-outline'} size={16}
            color={reports.length ? AppTheme.warning : AppTheme.success} />
          <Text style={styles.status}>
            {reports.length
              ? `錯誤紀錄 ${reports.length} 筆，最近一次：${new Date(latest.at).toLocaleString('zh-TW', { hourCycle: 'h23' })}`
              : '沒有錯誤紀錄，App 運作正常'}
          </Text>
        </View>
        {reports.length > 0 && <View style={styles.buttons}>
          <AppButton title="複製錯誤紀錄" size="compact" variant="secondary" onPress={() => void copy()} />
          <AppButton title="清除" size="compact" variant="secondary" onPress={clear} />
        </View>}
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
  switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  label: { flex: 1, color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  status: { flex: 1, color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  buttons: { flexDirection: 'row', gap: 8 },
});
