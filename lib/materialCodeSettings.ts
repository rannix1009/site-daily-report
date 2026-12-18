import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  cloneDefaultCodeMaterials,
  CODE_DIRS,
  codeUsesDir,
  codeUsesFloor,
  materialCodeRange,
  materialCodeText,
  normalizeCodeMaterials,
  type CodeDir,
  type CodeMaterial,
} from './materialCodeFormat';

/**
 * 「材料編號」的材料清單存在手機裡（資料備份會一起帶走）。
 * 相機回報、快速輸入（還有其他頁的快速輸入）都讀同一份，在設定改了以後，開著的頁面會馬上更新。
 */
export const MATERIAL_CODE_SETTINGS_KEY = 'site-daily-report.material-code-materials.v1';

let cache: CodeMaterial[] | null = null;
let loading: Promise<CodeMaterial[]> | null = null;
const listeners = new Set<(list: CodeMaterial[]) => void>();

export function loadCodeMaterials(): Promise<CodeMaterial[]> {
  if (cache) return Promise.resolve(cache);
  loading ??= AsyncStorage.getItem(MATERIAL_CODE_SETTINGS_KEY)
    .then((raw) => {
      let parsed: unknown = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { /* 壞掉就用原本的 */ }
      cache = parsed ? normalizeCodeMaterials(parsed) : cloneDefaultCodeMaterials();
      return cache;
    })
    .catch(() => {
      cache = cloneDefaultCodeMaterials();
      return cache;
    })
    .finally(() => { loading = null; });
  return loading;
}

export async function saveCodeMaterials(list: CodeMaterial[]) {
  const next = normalizeCodeMaterials(list);
  cache = next;
  listeners.forEach((listener) => listener(next));
  await AsyncStorage.setItem(MATERIAL_CODE_SETTINGS_KEY, JSON.stringify(next));
  return next;
}

/** 目前的材料清單（設定改了會跟著更新） */
export function useCodeMaterials(): CodeMaterial[] {
  const [list, setList] = useState<CodeMaterial[]>(() => cache ?? cloneDefaultCodeMaterials());
  useEffect(() => {
    let active = true;
    listeners.add(setList);
    loadCodeMaterials().then((loaded) => { if (active) setList(loaded); }).catch(() => {});
    return () => {
      active = false;
      listeners.delete(setList);
    };
  }, []);
  return list;
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/**
 * 「材料編號」項目的選擇狀態：選哪種材料、單號／區間、起迄號碼、方位。
 * floor：目前選好的樓層（格式裡有 {樓層} 時會用到）。
 */
export function useMaterialCodePicker(floor: number | null) {
  const materials = useCodeMaterials();
  const [materialId, setMaterialId] = useState(() => materials[0]?.id ?? '');
  const material = materials.find((item) => item.id === materialId) ?? materials[0];
  const [rangeMode, setRangeModeState] = useState<'single' | 'range'>('single');
  const [rawStart, setRawStart] = useState(1);
  const [rawEnd, setRawEnd] = useState(1);
  const [dir, setDir] = useState<CodeDir>(CODE_DIRS[0]);

  const max = material?.max ?? 1;
  const start = clamp(rawStart, 1, max);
  const end = clamp(rawEnd, 1, max);
  const context = useMemo(() => ({ floor, dir }), [floor, dir]);

  const setStart = useCallback((value: number) => {
    const next = clamp(Math.round(value), 1, max);
    setRawStart(next);
    if (rangeMode === 'single') setRawEnd(next);
  }, [max, rangeMode]);
  const setEnd = useCallback((value: number) => setRawEnd(clamp(Math.round(value), 1, max)), [max]);
  const setRangeMode = useCallback((mode: 'single' | 'range') => {
    setRangeModeState(mode);
    // 切到區間時「迄」先等於「起」，不會亂跳
    if (mode === 'range') setRawEnd(start);
  }, [start]);

  /** 滑桿上顯示的樣子：完整編號；還沒選樓層時只顯示號碼 */
  const display = useCallback((n: number) => {
    if (!material) return String(n);
    const value = clamp(Math.round(n), 1, max);
    return materialCodeText(material, value, context) || String(value).padStart(material.digits, '0');
  }, [material, max, context]);

  const preview = material ? materialCodeRange(material, start, rangeMode === 'single' ? start : end, context) : '';
  return {
    materials,
    material,
    select: setMaterialId,
    rangeMode,
    setRangeMode,
    start,
    end,
    setStart,
    setEnd,
    max,
    dir,
    setDir,
    usesDir: material ? codeUsesDir(material.format) : false,
    /** 格式要樓層，但還沒選樓層 */
    missingFloor: material ? codeUsesFloor(material.format) && !(floor && floor > 0) : false,
    display,
    preview,
  };
}
