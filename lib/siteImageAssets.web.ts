import type { ImageRegion, ImageSource } from './siteImageLibrary';
import type { PhotoEditorState } from './photoEditorTypes';
import type { GalleryImage, PhoneImage } from './sitePhoneAlbums';

export const imageSearchAvailable = true;
export const linkedPhoneImagesAvailable = false;
export const imageSharingAvailable = false;
export function clearPhoneImageIndex() {}
export async function preparePhoneImageIndex(_photos: PhoneImage[],
  _progress: (done: number, total: number) => void, _signal?: AbortSignal) {
  throw new Error('iPhone 圖庫索引可在 iPhone App 中建立。');
}
const dbName = 'site-image-library';
type Asset = { id: string; original: Blob; thumbnail: Blob; editor?: Omit<PhotoEditorState, 'baseUri'> & { base: Blob } };
type Features = { id: string; vectors: number[][] };

function openDatabase() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(dbName, 1);
    request.onupgradeneeded = () => {
      request.result.createObjectStore('photos', { keyPath: 'id' });
      request.result.createObjectStore('features', { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(new Error('無法開啟瀏覽器的照片空間。'));
    request.onblocked = () => reject(new Error('請先關閉其他正在使用影像資料庫的分頁。'));
  });
}

async function databaseRequest<T>(store: 'photos' | 'features', mode: IDBTransactionMode,
  action: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(store, mode);
      const request = action(transaction.objectStore(store));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onabort = transaction.onerror = () => reject(new Error('照片無法儲存或讀取，請檢查瀏覽器可用空間。'));
    });
  } finally {
    db.close();
  }
}

async function loadImage(blob: Blob) {
  const uri = URL.createObjectURL(blob);
  const image = new Image();
  try {
    image.src = uri;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(uri);
  }
}

function canvasAt(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('瀏覽器無法處理影像。');
  return { canvas, context };
}

async function sourceBlob(source: ImageSource) {
  const response = await fetch(source.uri);
  if (!response.ok) throw new Error('無法讀取選取的照片。');
  const blob = await response.blob();
  if (blob.size > 32 * 1024 * 1024) throw new Error('請選擇 32 MB 以內的照片。');
  return blob;
}

export async function saveImageAsset(id: string, source: ImageSource) {
  const original = await sourceBlob(source);
  const image = await loadImage(original);
  const width = image.naturalWidth, height = image.naturalHeight;
  const scale = Math.min(1, 420 / Math.max(width, height));
  const { canvas, context } = canvasAt(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const thumbnail = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('無法產生照片縮圖。')), 'image/jpeg', 0.82);
  });
  const asset: Asset = { id, original, thumbnail };
  if (source.editor) {
    const { baseUri, ...layers } = source.editor;
    asset.editor = { ...layers, base: await sourceBlob({ uri: baseUri, width, height }) };
  }
  await databaseRequest('photos', 'readwrite', (store) => store.put(asset));
  return { width, height };
}

export async function getImageEditorState(id: string): Promise<PhotoEditorState | null> {
  const asset = await databaseRequest<Asset | undefined>('photos', 'readonly', store => store.get(id));
  if (!asset?.editor) return null;
  const { base, ...layers } = asset.editor;
  return { ...layers, baseUri: URL.createObjectURL(base) };
}

export async function getImageAsset(id: string, thumbnail: boolean) {
  const asset = await databaseRequest<Asset | undefined>('photos', 'readonly', (store) => store.get(id));
  return asset ? URL.createObjectURL(thumbnail ? asset.thumbnail : asset.original) : null;
}

export async function openGalleryImage(photo: GalleryImage, _preview?: boolean) {
  const uri = await getImageAsset(photo.id, false);
  if (!uri) throw new Error('找不到這張資料庫照片。');
  return uri;
}

export async function shareGalleryImages(_photos: GalleryImage[], _progress: (done: number) => void): Promise<{ completed: boolean; failed: number }> {
  throw new Error('請使用 iPhone App 分享照片。');
}

export function releaseImageAsset(uri: string) {
  if (uri.startsWith('blob:')) URL.revokeObjectURL(uri);
}

export async function makeImageAttachment(uri: string, purpose: 'todo' | 'report') {
  const maxLength = purpose === 'todo' ? 120_000 : 210_000;
  if (uri.startsWith('data:image/') && uri.length <= maxLength) return uri;
  const image = await loadImage(await sourceBlob({ uri, width: 0, height: 0 }));
  let scale = Math.min(1, (purpose === 'todo' ? 960 : 1400) / Math.max(image.naturalWidth, image.naturalHeight));
  for (let attempt = 0; attempt < 5; attempt++) {
    const { canvas, context } = canvasAt(Math.max(1, Math.round(image.naturalWidth * scale)), Math.max(1, Math.round(image.naturalHeight * scale)));
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = canvas.toDataURL('image/jpeg', 0.78);
    if (encoded.length <= maxLength) return encoded;
    scale *= 0.72;
  }
  throw new Error('這張照片無法縮小至瀏覽器可儲存的大小。');
}

export async function removeImageAsset(id: string) {
  await databaseRequest('photos', 'readwrite', (store) => store.delete(id));
  await databaseRequest('features', 'readwrite', (store) => store.delete(id));
}

function appearance(image: HTMLImageElement, crop?: ImageRegion) {
  const size = 24;
  const { context } = canvasAt(size, size);
  const width = image.naturalWidth, height = image.naturalHeight;
  const region = crop || { x: 0, y: 0, width: 1, height: 1 };
  context.fillStyle = 'white';
  context.fillRect(0, 0, size, size);
  context.drawImage(image, region.x * width, region.y * height, region.width * width, region.height * height, 0, 0, size, size);
  const pixels = context.getImageData(0, 0, size, size).data;
  const grid = new Float32Array(16 * 3);
  const histogram = new Float32Array(64);
  const edges = new Float32Array(16 * 2);
  const luminance = (i: number) => (pixels[i] * 0.21 + pixels[i + 1] * 0.72 + pixels[i + 2] * 0.07) / 255;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const block = Math.floor(y / 6) * 4 + Math.floor(x / 6);
      for (let channel = 0; channel < 3; channel++) grid[block * 3 + channel] += pixels[i + channel] / (255 * 36);
      histogram[(pixels[i] >> 6) * 16 + (pixels[i + 1] >> 6) * 4 + (pixels[i + 2] >> 6)]++;
      if (x < size - 1) edges[block * 2] += Math.abs(luminance(i) - luminance(i + 4)) / 36;
      if (y < size - 1) edges[block * 2 + 1] += Math.abs(luminance(i) - luminance(i + size * 4)) / 36;
    }
  }
  return [...grid.map((value) => value / 6), ...histogram.map((count) => Math.sqrt(count / (size * size)) * 0.6), ...edges];
}

async function indexedAppearance(id: string, includeRegions: boolean) {
  const existing = await databaseRequest<Features | undefined>('features', 'readonly', (store) => store.get(id));
  if (existing && (!includeRegions || existing.vectors.length > 1)) return existing.vectors;
  const asset = await databaseRequest<Asset | undefined>('photos', 'readonly', (store) => store.get(id));
  if (!asset) throw new Error('找不到這張照片。');
  const image = await loadImage(asset.thumbnail);
  const vectors = [appearance(image)];
  if (includeRegions) {
    for (const [grid, size] of [[3, 0.5], [4, 0.3]]) {
      const step = (1 - size) / (grid - 1);
      for (let row = 0; row < grid; row++) {
        for (let column = 0; column < grid; column++) {
          vectors.push(appearance(image, { x: column * step, y: row * step, width: size, height: size }));
        }
      }
    }
  }
  await databaseRequest('features', 'readwrite', (store) => store.put({ id, vectors }));
  return vectors;
}

export async function searchImageAssets(source: ImageSource, region: ImageRegion | null, ids: string[],
  progress: (done: number, total: number) => void, _phonePhotos: PhoneImage[] = [], signal?: AbortSignal) {
  const image = await loadImage(await sourceBlob(source));
  const query = appearance(image, region ?? undefined);
  const results: { id: string; distance: number }[] = [];
  for (const [index, id] of ids.entries()) {
    if (signal?.aborted) return { ids: [], skipped: 0 };
    try {
      const vectors = await indexedAppearance(id, !!region);
      const candidates = region ? vectors : vectors.slice(0, 1);
      const distance = Math.min(...candidates.map((candidate) =>
        query.reduce((sum, value, i) => sum + (value - candidate[i]) ** 2, 0)));
      if (Number.isFinite(distance)) results.push({ id, distance });
    } catch {
      // Other photos remain searchable when one file can't be read.
    }
    progress(index + 1, ids.length);
  }
  results.sort((a, b) => a.distance - b.distance);
  return { ids: results.map((result) => result.id), skipped: ids.length - results.length };
}
