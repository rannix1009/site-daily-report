import { File } from 'expo-file-system';
import { currentMediaUri, persistMediaFile } from './persistentFiles';
import type { PhotoEditorResult, PhotoEditorState, PhotoEditorStateMap } from './photoEditorTypes';

type Album = 'todoPhotos' | 'voiceLogPhotos' | 'materialIssuePhotos';

export async function persistPhotoEditorResult(result: PhotoEditorResult, folder: Album, prefix: string) {
  const { uri, baseUri, ...metadata } = result;
  const savedUri = await persistMediaFile(uri, folder, prefix);
  const base = baseUri === uri ? savedUri : await persistMediaFile(baseUri, folder, prefix);
  return { uri: savedUri, editorState: { ...metadata, baseUri: base } };
}

export function removePhotoEditorState(states: PhotoEditorStateMap | undefined, uri: string) {
  const next = { ...states };
  delete next[uri];
  return next;
}

export function replacePhotoEditorState(states: PhotoEditorStateMap | undefined, oldUri: string, uri: string, state: PhotoEditorState) {
  return { ...removePhotoEditorState(states, oldUri), [uri]: state };
}

export async function repairStoredPhotoReferences(
  photos: string[] | undefined, states: PhotoEditorStateMap | undefined, folder: Album, prefix: string,
) {
  const photoEditorStates = { ...states };
  const missingUris: string[] = [];
  let changed = false;
  async function repair(uri: string) {
    if (!uri.startsWith('file://')) return uri;
    const current = currentMediaUri(uri);
    if (!new File(current).exists) {
      missingUris.push(uri);
      return uri;
    }
    if (current.includes('/Library/Caches/') || current.includes('/cache/') || current.includes('/tmp/')) {
      return persistMediaFile(current, folder, prefix);
    }
    return current;
  }
  const photoUris: string[] = [];
  for (const oldUri of photos ?? []) {
    const uri = await repair(oldUri);
    photoUris.push(uri);
    const state = states?.[oldUri];
    if (state) {
      const baseUri = state.baseUri === oldUri ? uri : await repair(state.baseUri);
      if (uri !== oldUri) delete photoEditorStates[oldUri];
      photoEditorStates[uri] = { ...state, baseUri };
      changed ||= baseUri !== state.baseUri;
    }
    changed ||= oldUri !== uri;
  }
  return { photoUris, photoEditorStates, missingUris, changed };
}
