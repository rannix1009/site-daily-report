import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useBackupExport, useBackupReminder } from '@/components/data-backup-settings';
import { AppTheme as c } from '@/constants/app-theme';
import { isBackupSupported } from '@/lib/backup/dataBackup';
import { backupReminderState, snoozeBackupReminder } from '@/lib/backup/backupReminder';

/** 首頁的備份提醒：太久沒備份時才出現，按「現在備份」直接匯出備份檔 */
export function HomeBackupReminder() {
  const info = useBackupReminder();
  const { busy, progress, exportBackup } = useBackupExport();
  if (!isBackupSupported || !info) return null;
  const { show, days } = backupReminderState(info, Date.now());
  if (!show && !busy) return null;
  const title = days === null ? '還沒有備份過資料' : `已經 ${days} 天沒有備份`;
  return <View style={s.card} accessibilityRole="alert">
    <View style={s.row}>
      <Ionicons name="shield-checkmark-outline" size={22} color={c.warning} />
      <View style={s.texts}>
        <Text style={s.title}>{title}</Text>
        <Text style={s.body}>資料只存在這支手機，手機壞掉或遺失就找不回來。備份檔可以存到「檔案」App、iCloud 雲碟或電腦。</Text>
      </View>
    </View>
    {progress && <Text style={s.progress} accessibilityLiveRegion="polite">{progress.message}</Text>}
    <View style={s.actions}>
      <Pressable style={({ pressed }) => [s.later, pressed && s.pressed]} disabled={busy}
        accessibilityRole="button" onPress={() => void snoozeBackupReminder()}>
        <Text style={s.laterText}>3 天後再提醒</Text>
      </Pressable>
      <Pressable style={({ pressed }) => [s.now, (pressed || busy) && s.pressed]} disabled={busy}
        accessibilityRole="button" accessibilityState={{ busy }} onPress={() => void exportBackup()}>
        <Ionicons name="share-outline" size={17} color={c.textOnPrimary} />
        <Text style={s.nowText}>{busy ? '備份中…' : '現在備份'}</Text>
      </Pressable>
    </View>
  </View>;
}

const s = StyleSheet.create({
  card: { backgroundColor: c.warningSoft, borderWidth: 1, borderColor: c.warning, borderRadius: 18, padding: 14, gap: 10 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
  texts: { flex: 1, gap: 3 },
  title: { color: c.text, fontSize: 16, fontWeight: '700' },
  body: { color: c.textSecondary, fontSize: 13, lineHeight: 19 },
  progress: { color: c.accentSoft, fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  later: { minHeight: 40, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center' },
  laterText: { color: c.textSecondary, fontSize: 14, fontWeight: '600' },
  now: { minHeight: 40, paddingHorizontal: 16, borderRadius: 12, backgroundColor: c.primaryFill,
    flexDirection: 'row', alignItems: 'center', gap: 6 },
  nowText: { color: c.textOnPrimary, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.7 },
});
