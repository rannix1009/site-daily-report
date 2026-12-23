import { GlobalProvider } from '@/context/GlobalContext';
import { DarkTheme, ThemeProvider } from '@react-navigation/native';
import { Stack, usePathname, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Button, Text, View } from 'react-native';
import { initializeProjects } from '@/lib/projectStorage';
import { preserveOriginalRecords } from '@/lib/originalDataSnapshot';
import { BottomSheetModalProvider } from '@gorhom/bottom-sheet';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { AppUpdateNotice } from '@/components/app-update-notice';
import { AppToastHost } from '@/components/ui/app-toast';
import { AppTheme } from '@/constants/app-theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { initializeSystemReminder } from '@/lib/localNotifications';
import { handleTodoReminderTaps, syncTodoReminders } from '@/lib/todoReminders';
import { installCrashReporting, setCrashScreen } from '@/lib/crashReport';
import { startSubscription } from '@/lib/subscription';

// App 一打開就開始記錄沒被處理到的錯誤（設定頁可以關掉自動傳送）
installCrashReporting();

export const unstable_settings = {
  anchor: '(tabs)',
};

// A screen that throws while rendering shows a retry screen instead of closing the app.
export { ErrorBoundary } from '@/components/app-error-boundary';

/** 記下目前在哪個畫面，出錯時開發者才知道是哪一頁 */
function CrashScreenTracker() {
  const pathname = usePathname();
  useEffect(() => { setCrashScreen(pathname); }, [pathname]);
  return null;
}

/** 開 App 時重新排好待辦到期提醒；點通知時打開待辦事項。 */
function TodoReminderBridge() {
  const router = useRouter();
  useEffect(() => {
    void syncTodoReminders();
    return handleTodoReminderTaps((path, due) => router.push(due ? { pathname: '/', params: { due } } : path));
  }, [router]);
  return null;
}

export default function RootLayout() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(initializeSystemReminder, []);
  // 跟 Apple 確認專業版訂閱（離線時沿用上次的結果）
  useEffect(() => { void startSubscription(); }, []);
  // 已刪除的「社交逃離器」留下的設定，順手清掉
  useEffect(() => { void AsyncStorage.removeItem('@site_daily_report/social_break/settings/v1').catch(() => {}); }, []);
  useEffect(() => {
    let active = true;
    setFailed(false);
    preserveOriginalRecords().then(initializeProjects).then(() => {
      if (active) setReady(true);
    }).catch(() => {
      if (active) setFailed(true);
    });
    return () => { active = false; };
  }, [attempt]);
  if (!ready) {
    return <View style={{ flex: 1, backgroundColor: AppTheme.bg, justifyContent: 'center', alignItems: 'center', gap: 12 }}>
      {failed ? <>
        <Text style={{ color: AppTheme.text }}>無法讀取工地或保留原有資料，請確認儲存空間後重試。</Text>
        <Button title="重試" color={AppTheme.accent} onPress={() => setAttempt(value => value + 1)} />
      </> : <ActivityIndicator color={AppTheme.accent} accessibilityLabel="正在保留原有資料" />}
    </View>;
  }
  const navigationTheme = {
    ...DarkTheme,
    dark: true,
    colors: {
      ...DarkTheme.colors,
      primary: AppTheme.accent,
      background: AppTheme.bg,
      card: AppTheme.surface,
      text: AppTheme.text,
      border: AppTheme.border,
      notification: AppTheme.danger,
    },
  };

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <KeyboardProvider>
        <BottomSheetModalProvider>
          <ThemeProvider value={navigationTheme}>
            <GlobalProvider>
              <Stack
                screenOptions={{
                  contentStyle: { backgroundColor: AppTheme.bg },
                  headerStyle: { backgroundColor: AppTheme.surface },
                  headerTintColor: AppTheme.accent,
                  headerTitleStyle: { color: AppTheme.text, fontWeight: '600' },
                  headerShadowVisible: false,
                  headerBackButtonDisplayMode: 'minimal',
                }}
              >
                <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
                {/* 設定、隱私權政策、專業版都用頁面自己的 IosNavBar（有返回鍵），樣子和其他頁一致 */}
                <Stack.Screen
                  name="modal"
                  options={{
                    presentation: 'fullScreenModal',
                    headerShown: false,
                    title: '設定',
                  }}
                />
                <Stack.Screen
                  name="privacy"
                  options={{
                    presentation: 'fullScreenModal',
                    headerShown: false,
                    title: '隱私權政策',
                  }}
                />
                <Stack.Screen
                  name="pro"
                  options={{
                    presentation: 'fullScreenModal',
                    headerShown: false,
                    title: '專業版',
                  }}
                />
                <Stack.Screen
                  name="welcome"
                  options={{
                    presentation: 'fullScreenModal',
                    headerShown: false,
                    title: '新手引導',
                  }}
                />
                <Stack.Screen
                  name="guide"
                  options={{
                    presentation: 'fullScreenModal',
                    headerShown: false,
                    title: 'App 使用導覽',
                  }}
                />
              </Stack>
              <StatusBar style="light" />
              <AppUpdateNotice />
              <TodoReminderBridge />
              <CrashScreenTracker />
              <AppToastHost />
            </GlobalProvider>
          </ThemeProvider>
        </BottomSheetModalProvider>
      </KeyboardProvider>
    </GestureHandlerRootView>
  );
}
