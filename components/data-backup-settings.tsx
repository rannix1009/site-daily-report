import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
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

const dateFormat = new Intl.DateTimeFormat('zh-TW', {
  year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function errorMessage(error: unknown) {
  return String((error as Error | undefined)?.message || error || '發生未知錯誤');
}

/** Settings rows: export all data to one backup file, or restore from one. */
export function DataBackupSettings() {
  const [busy, setBusy] = useState<'export' | 'restore' | null>(null);
  const [progress, setProgress] = useState<BackupProgress | null>(null);

  const exportBackup = async () => {
    setBusy('export');
    try {
      const backup = await createBackup(setProgress);
      setProgress({ message: `備份檔已建立（${backup.fileCount} 個檔案，${formatBytes(backup.bytes)}），請選擇儲存位置。`, done: 1, total: 1 });
      await shareBackup(backup.file);
      setProgress(null);
    } catch (error) {
      setProgress(null);
      Alert.alert('匯出失敗', errorMessage(error));
    } finally {
      setBusy(null);
    }
  };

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
      <Text style={styles.sectionTitle}>資料備份</Text>
      <View style={styles.card}>
        <Text style={styles.description}>
          所有資料只存在這支手機。換手機、重新安裝或刪除 App 前，請先匯出備份檔，存到「檔案」、iCloud 雲碟或電腦。
        </Text>
        <Text style={styles.hint}>
          備份包含日報、待辦、材料、表單、語音紀錄、App 內的照片與設定。只存在 iPhone 相簿裡的照片不會包含在內。
        </Text>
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
    borderRadius: 12,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
    padding: 13,
    gap: 8,
  },
  description: { color: AppTheme.text, fontSize: 14, lineHeight: 21 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  buttons: { gap: 8, marginTop: 4 },
  progress: { color: AppTheme.accent, fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
});
