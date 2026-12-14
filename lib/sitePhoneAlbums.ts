import AsyncStorage from '@react-native-async-storage/async-storage';
import * as MediaLibrary from 'expo-media-library';
import { Platform } from 'react-native';
import { getLocalDateString } from './dateUtils';
import type { SiteImage } from './siteImageLibrary';

export const phoneAlbumsAvailable = Platform.OS === 'ios';
export const phoneAlbumPrefix = 'phone-album:';
export const phoneLibraryScope = 'phone-library:batch';
export const phoneLibraryTitle = 'iPhone 批次照片';
const storageKey = '@site_image_phone_albums_v1';
const libraryKey = '@site_image_phone_library_ids_v1';

export type PhoneImage = SiteImage & {
  phone: { assetId: string; uri: string; revision: number; albumIds: string[] };
};
export type GalleryImage = SiteImage & { phone?: PhoneImage['phone'] };
type PhoneAlbum = Pick<MediaLibrary.Album, 'id' | 'title'> & { folderName?: string };
export type PhoneAlbums = {
  permission: MediaLibrary.PermissionResponse | null;
  selectedIds: string[];
  albums: PhoneAlbum[];
  photos: PhoneImage[];
  failedAlbums: number;
  libraryIds: string[];
  failedLibrary: boolean;
};

export const emptyPhoneAlbums: PhoneAlbums = {
  permission: null, selectedIds: [], albums: [], photos: [], failedAlbums: 0, libraryIds: [], failedLibrary: false,
};

export function hasFullPhotoAccess(permission: MediaLibrary.PermissionResponse | null) {
  return permission?.granted === true && permission.accessPrivileges === 'all';
}

export async function getPhonePhotoPermission(request = false) {
  if (!phoneAlbumsAvailable) return null;
  const permission = await MediaLibrary.getPermissionsAsync();
  if (request && !hasFullPhotoAccess(permission) && permission.canAskAgain && permission.status === 'undetermined') {
    return MediaLibrary.requestPermissionsAsync();
  }
  return permission;
}

export async function loadPhoneLibrarySelection() {
  const raw = await AsyncStorage.getItem(libraryKey);
  const parsed = raw ? JSON.parse(raw) as { assetIds?: unknown } : null;
  return Array.isArray(parsed?.assetIds)
    ? [...new Set<string>(parsed.assetIds.filter((id): id is string => typeof id === 'string' && !!id))]
    : [];
}

let libraryWrites: Promise<unknown> = Promise.resolve();
export function changePhoneLibrarySelection(ids: string[], mode: 'add' | 'remove' | 'clear') {
  const write = libraryWrites.then(async () => {
    const current = new Set(mode === 'clear' ? [] : await loadPhoneLibrarySelection());
    for (const id of ids) {
      if (mode === 'add') current.add(id);
      if (mode === 'remove') current.delete(id);
    }
    const assetIds = [...current];
    await AsyncStorage.setItem(libraryKey, JSON.stringify({ assetIds }));
    return assetIds;
  });
  libraryWrites = write.catch(() => {});
  return write;
}

export async function readPhoneAlbums(options: { showAll?: boolean; request?: boolean; selectedIds?: string[] } = {}): Promise<PhoneAlbums> {
  if (!phoneAlbumsAvailable) return emptyPhoneAlbums;
  const [raw, libraryIds] = await Promise.all([
    options.selectedIds ? null : AsyncStorage.getItem(storageKey),
    loadPhoneLibrarySelection(),
  ]);
  const selectedIds: string[] = options.selectedIds ?? (raw ? JSON.parse(raw) : []);
  if (!options.showAll && !selectedIds.length && !libraryIds.length) return emptyPhoneAlbums;

  const permission = await getPhonePhotoPermission(options.request);
  const snapshot: PhoneAlbums = { ...emptyPhoneAlbums, selectedIds, permission, libraryIds };
  if (!hasFullPhotoAccess(permission)) return snapshot;

  const albums = options.showAll || selectedIds.length ? await MediaLibrary.getAlbumsAsync() : [];
  snapshot.albums = options.showAll ? albums : albums.filter((album) => selectedIds.includes(album.id));
  const byId = new Map<string, PhoneImage>();
  const merge = (photos: PhoneImage[]) => {
    for (const photo of photos) {
      const existing = byId.get(photo.id);
      if (existing) existing.phone.albumIds.push(...photo.phone.albumIds.filter((albumId) => !existing.phone.albumIds.includes(albumId)));
      else byId.set(photo.id, photo);
    }
  };
  for (const album of albums.filter((item) => selectedIds.includes(item.id))) {
    try {
      merge(await readPhonePhotos(phoneAlbumPrefix + album.id, { album }));
    } catch {
      snapshot.failedAlbums++;
    }
  }
  if (libraryIds.length) {
    try {
      merge(await readPhonePhotos(phoneLibraryScope, {}, new Set(libraryIds)));
    } catch {
      snapshot.failedLibrary = true;
    }
  }
  snapshot.photos = [...byId.values()].sort((a, b) => b.date.localeCompare(a.date));
  return snapshot;
}

export type PhoneLibraryRange = { from: string; through: string };

function localMidnight(value: string) {
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(0);
  date.setFullYear(year, month - 1, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

export function phoneLibraryDateFilter(range: PhoneLibraryRange | null): Pick<MediaLibrary.AssetsOptions, 'createdAfter' | 'createdBefore'> {
  if (!range) return {};
  const from = localMidnight(range.from), through = localMidnight(range.through);
  if (getLocalDateString(from) !== range.from || getLocalDateString(through) !== range.through || from > through) {
    throw new Error('請輸入有效的日期範圍。');
  }
  through.setDate(through.getDate() + 1);
  return { createdAfter: from.getTime() - 1, createdBefore: through.getTime() };
}

async function readPhonePhotos(albumId: string, options: MediaLibrary.AssetsOptions, include?: Set<string>,
  progress?: (count: number, total: number) => void, signal?: AbortSignal) {
  const photos = new Map<string, PhoneImage>();
  const seenCursors = new Set<string>();
  let after: string | undefined;
  let scanned = 0;
  do {
    if (signal?.aborted) return [];
    const page = await MediaLibrary.getAssetsAsync({
      ...options, first: 160, after, mediaType: 'photo', sortBy: [['creationTime', false]],
    });
    if (signal?.aborted) return [];
    for (const asset of page.assets) {
      if (include && !include.has(asset.id)) continue;
      photos.set(asset.id, {
        id: 'phone:' + asset.id,
        albumId,
        name: asset.filename?.replace(/\.[^.]+$/, '') || 'iPhone 照片',
        location: '', tags: '',
        date: asset.creationTime > 0 ? getLocalDateString(new Date(asset.creationTime)) : '',
        width: asset.width, height: asset.height,
        phone: { assetId: asset.id, uri: asset.uri, revision: asset.modificationTime, albumIds: [albumId] },
      });
    }
    scanned += page.assets.length;
    progress?.(scanned, page.totalCount);
    if (include && photos.size === include.size) break;
    if (!page.hasNextPage) break;
    if (!page.endCursor || seenCursors.has(page.endCursor)) {
      throw new Error('iPhone 圖庫已變更，請重新讀取。');
    }
    seenCursors.add(page.endCursor);
    after = page.endCursor;
  } while (true);
  return [...photos.values()];
}

export async function listPhoneLibraryPhotos(range: PhoneLibraryRange | null, progress: (count: number, total: number) => void, signal?: AbortSignal) {
  if (!hasFullPhotoAccess(await getPhonePhotoPermission())) {
    throw new Error('請在 iPhone 設定中允許完整相片取用。');
  }
  return readPhonePhotos(phoneLibraryScope, phoneLibraryDateFilter(range), undefined, progress, signal);
}

export function addPhoneLibraryPhotos(current: PhoneAlbums, fresh: PhoneImage[], libraryIds: string[]): PhoneAlbums {
  const byId = new Map(current.photos.map((photo) => [photo.id, photo]));
  for (const photo of fresh) {
    const existing = byId.get(photo.id);
    const albumIds = [...new Set([...(existing?.phone.albumIds ?? []), phoneLibraryScope])];
    byId.set(photo.id, { ...photo, albumId: albumIds[0], phone: { ...photo.phone, albumIds } });
  }
  return { ...current, libraryIds, failedLibrary: false, photos: [...byId.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}

export function removePhoneLibraryPhotos(current: PhoneAlbums, libraryIds: string[]): PhoneAlbums {
  const retained = new Set(libraryIds);
  const photos = current.photos.flatMap((photo) => {
    if (retained.has(photo.phone.assetId) || !photo.phone.albumIds.includes(phoneLibraryScope)) return [photo];
    const albumIds = photo.phone.albumIds.filter((id) => id !== phoneLibraryScope);
    return albumIds.length ? [{ ...photo, albumId: albumIds[0], phone: { ...photo.phone, albumIds } }] : [];
  });
  return { ...current, libraryIds, photos };
}

export async function savePhoneAlbumSelection(selectedIds: string[]) {
  await AsyncStorage.setItem(storageKey, JSON.stringify(selectedIds));
}

export async function deletePhonePhotos(assetIds: string[]) {
  if (!hasFullPhotoAccess(await MediaLibrary.getPermissionsAsync())) {
    throw new Error('請先在 iPhone 設定中允許完整相片取用。');
  }
  if (!(await MediaLibrary.deleteAssetsAsync(assetIds))) throw new Error('照片未刪除。');
}
