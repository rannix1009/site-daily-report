import { photoPdfCaption, photoPdfHtml, photoPdfImageSize } from './photoPdf';
import type { PhotoPdfRequest } from './photoPdfExport';
import { openGalleryImage } from './siteImageAssets';

export type { PhotoPdfRequest } from './photoPdfExport';

async function shrink(uri: string, size: number) {
  const bitmap = await createImageBitmap(await (await fetch(uri)).blob());
  try {
    const scale = Math.min(1, size / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally {
    bitmap.close();
  }
}

/** 瀏覽器版：排好版面後打開列印視窗，選「另存為 PDF」 */
export async function exportPhotoPdf({ photos, title, orientation, perPage, captions, progress }: PhotoPdfRequest) {
  const images: { src: string; caption?: string }[] = [];
  let failed = 0;
  for (const [index, photo] of photos.entries()) {
    progress(index + 1, photos.length);
    let uri: string | undefined;
    try {
      uri = await openGalleryImage(photo);
      images.push({ src: await shrink(uri, photoPdfImageSize(perPage)), caption: captions ? photoPdfCaption(photo) : undefined });
    } catch {
      failed++;
    } finally {
      if (uri?.startsWith('blob:')) URL.revokeObjectURL(uri);
    }
  }
  if (!images.length) throw new Error('照片都無法讀取。');
  const frame = document.createElement('iframe');
  frame.title = title || '工地照片';
  Object.assign(frame.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
  frame.srcdoc = photoPdfHtml({ title: title.trim(), orientation, perPage, photos: images, unit: 'mm' });
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    printWindow?.addEventListener('afterprint', () => frame.remove(), { once: true });
    printWindow?.focus();
    printWindow?.print();
  };
  document.body.appendChild(frame);
  return `請在列印視窗選擇「另存為 PDF」。${failed ? `${failed} 張照片無法讀取。` : ''}`;
}
