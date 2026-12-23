/** 第一個工地沿用原來的 key，升級、改名與封存都不用搬動任何舊檔。 */
export const PROJECTS_KEY = '@sdr/projects/v1';
export const ORIGINAL = 'original';
export const SITE_PREFIX = '@sdr/site/';
export type Site = { id: string; name: string; archived: boolean };
export type Projects = { active: string; sites: Site[] };
export const prefixFor = (id: string) => id === ORIGINAL ? '' : SITE_PREFIX + id + '/';
export const siteById = (data: Projects, id = data.active) => data.sites.find(site => site.id === id);

export function readProjects(raw: string | null, oldName?: string | null): Projects {
  if (raw === null) return { active: ORIGINAL, sites: [{ id: ORIGINAL, name: oldName?.trim() || '我的工地', archived: false }] };
  const data: Projects = JSON.parse(raw);
  if (!Array.isArray(data?.sites) || !data.sites.every(site => site && typeof site.id === 'string' &&
      /^[a-z0-9-]{1,80}$/.test(site.id) && typeof site.name === 'string' && site.name.trim() &&
      typeof site.archived === 'boolean') || new Set(data.sites.map(s => s.id)).size !== data.sites.length ||
      !siteById(data, ORIGINAL) || siteById(data)?.archived !== false) throw new Error('工地清單不完整');
  return data;
}

export type ProjectChange =
  | { type: 'add'; name: string; id: string }
  | { type: 'rename'; id: string; name: string }
  | { type: 'archive' | 'restore' | 'switch'; id: string };

export function reviseProjects(data: Projects, change: ProjectChange): Projects {
  const { id, type } = change;
  const current = siteById(data, id);
  if (type !== 'add' && !current) throw new Error('找不到這個工地。');
  if (type === 'switch') {
    if (current?.archived) throw new Error('請先解除封存。');
    return { ...data, active: id };
  }
  if (type === 'archive' && id === data.active) throw new Error('請先切換到其他工地。');
  if (type === 'add' || type === 'rename') {
    const name = change.name.trim();
    if (!name || name.length > 60) throw new Error('工地名稱請填 1 到 60 個字。');
    if (data.sites.some(s => s.id !== id && s.name.normalize('NFKC').toLowerCase() === name.normalize('NFKC').toLowerCase()))
      throw new Error('已有相同名稱的工地，請換個名字。');
    if (type === 'add') {
      if (current || !/^[a-z0-9-]{1,80}$/.test(id)) throw new Error('請重新新增工地。');
      return { ...data, sites: [...data.sites, { id, name, archived: false }] };
    }
    return { ...data, sites: data.sites.map(s => s.id === id ? { ...s, name } : s) };
  }
  return { ...data, sites: data.sites.map(s => s.id === id ? { ...s, archived: type === 'archive' } : s) };
}

export function favoriteIds(raw: string | null, allowed: string[], defaults: string[]) {
  if (raw) {
    try {
      const ids: unknown = JSON.parse(raw);
      if (Array.isArray(ids)) return [...new Set(ids.filter((id): id is string => allowed.includes(id)))];
    } catch { /* 舊的顯示偏好損毀時，仍可使用所有功能。 */ }
  }
  return defaults.filter(id => allowed.includes(id));
}
