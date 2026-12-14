import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as MediaLibrary from 'expo-media-library';

export async function requestPhotoLibraryWritePermissionAsync() {
  return (await MediaLibrary.requestPermissionsAsync(true)).granted;
}

export const savePhotoToLibraryAsync = MediaLibrary.saveToLibraryAsync;

export async function savePhotoCopyToLibraryAsync(uri: string) {
  if (uri.startsWith('file://') && /\.(?:avif|bmp|gif|heic|heif|jpe?g|png|tiff?|webp)$/i.test(uri)) {
    await savePhotoToLibraryAsync(uri);
    return;
  }

  // Older library attachments can be stored with a generic .original extension.
  const image = await ImageManipulator.manipulate(uri).renderAsync();
  const { uri: jpegUri } = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.95 });
  try {
    await savePhotoToLibraryAsync(jpegUri);
  } finally {
    try {
      const file = new File(jpegUri);
      if (file.exists) file.delete();
    } catch {
      // The generated copy can also be reclaimed with the app cache.
    }
  }
}
