/**
 * 相機回報／快速輸入共用的「開頁偏好」
 * （與全站 sitePresets 詞庫分開存）
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

export type SiteInputPrefs = {
  projectName: string;
  preferredBuilding: string;
  rememberLastFloor: boolean;
  defaultFloor: string;
};

export const PROJECT_NAME_KEY = 'cameraReportProjectName';
export const BUILDING_LAST_KEY = 'cameraReportBuilding';
export const FLOOR_LAST_KEY = 'cameraReportFloor';
export const REMEMBER_FLOOR_KEY = 'cameraReportRememberFloor';
export const DEFAULT_FLOOR_KEY = 'cameraReportDefaultFloor';

export const DEFAULT_SITE_INPUT_PREFS: SiteInputPrefs = {
  projectName: '雙星',
  preferredBuilding: '',
  rememberLastFloor: true,
  defaultFloor: '12',
};

export async function loadSiteInputPrefs(): Promise<SiteInputPrefs> {
  try {
    const [projectName, preferredBuilding, lastFloor, rememberFloor, defaultFloor] =
      await Promise.all([
        AsyncStorage.getItem(PROJECT_NAME_KEY),
        AsyncStorage.getItem(BUILDING_LAST_KEY),
        AsyncStorage.getItem(FLOOR_LAST_KEY),
        AsyncStorage.getItem(REMEMBER_FLOOR_KEY),
        AsyncStorage.getItem(DEFAULT_FLOOR_KEY),
      ]);
    const rememberLastFloor = rememberFloor !== '0';
    return {
      projectName: projectName?.trim() || DEFAULT_SITE_INPUT_PREFS.projectName,
      preferredBuilding: preferredBuilding?.trim() || '',
      rememberLastFloor,
      defaultFloor: defaultFloor?.trim() || DEFAULT_SITE_INPUT_PREFS.defaultFloor,
      // lastFloor 僅在 remember 時由呼叫端決定是否套用（透過 loadLastFloor）
    };
  } catch {
    return { ...DEFAULT_SITE_INPUT_PREFS };
  }
}

export async function loadLastFloor(): Promise<string> {
  try {
    return (await AsyncStorage.getItem(FLOOR_LAST_KEY))?.trim() || '';
  } catch {
    return '';
  }
}

export async function saveSiteInputPrefs(prefs: SiteInputPrefs): Promise<void> {
  await Promise.all([
    AsyncStorage.setItem(PROJECT_NAME_KEY, prefs.projectName.trim() || '雙星'),
    AsyncStorage.setItem(BUILDING_LAST_KEY, prefs.preferredBuilding || ''),
    AsyncStorage.setItem(REMEMBER_FLOOR_KEY, prefs.rememberLastFloor ? '1' : '0'),
    AsyncStorage.setItem(DEFAULT_FLOOR_KEY, (prefs.defaultFloor || '').replace(/\D/g, '')),
  ]);
}

export async function persistRuntimePrefs(input: {
  projectName: string;
  currentBuilding: string;
  floorNumber: string;
  rememberLastFloor: boolean;
}): Promise<void> {
  const tasks: Promise<void>[] = [
    AsyncStorage.setItem(BUILDING_LAST_KEY, input.currentBuilding || ''),
  ];
  if (input.projectName.trim()) {
    tasks.push(AsyncStorage.setItem(PROJECT_NAME_KEY, input.projectName.trim()));
  }
  if (input.rememberLastFloor && input.floorNumber) {
    tasks.push(AsyncStorage.setItem(FLOOR_LAST_KEY, input.floorNumber));
  }
  await Promise.all(tasks);
}
