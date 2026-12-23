import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocalDateString } from './dateUtils';
import {
  ensureAlertPermission, loadNotifications, supportsSystemReminder, TODO_REMINDER_PREFIX,
} from './localNotifications';
import { projects, storageFor } from './projectStorage';
import { TODO_STORAGE_KEY } from './todoStorage';

/**
 * To-do due-date reminders: one local iPhone notification per due day, at
 * TODO_REMINDER_HOUR, listing the unfinished to-dos due that day.
 */
export const TODO_REMINDER_SETTINGS_KEY = 'site-daily-report.todo-reminders.v1';
export const TODO_REMINDER_HOUR = 8;
// iOS keeps at most 64 pending local notifications per app; leave room for other reminders.
const MAX_REMINDER_DAYS = 30;

export type PlannedTodoReminder = { identifier: string; at: number; title: string; body: string; count: number };

export function planTodoReminders(todos: readonly unknown[], now: Date, hour = TODO_REMINDER_HOUR,
  limit = MAX_REMINDER_DAYS): PlannedTodoReminder[] {
  const byDay = new Map<string, string[]>();
  for (const item of todos) {
    if (!item || typeof item !== 'object') continue;
    const { text, dueDate, completed } = item as Record<string, unknown>;
    if (completed === true || typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) continue;
    const label = typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : '';
    byDay.set(dueDate, [...(byDay.get(dueDate) ?? []), label || '未命名待辦']);
  }
  const plans: PlannedTodoReminder[] = [];
  for (const [day, texts] of byDay) {
    const [year, month, date] = day.split('-').map(Number);
    const at = new Date(year, month - 1, date, hour, 0, 0, 0);
    // Skip impossible dates such as 2026-02-31 and reminders whose time has passed.
    if (getLocalDateString(at) !== day || at.getTime() <= now.getTime()) continue;
    const count = texts.length;
    const body = count === 1 ? texts[0] : texts.slice(0, 3).join('、') + (count > 3 ? ` 等 ${count} 項` : '');
    plans.push({
      identifier: TODO_REMINDER_PREFIX + day,
      at: at.getTime(),
      title: `今天有 ${count} 項待辦到期`,
      body: body.slice(0, 160),
      count,
    });
  }
  return plans.sort((first, second) => first.at - second.at).slice(0, limit);
}

export async function readTodoRemindersEnabled() {
  return (await AsyncStorage.getItem(TODO_REMINDER_SETTINGS_KEY).catch(() => null)) === 'on';
}

async function reminderTodos(current?: readonly unknown[]): Promise<unknown[]> {
  const { sites, active } = projects();
  const open = sites.filter(site => !site.archived);
  const lists = await Promise.all(open.map(async site => {
    const items = site.id === active && current ? current :
      JSON.parse(await storageFor(site.id).getItem(TODO_STORAGE_KEY) ?? '[]');
    if (!Array.isArray(items)) return [];
    if (open.length === 1) return items;
    return items.map(item => ({ ...item, text: site.name + '｜' + (item?.text || '未命名待辦') }));
  }));
  return lists.flat();
}

async function applyReminders(todos?: readonly unknown[]) {
  if (!supportsSystemReminder) return;
  const notifications = await loadNotifications();
  const enabled = await readTodoRemindersEnabled();
  // 有打開提醒、但手機還沒問過通知權限（例如重新安裝 App 後還原備份）：直接問一次，提醒就會自己恢復。
  // 已經按過「不允許」的話 iPhone 不會再問，這裡也不會一直跳。
  const plans = enabled && await ensureAlertPermission(true)
    ? planTodoReminders(await reminderTodos(todos), new Date())
    : [];
  const wanted = new Map(plans.map(plan => [plan.identifier, plan]));
  const scheduled = (await notifications.getAllScheduledNotificationsAsync())
    .filter(request => request.identifier.startsWith(TODO_REMINDER_PREFIX));
  const current = new Map(scheduled.map(request => [request.identifier, request.content.data?.key]));
  for (const identifier of current.keys()) {
    if (!wanted.has(identifier)) await notifications.cancelScheduledNotificationAsync(identifier);
  }
  for (const plan of plans) {
    const key = `${plan.at}|${plan.title}|${plan.body}`;
    if (current.get(plan.identifier) === key) continue;
    await notifications.scheduleNotificationAsync({
      identifier: plan.identifier,
      content: { title: plan.title, body: plan.body, sound: 'default', data: { key, url: '/todo' } },
      trigger: { type: notifications.SchedulableTriggerInputTypes.DATE, date: plan.at },
    });
  }
}

let queue: Promise<void> = Promise.resolve();

/** Brings the scheduled reminders in line with the to-do list. Pass the list when it is at hand. */
export function syncTodoReminders(todos?: readonly unknown[]) {
  queue = queue.then(() => applyReminders(todos)).catch(error => {
    console.log('更新待辦提醒失敗', error);
  });
  return queue;
}

export type TodoReminderChange = 'enabled' | 'disabled' | 'blocked' | 'unsupported';

export async function setTodoRemindersEnabled(enabled: boolean): Promise<TodoReminderChange> {
  if (!supportsSystemReminder) return 'unsupported';
  if (enabled && !(await ensureAlertPermission(true))) return 'blocked';
  await AsyncStorage.setItem(TODO_REMINDER_SETTINGS_KEY, enabled ? 'on' : 'off');
  await syncTodoReminders();
  return enabled ? 'enabled' : 'disabled';
}

/** Opens the to-do list when a to-do reminder is tapped. Returns an unsubscribe function. */
export function handleTodoReminderTaps(open: (path: '/todo', due?: string) => void) {
  if (!supportsSystemReminder) return () => {};
  let removed = false;
  let subscription: { remove(): void } | undefined;
  const isTodoReminder = (identifier: string) => identifier.startsWith(TODO_REMINDER_PREFIX);
  const routeReminder = (identifier: string) => {
    const date = identifier.slice(TODO_REMINDER_PREFIX.length);
    open('/todo', projects().sites.filter(site => !site.archived).length > 1 && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : undefined);
  };
  void loadNotifications().then(async notifications => {
    if (removed) return;
    subscription = notifications.addNotificationResponseReceivedListener(response => {
      if (isTodoReminder(response.notification.request.identifier)) routeReminder(response.notification.request.identifier);
    });
    const last = await notifications.getLastNotificationResponseAsync();
    if (!removed && last && isTodoReminder(last.notification.request.identifier)) {
      routeReminder(last.notification.request.identifier);
      await notifications.clearLastNotificationResponseAsync();
    }
  }).catch(() => {});
  return () => {
    removed = true;
    subscription?.remove();
  };
}
