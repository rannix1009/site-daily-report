import { fromByteArray, toByteArray } from 'base64-js';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';

import { requestPhotoLibraryWritePermissionAsync, savePhotoToLibraryAsync } from './photoLibrary';

const types = {
  png: { mimeType: 'image/png', UTI: 'public.png', signature: 'iVBORw0KGgo' },
  jpg: { mimeType: 'image/jpeg', UTI: 'public.jpeg', signature: '/9j/' },
  pdf: { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', signature: 'JVBERi' },
  zip: { mimeType: 'application/zip', UTI: 'public.zip-archive', signature: 'UEsDB' },
};
type Format = keyof typeof types;
type Handle = ReturnType<File['open']>;
const maxInput = 48 * 1024 * 1024;
const maxOutput = 256 * 1024 * 1024;
const maxArchive = 1024 * 1024 * 1024;
const chunk = 384 * 1024;

async function pick(photo: boolean) {
  if (photo) {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], quality: 1, allowsEditing: false,
      preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Compatible,
    });
    if (result.canceled) return null;
    const asset = result.assets[0];
    return { file: new File(asset.uri), name: asset.fileName || '相片', pdf: false };
  }
  const result = await DocumentPicker.getDocumentAsync({
    type: ['application/pdf', 'image/jpeg', 'image/png'], copyToCacheDirectory: true, multiple: false,
  });
  if (result.canceled) return null;
  const asset = result.assets[0];
  return { file: new File(asset.uri), name: asset.name,
    pdf: asset.mimeType === 'application/pdf' || /\.pdf$/i.test(asset.name) };
}

// The WebView can read only the latest picker result, and can only write a new
// cache file. Each transfer waits for an acknowledgement before the next chunk.
export function createCaptureFiles() {
  let input: Handle | undefined;
  let output: { handle: Handle; file: File; format: Format; size?: number; written: number } | undefined;
  let disposed = false;

  function reset() {
    const old = output;
    output = undefined;
    try { input?.close(); } catch { /* already closed */ }
    input = undefined;
    if (old) {
      try { old.handle.close(); } catch { /* already closed */ }
      if (old.file.exists) old.file.delete();
    }
  }

  async function handle(data: { action: string; body?: string; format?: string; size?: number; page?: number }) {
    if (disposed) throw new Error('已離開圖面，請重新開啟。');
    switch (data.action) {
      case 'checkPhotos':
        if (!(await requestPhotoLibraryWritePermissionAsync())) throw new Error('請允許加入照片，或改用 ZIP 儲存。');
        return null;
      case 'photo':
      case 'file': {
        reset();
        const source = await pick(data.action === 'photo');
        if (!source || disposed) return null;
        const size = source.file.size;
        if (!size || size > maxInput) throw new Error('請選擇 48 MB 以內且有內容的檔案。');
        input = source.file.open();
        return { size, pdf: source.pdf, name: source.name };
      }
      case 'read': {
        if (!input) throw new Error('請重新選擇圖面。');
        const bytes = input.readBytes(chunk);
        if (!bytes.length) throw new Error('讀取中斷，請重新選擇圖面。');
        return fromByteArray(bytes);
      }
      case 'beginStream':
      case 'begin': {
        reset();
        const { size, format } = data;
        if ((data.action === 'beginStream' ? size !== undefined :
            !size || !Number.isSafeInteger(size) || size < 1 || size > maxOutput) ||
            (format !== 'png' && format !== 'jpg' && format !== 'pdf' && format !== 'zip')) throw new Error('檔案過大或格式不符，請縮小範圍。');
        const prefix = format === 'zip' ? '整份圖面' : Number.isSafeInteger(data.page) && Number(data.page) > 0
          ? '圖面-第' + String(data.page).padStart(3, '0') + '頁' : '圖面擷取';
        const file = new File(Paths.cache, prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '.' + format);
        file.create();
        output = { file, handle: file.open(), format, size, written: 0 };
        return null;
      }
      case 'write': {
        const body = data.body;
        if (!output || typeof body !== 'string' || !body || body.length > chunk * 4 / 3 ||
            (!output.written && !body.startsWith(types[output.format].signature))) throw new Error('無法寫入擷取檔。');
        const bytes = toByteArray(body);
        const limit = output.format === 'zip' ? maxArchive : maxOutput;
        if (output.written + bytes.length > limit) throw new Error('檔案過大，請降低畫質或分頁儲存。');
        if (output.written + bytes.length > (output.size ?? limit)) throw new Error('檔案長度不符。');
        output.handle.writeBytes(bytes);
        output.written += bytes.length;
        return null;
      }
      case 'share':
      case 'save': {
        if (!output || !output.written || output.written !== (output.size ?? data.size)) {
          throw new Error('擷取檔傳輸不完整。');
        }
        const { file, format, handle: writer, written } = output;
        writer.close();
        output = undefined;
        try {
          if (file.size !== written) throw new Error('擷取檔寫入不完整，請確認手機儲存空間。');
          if (data.action === 'save') {
            if (format === 'pdf' || format === 'zip') throw new Error('請透過分享選擇「儲存到檔案」。');
            if (!(await requestPhotoLibraryWritePermissionAsync())) throw new Error('請在設定中允許加入照片，或改用分享。');
            await savePhotoToLibraryAsync(file.uri);
          } else {
            if (!(await Sharing.isAvailableAsync())) throw new Error('此裝置目前無法開啟分享選單。');
            const { mimeType, UTI } = types[format];
            await Sharing.shareAsync(file.uri, { mimeType, UTI, dialogTitle: '分享圖面' });
          }
        } finally {
          if (file.exists) file.delete();
        }
        return null;
      }
      case 'reset': reset(); return null;
      default: throw new Error('無法執行此操作。');
    }
  }
  return { handle, dispose() { disposed = true; reset(); } };
}
