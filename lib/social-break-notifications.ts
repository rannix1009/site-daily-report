import { requireOptionalNativeModule } from 'expo';
import type { NotificationPermissionsStatus } from 'expo-notifications';
import { Platform } from 'react-native';

// Local notifications shared by the social-break reminder and the to-do due-date reminders
// (lib/todoReminders.ts). The app schedules local alerts only, never push notifications.
const reminderId = 'site-daily-report.social-break.reminder';
export const TODO_REMINDER_PREFIX = 'site-daily-report.todo.';
export const supportsSystemReminder = Platform.OS === 'ios'
  && requireOptionalNativeModule('ExpoNotificationScheduler') !== null;

let notificationModule: Promise<typeof import('expo-notifications')> | undefined;

export function loadNotifications() {
  notificationModule ??= import('expo-notifications').then(notifications => {
    notifications.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const isReminder = request.identifier === reminderId;
        const isTodo = request.identifier.startsWith(TODO_REMINDER_PREFIX);
        return {
          shouldShowBanner: isReminder || isTodo,
          shouldShowList: isReminder || isTodo,
          shouldPlaySound: isTodo || (isReminder && request.content.data.playSound === true),
          shouldSetBadge: false,
        };
      },
    });
    return notifications;
  }).catch(error => {
    notificationModule = undefined;
    throw error;
  });
  return notificationModule;
}

export function initializeSystemReminder() {
  if (supportsSystemReminder) void loadNotifications().catch(() => {});
}

/** Whether iPhone alerts are allowed; with `ask`, shows the system prompt when iOS still allows asking. */
export async function ensureAlertPermission(ask: boolean) {
  const notifications = await loadNotifications();
  const { IosAuthorizationStatus } = notifications;
  function allowsAlert(permission: NotificationPermissionsStatus) {
    return (permission.ios?.status === IosAuthorizationStatus.AUTHORIZED
      || permission.ios?.status === IosAuthorizationStatus.EPHEMERAL)
      && permission.ios?.allowsAlert !== false;
  }

  let permission = await notifications.getPermissionsAsync();
  if (ask && !allowsAlert(permission) && permission.canAskAgain) {
    permission = await notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
  }
  return allowsAlert(permission);
}

export async function scheduleSystemReminder(label: string, playSound: boolean, delaySeconds: number) {
  const notifications = await loadNotifications();
  if (!(await ensureAlertPermission(true))) return { status: 'blocked' } as const;

  const scheduledAt = delaySeconds > 0 ? Date.now() + delaySeconds * 1000 : null;
  await notifications.scheduleNotificationAsync({
    identifier: reminderId,
    content: {
      title: '回電提醒',
      body: label.trim() || '回覆工作聯絡',
      sound: playSound ? 'default' : false,
      data: { scheduledAt, playSound },
    },
    trigger: scheduledAt === null ? null : {
      type: notifications.SchedulableTriggerInputTypes.DATE,
      date: scheduledAt,
    },
  });
  return { status: 'scheduled', scheduledAt } as const;
}

export async function readPendingSystemReminder() {
  const notifications = await loadNotifications();
  const requests = await notifications.getAllScheduledNotificationsAsync();
  const scheduledAt = requests.find(request => request.identifier === reminderId)?.content.data.scheduledAt;
  return typeof scheduledAt === 'number' && scheduledAt > Date.now() ? scheduledAt : null;
}

export async function cancelSystemReminder() {
  const notifications = await loadNotifications();
  await notifications.cancelScheduledNotificationAsync(reminderId);
}
