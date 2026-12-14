import type { PhotoEditorAnnotation } from '@/components/photo/PhotoEditorModal';
import type { StampAppearance, StampPosition } from './photoStampPrefs';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { currentMediaUri } from './persistentFiles';

export const CAMERA_REPORT_DRAFT_KEY = 'cameraReportDraft_v1';

export type CameraReportDraftPhoto = {
  id: string;
  uri: string;
  rawUri: string;
  text: string;
  width: number;
  height: number;
  savedToAlbum: boolean;
  editorAnnotations?: PhotoEditorAnnotation[];
  reportStamp?: { text: string; position: StampPosition; appearance: StampAppearance };
  reportDate?: string;
  projectName?: string;
  libraryPhotoId?: string;
};

export type CameraReportDraft = {
  version: 1;
  updatedAt: number;
  reportDate: string;
  projectName: string;
  floorNumber: string;
  floorWorkItem: string;
  currentBuilding: string;
  photos: CameraReportDraftPhoto[];
};

/** 是否有值得保留的文字草稿 */
export function isMeaningfulDraft(input: {
  floorWorkItem: string;
  currentBuilding?: string;
  floorNumber?: string;
  photos?: CameraReportDraftPhoto[];
}): boolean {
  if (input.photos?.length) return true;
  if (input.floorWorkItem.trim().length > 0) return true;
  // 僅棟別前綴（如 C1-）也算有在編輯
  if ((input.currentBuilding || '').trim().length > 0) return true;
  return false;
}

export function buildDraftPayload(input: {
  reportDate: string;
  projectName: string;
  floorNumber: string;
  floorWorkItem: string;
  currentBuilding: string;
  photos: CameraReportDraftPhoto[];
}): CameraReportDraft {
  return {
    version: 1,
    updatedAt: Date.now(),
    reportDate: input.reportDate,
    projectName: input.projectName,
    floorNumber: input.floorNumber,
    floorWorkItem: input.floorWorkItem,
    currentBuilding: input.currentBuilding,
    photos: input.photos,
  };
}

export async function loadCameraReportDraft(): Promise<CameraReportDraft | null> {
  const raw = await AsyncStorage.getItem(CAMERA_REPORT_DRAFT_KEY);
  if (raw === null) return null;
  const parsed = JSON.parse(raw) as CameraReportDraft;
  if (parsed?.version !== 1 || typeof parsed.floorWorkItem !== 'string' ||
      (parsed.photos !== undefined && !Array.isArray(parsed.photos))) {
    throw new Error('相機草稿格式無法辨識');
  }
  const photos = (parsed.photos ?? []).map(photo => {
    if (!photo || typeof photo.uri !== 'string' || !photo.uri) throw new Error('相機草稿的照片格式無法辨識');
    return { ...photo, uri: currentMediaUri(photo.uri), rawUri: currentMediaUri(photo.rawUri || photo.uri) };
  });
  return { ...parsed, photos };
}

export async function saveCameraReportDraft(draft: CameraReportDraft): Promise<void> {
  await AsyncStorage.setItem(CAMERA_REPORT_DRAFT_KEY, JSON.stringify(draft));
}

export async function clearCameraReportDraft(): Promise<void> {
  await AsyncStorage.removeItem(CAMERA_REPORT_DRAFT_KEY);
}

export function formatDraftTime(ts: number): string {
  const d = new Date(ts);
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${m}/${day} ${hh}:${mm}`;
}
