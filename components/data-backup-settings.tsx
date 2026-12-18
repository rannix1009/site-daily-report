import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  type BackupProgress,
  createBackup,
  discardPickedBackup,
  isBackupSupported,
  pickBackup,
  reloadApp,
  restoreBackup,
  shareBackup,
} from '@/lib/backup/dataBackup';
import { formatBytes } from '@/lib/backup/format';
import {
  backupAgeText,
  backupReminderState,
  loadBackupReminder,
  markBackupSaved,
  subscribeBackupReminder,
  type BackupReminderInfo,
} from '@/lib/backup/backupReminder';

const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function errorMessage(error: unknown) {
  return String((error as Error | undefined)?.message || error || '發生未知錯誤');
}

/** 分享選單關掉時不知道使用者有沒有真的存檔，所以問一次；存好了才記下備份時間 */
function confirmBackupSaved() {
  return new Promise<void>(resolve => {
    Alert.alert('備份檔存好了嗎？', '請確認已經存到「檔案」App、iCloud 雲碟、電腦，或傳給自己的 LINE。存好了，App 才會記下這次備份的時間。', [
      { text: '還沒有', style: 'cancel', onPress: () => resolve() },
      { text: '存好了', onPress: () => { void markBackupSaved().finally(resolve); } },
    ], { cancelable: true, onDismiss: () => resolve() });
  });
}

/** 匯出備份檔（設定頁和首頁的備份提醒共用） */
export function useBackupExport() {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<BackupProgress | null>(null);
  const exportBackup = useCallback(async () => {
    setBusy(true);
    try {
      const backup = await createBackup(setProgress);
      setProgress({ message: `備份檔已建立（${backup.fileCount} 個檔案，${formatBytes(backup.bytes)}），請選擇儲存位置。`, done: 1, total: 1 });
      await shareBackup(backup.file);
      setProgress(null);
      await confirmBackupSaved();
    } catch (error) {
      setProgress(null);
      Alert.alert('匯出失敗', errorMessage(error));
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, progress, exportBackup };
}

/** 上次備份的時間；備份完會自動更新 */
export function useBackupReminder() {
  const [info, setInfo] = useState<BackupReminderInfo | null>(null);
  useEffect(() => {
    let active = true;
    void loadBackupReminder().then(value => { if (active) setInfo(value); });
    const unsubscribe = subscribeBackupReminder(value => setInfo(value));
    return () => { active = false; unsubscribe(); };
  }, []);
  return info;
}

/** Settings rows: export all data to one backup file, or restore from one. */
export function DataBackupSettings({ showTitle = true }: { showTitle?: boolean } = {}) {
  const [restoring, setRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<BackupProgress | null>(null);
  const exporter = useBackupExport();
  const reminder = useBackupReminder();
  const busy = exporter.busy ? 'export' : restoring ? 'restore' : null;
  const progress = exporter.progress ?? restoreProgress;
  // 還原沿用原本的寫法：busy 只記「還原中」，匯出中的狀態由 useBackupExport 管
  const setBusy = (value: 'restore' | null) => setRestoring(value === 'restore');
  const setProgress = setRestoreProgress;
  const exportBackup = exporter.exportBackup;
  const lastBackup = reminder?.lastBackupAt;
  const age = reminder ? backupReminderState(reminder, Date.now()) : null;

  const runRestore = async (backup: NonNullable<Awaited<ReturnType<typeof pickBackup>>>) => {
    setBusy('restore');
    try {
      await restoreBackup(backup, setProgress);
      Alert.alert('還原完成', 'App 會重新啟動以載入備份的資料。', [
        { text: '重新啟動', onPress: () => void reloadApp() },
      ], { cancelable: false });
    } catch (error) {
      discardPickedBackup(backup);
      setProgress(null);
      setBusy(null);
      Alert.alert('還原失敗', `${errorMessage(error)}\n\n目前手機上的資料沒有被更動。`);
    }
  };

  const chooseRestore = async () => {
    setBusy('restore');
    let backup: Awaited<ReturnType<typeof pickBackup>> = null;
    try {
      backup = await pickBackup();
    } catch (error) {
      Alert.alert('無法讀取備份檔', errorMessage(error));
    }
    setBusy(null);
    if (!backup) return;
    const picked = backup;
    const { manifest } = picked;
    const created = new Date(manifest.createdAt);
    const createdText = Number.isNaN(created.getTime()) ? manifest.createdAt : dateFormat.format(created);
    Alert.alert(
      '確定要還原這個備份？',
      `備份時間：${createdText}\n內容：${manifest.storage.length} 筆紀錄、${manifest.files.length} 個檔案（${formatBytes(picked.fileBytes)}）\n\n還原會取代這支手機上目前所有的 App 資料，而且無法復原。如果目前的資料還需要，請先按「匯出備份檔」保存。`,
      [
        { text: '取消', style: 'cancel', onPress: () => discardPickedBackup(picked) },
        { text: '還原', style: 'destructive', onPress: () => void runRestore(picked) },
      ],
      { cancelable: true, onDismiss: () => discardPickedBackup(picked) },
    );
  };

  return (
    <View style={styles.wrap}>
      {showTitle && <Text style={styles.sectionTitle}>資料備份</Text>}
      <View style={styles.card}>
        <Text style={styles.description}>
          所有資料只存在這支手機。換手機、重新安裝或刪除 App 前，請先匯出備份檔，存到「檔案」、iCloud 雲碟或電腦。
        </Text>
        <Text style={styles.hint}>
          備份包含日報、待辦、材料、表單、語音紀錄、App 內的照片與設定。只存在 iPhone 相簿裡的照片不會包含在內。
        </Text>
        {reminder && (
          <View style={styles.lastBackup}>
            <Ionicons name={lastBackup ? 'time-outline' : 'alert-circle-outline'} size={16}
              color={age?.show ? AppTheme.warning : AppTheme.textMuted} />
            <Text style={[styles.lastBackupText, age?.show && { color: AppTheme.warning }]}>
              {lastBackup
                ? `上次備份：${dateFormat.format(new Date(lastBackup))}（${backupAgeText(age?.days ?? null)}）`
                : '還沒有備份過'}
            </Text>
          </View>
        )}
        {isBackupSupported ? (
          <>
            <View style={styles.buttons}>
              <AppButton
                title="匯出備份檔"
                variant="secondary"
                onPress={() => void exportBackup()}
                loading={busy === 'export'}
                disabled={busy !== null}
                fullWidth
                icon={<Ionicons name="share-outline" size={19} color={AppTheme.accent} />}
              />
              <AppButton
                title="從備份檔還原"
                variant="secondary"
                onPress={() => void chooseRestore()}
                loading={busy === 'restore'}
                disabled={busy !== null}
                fullWidth
                icon={<Ionicons name="download-outline" size={19} color={AppTheme.accent} />}
              />
            </View>
            {progress && (
              <Text style={styles.progress} accessibilityLiveRegion="polite">
                {progress.message}
              </Text>
            )}
          </>
        ) : (
          <Text style={styles.hint}>網頁版不支援備份，請在 iPhone App 中操作。</Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 4 },
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 8, marginLeft: 4 },
  card: {
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
    padding: 13,
    gap: 8,
  },
  description: { color: AppTheme.text, fontSize: 15, lineHeight: 23 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  buttons: { gap: 8, marginTop: 4 },
  lastBackup: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2 },
  lastBackupText: { flex: 1, color: AppTheme.textMuted, fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
  progress: { color: AppTheme.accent, fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
});
