import { requireOptionalNativeModule } from 'expo';
import type { NotificationPermissionsStatus } from 'expo-notifications';
import { Platform } from 'react-native';

// iPhone 本機通知：待辦到期提醒（lib/todoReminders.ts）和施工天氣預警（lib/weatherAlerts.ts）共用。
// App 只在手機上排本機通知，不用推播。
export const TODO_REMINDER_PREFIX = 'site-daily-report.todo.';
/** 已刪除的「社交逃離器」排過的回電提醒：啟動時取消，免得刪了功能還跳出來 */
const OLD_SOCIAL_BREAK_REMINDER = 'site-daily-report.social-break.reminder';
export const supportsSystemReminder = Platform.OS === 'ios'
  && requireOptionalNativeModule('ExpoNotificationScheduler') !== null;

let notificationModule: Promise<typeof import('expo-notifications')> | undefined;

export function loadNotifications() {
  notificationModule ??= import('expo-notifications').then(notifications => {
    notifications.setNotificationHandler({
      handleNotification: async ({ request }) => {
        const isTodo = request.identifier.startsWith(TODO_REMINDER_PREFIX);
        return {
          shouldShowBanner: isTodo,
          shouldShowList: isTodo,
          shouldPlaySound: isTodo,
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
  if (!supportsSystemReminder) return;
  void loadNotifications()
    .then(notifications => notifications.cancelScheduledNotificationAsync(OLD_SOCIAL_BREAK_REMINDER))
    .catch(() => {});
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
