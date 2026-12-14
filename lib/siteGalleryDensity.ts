export const galleryColumns = [1, 2, 3, 4, 5] as const;
export type GalleryColumns = (typeof galleryColumns)[number];

export type GalleryAnchor = { offset: number } | { index: number; fraction: number; viewportY: number };

export function galleryGridMetrics(width: number, columns: GalleryColumns) {
  const gap = columns >= 4 ? 4 : 8;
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
  for (let step = 1; step <= 4; step += 1) {
    const threshold = Math.log(1.18) + (step - 1) * Math.log(1.45);
    if (distance < threshold + (currentSteps >= step ? -0.035 : 0.035)) break;
    steps = step;
  }
  return Math.max(1, Math.min(5, start + direction * steps)) as GalleryColumns;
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
