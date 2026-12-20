import { useCallback, useEffect, useRef, useState } from 'react';

import {
  DEFAULT_FAST_INPUT_SETTINGS, loadFastInputSettings, placeText, saveFastInputSettings,
  type FastInputSettings, type PinnedPart,
} from '@/lib/fastInputLayout';
import { loadFastInputSpace, QUICK_INPUT_SPACE_KEY } from '@/lib/fastInputSpacing';

/**
 * ⚡ 快速輸入（施工日報、建立 PDF 的照片說明、自訂表單、AI 語音備忘錄）沿用「快速輸入」頁的預設值設定：
 * 選項之間加空格、日期的連接符號、固定排列順序、日期列收起。
 * 每次打開都重新讀取，在「快速輸入」頁改了設定，這裡就跟著變。
 * （待辦事項和相機回報有自己的設定，不用這個。）
 */
export function useQuickInputPrefs(active = true) {
  const [spaced, setSpaced] = useState(true);
  const [layout, setLayout] = useState<FastInputSettings>(DEFAULT_FAST_INPUT_SETTINGS);
  /** 固定排列的項目目前排在開頭的哪幾段 */
  const parts = useRef<PinnedPart[]>([]);

  useEffect(() => {
    if (!active) return;
    parts.current = [];
    let alive = true;
    void Promise.all([loadFastInputSpace(QUICK_INPUT_SPACE_KEY), loadFastInputSettings()]).then(([nextSpaced, nextLayout]) => {
      if (!alive) return;
      setSpaced(nextSpaced);
      setLayout(nextLayout);
    });
    return () => { alive = false; };
  }, [active]);

  /** 把點的選項放進文字：照設定加不加空格，固定的項目排在最前面 */
  const place = useCallback((text: string, phrase: string, source?: string) => {
    const next = placeText(text, text ? parts.current : [], phrase, source, layout.pinned, spaced);
    parts.current = next.parts;
    return next.text;
  }, [layout.pinned, spaced]);

  /** 日期列收起或展開，和「快速輸入」頁同一個設定 */
  const setDateCollapsed = useCallback((dateCollapsed: boolean) => {
    setLayout(current => {
      const next = { ...current, dateCollapsed };
      void saveFastInputSettings(next).catch(() => {});
      return next;
    });
  }, []);

  return {
    spaced,
    place,
    /** 直接傳給 FastInputPanel */
    panelProps: {
      dateSeparator: layout.dateSeparator,
      dateCollapsed: layout.dateCollapsed,
      onDateCollapsedChange: setDateCollapsed,
    },
  };
}
