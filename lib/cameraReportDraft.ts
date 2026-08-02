import AsyncStorage from '@react-native-async-storage/async-storage';

export const CAMERA_REPORT_DRAFT_KEY = 'cameraReportDraft_v1';

/**
 * 相機回報草稿：只存文字欄位，不存照片
 * （舊版 draft 若含 photos 會被忽略）
 */
export type CameraReportDraft = {
  version: 1;
  updatedAt: number;
  reportDate: string;
  projectName: string;
  floorNumber: string;
  floorWorkItem: string;
  currentBuilding: string;
};

/** 是否有值得保留的文字草稿 */
export function isMeaningfulDraft(input: {
  floorWorkItem: string;
  currentBuilding?: string;
  floorNumber?: string;
}): boolean {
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
}): CameraReportDraft {
  return {
    version: 1,
    updatedAt: Date.now(),
    reportDate: input.reportDate,
    projectName: input.projectName,
    floorNumber: input.floorNumber,
    floorWorkItem: input.floorWorkItem,
    currentBuilding: input.currentBuilding,
  };
}

export async function loadCameraReportDraft(): Promise<CameraReportDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(CAMERA_REPORT_DRAFT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CameraReportDraft & { photos?: unknown };
    if (!parsed || parsed.version !== 1) return null;
    // 忽略舊版 photos 欄位
    if (!isMeaningfulDraft(parsed)) {
      await clearCameraReportDraft();
      return null;
    }
    return {
      version: 1,
      updatedAt: parsed.updatedAt || Date.now(),
      reportDate: parsed.reportDate || '',
      projectName: parsed.projectName || '',
      floorNumber: parsed.floorNumber || '',
      floorWorkItem: parsed.floorWorkItem || '',
      currentBuilding: parsed.currentBuilding || '',
    };
  } catch (e) {
    console.log('讀取相機回報草稿失敗', e);
    return null;
  }
}

export async function saveCameraReportDraft(draft: CameraReportDraft): Promise<void> {
  // 明確只寫文字欄位
  const textOnly: CameraReportDraft = {
    version: 1,
    updatedAt: draft.updatedAt || Date.now(),
    reportDate: draft.reportDate || '',
    projectName: draft.projectName || '',
    floorNumber: draft.floorNumber || '',
    floorWorkItem: draft.floorWorkItem || '',
    currentBuilding: draft.currentBuilding || '',
  };
  await AsyncStorage.setItem(CAMERA_REPORT_DRAFT_KEY, JSON.stringify(textOnly));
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
