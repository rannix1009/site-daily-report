import * as Updates from 'expo-updates';
import { DevSettings, Platform } from 'react-native';
import { AppTheme, AppThemeHex } from '@/constants/app-theme';

/**
 * 重新載入時蓋在畫面上的那一層：預設是白色，切換工地時會白屏閃一下。
 * 改成跟 App 一樣的深色底和黃色轉圈，淡出後直接接上 App 自己的讀取畫面。
 */
export const RELOAD_SCREEN_OPTIONS = {
  backgroundColor: AppThemeHex.bg,
  fade: true,
  spinner: { enabled: true, color: String(AppTheme.accent), size: 'large' as const },
};

/** Restarts the JavaScript app so every screen reloads its saved data. */
export async function reloadApp() {
  if (Platform.OS === 'web') {
    (globalThis as { location?: { reload(): void } }).location?.reload();
    return;
  }
  try {
    await Updates.reloadAsync({ reloadScreenOptions: RELOAD_SCREEN_OPTIONS });
  } catch {
    // Development builds without expo-updates enabled.
    DevSettings.reload();
  }
}
