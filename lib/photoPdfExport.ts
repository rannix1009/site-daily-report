import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { getLocalDateString } from './dateUtils';
import { persistGeneratedPdf } from './generatedExports';
import {
  photoPdfFilename, photoPdfHtml, photoPdfImageSize,
  type PhotoPdfOrientation, type PhotoPdfPerPage,
} from './photoPdf';
import { openGalleryImage, releaseImageAsset } from './siteImageAssets';
import type { GalleryImage } from './sitePhoneAlbums';

export type PhotoPdfRequest = {
  photos: GalleryImage[];
  title: string;
  orientation: PhotoPdfOrientation;
  perPage: PhotoPdfPerPage;
  /** 每張照片下方的說明（照片 id → 文字），空白就不印 */
  captions: Record<string, string>;
  /** 照片填滿每一格（會裁掉邊緣） */
  fill: boolean;
  progress: (done: number, total: number) => void;
};

/** 把照片排成 A4 PDF，存一份在 App 裡並打開分享 */
export async function exportPhotoPdf({ photos, title, orientation, perPage, captions, fill, progress }: PhotoPdfRequest) {
  const size = photoPdfImageSize(perPage);
  const images: { src: string; caption?: string }[] = [];
  let failed = 0;
  for (const [index, photo] of photos.entries()) {
    progress(index + 1, photos.length);
    let uri: string | undefined;
    try {
      uri = await openGalleryImage(photo);
      const rendered = await ImageManipulator.manipulate(uri)
        .resize(photo.width >= photo.height ? { width: size } : { height: size }).renderAsync();
      const saved = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.72, base64: true });
      if (!saved.base64) throw new Error('照片無法讀取。');
      images.push({ src: 'data:image/jpeg;base64,' + saved.base64, caption: captions[photo.id]?.trim() || undefined });
    } catch {
      failed++;
    } finally {
      if (uri) releaseImageAsset(uri);
    }
  }
  if (!images.length) throw new Error('照片都無法讀取，請檢查相片權限後再試。');
  const portrait = orientation === 'portrait';
  const result = await Print.printToFileAsync({
    html: photoPdfHtml({ title: title.trim(), orientation, perPage, photos: images, fill }),
    width: portrait ? 595 : 842, height: portrait ? 842 : 595,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
  });
  const pdf = persistGeneratedPdf(result.uri, photoPdfFilename(title, getLocalDateString(new Date())));
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: pdf.filename });
  }
  return `已建立 ${pdf.filename}${failed ? `，${failed} 張照片無法讀取` : ''}。`;
}
