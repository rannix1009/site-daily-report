/** 每排可以放 1 到 10 張，用兩指縮放調整 */
export const galleryColumns = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] as const;
export const maxGalleryColumns = 10;
export type GalleryColumns = (typeof galleryColumns)[number];

export type GalleryAnchor = { offset: number } | { index: number; fraction: number; viewportY: number };

export function galleryGridMetrics(width: number, columns: GalleryColumns) {
  // 照片之間的間隔：張數越多間隔越窄
  const gap = columns >= 7 ? 1 : columns >= 4 ? 2 : columns >= 2 ? 3 : 4;
  const tile = Math.max(1, (width - 32 - (columns - 1) * gap) / columns);
  return { gap, tile, height: Math.min(tile, 600) };
}

export function galleryPinchTarget(start: GalleryColumns, scale: number, current: GalleryColumns): GalleryColumns {
  'worklet';
  if (!Number.isFinite(scale) || scale <= 0) return current;
  const distance = Math.abs(Math.log(scale));
  const direction = scale < 1 ? 1 : -1;
  const currentSteps = (current - start) * direction;
  let steps = 0;
  for (let step = 1; step < maxGalleryColumns; step += 1) {
    const threshold = Math.log(1.18) + (step - 1) * Math.log(1.32);
    if (distance < threshold + (currentSteps >= step ? -0.035 : 0.035)) break;
    steps = step;
  }
  return Math.max(1, Math.min(maxGalleryColumns, start + direction * steps)) as GalleryColumns;
}

export function captureGalleryAnchor({ offset, gridTop, columns, tile, gap, height, photoCount, focusX = 0, focusY = 0 }: {
  offset: number; gridTop: number; columns: GalleryColumns; tile: number; gap: number;
  height: number; photoCount: number; focusX?: number; focusY?: number;
}): GalleryAnchor {
  const rowPosition = (offset + focusY - gridTop) / (height + gap);
  if (rowPosition < 0 || !photoCount) return { offset };
  const row = Math.min(Math.floor(rowPosition), Math.floor((photoCount - 1) / columns));
  const column = Math.max(0, Math.min(columns - 1, Math.floor(focusX / (tile + gap))));
  return { index: Math.min(row * columns + column, photoCount - 1), fraction: Math.min(1, rowPosition - row), viewportY: focusY };
}

export function galleryOffsetForAnchor(anchor: GalleryAnchor, columns: GalleryColumns, stride: number, gridTop: number) {
  return 'index' in anchor ? gridTop + (Math.floor(anchor.index / columns) + anchor.fraction) * stride - anchor.viewportY : anchor.offset;
}
