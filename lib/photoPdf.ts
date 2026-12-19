/** 照片 PDF：A4 直式或橫式，一頁放 1 到 8 張照片 */
export type PhotoPdfOrientation = 'portrait' | 'landscape';
export const PHOTO_PDF_PER_PAGE = [1, 2, 3, 4, 5, 6, 7, 8] as const;
export type PhotoPdfPerPage = (typeof PHOTO_PDF_PER_PAGE)[number];
/** 一次最多放進 PDF 的照片（太多手機記憶體會不夠） */
export const PHOTO_PDF_MAX_PHOTOS = 160;

export type PhotoPdfPhoto = { src: string; caption?: string };
export type PhotoPdfOptions = {
  title: string;
  orientation: PhotoPdfOrientation;
  perPage: PhotoPdfPerPage;
  photos: PhotoPdfPhoto[];
  /** 頁面大小：iPhone 用 pt（595 × 842），瀏覽器列印用 mm（210 × 297） */
  unit: 'px' | 'mm';
};

/** 每頁幾欄幾列：直式往下排，橫式往右排 */
export function photoPdfGrid(perPage: PhotoPdfPerPage, orientation: PhotoPdfOrientation) {
  const portrait: Record<PhotoPdfPerPage, [number, number]> = {
    1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 5: [2, 3], 6: [2, 3], 7: [2, 4], 8: [2, 4],
  };
  const landscape: Record<PhotoPdfPerPage, [number, number]> = {
    1: [1, 1], 2: [2, 1], 3: [3, 1], 4: [2, 2], 5: [3, 2], 6: [3, 2], 7: [4, 2], 8: [4, 2],
  };
  const [columns, rows] = (orientation === 'portrait' ? portrait : landscape)[perPage];
  return { columns, rows };
}

export function photoPdfPageCount(photoCount: number, perPage: PhotoPdfPerPage) {
  return Math.ceil(Math.max(0, photoCount) / perPage);
}

/** 每頁照片的位置，給畫面上的小預覽用：最後一列不滿時置中 */
export function photoPdfSlots(perPage: PhotoPdfPerPage, orientation: PhotoPdfOrientation) {
  const { columns, rows } = photoPdfGrid(perPage, orientation);
  const slots: { row: number; column: number; offset: number }[] = [];
  for (let index = 0; index < perPage; index++) {
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, perPage - row * columns);
    slots.push({ row, column: index % columns, offset: (columns - inRow) / 2 });
  }
  return { columns, rows, slots };
}

/** 照片要縮到多大（長邊像素）：一頁張數越多越小，PDF 才不會太大 */
export function photoPdfImageSize(perPage: PhotoPdfPerPage) {
  return perPage === 1 ? 2000 : perPage === 2 ? 1600 : perPage <= 4 ? 1280 : 1000;
}

export function photoPdfFilename(title: string, date: string) {
  const stem = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 70) || '工地照片';
  return stem + '_' + date + '.pdf';
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character] ?? character));

export function photoPdfHtml({ title, orientation, perPage, photos, unit }: PhotoPdfOptions) {
  const { columns, rows } = photoPdfGrid(perPage, orientation);
  const [shortSide, longSide] = unit === 'px' ? [595, 842] : [210, 297];
  const [width, height] = orientation === 'portrait' ? [shortSide, longSide] : [longSide, shortSide];
  // 少 1 個單位，避免手機四捨五入多出空白頁
  const pageHeight = unit === 'px' ? height - 1 : height - 0.5;
  const padding = unit === 'px' ? 26 : 9;
  const gap = unit === 'px' ? 8 : 3;
  const captions = photos.some((photo) => !!photo.caption?.trim());
  const pages = photoPdfPageCount(photos.length, perPage);
  const body = Array.from({ length: pages }, (_, page) => {
    const items = photos.slice(page * perPage, (page + 1) * perPage);
    const rowsHtml = Array.from({ length: rows }, (__, row) => {
      const cells = items.slice(row * columns, (row + 1) * columns).map((photo) => `<figure>
        <div class="frame"><img src="${escapeHtml(photo.src)}" alt=""></div>
        ${captions ? `<figcaption>${escapeHtml(photo.caption?.trim() ?? '')}</figcaption>` : ''}</figure>`).join('');
      return `<div class="row">${cells}</div>`;
    }).join('');
    return `<section class="page${page === pages - 1 ? ' last' : ''}">
      <header><span>${escapeHtml(title)}</span><span>第 ${page + 1} / ${pages} 頁</span></header>
      <div class="grid">${rowsHtml}</div></section>`;
  }).join('');
  const cellWidth = `calc((100% - ${(columns - 1) * gap}${unit}) / ${columns})`;
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title || '工地照片')}</title><style>
@page { size: A4 ${orientation}; margin: 0; }
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: #fff; }
body { color: #241a14; font-family: -apple-system, "PingFang TC", "Noto Sans TC", sans-serif; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
.page { width: ${width}${unit}; height: ${pageHeight}${unit}; padding: ${padding}${unit}; display: flex; flex-direction: column; overflow: hidden; break-after: page; page-break-after: always; }
.page.last { break-after: auto; page-break-after: auto; }
header { display: flex; justify-content: space-between; gap: 12px; font-size: 11px; color: #665b51; padding-bottom: ${gap}${unit}; border-bottom: 1px solid #d6c8bb; margin-bottom: ${gap}${unit}; }
header span:first-child { font-weight: 700; color: #241a14; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
header span:last-child { white-space: nowrap; }
.grid { flex: 1; min-height: 0; display: flex; flex-direction: column; gap: ${gap}${unit}; }
.row { flex: 1 1 0; min-height: 0; display: flex; justify-content: center; gap: ${gap}${unit}; }
figure { margin: 0; width: ${cellWidth}; min-width: 0; display: flex; flex-direction: column; }
.frame { flex: 1; min-height: 0; position: relative; background: #f4efea; border-radius: 3px; overflow: hidden; }
img { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: contain; }
figcaption { flex: none; padding-top: 3px; font-size: 10px; line-height: 1.3; color: #241a14; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 16px; }
</style></head><body>${body}</body></html>`;
}

/** 照片下方的說明：名稱、樓層、日期 */
export function photoPdfCaption(photo: { name: string; location?: string; date?: string }) {
  return [photo.name, photo.location, photo.date].map((part) => part?.trim()).filter(Boolean).join(' · ');
}
