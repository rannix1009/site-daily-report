/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const source = readFileSync(join(__dirname, '../lib/social-break-notifications.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const now = 1_800_000_000_000;
const identifier = 'site-daily-report.social-break.reminder';
const allowed = { canAskAgain: false, ios: { status: 2, allowsAlert: true } };
const denied = { canAskAgain: false, ios: { status: 1, allowsAlert: false } };

function mockNotifications({ platform = 'ios', installed = true, permission = allowed, requestedPermission = allowed } = {}) {
  const exports = {};
  const scheduled = [];
  const cancelled = [];
  let permissionRequests = 0;
  let notificationHandler;
  const unrelated = { identifier: 'other-feature', content: { data: { scheduledAt: now + 30_000 } } };
  const notifications = {
    IosAuthorizationStatus: { AUTHORIZED: 2, EPHEMERAL: 4 },
    SchedulableTriggerInputTypes: { DATE: 'date' },
    setNotificationHandler(handler) { notificationHandler = handler; },
    getPermissionsAsync: async () => permission,
    requestPermissionsAsync: async () => {
      permissionRequests += 1;
      return requestedPermission;
    },
    scheduleNotificationAsync: async request => { scheduled.push(request); },
    getAllScheduledNotificationsAsync: async () => [unrelated, ...scheduled],
    cancelScheduledNotificationAsync: async id => { cancelled.push(id); },
  };
  runInNewContext(outputText, {
    exports,
    Date: { now: () => now },
    require(name) {
      if (name === 'react-native') return { Platform: { OS: platform } };
      if (name === 'expo') return { requireOptionalNativeModule: () => installed ? {} : null };
      if (name === 'expo-notifications') return notifications;
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return { logic: exports, scheduled, cancelled, handler: () => notificationHandler, permissionRequests: () => permissionRequests };
}

test('system reminders are optional and missing modules are safe', () => {
  const web = mockNotifications({ platform: 'web' });
  const olderBuild = mockNotifications({ installed: false });
  web.logic.initializeSystemReminder();
  olderBuild.logic.initializeSystemReminder();
  assert.equal(web.logic.supportsSystemReminder, false);
  assert.equal(olderBuild.logic.supportsSystemReminder, false);
  assert.equal(olderBuild.handler(), undefined);
});

test('permission is requested on use and a denial cannot schedule a notification', async () => {
  const refused = mockNotifications({ permission: { canAskAgain: true }, requestedPermission: denied });
  const result = await refused.logic.scheduleSystemReminder('現場聯絡', true, 0);
  assert.equal(result.status, 'blocked');
  assert.equal(refused.permissionRequests(), 1);
  assert.equal(refused.scheduled.length, 0);
});

test('immediate reminders show a plain banner with no action category or sound when muted', async () => {
  const { logic, scheduled, handler, permissionRequests } = mockNotifications();
  const result = await logic.scheduleSystemReminder('  ', false, 0);
  const [request] = scheduled;
  assert.equal(result.scheduledAt, null);
  assert.equal(request.identifier, identifier);
  assert.equal(request.trigger, null);
  assert.equal(request.content.title, '回電提醒');
  assert.equal(request.content.body, '回覆工作聯絡');
  assert.equal(request.content.sound, false);
  assert.equal(request.content.categoryIdentifier, undefined);
  assert.equal(permissionRequests(), 0);
  const presentation = await handler().handleNotification({ request });
  assert.equal(presentation.shouldShowBanner, true);
  assert.equal(presentation.shouldPlaySound, false);
  const unrelated = await handler().handleNotification({ request: { ...request, identifier: 'other-feature' } });
  assert.equal(unrelated.shouldShowBanner, false);
});

test('a timed notification can be restored and cancellation only targets the feature reminder', async () => {
  const { logic, scheduled, cancelled, handler } = mockNotifications();
  const result = await logic.scheduleSystemReminder(' 工地聯絡 ', true, 10);
  assert.equal(result.scheduledAt, now + 10_000);
  assert.equal(scheduled[0].content.body, '工地聯絡');
  assert.equal(scheduled[0].trigger.type, 'date');
  assert.equal(scheduled[0].trigger.date, result.scheduledAt);
  assert.equal(await logic.readPendingSystemReminder(), result.scheduledAt);
  const presentation = await handler().handleNotification({ request: scheduled[0] });
  assert.equal(presentation.shouldPlaySound, true);
  await logic.cancelSystemReminder();
  assert.deepEqual(cancelled, [identifier]);
});

test('to-do due-date reminders are shown with sound even when the app is open', async () => {
  const { logic, handler } = mockNotifications();
  await logic.scheduleSystemReminder('現場聯絡', false, 0);
  const request = { identifier: logic.TODO_REMINDER_PREFIX + '2026-12-16', content: { data: {} } };
  const presentation = await handler().handleNotification({ request });
  assert.equal(presentation.shouldShowBanner, true);
  assert.equal(presentation.shouldShowList, true);
  assert.equal(presentation.shouldPlaySound, true);
});
