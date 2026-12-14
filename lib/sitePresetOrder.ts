export type DragRowPosition = { y: number; height: number };
export type DropPosition = { index: number; shift: number };

export function findPresetDropPosition(index: number, count: number, delta: number, estimatedHeight: number,
  positions?: DragRowPosition[]): DropPosition {
  'worklet';
  const start = positions?.[index];
  let target = Math.max(0, Math.min(count - 1, index + Math.round(delta / estimatedHeight)));
  if (start && positions?.length === count && positions.every(Boolean)) {
    target = index;
    const center = start.y + start.height / 2 + delta;
    const step = delta < 0 ? -1 : 1;
    for (let i = index + step; i >= 0 && i < count; i += step) {
      const previous = positions[i - step];
      const next = positions[i];
      if (!previous || !next) break;
      const middle = (previous.y + previous.height / 2 + next.y + next.height / 2) / 2;
      if ((step > 0 && center < middle) || (step < 0 && center > middle)) break;
      target = i;
    }
  }
  const end = positions?.[target];
  const shift = end && start
    ? end.y - start.y + (target > index ? end.height - start.height : 0)
    : (target - index) * estimatedHeight;
  return { index: target, shift };
}
