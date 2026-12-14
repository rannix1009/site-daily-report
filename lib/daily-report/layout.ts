export type LayoutPoint = { x: number; y: number };
export type LayoutRect = LayoutPoint & { width: number; height: number };
export type LayoutInsertSlot = LayoutRect & { beforeId: string | null };
export type PatternDropPart = LayoutRect & { start: number; end: number; character?: boolean };
export type PatternDropRow = LayoutRect & { start: number; end: number };
export type PatternInsertion = { offset: number; line: LayoutRect; ownLine?: boolean };

function distanceToSpan(value: number, first: number, last: number) {
  return Math.max(first - value, value - last, 0);
}

export function findPatternInsertion(point: LayoutPoint, target: LayoutRect | undefined, parts: PatternDropPart[],
  rows: PatternDropRow[] = []): PatternInsertion | undefined {
  if (!target || distanceToSpan(point.x, target.x - 14, target.x + target.width)
    || distanceToSpan(point.y, target.y, target.y + target.height)) return;
  const line = rows.find((row, index) => {
    const previous = rows[index - 1];
    return index > 0 && row.start > previous.end && row.end > row.start && previous.end > previous.start
      && point.y >= previous.y + previous.height - 4 && point.y <= row.y + 4;
  });
  const last = rows.at(-1);
  const below = last && last.end > last.start && point.y >= last.y + last.height + 2 ? last : undefined;
  const boundary = line ?? below;
  if (boundary) {
    const y = line ? line.y - 2 : boundary.y + boundary.height + 4;
    return { offset: line ? line.start : boundary.end, ownLine: true,
      line: { x: boundary.x, y, width: boundary.width, height: 3 } };
  }
  let nearest: PatternDropPart | undefined;
  let vertical = Infinity;
  let horizontal = Infinity;
  // Near the left margin, align to the start of the visual line even if a later card is taller.
  const left = rows[0]?.x ?? parts.reduce((x, part) => Math.min(x, part.x), Infinity);
  const nearLeft = point.x <= left + 14;
  let leading: PatternDropPart | undefined;
  let leadingVertical = Infinity;
  for (const part of parts) {
    const y = distanceToSpan(point.y, part.y, part.y + part.height);
    const x = distanceToSpan(point.x, part.x, part.x + part.width);
    if (nearLeft && part.x <= left + 2 && (y < leadingVertical
      || (y === leadingVertical && part.start < (leading?.start ?? Infinity)))) {
      leading = part;
      leadingVertical = y;
    }
    if (y < vertical || (y === vertical && x < horizontal)) {
      nearest = part;
      vertical = y;
      horizontal = x;
    }
  }
  const atLineStart = !!leading && point.x <= leading.x + Math.min(14, leading.width / 2);
  if (atLineStart) nearest = leading;
  if (!nearest) return;
  const before = atLineStart || nearest.start === nearest.end || point.x < nearest.x + nearest.width / 2;
  const gap = nearest.character ? 0 : 2;
  const edge = before ? nearest.x - gap : nearest.x + nearest.width + gap;
  const height = Math.min(28, nearest.height);
  return {
    offset: before ? nearest.start : nearest.end,
    line: {
      x: Math.max(target.x + 3, Math.min(target.x + target.width - 5, edge)),
      y: before ? nearest.y : nearest.y + nearest.height - height,
      width: 3,
      height,
    },
  };
}

export function findLayoutInsertSlot(
  point: LayoutPoint,
  canvas: LayoutRect,
  viewport: LayoutRect,
  slots: LayoutInsertSlot[],
) {
  const top = Math.max(canvas.y, viewport.y);
  const bottom = Math.min(canvas.y + canvas.height, viewport.y + viewport.height);
  if (point.x < canvas.x || point.x > canvas.x + canvas.width || point.y < top || point.y > bottom) return undefined;
  let best: LayoutInsertSlot | undefined;
  let distance = Infinity;
  for (const slot of slots) {
    if (slot.y + slot.height <= top || slot.y >= bottom) continue;
    const center = Math.max(top, Math.min(bottom, slot.y + slot.height / 2));
    const delta = Math.abs(point.y - center);
    if (delta < distance) {
      distance = delta;
      best = slot;
    }
  }
  return best;
}
