/**
 * PDF 工具：檔案、頁面清單的整理規則（不碰畫面，方便測試）
 * - 合併的順序＝檔案清單的順序，每個檔案裡的頁面照原本順序
 * - 刪除頁面只是從這次的工作拿掉，原本的檔案不會改變
 */
export type PdfToolFile = {
  key: string;
  name: string;
  size: number;
  /** 每一頁顯示出來的寬高（已經算進頁面本身的旋轉） */
  sizes: [number, number][];
  /** 已刪除的頁碼（從 1 開始） */
  removed: number[];
};

export type PdfToolPage = {
  id: string;
  key: string;
  /** 在原本檔案裡的頁碼（從 1 開始） */
  page: number;
  /** 合併後的頁碼（從 1 開始） */
  number: number;
  fileIndex: number;
  w: number;
  h: number;
};

export const PDF_TOOL_FILE_LIMIT = 30 * 1024 * 1024;
export const PDF_TOOL_TOTAL_LIMIT = 80 * 1024 * 1024;
export const PDF_TOOL_PAGE_LIMIT = 500;

export const pdfPageId = (key: string, page: number) => key + '#' + page;

export function listPdfPages(files: PdfToolFile[]): PdfToolPage[] {
  const pages: PdfToolPage[] = [];
  files.forEach((file, fileIndex) => {
    const removed = new Set(file.removed);
    file.sizes.forEach(([w, h], i) => {
      const page = i + 1;
      if (removed.has(page)) return;
      pages.push({ id: pdfPageId(file.key, page), key: file.key, page, number: pages.length + 1, fileIndex, w, h });
    });
  });
  return pages;
}

/** 刪除頁面；整個檔案的頁都刪光了，就把檔案也拿掉 */
export function removePdfPages(files: PdfToolFile[], ids: Iterable<string>): PdfToolFile[] {
  const drop = new Set(ids);
  return files.map(file => {
    const removed = new Set(file.removed);
    file.sizes.forEach((_, i) => { if (drop.has(pdfPageId(file.key, i + 1))) removed.add(i + 1); });
    return removed.size === file.removed.length ? file : { ...file, removed: [...removed].sort((a, b) => a - b) };
  }).filter(file => file.removed.length < file.sizes.length);
}

export function movePdfFile(files: PdfToolFile[], key: string, delta: number): PdfToolFile[] {
  const from = files.findIndex(file => file.key === key);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= files.length) return files;
  const next = files.slice();
  const [file] = next.splice(from, 1);
  next.splice(to, 0, file);
  return next;
}

/** [1,2,3,5,8,9] → 「1–3、5、8–9」 */
export function pdfPageRanges(numbers: number[]): string {
  const sorted = [...new Set(numbers)].filter(n => Number.isInteger(n) && n > 0).sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i];
    while (i + 1 < sorted.length && sorted[i + 1] === sorted[i] + 1) i++;
    parts.push(start === sorted[i] ? String(start) : start + '–' + sorted[i]);
  }
  return parts.join('、');
}

/** 檔名去掉 .pdf、拿掉不能當檔名的字 */
export function pdfBaseName(name: string): string {
  const base = name.replace(/\.pdf$/i, '').replace(/[\\/:*?"<>|\r\n\t]/g, '_').trim();
  return (base || '文件').slice(0, 60);
}

export function mergedPdfName(files: Pick<PdfToolFile, 'name'>[]): string {
  if (!files.length) return '文件.pdf';
  const base = pdfBaseName(files[0].name);
  return files.length > 1 ? `${base}_等${files.length}份_合併.pdf` : `${base}_整理後.pdf`;
}

/** 分割出來的檔案：用合併後的頁碼命名，例如「圖說_第3-5頁.pdf」 */
export function splitPdfName(files: Pick<PdfToolFile, 'name'>[], numbers: number[]): string {
  const base = files.length === 1 ? pdfBaseName(files[0].name) : '分割';
  const ranges = pdfPageRanges(numbers).replace(/–/g, '-').replace(/、/g, ',');
  if (ranges.length > 30) return `${base}_選取${new Set(numbers).size}頁.pdf`;
  return `${base}_第${ranges}頁.pdf`;
}

export function formatPdfSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  return Math.max(1, Math.round(bytes / 1024)) + ' KB';
}

/** 選一批新檔案時，檢查大小和頁數；回傳問題（中文），沒問題回傳 null */
export function pdfLimitProblem(current: PdfToolFile[], adding: { name: string; size: number }[]): string | null {
  const tooBig = adding.find(file => file.size > PDF_TOOL_FILE_LIMIT);
  if (tooBig) return `「${tooBig.name}」超過 30 MB，手機處理會太慢，請選小一點的檔案。`;
  const total = [...current, ...adding].reduce((sum, file) => sum + file.size, 0);
  if (total > PDF_TOOL_TOTAL_LIMIT) return '全部檔案加起來超過 80 MB，請分批處理。';
  return null;
}

/** 裁剪範圍：以使用者看到的頁面（已轉正）為準，0～1 */
export type PdfCropRegion = { x: number; y: number; w: number; h: number };

/** 已經裁過的頁面再裁一次：inner 是以裁好的那張為準，換算回整頁 */
export function composePdfCrop(outer: PdfCropRegion | undefined, inner: PdfCropRegion | undefined): PdfCropRegion | undefined {
  if (!inner) return outer;
  if (!outer) return inner;
  return { x: outer.x + inner.x * outer.w, y: outer.y + inner.y * outer.h, w: inner.w * outer.w, h: inner.h * outer.h };
}
