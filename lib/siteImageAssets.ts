import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';
import { getPermissionsAsync } from 'expo-media-library';
import { hasFullPhotoAccess, type GalleryImage, type PhoneImage } from './sitePhoneAlbums';
import type { ImageRegion, ImageSource } from './siteImageLibrary';
import type { PhotoEditorState } from './photoEditorTypes';
import { persistMediaFile } from './persistentFiles';

type VisionModule = {
  indexAsync(uri: string, indexUri: string, includeRegions: boolean): Promise<void>;
  rankAsync(uri: string, region: number[], indexUris: string[]): Promise<{ index: number; distance: number }[]>;
  exportPhoneImageAsync?(id: string, directory: string, name: string, preview: boolean): Promise<string>;
  copyForSharingAsync?(uri: string, directory: string, name: string): Promise<string>;
  shareImagesAsync?(uris: string[]): Promise<boolean>;
};
const vision = Platform.OS === 'ios' ? requireOptionalNativeModule<VisionModule>('SiteImageVision') : null;
export const imageSearchAvailable = !!vision;
export const linkedPhoneImagesAvailable = !!vision?.exportPhoneImageAsync;
export const imageSharingAvailable = !!vision?.shareImagesAsync && !!vision.copyForSharingAsync;
const phoneIndexDirectory = () => new Directory(Paths.cache, 'site-phone-image-index');
const exportDirectory = () => new Directory(Paths.cache, 'site-phone-image-export');
const temporaryName = () => Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);

function assetFile(id: string, suffix: string) {
  if (!/^[a-z0-9-]{1,70}$/.test(id)) throw new Error('照片編號無效。');
  return new File(Paths.document, 'siteImageLibrary', id + suffix);
}

export async function saveImageAsset(id: string, source: ImageSource) {
  const original = assetFile(id, '.original');
  const thumbnail = assetFile(id, '.jpg');
  const directory = new Directory(Paths.document, 'siteImageLibrary');
  directory.create({ idempotent: true, intermediates: true });
  try {
    const targetWidth = Math.max(1, Math.min(480, source.width || 480));
    const rendered = await ImageManipulator.manipulate(source.uri).resize({ width: targetWidth }).renderAsync();
    const preview = await rendered.saveAsync({ format: SaveFormat.JPEG, compress: 0.81 });
    const temporary = new File(preview.uri);
    try {
      new File(source.uri).copy(original);
      temporary.copy(thumbnail);
      if (source.editor) {
        const { baseUri, ...layers } = source.editor;
        new File(baseUri).copy(assetFile(id, '.base'));
        const metadata = assetFile(id, '.layers.json');
        metadata.create();
        metadata.write(JSON.stringify(layers));
      }
    } finally {
      if (temporary.exists) temporary.delete();
    }
    return { width: preview.width, height: preview.height };
  } catch (error) {
    await removeImageAsset(id);
    throw error;
  }
}

export async function getImageEditorState(id: string): Promise<PhotoEditorState | null> {
  const metadata = assetFile(id, '.layers.json');
  const base = assetFile(id, '.base');
  if (!metadata.exists) return null;
  if (!base.exists) throw new Error('找不到副本的底圖，已保留現有成品。');
  const data = JSON.parse(await metadata.text());
  if (!Array.isArray(data?.annotations)) throw new Error('無法讀取照片標記，已保留現有成品。');
  return { ...data, baseUri: base.uri };
}

export async function getImageAsset(id: string, thumbnail: boolean) {
  const file = assetFile(id, thumbnail ? '.jpg' : '.original');
  return file.exists ? file.uri : null;
}

export function releaseImageAsset(uri: string) {
  if (!uri.startsWith(exportDirectory().uri)) return;
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // The system can reclaim temporary exports from the cache directory.
  }
}

export async function openGalleryImage(photo: GalleryImage, preview = false) {
  if (!photo.phone) {
    const uri = await getImageAsset(photo.id, false);
    if (!uri) throw new Error('找不到這張資料庫照片。');
    return uri;
  }
  if (!vision?.exportPhoneImageAsync) throw new Error('請安裝新版 iPhone App 以讀取手機相簿。');
  const directory = exportDirectory();
  directory.create({ intermediates: true, idempotent: true });
  return vision.exportPhoneImageAsync(photo.phone.assetId, directory.uri, temporaryName(), preview);
}

export function clearPhoneImageIndex() {
  try {
    const cache = phoneIndexDirectory();
    if (cache.exists) cache.delete();
  } catch {
    // Access checks still block use of the cache after permission is revoked.
  }
}

export async function shareGalleryImages(photos: GalleryImage[], progress: (done: number) => void) {
  if (!vision?.shareImagesAsync || !vision.copyForSharingAsync) {
    throw new Error('請使用新版 iPhone App 分享照片。');
  }
  const directory = new Directory(Paths.cache, 'site-image-share', temporaryName());
  directory.create({ intermediates: true });
  try {
    const files: string[] = [];
    let failed = 0;
    for (const [index, photo] of photos.entries()) {
      progress(index + 1);
      const stem = Array.from(photo.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')).slice(0, 60).join('').trim() || '工地照片';
      const name = (index + 1) + '-' + stem;
      try {
        if (photo.phone && vision.exportPhoneImageAsync) {
          files.push(await vision.exportPhoneImageAsync(photo.phone.assetId, directory.uri, name, false));
        } else {
          const uri = await openGalleryImage(photo);
          files.push(await vision.copyForSharingAsync(uri, directory.uri, name));
        }
      } catch {
        failed++;
      }
    }
    if (!files.length) throw new Error('無法讀取所選照片，請檢查相片權限或網路後重試。');
    return { completed: await vision.shareImagesAsync(files), failed };
  } finally {
    try {
      if (directory.exists) directory.delete();
    } catch {
      // The system can reclaim files from the cache directory.
    }
  }
}

export async function makeImageAttachment(uri: string, purpose: 'todo' | 'report') {
  return purpose === 'todo' ? persistMediaFile(uri, 'todoPhotos', 'library') : uri;
}

export async function removeImageAsset(id: string) {
  for (const suffix of ['.original', '.jpg', '.base', '.layers.json', '.vision-full-v1', '.vision-tiles-v1']) {
    const file = assetFile(id, suffix);
    if (file.exists) file.delete();
  }
}

async function findOrMakeIndex(module: VisionModule, directory: Directory, id: string, phone: PhoneImage | undefined,
  includeRegions: boolean, signal?: AbortSignal) {
  const file = (suffix: string) => {
    if (!phone) return assetFile(id, suffix);
    const key = phone.phone.assetId.replace(/[^a-z0-9-]/gi, (char) => '_' + char.charCodeAt(0).toString(16));
    return new File(directory, key + '-' + phone.phone.revision + suffix);
  };
  const tiled = file('.vision-tiles-v1');
  const feature = includeRegions || tiled.exists ? tiled : file('.vision-full-v1');
  if (feature.exists) return feature.uri;
  const uri = phone ? await openGalleryImage(phone, true) : assetFile(id, '.original').uri;
  try {
    if (signal?.aborted) return null;
    await module.indexAsync(uri, feature.uri, includeRegions);
    return feature.uri;
  } finally {
    if (phone) releaseImageAsset(uri);
  }
}

export async function preparePhoneImageIndex(photos: PhoneImage[],
  progress: (done: number, total: number) => void, signal?: AbortSignal) {
  if (!vision) throw new Error('請安裝包含 Vision 的 iPhone 版本以建立搜尋索引。');
  const directory = phoneIndexDirectory();
  directory.create({ intermediates: true, idempotent: true });
  let skipped = 0;
  const batchSize = 20;
  for (let start = 0; start < photos.length; start += batchSize) {
    if (signal?.aborted) break;
    if (!hasFullPhotoAccess(await getPermissionsAsync())) throw new Error('相片取用權限已變更。');
    for (const [offset, photo] of photos.slice(start, start + batchSize).entries()) {
      if (signal?.aborted) break;
      try {
        await findOrMakeIndex(vision, directory, photo.id, photo, false, signal);
      } catch {
        skipped++;
      }
      if (!signal?.aborted) progress(start + offset + 1, photos.length);
    }
  }
  return { skipped };
}

export async function searchImageAssets(source: ImageSource, region: ImageRegion | null, ids: string[],
  progress: (done: number, total: number) => void, phonePhotos: PhoneImage[] = [], signal?: AbortSignal) {
  if (!vision) throw new Error('請安裝包含 Vision 的 iPhone 版本以使用以圖搜圖。');
  const checkPhotoAccess = async () => {
    if (phonePhotos.length && !hasFullPhotoAccess(await getPermissionsAsync())) {
      throw new Error('相片取用權限已變更，請重新確認 iPhone 照片的搜尋範圍。');
    }
  };
  await checkPhotoAccess();
  const directory = phoneIndexDirectory();
  if (phonePhotos.length) directory.create({ intermediates: true, idempotent: true });
  const candidates: { id: string; indexUri: string }[] = [];
  const inputs = [...ids.map((id) => ({ id, photo: undefined })), ...phonePhotos.map((photo) => ({ id: photo.id, photo }))];
  for (const [index, { id, photo }] of inputs.entries()) {
    if (signal?.aborted) return { ids: [], skipped: 0 };
    try {
      const indexUri = await findOrMakeIndex(vision, directory, id, photo, !!region, signal);
      if (indexUri) candidates.push({ id, indexUri });
    } catch {
      // A missing or unreadable original can be skipped without losing the other results.
    }
    progress(index + 1, inputs.length);
  }
  if (signal?.aborted) return { ids: [], skipped: 0 };
  await checkPhotoAccess();
  const results = await vision.rankAsync(source.uri, region ? [region.x, region.y, region.width, region.height] : [],
    candidates.map((candidate) => candidate.indexUri));
  return { ids: results.map((result) => candidates[result.index].id), skipped: inputs.length - results.length };
}
