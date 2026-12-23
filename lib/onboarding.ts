import AsyncStorage from '@react-native-async-storage/async-storage';

import { REPORT_PREFIX } from './daily-report/storage';
import siteStorage, { projects, currentSite, changeProject } from './projectStorage';
import { PROJECT_NAME_KEY } from './siteInputPrefs';
import { DEFAULT_ITEMS, loadSitePresets, saveSitePresets, type SitePresetCategory } from './sitePresets';
import { TODO_STORAGE_KEY } from './todoStorage';
import { VOICE_LOGS_STORAGE_KEY } from './voiceLogStorage';

/**
 * 新手引導：第一次打開 App 時問工程類別、專案名稱和棟別，
 * 把內建的範例詞（雙星、C1、預埋件…）換成使用者自己的工地。
 */
export const ONBOARDING_KEY = 'site-daily-report.onboarding.v1';

export type Trade = 'curtain' | 'general' | 'mep' | 'interior' | 'other';
export type TradePreset = { label: string; detail: string; workTypes: string[]; materials: string[]; template: string };

export const TRADES: Record<Trade, TradePreset> = {
  curtain: { label: '帷幕／鋁窗', detail: '預埋件、單元板、打膠試水', workTypes: [...DEFAULT_ITEMS.workType],
    materials: [...DEFAULT_ITEMS.material], template: '專業分包商施工日報' },
  general: { label: '營造／土建', detail: '鋼筋、模板、混凝土', workTypes: ['放樣', '鋼筋', '模板', '混凝土澆置', '拆模', '查驗', '清潔'],
    materials: ['鋼筋', '混凝土', '模板', '鋼構'], template: '營造工程綜合日報' },
  mep: { label: '機電／消防', detail: '配管、配線、設備安裝', workTypes: ['放樣', '配管', '配線', '設備安裝', '測試', '查驗'],
    materials: ['管材', '線材', '設備', '配件'], template: '營造工程綜合日報' },
  interior: { label: '裝修／室內', detail: '隔間、天花、油漆', workTypes: ['放樣', '隔間', '天花', '油漆', '地坪', '查驗', '清潔'],
    materials: ['板材', '五金', '塗料', '磁磚'], template: '專業分包商施工日報' },
  other: { label: '其他工程', detail: '之後可以自己新增常用詞', workTypes: ['放樣', '施作', '運輸', '到料', '查驗', '清潔'],
    materials: ['材料', '設備'], template: '專業分包商施工日報' },
};

export type OnboardingAnswers = { trade: Trade; projectName: string; buildings: string[] };

/** 「A棟、B棟 C棟」→ ['A棟', 'B棟', 'C棟'] */
export function splitBuildings(text: string) {
  return [...new Set(text.split(/[\s,，、;；/]+/).map(item => item.trim()).filter(Boolean))].slice(0, 30);
}

const sameItems = (items: readonly string[], defaults: readonly string[] = []) =>
  items.length === defaults.length && items.every((item, index) => item === defaults[index]);

/** 把引導的回答套進常用詞：只換掉還是預設值的分類，使用者自己改過的不動 */
export function applyOnboardingToPresets(categories: SitePresetCategory[], answers: OnboardingAnswers): SitePresetCategory[] {
  const trade = TRADES[answers.trade];
  const projectName = answers.projectName.trim();
  return categories.map(category => {
    const items = category.items;
    switch (category.role) {
      case 'project': {
        if (!projectName) return category;
        const own = items.filter(item => !DEFAULT_ITEMS.project.includes(item) && item !== projectName);
        return { ...category, items: [projectName, ...own], itemSystems: undefined };
      }
      case 'building':
        if (!answers.buildings.length) return sameItems(items, DEFAULT_ITEMS.building) ? { ...category, items: [], itemSystems: undefined } : category;
        return { ...category, itemSystems: undefined,
          items: sameItems(items, DEFAULT_ITEMS.building) ? answers.buildings : [...new Set([...answers.buildings, ...items])] };
      case 'area':
        return sameItems(items, DEFAULT_ITEMS.area) ? { ...category, items: [], itemSystems: undefined } : category;
      case 'material':
        return sameItems(items, DEFAULT_ITEMS.material) ? { ...category, items: trade.materials, itemSystems: undefined } : category;
      case 'workType':
        return sameItems(items, DEFAULT_ITEMS.workType) ? { ...category, items: trade.workTypes, itemSystems: undefined } : category;
      default:
        return category;
    }
  });
}

export async function applyOnboarding(answers: OnboardingAnswers) {
  const categories = applyOnboardingToPresets(await loadSitePresets(), answers);
  await saveSitePresets(categories);
  if (answers.projectName.trim()) {
    await siteStorage.setItem(PROJECT_NAME_KEY, answers.projectName.trim());
    if (projects().sites.length === 1 && currentSite().name === '我的工地')
      await changeProject({ type: 'rename', id: currentSite().id, name: answers.projectName.trim().slice(0, 60) });
  }
  await markOnboardingDone('done');
}

export async function markOnboardingDone(state: 'done' | 'skipped' | 'existing' = 'done') {
  await AsyncStorage.setItem(ONBOARDING_KEY, JSON.stringify({ state, at: Date.now() })).catch(() => {});
}

/** 已經在用的人（有日報、待辦、備忘錄、材料或專案名稱）不必再看引導 */
export function hasExistingData(keys: readonly string[]) {
  const used = new Set([TODO_STORAGE_KEY, VOICE_LOGS_STORAGE_KEY, PROJECT_NAME_KEY, 'curtainWallMaterials', 'materialControlGenericItemsV1']);
  return keys.some(key => used.has(key) || key.startsWith(REPORT_PREFIX));
}

let checked = false;
/** 這次打開 App 要不要顯示新手引導（每次打開最多檢查一次） */
export async function shouldShowOnboarding() {
  if (checked) return false;
  checked = true;
  try {
    if (await AsyncStorage.getItem(ONBOARDING_KEY)) return false;
    if (hasExistingData(await AsyncStorage.getAllKeys())) {
      await markOnboardingDone('existing');
      return false;
    }
    return true;
  } catch {
    return false;
  }
}
