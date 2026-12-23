import device from '@react-native-async-storage/async-storage';
import { ORIGINAL, prefixFor, PROJECTS_KEY, readProjects, reviseProjects, SITE_PREFIX, siteById,
  type ProjectChange, type Projects } from './projects';

const CAMERA_NAME = 'cameraReportProjectName';
let registry: Projects | undefined;
let saved: string | null = null;
let changing = false;

// Bind once per app session. A delayed autosave in the old session must never write into the new site.
export async function initializeProjects() {
  if (registry) return;
  const raw = await device.getItem(PROJECTS_KEY);
  const parsed = readProjects(raw, raw === null ? await device.getItem(CAMERA_NAME) : null);
  if (!registry) {
    registry = parsed;
    saved = raw;
  }
}

export function projects() {
  if (!registry) throw new Error('尚未讀取工地資料。');
  return registry;
}

export const currentSite = () => siteById(projects())!;
export const siteSuffix = (id = projects().active) => id === ORIGINAL ? '' : '-' + id;

export async function changeProject(change: ProjectChange) {
  if (changing) throw new Error('正在切換工地。');
  changing = true;
  try {
    const current = projects();
    const next = reviseProjects(current, change);
    if (await device.getItem(PROJECTS_KEY) !== saved) throw new Error('工地已在其他視窗更改，請重新開啟 App。');
    const value = JSON.stringify(next);
    await device.setItem(PROJECTS_KEY, value);
    // Switching requires a reload so the hidden tabs and native queues always use the same project.
    if (change.type !== 'switch') {
      registry = next;
      saved = value;
    }
    return next;
  } finally { changing = false; }
}

export function storageFor(id: string) {
  const prefix = prefixFor(id);
  const keyOf = (key: string) => {
    if (key === PROJECTS_KEY || key.startsWith(SITE_PREFIX)) throw new Error('工地資料名稱不正確。');
    return prefix + key;
  };
  return {
    async getItem(key: string) {
      const value = await device.getItem(keyOf(key));
      if (key === 'projectPresets' && value === null && prefix) {
        const name = siteById(projects(), id)?.name;
        if (name) return JSON.stringify([name]);
      }
      if (key === CAMERA_NAME && value === null && (prefix || saved)) return siteById(projects(), id)?.name ?? null;
      return value;
    },
    setItem: (key: string, value: string) => device.setItem(keyOf(key), value),
    removeItem: (key: string) => device.removeItem(keyOf(key)),
    async getAllKeys() {
      const keys = await device.getAllKeys();
      return keys.filter(key => prefix ? key.startsWith(prefix) : !key.startsWith(SITE_PREFIX) && key !== PROJECTS_KEY)
        .map(key => key.slice(prefix.length));
    },
    async multiGet(keys: string[]) {
      const pairs = await device.multiGet(keys.map(keyOf));
      return pairs.map(([key, value]) => [key.slice(prefix.length), value] as const);
    },
    multiSet: (pairs: [string, string][]) => device.multiSet(pairs.map(([key, value]) => [keyOf(key), value])),
  };
}

const session = () => storageFor(projects().active);
const siteStorage = {
  getItem: (key: string) => session().getItem(key),
  setItem: (key: string, value: string) => session().setItem(key, value),
  removeItem: (key: string) => session().removeItem(key),
  getAllKeys: () => session().getAllKeys(),
  multiGet: (keys: string[]) => session().multiGet(keys),
  multiSet: (pairs: [string, string][]) => session().multiSet(pairs),
};
export default siteStorage;
