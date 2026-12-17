import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { Platform } from 'react-native';
import { persistGeneratedPdf } from '@/lib/generatedExports';

/** PDF 工具：選檔、存檔、分享（手機和網頁版各自的做法） */
export type PickedPdf = { name: string; size: number; read: () => Promise<string> };
export type SavedPdf = { name: string; uri: string; size: number };

function readWebFile(file: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = String(reader.result || '');
      resolve(url.slice(url.indexOf(',') + 1));
    };
    reader.onerror = () => reject(new Error('無法讀取檔案'));
    reader.readAsDataURL(file);
  });
}

/** 讓使用者選一個或多個 PDF；先回傳名稱和大小，真的要用時才讀內容 */
export async function pickPdfFiles(): Promise<PickedPdf[]> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf', multiple: true, copyToCacheDirectory: true,
  });
  if (result.canceled) return [];
  return result.assets.map(asset => {
    const name = asset.name || '文件.pdf';
    if (Platform.OS === 'web') {
      const blob = asset.file;
      return {
        name, size: asset.size ?? blob?.size ?? 0,
        read: async () => blob ? readWebFile(blob) : readWebFile(await (await fetch(asset.uri)).blob()),
      };
    }
    const file = new File(asset.uri);
    return { name, size: asset.size ?? file.size ?? 0, read: () => file.base64() };
  });
}

/** 把引擎做好的 PDF（base64）存成檔案 */
export function savePdf(base64: string, name: string, size: number): SavedPdf {
  if (Platform.OS === 'web') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return { name, size, uri: URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' })) };
  }
  const temporary = new File(Paths.cache, 'pdf-tools-' + Date.now() + '.pdf');
  temporary.write(base64, { encoding: 'base64' });
  try {
    const output = persistGeneratedPdf(temporary.uri, name);
    return { name, size, uri: output.uri };
  } finally {
    if (temporary.exists) temporary.delete();
  }
}

/** 打開分享選單（LINE、Email、存到「檔案」…）；網頁版直接下載 */
export async function sharePdf(file: SavedPdf) {
  if (Platform.OS === 'web') {
    const link = document.createElement('a');
    link.href = file.uri;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    return;
  }
  if (!(await Sharing.isAvailableAsync())) throw new Error('這支手機不能分享檔案');
  await Sharing.shareAsync(file.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: file.name });
}

/** 把頁面圖片（base64 JPEG）存成暫存檔，給「標註」編輯器用 */
export function savePageImage(base64: string): string {
  if (Platform.OS === 'web') return 'data:image/jpeg;base64,' + base64;
  const file = new File(Paths.cache, 'pdf-page-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7) + '.jpg');
  file.write(base64, { encoding: 'base64' });
  return file.uri;
}
