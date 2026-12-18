import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * 備份提醒：記住上次備份的時間，太久沒備份時在首頁提醒。
 * 資料只存在這支手機，手機壞掉就找不回來，所以要定期把備份檔存到別的地方。
 */
export const BACKUP_REMINDER_KEY = 'site-daily-report.backup-reminder.v1';
/** 超過幾天沒備份就提醒 */
export const BACKUP_REMIND_AFTER_DAYS = 7;
/** 從來沒備份過的人，開始使用幾天後才提醒（剛安裝還沒有資料，不必馬上催） */
export const BACKUP_FIRST_REMIND_DAYS = 3;
/** 按「稍後提醒」後隔幾天再提醒 */
export const BACKUP_SNOOZE_DAYS = 3;

const DAY = 24 * 60 * 60 * 1000;

export type BackupReminderInfo = { firstSeenAt: number; lastBackupAt?: number; snoozedUntil?: number };
export type BackupReminderState = { show: boolean; days: number | null };

function validTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

export function parseBackupReminder(raw: string | null, now: number): BackupReminderInfo {
  try {
    const data: unknown = raw ? JSON.parse(raw) : null;
    if (data && typeof data === 'object') {
      const { firstSeenAt, lastBackupAt, snoozedUntil } = data as Record<string, unknown>;
      return {
        firstSeenAt: validTime(firstSeenAt) ? firstSeenAt : now,
        ...(validTime(lastBackupAt) && { lastBackupAt }),
        ...(validTime(snoozedUntil) && { snoozedUntil }),
      };
    }
  } catch {
    // 讀不到就當作第一次使用
  }
  return { firstSeenAt: now };
}

/** 幾天沒備份（從來沒備份過是 null），以及首頁要不要提醒 */
export function backupReminderState(info: BackupReminderInfo, now: number): BackupReminderState {
  const days = info.lastBackupAt ? Math.max(0, Math.floor((now - info.lastBackupAt) / DAY)) : null;
  if (info.snoozedUntil && now < info.snoozedUntil) return { show: false, days };
  const show = days === null
    ? now - info.firstSeenAt >= BACKUP_FIRST_REMIND_DAYS * DAY
    : days >= BACKUP_REMIND_AFTER_DAYS;
  return { show, days };
}

/** 「12 天前」「今天」這種說法 */
export function backupAgeText(days: number | null) {
  if (days === null) return '還沒有備份過';
  if (days === 0) return '今天';
  if (days === 1) return '昨天';
  return days + ' 天前';
}

export async function loadBackupReminder(now = Date.now()) {
  const raw = await AsyncStorage.getItem(BACKUP_REMINDER_KEY).catch(() => null);
  const info = parseBackupReminder(raw, now);
  // 第一次打開時記下開始使用的時間，之後才知道該不該提醒
  if (!raw) await AsyncStorage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(info)).catch(() => {});
  return info;
}

async function updateBackupReminder(change: (info: BackupReminderInfo) => BackupReminderInfo) {
  const info = change(await loadBackupReminder());
  await AsyncStorage.setItem(BACKUP_REMINDER_KEY, JSON.stringify(info)).catch(() => {});
  backupListeners.forEach(listener => listener(info));
  return info;
}

/** 使用者確認備份檔已經存好 */
export function markBackupSaved(now = Date.now()) {
  return updateBackupReminder(info => ({ firstSeenAt: info.firstSeenAt, lastBackupAt: now }));
}

/** 「稍後提醒」：隔幾天再提醒 */
export function snoozeBackupReminder(now = Date.now()) {
  return updateBackupReminder(info => ({ ...info, snoozedUntil: now + BACKUP_SNOOZE_DAYS * DAY }));
}

const backupListeners = new Set<(info: BackupReminderInfo) => void>();

/** 設定頁備份完，首頁的提醒要跟著消失 */
export function subscribeBackupReminder(listener: (info: BackupReminderInfo) => void) {
  backupListeners.add(listener);
  return () => { backupListeners.delete(listener); };
}
