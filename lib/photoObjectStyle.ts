type Point = { x: number; y: number };
type Drawing = { points: Point[] } | { a: Point; b: Point };

function bounds(obj: Drawing) {
  const points = 'points' in obj ? obj.points : [obj.a, obj.b];
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const p of points) {
    left = Math.min(left, p.x);
    top = Math.min(top, p.y);
    right = Math.max(right, p.x);
    bottom = Math.max(bottom, p.y);
  }
  return { x: (right + left) / 2, y: (bottom + top) / 2, w: right - left, h: bottom - top };
}

/** Maximum span as a fraction of the corresponding image dimension. */
export function drawingSize(obj: Drawing) {
  const { w, h } = bounds(obj);
  return Math.max(0, w, h);
}

/** Keep the drawing centred unless an edge would cross the image boundary. */
export function resizeDrawing<T extends Drawing>(obj: T, size: number): T {
  const { x, y, w, h } = bounds(obj);
  const span = Math.max(w, h);
  if (span <= 0 || !Number.isFinite(size) || size <= 0) return obj;
  const ratio = Math.min(1, size) / span;
  const halfW = w * ratio / 2, halfH = h * ratio / 2;
  const cx = Math.max(halfW, Math.min(1 - halfW, x));
  const cy = Math.max(halfH, Math.min(1 - halfH, y));
  const adjust = (p: Point) => ({ x: cx + (p.x - x) * ratio, y: cy + (p.y - y) * ratio });
  return 'points' in obj ? { ...obj, points: obj.points.map(adjust) } : { ...obj, a: adjust(obj.a), b: adjust(obj.b) };
}
