import { GlobalProvider } from '@/app/context/GlobalContext';
import { DarkTheme, ThemeProvider } from '@react-navigation/native';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import 'react-native-reanimated';

import { AppTheme } from '@/constants/app-theme';

export const unstable_settings = {
  anchor: '(tabs)',
};

/** 全站強制深色咖啡主題（不跟隨系統 light 變成白底） */
const CoffeeNavigationTheme = {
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

export default function RootLayout() {
  return (
    <ThemeProvider value={CoffeeNavigationTheme}>
      <GlobalProvider>
        <Stack>
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="modal" options={{ presentation: 'modal', title: '設定' }} />
          <Stack.Screen name="guide" options={{ presentation: 'modal', title: 'APP 導覽說明' }} />
        </Stack>
        <StatusBar style="light" />
      </GlobalProvider>
    </ThemeProvider>
  );
}
