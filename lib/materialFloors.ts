export type MaterialFloorInfo = { addedAt: number; special?: boolean };
export type MaterialFloorInfoByCategory = Record<string, Record<string, MaterialFloorInfo>>;
export type MaterialFloorFilter = 'all' | 'issues' | 'special';
export type MaterialFloorSort = 'manual' | 'descending' | 'newest' | 'specialFirst';

export function materialFloorNumber(name: string): number | null {
  const match = /^([Bb-]?)(\d+)\s*(?:F|樓|层|層)?$/i.exec(name.normalize('NFKC').trim());
  if (!match) return null;
  const value = Number(match[2]);
  if (!Number.isSafeInteger(value)) return null;
  return match[1] ? -value : value;
}

export function isSpecialMaterialFloor(name: string, info?: MaterialFloorInfo) {
  return info?.special === true || materialFloorNumber(name) === null;
}

export function projectMaterialFloors(
  floors: string[],
  info: Record<string, MaterialFloorInfo>,
  issueCounts: ReadonlyMap<string, number>,
  filter: MaterialFloorFilter,
  sort: MaterialFloorSort,
) {
  const special = (name: string) => isSpecialMaterialFloor(name, info[name]);
  const visible = floors.filter(name =>
    filter === 'all' || (filter === 'issues' ? !!issueCounts.get(name) : special(name)));
  if (sort === 'newest') return visible.sort((a, b) => (info[b]?.addedAt || 0) - (info[a]?.addedAt || 0));
  if (sort === 'specialFirst') return visible.sort((a, b) => Number(special(b)) - Number(special(a)));
  if (sort === 'descending') return visible.sort((a, b) => {
    const first = special(a) ? null : materialFloorNumber(a);
    const second = special(b) ? null : materialFloorNumber(b);
    if (first === null) return second === null ? 0 : 1;
    return second === null ? -1 : second - first;
  });
  return visible;
}
