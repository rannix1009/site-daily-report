import AsyncStorage from '@react-native-async-storage/async-storage';
import { removeImageAsset, saveImageAsset } from './siteImageAssets';
import type { PhotoEditorResult, PhotoEditorState } from './photoEditorTypes';

export type SiteImageAlbum = { id: string; name: string };
export type SiteImage = {
  id: string;
  albumId: string | null;
  name: string;
  location: string;
  tags: string;
  /** Local calendar date selected by the user or read from the photo. */
  date: string;
  width: number;
  height: number;
  sourceReportPhotoId?: string;
  sourcePhoneAssetId?: string;
};
export type SiteImageCatalog = { albums: SiteImageAlbum[]; photos: SiteImage[] };
export type ImageRegion = { x: number; y: number; width: number; height: number };
export type ImageSource = { uri: string; width: number; height: number; fileName?: string | null; editor?: PhotoEditorState };
type ImageImport = Pick<SiteImage, 'name' | 'location' | 'tags' | 'date' | 'sourceReportPhotoId' | 'sourcePhoneAssetId'> & {
  source: ImageSource;
  albumId?: string | null;
  projectAlbum?: string;
  existingPhotoId?: string;
  /** 資料庫最多幾張（免費版 200 張）；滿了就不加入，回傳 full: true */
  maxPhotos?: number;
};

const storageKey = '@site_image_library_v1';
let writes: Promise<unknown> = Promise.resolve();

async function readCatalog(): Promise<SiteImageCatalog> {
  const raw = await AsyncStorage.getItem(storageKey);
  if (!raw) return { albums: [], photos: [] };
  const catalog = JSON.parse(raw);
  if (!Array.isArray(catalog?.albums) || !Array.isArray(catalog?.photos)) throw new Error('無法讀取影像資料庫。');
  return catalog;
}

export async function loadSiteImageCatalog() {
  await writes;
  return readCatalog();
}

function writeCatalog<T>(operation: () => Promise<T>) {
  const update = writes.then(operation);
  writes = update.catch(() => {});
  return update;
}

export function changeSiteImageCatalog(change: (catalog: SiteImageCatalog) => SiteImageCatalog) {
  return writeCatalog(async () => {
    const next = change(await readCatalog());
    await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    return next;
  });
}

export async function findSiteImage(id: string) {
  return (await loadSiteImageCatalog()).photos.find((photo) => photo.id === id);
}

export function deleteSiteImages(ids: string[]) {
  return writeCatalog(async () => {
    const selected = new Set(ids);
    const current = await readCatalog();
    const removed = current.photos.filter((photo) => selected.has(photo.id));
    const catalog = { ...current, photos: current.photos.filter((photo) => !selected.has(photo.id)) };
    await AsyncStorage.setItem(storageKey, JSON.stringify(catalog));
    const cleanup = await Promise.allSettled(removed.map((photo) => removeImageAsset(photo.id)));
    return { catalog, removed: removed.length, cleanupFailed: cleanup.filter((result) => result.status === 'rejected').length };
  });
}

export function importSiteImage(input: ImageImport) {
  return writeCatalog(async () => {
    const catalog = await readCatalog();
    const existing = catalog.photos.find((photo) => photo.id === input.existingPhotoId ||
      (!!input.sourceReportPhotoId && photo.sourceReportPhotoId === input.sourceReportPhotoId) ||
      (!!input.sourcePhoneAssetId && photo.sourcePhoneAssetId === input.sourcePhoneAssetId));
    if (existing) return { catalog, added: false, full: false };
    if (input.maxPhotos !== undefined && catalog.photos.length >= input.maxPhotos) return { catalog, added: false, full: true };

    let albums = catalog.albums;
    let albumId = albums.find((album) => album.id === input.albumId)?.id ?? null;
    const project = input.projectAlbum?.trim().slice(0, 40);
    if (project && project !== '全部照片' && project !== '未分類') {
      const projectKey = project.normalize('NFKC').toLocaleLowerCase();
      const album = albums.find((item) => item.name.normalize('NFKC').toLocaleLowerCase() === projectKey);
      if (album) albumId = album.id;
      else {
        albumId = makeSiteImageId();
        albums = [...albums, { id: albumId, name: project }];
      }
    }

    const id = makeSiteImageId();
    const dimensions = await saveImageAsset(id, input.source);
    const photo: SiteImage = {
      id, ...dimensions, albumId, name: input.name.trim().slice(0, 90) || '工地照片',
      location: input.location.trim().slice(0, 60), tags: input.tags.trim().slice(0, 180),
      date: isSiteImageDate(input.date) ? input.date : '', sourceReportPhotoId: input.sourceReportPhotoId,
      sourcePhoneAssetId: input.sourcePhoneAssetId,
    };
    const next = { albums, photos: [photo, ...catalog.photos] };
    try {
      await AsyncStorage.setItem(storageKey, JSON.stringify(next));
    } catch (error) {
      await removeImageAsset(id).catch(() => {});
      throw error;
    }
    return { catalog: next, added: true, full: false };
  });
}

/** Keep every revision independent, including its base pixels and editable layers.
 * The original phone/report IDs must not participate in import deduplication here. */
export function saveEditedSiteImage(photo: SiteImage, result: PhotoEditorResult, maxPhotos?: number) {
  const { uri, width, height, baseUri, annotations } = result;
  const name = photo.name.replace(/（編輯副本）$/, '').slice(0, 84);
  // 另存的副本也是一張新照片：免費版一樣算進張數上限
  return importSiteImage({
    name: name + '（編輯副本）', albumId: photo.albumId, date: photo.date, tags: photo.tags, location: photo.location,
    source: { uri, width, height, editor: { baseUri, width, height, annotations } }, maxPhotos,
  });
}

export function makeSiteImageId() {
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 12);
}

export function isSiteImageDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + 'T00:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}
