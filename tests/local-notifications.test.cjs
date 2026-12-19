/* global __dirname */
const assert = require('node:assert/strict');
const { existsSync, readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const root = join(__dirname, '..');
const source = readFileSync(join(root, 'lib/localNotifications.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
});
const allowed = { canAskAgain: false, ios: { status: 2, allowsAlert: true } };
const denied = { canAskAgain: false, ios: { status: 1, allowsAlert: false } };

function mockNotifications({ platform = 'ios', installed = true, permission = allowed, requestedPermission = allowed } = {}) {
  const exports = {};
  const cancelled = [];
  let permissionRequests = 0;
  let notificationHandler;
  const notifications = {
    IosAuthorizationStatus: { AUTHORIZED: 2, EPHEMERAL: 4 },
    setNotificationHandler(handler) { notificationHandler = handler; },
    getPermissionsAsync: async () => permission,
    requestPermissionsAsync: async () => {
      permissionRequests += 1;
      return requestedPermission;
    },
    cancelScheduledNotificationAsync: async id => { cancelled.push(id); },
  };
  runInNewContext(outputText, {
    exports,
    require(name) {
      if (name === 'react-native') return { Platform: { OS: platform } };
      if (name === 'expo') return { requireOptionalNativeModule: () => installed ? {} : null };
      if (name === 'expo-notifications') return notifications;
      throw new Error(`Unexpected import ${name}`);
    },
  });
  return { logic: exports, cancelled, handler: () => notificationHandler, permissionRequests: () => permissionRequests };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

test('沒有通知模組（網頁、舊版 App）時不會出錯', () => {
  const web = mockNotifications({ platform: 'web' });
  const olderBuild = mockNotifications({ installed: false });
  web.logic.initializeSystemReminder();
  olderBuild.logic.initializeSystemReminder();
  assert.equal(web.logic.supportsSystemReminder, false);
  assert.equal(olderBuild.logic.supportsSystemReminder, false);
  assert.equal(olderBuild.handler(), undefined);
});

test('啟動時取消已刪除的社交逃離器留下的回電提醒', async () => {
  const { logic, cancelled } = mockNotifications();
  logic.initializeSystemReminder();
  await settle();
  await settle();
  assert.deepEqual(cancelled, ['site-daily-report.social-break.reminder']);
});

test('使用時才詢問通知權限，拒絕後回報不能通知', async () => {
  const refused = mockNotifications({ permission: { canAskAgain: true }, requestedPermission: denied });
  assert.equal(await refused.logic.ensureAlertPermission(false), false);
  assert.equal(refused.permissionRequests(), 0);
  assert.equal(await refused.logic.ensureAlertPermission(true), false);
  assert.equal(refused.permissionRequests(), 1);
  assert.equal(await mockNotifications().logic.ensureAlertPermission(true), true);
});

test('待辦到期提醒在 App 開著時也會顯示並有聲音，其他通知不跳出', async () => {
  const { logic, handler } = mockNotifications();
  await logic.loadNotifications();
  const todo = await handler().handleNotification({ request: { identifier: logic.TODO_REMINDER_PREFIX + '2026-12-16', content: { data: {} } } });
  assert.equal(todo.shouldShowBanner, true);
  assert.equal(todo.shouldShowList, true);
  assert.equal(todo.shouldPlaySound, true);
  const old = await handler().handleNotification({ request: { identifier: 'site-daily-report.social-break.reminder', content: { data: {} } } });
  assert.equal(old.shouldShowBanner, false);
  assert.equal(old.shouldPlaySound, false);
});

test('社交逃離器已完全刪除', () => {
  const gone = [
    'app/(tabs)/social_break.tsx', 'hooks/use-social-break-notification.ts', 'lib/social-break-audio.ts',
    'lib/social-break-notifications.ts', 'scripts/generate-social-break-tones.js', 'components/social-break',
  ];
  for (const path of gone) assert.equal(existsSync(join(root, path)), false, path);
  assert.deepEqual(readdirSync(join(root, 'assets')).filter(name => name === 'audio'), []);
  const home = readFileSync(join(root, 'app/(tabs)/index.tsx'), 'utf8');
  assert.doesNotMatch(home, /social_break|社交逃離/);
});
