import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';

/** 把 CSV 存成檔案再打開分享選單（可以存到「檔案」、傳 LINE 或 Email，用 Excel／Numbers 打開） */
export async function shareCsv(fileName: string, text: string) {
  if (Platform.OS === 'web') {
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('這支手機無法開啟分享選單。');
  const directory = new Directory(Paths.cache, 'exports');
  if (!directory.exists) directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, fileName);
  if (file.exists) file.delete();
  file.create();
  file.write(text);
  await Sharing.shareAsync(file.uri, { mimeType: 'text/csv', UTI: 'public.comma-separated-values-text', dialogTitle: fileName });
}
