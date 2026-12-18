import { File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';

/**
 * 可以「馬上」讀寫的小設定檔（不用等待）。
 * 用在 App 一打開就要知道的設定（例如戶外模式），以及 App 當掉的瞬間要存下來的錯誤紀錄。
 * 手機上存成 App 文件夾裡的 JSON 檔，網頁版存在瀏覽器的 localStorage。
 */
function webStorage() {
  return Platform.OS === 'web' ? (globalThis as { localStorage?: Storage }).localStorage : undefined;
}

export function readSyncJson(name: string): unknown {
  try {
    const web = webStorage();
    if (Platform.OS === 'web') {
      const raw = web?.getItem('site-daily-report.' + name);
      return raw ? JSON.parse(raw) : null;
    }
    const file = new File(Paths.document, name);
    return file.exists ? JSON.parse(file.textSync()) : null;
  } catch {
    return null;
  }
}

export function writeSyncJson(name: string, value: unknown) {
  try {
    const text = JSON.stringify(value);
    if (Platform.OS === 'web') {
      webStorage()?.setItem('site-daily-report.' + name, text);
      return true;
    }
    const file = new File(Paths.document, name);
    if (!file.exists) file.create();
    file.write(text);
    return true;
  } catch {
    return false;
  }
}
