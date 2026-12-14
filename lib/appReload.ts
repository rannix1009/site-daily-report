import * as Updates from 'expo-updates';
import { DevSettings, Platform } from 'react-native';

/** Restarts the JavaScript app so every screen reloads its saved data. */
export async function reloadApp() {
  if (Platform.OS === 'web') {
    (globalThis as { location?: { reload(): void } }).location?.reload();
    return;
  }
  try {
    await Updates.reloadAsync();
  } catch {
    // Development builds without expo-updates enabled.
    DevSettings.reload();
  }
}
