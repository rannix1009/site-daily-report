/**
 * 快速輸入：與【相機回報】共用月曆、表單欄位標題／選項、預設值設定系統
 * 底部改為拼湊文字 + 複製／傳 LINE（無拍照）
 */
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  Linking,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { SitePresetsSettingsModal } from '@/components/site/SitePresetsSettingsModal';
import { formatRocDate, getLocalDateString } from '@/lib/dateUtils';
import { AppTheme } from '@/constants/app-theme';
import {
  BUILDING_LAST_KEY,
  DEFAULT_FLOOR_KEY,
  FLOOR_LAST_KEY,
  PROJECT_NAME_KEY,
  REMEMBER_FLOOR_KEY,
  loadLastFloor,
  loadSiteInputPrefs,
  type SiteInputPrefs,
} from '@/lib/siteInputPrefs';
import {
  addEmbedTypeCode,
  categoryIsShown,
  formatEmbedType,
  getAllQuickTagCategories,
  getBuildingItemsAll,
  getByRole,
  getEmbedTypeCategory,
  getEmbedTypeCodes,
  getProjectItemsAll,
  removeEmbedTypeCode,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import {
  clampNum,
  MaterialCodeKind,
  UnitDir,
  UNIT_DIR_LABEL,
  UNIT_DIRS,
} from '@/lib/materialTypes';

type EmbedFormPrefix = 'MJ' | 'PMJ';

const MATERIAL_CODE_META: Record<
  MaterialCodeKind,
  { label: string; prefix: string; max: number }
> = {
  embed: { label: '預埋件', prefix: 'M', max: 144 },
  secondary: { label: '二次件', prefix: 'L', max: 144 },
  /** 單元每一方位序號上限 50（TC1-N13-01~TC1-N13-50） */
  unit: { label: '單元', prefix: 'TC1', max: 50 },
};

const UNIT_SEQ_MAX = 50;
const FLOOR_MAX = 50;

const pad2 = (n: number) => n.toString().padStart(2, '0');
const pad3 = (n: number) => n.toString().padStart(3, '0');

const formatMLRange = (prefix: 'M' | 'L', start: number, end: number): string => {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (a === b) return `${prefix}${pad3(a)}`;
  return `${prefix}${pad3(a)}~${prefix}${pad3(b)}`;
};

const formatUnitCodes = (dirs: UnitDir[], floor: number, startNum: number, endNum: number): string => {
  const a = Math.min(startNum, endNum);
  const b = Math.max(startNum, endNum);
  const parts: string[] = [];
  for (const d of dirs) {
    if (a === b) {
      parts.push(`TC1-${d}${floor}-${pad2(a)}`);
    } else {
      parts.push(`TC1-${d}${floor}-${pad2(a)}~TC1-${d}${floor}-${pad2(b)}`);
    }
  }
  return parts.join(' ');
};

const CodeStepper = memo(function CodeStepper({
  label,
  value,
  min,
  max,
  formatDisplay,
  onDelta,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  formatDisplay: (n: number) => string;
  onDelta: (d: number) => void;
  onCommit: (v: number) => void;
}) {
  const [local, setLocal] = useState(value);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) setLocal(value);
  }, [value, dragging]);

  const shown = clampNum(dragging ? local : value, min, max);

  return (
    <View style={styles.codeStepperBlock}>
      <View style={styles.codeStepperTop}>
        <Text style={styles.codeMiniLabel}>{label}</Text>
        <Text style={styles.codeValueText}>{formatDisplay(shown)}</Text>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(-10)}>
          <Text style={styles.codeStepBtnText}>-10</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(-1)}>
          <Text style={styles.codeStepBtnText}>-1</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(1)}>
          <Text style={styles.codeStepBtnText}>+1</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(10)}>
          <Text style={styles.codeStepBtnText}>+10</Text>
        </TouchableOpacity>
      </View>
      <Slider
        style={styles.codeSlider}
        minimumValue={min}
        maximumValue={max}
        step={1}
        value={shown}
        onValueChange={(v) => {
          setDragging(true);
          setLocal(Math.round(v));
        }}
        onSlidingComplete={(v) => {
          const n = Math.round(v);
          setLocal(n);
          setDragging(false);
          onCommit(n);
        }}
        minimumTrackTintColor={AppTheme.accentSoft}
        maximumTrackTintColor={AppTheme.border}
        thumbTintColor={AppTheme.accentSoft}
      />
    </View>
  );
});

export type FastInputPanelProps = {
  siteCategories: SitePresetCategory[];
  onAppend: (text: string) => void;
  reportDate: string;
  onSelectDate: (iso: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
  onToggleCategory?: (catId: string) => void;
  /** 更新詞庫分類（埋件代碼加入／刪除等） */
  onUpdateCategories?: (next: SitePresetCategory[]) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
  currentText?: string;
};

export function FastInputPanel({
  siteCategories,
  onAppend,
  reportDate,
  onSelectDate,
  projectName,
  onSelectProject,
  onToggleCategory,
  onUpdateCategories,
  defaultFloor = '12',
  rememberLastFloor = true,
  currentText,
}: FastInputPanelProps) {
  const bottomInset = useIosBottomInset(8);
  
  const lastActionRef = useRef<'date' | 'other'>('other');
  const lastDateYearRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentText) {
      lastActionRef.current = 'other';
      lastDateYearRef.current = null;
    }
  }, [currentText]);

  const wrappedOnAppend = useCallback((val: string) => {
    lastActionRef.current = 'other';
    onAppend(val);
  }, [onAppend]);

  const todayStr = useMemo(() => getLocalDateString(new Date()), []);

    /** 樓層起號（單號時只用這個） */
  const [floorNumber, setFloorNumber] = useState('');
  /** 樓層迄號（區間模式） */
  const [floorEnd, setFloorEnd] = useState('');
  /** 樓層：單號｜區間 */
  const [floorRangeMode, setFloorRangeMode] = useState<'single' | 'range'>('single');
      const [currentBuilding, setCurrentBuilding] = useState('');
  const [codeKind, setCodeKind] = useState<MaterialCodeKind>('embed');
  const [codeRangeMode, setCodeRangeMode] = useState<'single' | 'range'>('single');
  const [mlStart, setMlStart] = useState(1);
  const [mlEnd, setMlEnd] = useState(1);
  const [unitDir, setUnitDir] = useState<UnitDir>('N');
  const [unitStart, setUnitStart] = useState(1);
  const [unitEnd, setUnitEnd] = useState(1);
      const hydratedRef = useRef(false);
  const lastPresetLoadRef = useRef(0);
    /** 含已隱藏分類的選項（標題永遠顯示，只收合下方項目） */
  const projectPresets = useMemo(() => getProjectItemsAll(siteCategories), [siteCategories]);
  const buildingPresets = useMemo(() => getBuildingItemsAll(siteCategories), [siteCategories]);
  const projectCat = useMemo(() => getByRole(siteCategories, 'project'), [siteCategories]);
  const buildingCat = useMemo(() => getByRole(siteCategories, 'building'), [siteCategories]);
  const floorCat = useMemo(
    () => siteCategories.find((c) => c.kind === 'floor' || c.id === 'floor'),
    [siteCategories]
  );
  const quickTagCategories = useMemo(
    () => getAllQuickTagCategories(siteCategories),
    [siteCategories]
  );

  /** 材料編號非詞庫分類，用本機收合狀態 */
  const [materialBodyShown, setMaterialBodyShown] = useState(true);
  const [progressNum, setProgressNum] = useState(1);
  const [progressTotal, setProgressTotal] = useState(152);
  const [progressBodyShown, setProgressBodyShown] = useState(true);
  /** MJ / PMJ 各自獨立的自訂代碼輸入 */
  const [customMjCode, setCustomMjCode] = useState('');
  const [customPmjCode, setCustomPmjCode] = useState('');

  const mjCat = useMemo(() => getEmbedTypeCategory(siteCategories, 'MJ'), [siteCategories]);
  const pmjCat = useMemo(() => getEmbedTypeCategory(siteCategories, 'PMJ'), [siteCategories]);
  const mjCodes = useMemo(() => getEmbedTypeCodes(siteCategories, 'MJ'), [siteCategories]);
  const pmjCodes = useMemo(() => getEmbedTypeCodes(siteCategories, 'PMJ'), [siteCategories]);

  const isCatBodyShown = (cat: SitePresetCategory | undefined) => categoryIsShown(cat);

  const handleWriteEmbed = useCallback(
    (prefix: EmbedFormPrefix, raw: string) => {
      const full = formatEmbedType(prefix, raw);
      if (!full) return;
      wrappedOnAppend(full);
    },
    [wrappedOnAppend]
  );

  const handleAddEmbedCode = useCallback(
    (prefix: EmbedFormPrefix, raw: string, clear: () => void) => {
      if (!onUpdateCategories) {
        Alert.alert('無法儲存', '目前無法更新埋件清單，請至右上角設定新增');
        return;
      }
      const code = raw.trim();
      if (!code) return;
      const next = addEmbedTypeCode(siteCategories, prefix, code);
      onUpdateCategories(next);
      clear();
    },
    [onUpdateCategories, siteCategories]
  );

  const handleRemoveEmbedCode = useCallback(
    (prefix: EmbedFormPrefix, code: string) => {
      if (!onUpdateCategories) return;
      Alert.alert(
        '移除代碼',
        `確定從 ${prefix}- 清單移除「${code}」？`,
        [
          { text: '取消', style: 'cancel' },
          {
            text: '移除',
            style: 'destructive',
            onPress: () => {
              onUpdateCategories(removeEmbedTypeCode(siteCategories, prefix, code));
            },
          },
        ],
        { cancelable: true }
      );
    },
    [onUpdateCategories, siteCategories]
  );

  const toggleCategoryBody = useCallback((catId: string) => {
    if (onToggleCategory) onToggleCategory(catId);
  }, [onToggleCategory]);

  const selectProject = (name: string) => {
    onSelectProject(name);
  };

  /** 自由拼湊：直接附加文字，不強制棟別前綴（減少多餘字串處理、避免誤改內容） */
  const appendPhraseAlways = useCallback(
    (phrase: string) => {
      const p = phrase.trim();
      if (!p) return;
      wrappedOnAppend(p);
    },
    [onAppend]
  );

  const appendToText = (value: string) => {
    // 詞庫標籤：同一詞不重複疊加
    wrappedOnAppend(value); return;
    if (words.includes(value)) return;
    appendPhraseAlways(value);
  };

  const appendPhrase = (phrase: string) => {
    const p = phrase.trim();
    if (!p) return;
    wrappedOnAppend(p); return;
    appendPhraseAlways(p);
  };

  /** 樓層寫入字串：單號 12F；區間 12F~24F */
  const floorWritePhrase = useMemo(() => {
    const s = parseInt(floorNumber, 10);
    if (isNaN(s) || s < 1) return '';
    const start = clampNum(s, 1, 50);
    if (floorRangeMode === 'single') return `${start}F`;
    const e = parseInt(floorEnd || floorNumber, 10);
    if (isNaN(e) || e < 1) return `${start}F`;
    const end = clampNum(e, 1, 50);
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    if (a === b) return `${a}F`;
    return `${a}F~${b}F`;
  }, [floorNumber, floorEnd, floorRangeMode]);

  /** 樓層數字（CodeStepper 用） */
  const floorStartNum = clampNum(parseInt(floorNumber || '1', 10) || 1, 1, FLOOR_MAX);
  const floorEndNum = clampNum(parseInt(floorEnd || floorNumber || '1', 10) || 1, 1, FLOOR_MAX);

  /** 只改樓層狀態，不自動寫入輸入框；與材料編號同用 CodeStepper 即時顯示 */
  const setFloorStartOnly = (raw: string | number) => {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
    if (isNaN(n) || n < 1) {
      setFloorNumber('');
      return;
    }
    const clamped = clampNum(n, 1, FLOOR_MAX);
    setFloorNumber(String(clamped));
    if (floorRangeMode === 'single') setFloorEnd(String(clamped));
  };

  const setFloorEndOnly = (raw: string | number) => {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
    if (isNaN(n) || n < 1) {
      setFloorEnd('');
      return;
    }
    setFloorEnd(String(clampNum(n, 1, FLOOR_MAX)));
  };

  const nudgeFloorStart = (delta: number) => {
    setFloorStartOnly(clampNum(floorStartNum + delta, 1, FLOOR_MAX));
  };
  const nudgeFloorEnd = (delta: number) => {
    setFloorEndOnly(clampNum(floorEndNum + delta, 1, FLOOR_MAX));
  };

  const setFloorRangeModeSafe = (mode: 'single' | 'range') => {
    setFloorRangeMode(mode);
    if (mode === 'range') {
      setFloorEnd(floorNumber || floorEnd || '1');
    }
  };

  /** 點選日曆：寫入民國年日期（115.7.19），可重複點選多次 */
  const handleSelectDate = (iso: string) => {
    onSelectDate(iso);
    const roc = formatRocDate(iso);
    const parts = roc.split('.');
    
    if (lastActionRef.current === 'date' && parts.length === 3 && parts[0] === lastDateYearRef.current) {
      onAppend(`${parts[1]}.${parts[2]}`);
    } else {
      onAppend(roc);
    }
    
    lastActionRef.current = 'date';
    if (parts.length === 3) {
      lastDateYearRef.current = parts[0];
    } else {
      lastDateYearRef.current = null;
    }
  };

  /** 把目前樓層（單號 12F／區間 12F~24F）附加到輸入框 */
  const handleWriteFloor = () => {
    if (!floorWritePhrase) {
      Alert.alert('請先設定樓層', '選擇單號或區間後再按「寫入」');
      return;
    }
    appendPhrase(floorWritePhrase);
  };

  /**
   * 棟別：按下即寫入輸入框，可重複點選多次
   * （不走棟別前綴邏輯，避免變成 C1-C1）
   */
  const selectBuilding = (building: string) => {
    setCurrentBuilding(building);
    wrappedOnAppend(building);
  };

  const materialCodePreview = useMemo(() => {
    if (codeKind === 'embed' || codeKind === 'secondary') {
      const meta = MATERIAL_CODE_META[codeKind];
      const s = clampNum(mlStart, 1, meta.max);
      const e = codeRangeMode === 'single' ? s : clampNum(mlEnd, 1, meta.max);
      return formatMLRange(meta.prefix as 'M' | 'L', s, e);
    }
    const floor = parseInt(floorNumber, 10);
    if (isNaN(floor) || floor < 1) return '';
    const s = clampNum(unitStart, 1, UNIT_SEQ_MAX);
    const e = codeRangeMode === 'single' ? s : clampNum(unitEnd, 1, UNIT_SEQ_MAX);
    return formatUnitCodes([unitDir], floor, s, e);
  }, [codeKind, codeRangeMode, mlStart, mlEnd, unitDir, unitStart, unitEnd, floorNumber]);

  const setCodeRangeModeSafe = (mode: 'single' | 'range') => {
    setCodeRangeMode(mode);
    if (mode === 'range') {
      setMlEnd(mlStart);
      setUnitEnd(unitStart);
    }
  };

  const nudgeMlStart = (delta: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    setMlStart((v) => {
      const next = clampNum(v + delta, 1, max);
      if (codeRangeMode === 'single') setMlEnd(next);
      return next;
    });
  };
  const setMlStartSafe = (v: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    const next = clampNum(v, 1, max);
    setMlStart(next);
    if (codeRangeMode === 'single') setMlEnd(next);
  };
  const nudgeMlEnd = (delta: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    setMlEnd((v) => clampNum(v + delta, 1, max));
  };
  const nudgeUnitStart = (delta: number) => {
    setUnitStart((v) => {
      const next = clampNum(v + delta, 1, UNIT_SEQ_MAX);
      if (codeRangeMode === 'single') setUnitEnd(next);
      return next;
    });
  };
  const setUnitStartSafe = (v: number) => {
    const next = clampNum(v, 1, UNIT_SEQ_MAX);
    setUnitStart(next);
    if (codeRangeMode === 'single') setUnitEnd(next);
  };
  const nudgeUnitEnd = (delta: number) => setUnitEnd((v) => clampNum(v + delta, 1, UNIT_SEQ_MAX));

  const handleWriteMaterialCode = () => {
    if (!materialCodePreview) {
      if (codeKind === 'unit' && !floorNumber) {
        Alert.alert('請先設定樓層', '單元編號需要樓層（例如 TC1-N13-05）');
        return;
      }
      Alert.alert('編號無效', '請檢查起迄與方位');
      return;
    }
    appendPhrase(materialCodePreview);
  };

  // 開頁載入：詞庫 + 與相機回報相同的偏好

  

  // 偏好防抖寫入：內容沒變不寫檔，減少閒置／重繪時的 I/O
  



  return (
    <View style={{ flex: 1, backgroundColor: AppTheme.bg }}>
      <ReportDateStrip
        selectedDate={reportDate}
        onSelectDate={handleSelectDate}
        closeCalendarOnSelect={false}
        footerText=""
      />

        <ScrollView
          style={styles.content}
          showsVerticalScrollIndicator={false}
          keyboardDismissMode="on-drag"
          keyboardShouldPersistTaps="handled"
          removeClippedSubviews={Platform.OS === 'android'}
        >
          <View style={styles.flowBlock}>
            {/* 專案名稱：標題常駐 + 右側眼睛；隱藏只收合下方按鈕 */}
            {projectCat && (
              <View style={styles.sectionBlock}>
                <View style={styles.fieldLabelRow}>
                  <Text style={styles.fieldLabelInline}>{projectCat.title || '專案名稱'}</Text>
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => toggleCategoryBody(projectCat.id)}
                    accessibilityLabel={isCatBodyShown(projectCat) ? '收合專案選項' : '展開專案選項'}
                  >
                    <Ionicons
                      name={isCatBodyShown(projectCat) ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={isCatBodyShown(projectCat) ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                  </TouchableOpacity>
                </View>
                {isCatBodyShown(projectCat) && (
                  <View style={styles.chipRow}>
                    {projectPresets.length === 0 ? (
                      <Text style={styles.floorHint}>尚無選項，請至設定新增</Text>
                    ) : (
                      projectPresets.map((name) => {
                        const active = projectName === name;
                        return (
                          <TouchableOpacity
                            key={name}
                            style={[styles.presetButton, active && styles.presetButtonActive]}
                            onPress={() => selectProject(name)}
                          >
                            <Text
                              style={[
                                styles.presetButtonText,
                                active && styles.presetButtonTextActive,
                              ]}
                            >
                              {name}
                            </Text>
                          </TouchableOpacity>
                        );
                      })
                    )}
                  </View>
                )}
              </View>
            )}

            {buildingCat && (
              <View style={styles.sectionBlock}>
                <View style={styles.fieldLabelRow}>
                  <Text style={styles.fieldLabelInline}>{buildingCat.title || '棟別'}</Text>
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => toggleCategoryBody(buildingCat.id)}
                    accessibilityLabel={isCatBodyShown(buildingCat) ? '收合棟別選項' : '展開棟別選項'}
                  >
                    <Ionicons
                      name={isCatBodyShown(buildingCat) ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={isCatBodyShown(buildingCat) ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                  </TouchableOpacity>
                </View>
                {isCatBodyShown(buildingCat) && (
                  <View style={styles.chipRow}>
                    {buildingPresets.length === 0 ? (
                      <Text style={styles.floorHint}>尚無選項，請至設定新增</Text>
                    ) : (
                      buildingPresets.map((building) => (
                        <TouchableOpacity
                          key={building}
                          style={[
                            styles.presetButton,
                            currentBuilding === building && styles.presetButtonActive,
                          ]}
                          onPress={() => selectBuilding(building)}
                        >
                          <Text
                            style={[
                              styles.presetButtonText,
                              currentBuilding === building && styles.presetButtonTextActive,
                            ]}
                          >
                            {building}
                          </Text>
                        </TouchableOpacity>
                      ))
                    )}
                  </View>
                )}
              </View>
            )}

            {/* 樓層：標題 + 寫入 + 眼睛 */}
            {(() => {
              const floorBodyShown = floorCat ? isCatBodyShown(floorCat) : true;
              return (
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>{floorCat?.title || '樓層'}</Text>
                <View style={styles.titleRightActions}>
                  {floorBodyShown && (
                    <TouchableOpacity
                      style={[styles.titleWriteBtn, !floorWritePhrase && styles.titleWriteBtnDisabled]}
                      onPress={handleWriteFloor}
                      disabled={!floorWritePhrase}
                    >
                      <Text style={styles.titleWriteBtnText}>寫入</Text>
                    </TouchableOpacity>
                  )}
                  {floorCat && (
                    <TouchableOpacity
                      style={styles.sectionEyeBtn}
                      onPress={() => toggleCategoryBody(floorCat.id)}
                      accessibilityLabel={floorBodyShown ? '收合樓層控件' : '展開樓層控件'}
                    >
                      <Ionicons
                        name={floorBodyShown ? 'eye-outline' : 'eye-off-outline'}
                        size={20}
                        color={floorBodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                      />
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              {floorBodyShown && (
                <>
                  <View style={styles.codeModeRow}>
                    <TouchableOpacity
                      style={[
                        styles.codeModeChip,
                        floorRangeMode === 'single' && styles.codeModeChipActive,
                      ]}
                      onPress={() => setFloorRangeModeSafe('single')}
                    >
                      <Text
                        style={[
                          styles.codeModeChipText,
                          floorRangeMode === 'single' && styles.codeModeChipTextActive,
                        ]}
                      >
                        單號
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.codeModeChip,
                        floorRangeMode === 'range' && styles.codeModeChipActive,
                      ]}
                      onPress={() => setFloorRangeModeSafe('range')}
                    >
                      <Text
                        style={[
                          styles.codeModeChipText,
                          floorRangeMode === 'range' && styles.codeModeChipTextActive,
                        ]}
                      >
                        區間
                      </Text>
                    </TouchableOpacity>
                  </View>
                  <CodeStepper
                    label={floorRangeMode === 'single' ? '樓' : '起'}
                    value={floorStartNum}
                    min={1}
                    max={FLOOR_MAX}
                    formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`}
                    onDelta={nudgeFloorStart}
                    onCommit={(v) => setFloorStartOnly(v)}
                  />
                  {floorRangeMode === 'range' && (
                    <CodeStepper
                      label="迄"
                      value={floorEndNum}
                      min={1}
                      max={FLOOR_MAX}
                      formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`}
                      onDelta={nudgeFloorEnd}
                      onCommit={(v) => setFloorEndOnly(v)}
                    />
                  )}
                </>
              )}
            </View>
              );
            })()}

            {/* 材料編號：本機收合（非詞庫分類） */}
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>材料編號</Text>
                <View style={styles.titleRightActions}>
                  {materialBodyShown && (
                    <TouchableOpacity
                      style={[
                        styles.titleWriteBtn,
                        !materialCodePreview && styles.titleWriteBtnDisabled,
                      ]}
                      onPress={handleWriteMaterialCode}
                      disabled={!materialCodePreview}
                    >
                      <Text style={styles.titleWriteBtnText}>寫入</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => setMaterialBodyShown((v) => !v)}
                    accessibilityLabel={materialBodyShown ? '收合材料編號' : '展開材料編號'}
                  >
                    <Ionicons
                      name={materialBodyShown ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={materialBodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                  </TouchableOpacity>
                </View>
              </View>
              {materialBodyShown && (
                <>
                  <View style={styles.codeKindRow}>
                    {(['embed', 'secondary', 'unit'] as MaterialCodeKind[]).map((k) => {
                      const active = codeKind === k;
                      return (
                        <TouchableOpacity
                          key={k}
                          style={[styles.codeKindChip, active && styles.codeKindChipActive]}
                          onPress={() => setCodeKind(k)}
                        >
                          <Text
                            style={[
                              styles.codeKindChipText,
                              active && styles.codeKindChipTextActive,
                            ]}
                          >
                            {MATERIAL_CODE_META[k].label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <View style={styles.codeModeRow}>
                    <TouchableOpacity
                      style={[
                        styles.codeModeChip,
                        codeRangeMode === 'single' && styles.codeModeChipActive,
                      ]}
                      onPress={() => setCodeRangeModeSafe('single')}
                    >
                      <Text
                        style={[
                          styles.codeModeChipText,
                          codeRangeMode === 'single' && styles.codeModeChipTextActive,
                        ]}
                      >
                        單號
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={[
                        styles.codeModeChip,
                        codeRangeMode === 'range' && styles.codeModeChipActive,
                      ]}
                      onPress={() => setCodeRangeModeSafe('range')}
                    >
                      <Text
                        style={[
                          styles.codeModeChipText,
                          codeRangeMode === 'range' && styles.codeModeChipTextActive,
                        ]}
                      >
                        區間
                      </Text>
                    </TouchableOpacity>
                  </View>

                  {(codeKind === 'embed' || codeKind === 'secondary') && (
                    <View style={styles.codeControls}>
                      <CodeStepper
                        label={codeRangeMode === 'single' ? '編號' : '起'}
                        value={mlStart}
                        min={1}
                        max={MATERIAL_CODE_META[codeKind].max}
                        formatDisplay={(n) =>
                          `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                        }
                        onDelta={nudgeMlStart}
                        onCommit={setMlStartSafe}
                      />
                      {codeRangeMode === 'range' && (
                        <CodeStepper
                          label="迄"
                          value={mlEnd}
                          min={1}
                          max={MATERIAL_CODE_META[codeKind].max}
                          formatDisplay={(n) =>
                            `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                          }
                          onDelta={nudgeMlEnd}
                          onCommit={(v) =>
                            setMlEnd(clampNum(v, 1, MATERIAL_CODE_META[codeKind].max))
                          }
                        />
                      )}
                    </View>
                  )}

                  {codeKind === 'unit' && (
                    <View style={styles.codeControls}>
                      <View style={styles.unitDirRow}>
                        {UNIT_DIRS.map((d) => {
                          const active = unitDir === d;
                          return (
                            <TouchableOpacity
                              key={d}
                              style={[styles.unitDirChip, active && styles.unitDirChipActive]}
                              onPress={() => setUnitDir(d)}
                            >
                              <Text
                                style={[
                                  styles.unitDirChipText,
                                  active && styles.unitDirChipTextActive,
                                ]}
                              >
                                {UNIT_DIR_LABEL[d]}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <CodeStepper
                        label={codeRangeMode === 'single' ? '序號' : '起'}
                        value={clampNum(unitStart, 1, UNIT_SEQ_MAX)}
                        min={1}
                        max={UNIT_SEQ_MAX}
                        formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
                        onDelta={nudgeUnitStart}
                        onCommit={setUnitStartSafe}
                      />
                      {codeRangeMode === 'range' && (
                        <CodeStepper
                          label="迄"
                          value={clampNum(unitEnd, 1, UNIT_SEQ_MAX)}
                          min={1}
                          max={UNIT_SEQ_MAX}
                          formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
                          onDelta={nudgeUnitEnd}
                          onCommit={(v) => setUnitEnd(clampNum(v, 1, UNIT_SEQ_MAX))}
                        />
                      )}
                      {!floorNumber && (
                        <Text style={styles.floorHint}>單元編號需先設定樓層</Text>
                      )}
                    </View>
                  )}
                </>
              )}
            </View>

            {/* MJ- / PMJ- 埋件編號：兩套清單完全獨立，各自可寫入、加入、長按移除 */}
            {(
              [
                {
                  prefix: 'MJ' as const,
                  title: mjCat?.title || 'MJ- 埋件編號',
                  cat: mjCat,
                  codes: mjCodes,
                  custom: customMjCode,
                  setCustom: setCustomMjCode,
                  placeholder: '新增 MJ 代碼（如 80A）',
                },
                {
                  prefix: 'PMJ' as const,
                  title: pmjCat?.title || 'PMJ- 埋件編號',
                  cat: pmjCat,
                  codes: pmjCodes,
                  custom: customPmjCode,
                  setCustom: setCustomPmjCode,
                  placeholder: '新增 PMJ 代碼（如 80A）',
                },
              ] as const
            ).map((block) => {
              const catId = block.cat?.id || (block.prefix === 'MJ' ? 'mjType' : 'pmjType');
              const bodyShown = block.cat ? isCatBodyShown(block.cat) : true;
              return (
                <View key={block.prefix} style={styles.sectionBlock}>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabelInline}>{block.title}</Text>
                    {block.cat && (
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(catId)}
                        accessibilityLabel={bodyShown ? `收合${block.title}` : `展開${block.title}`}
                      >
                        <Ionicons
                          name={bodyShown ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={bodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                  {bodyShown && (
                    <>
                      <View style={styles.embedCustomRow}>
                        <Text style={styles.embedPrefixBadge}>{block.prefix}-</Text>
                        <TextInput
                          style={styles.embedCustomInput}
                          value={block.custom}
                          onChangeText={block.setCustom}
                          placeholder={block.placeholder}
                          placeholderTextColor={AppTheme.textDim}
                          autoCapitalize="characters"
                          autoCorrect={false}
                        />
                        <TouchableOpacity
                          style={[
                            styles.titleWriteBtn,
                            !block.custom.trim() && styles.titleWriteBtnDisabled,
                          ]}
                          onPress={() => {
                            if (!block.custom.trim()) return;
                            handleWriteEmbed(block.prefix, block.custom);
                            block.setCustom('');
                          }}
                          disabled={!block.custom.trim()}
                        >
                          <Text style={styles.titleWriteBtnText}>寫入</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.embedAddBtn,
                            !block.custom.trim() && styles.titleWriteBtnDisabled,
                          ]}
                          onPress={() =>
                            handleAddEmbedCode(block.prefix, block.custom, () =>
                              block.setCustom('')
                            )
                          }
                          disabled={!block.custom.trim()}
                        >
                          <Text style={styles.titleWriteBtnText}>加入</Text>
                        </TouchableOpacity>
                      </View>
                      <View style={styles.chipRow}>
                        {block.codes.map((code) => {
                          const full = formatEmbedType(block.prefix, code);
                          return (
                            <TouchableOpacity
                              key={`${block.prefix}_${code}`}
                              style={styles.presetButton}
                              onPress={() => wrappedOnAppend(full)}
                              onLongPress={() => handleRemoveEmbedCode(block.prefix, code)}
                              delayLongPress={420}
                            >
                              <Text style={styles.presetButtonText}>{full}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={styles.floorHint}>
                        點選寫入 · 「加入」會存進此清單 · 長按可移除
                      </Text>
                    </>
                  )}
                </View>
              );
            })}
          </View>

          <View style={styles.flowDivider} />

          <View style={styles.flowBlock}>
            {/* 完成進度 */}
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>完成進度</Text>
                <View style={styles.titleRightActions}>
                  {progressBodyShown && (
                    <TouchableOpacity
                      style={styles.titleWriteBtn}
                      onPress={() => {
                        const n = progressNum;
                        const t = progressTotal;
                        if (t === 0) {
                          Alert.alert('進度無效', '總數不可為0');
                          return;
                        }
                        const pct = Math.round((n / t) * 100);
                        appendPhrase(`${n}/${t}完成${pct}%`);
                      }}
                    >
                      <Text style={styles.titleWriteBtnText}>寫入</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => setProgressBodyShown((v) => !v)}
                  >
                    <Ionicons
                      name={progressBodyShown ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={progressBodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                  </TouchableOpacity>
                </View>
              </View>
              {progressBodyShown && (
                <View style={{ marginBottom: 12, paddingHorizontal: 12 }}>
                  <CodeStepper
                    label="數量"
                    value={progressNum}
                    min={1}
                    max={152}
                    formatDisplay={(n) => n.toString()}
                    onDelta={(d) => setProgressNum((v) => Math.min(Math.max(v + d, 1), 152))}
                    onCommit={(v) => setProgressNum(v)}
                  />
                  <View style={{ height: 12 }} />
                  <CodeStepper
                    label="總數"
                    value={progressTotal}
                    min={1}
                    max={152}
                    formatDisplay={(n) => n.toString()}
                    onDelta={(d) => setProgressTotal((v) => Math.min(Math.max(v + d, 1), 152))}
                    onCommit={(v) => setProgressTotal(v)}
                  />
                </View>
              )}
            </View>

            {quickTagCategories.length === 0 ? (
              <Text style={styles.floorHint}>尚無標籤，請到右上角設定新增分類</Text>
            ) : (
              quickTagCategories.map((cat) => {
                const bodyShown = isCatBodyShown(cat);
                return (
                  <View key={cat.id} style={styles.tagCategoryBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={bodyShown ? `收合${cat.title}` : `展開${cat.title}`}
                      >
                        <Ionicons
                          name={bodyShown ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={bodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    </View>
                    {bodyShown &&
                      (cat.items.length === 0 ? (
                        <Text style={styles.floorHint}>尚無選項</Text>
                      ) : (
                        <View style={styles.chipRow}>
                          {cat.items.map((item) => (
                            <TouchableOpacity
                              key={`${cat.id}_${item}`}
                              style={[
                                styles.presetButton,
                                cat.color ? { borderColor: cat.color } : null,
                              ]}
                              onPress={() => appendToText(item)}
                            >
                              <Text style={styles.presetButtonText}>{item}</Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      ))}
                  </View>
                );
              })
            )}
          </View>

          <View style={{ height: 24 }} />
        </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: 14, paddingTop: 4 },
  flowBlock: { paddingTop: 4 },
  flowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: AppTheme.border,
    marginVertical: 12,
  },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    marginTop: 8,
    marginBottom: 4,
  },
  sectionBlock: { marginBottom: 2 },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 8,
    marginBottom: 4,
    minHeight: 28,
  },
  fieldLabelInline: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    flex: 1,
  },
  titleRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionEyeBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
  },
  /** 標題列右側寫入：尺寸對齊 -10 小按鈕 */
  titleWriteBtn: {
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  titleWriteBtnDisabled: { opacity: 0.45 },
  titleWriteBtnText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  /** 與 codeStepBtn（-10）同尺寸，一屏可看更多項目 */
  presetButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  presetButtonActive: {
    backgroundColor: 'rgba(168, 115, 61, 0.35)',
    borderColor: AppTheme.accentSoft,
  },
  presetButtonText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  floorInputRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 2 },
  floorInput: {
    width: 44,
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderRadius: 8,
    paddingVertical: 6,
    textAlign: 'center',
    fontSize: 13,
    fontWeight: '700',
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  floorUnitLabel: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700', marginRight: 2 },
  floorMiniLabel: {
    color: AppTheme.textMuted,
    fontSize: 11,
    fontWeight: '700',
    width: 18,
    textAlign: 'center',
  },
  floorAdjustButton: {
    flex: 1,
    backgroundColor: AppTheme.border,
    paddingHorizontal: 6,
    paddingVertical: 6,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  floorAdjustButtonText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  floorSlider: { width: '100%', height: 28, marginBottom: 2 },
  floorHint: { color: AppTheme.textMuted, fontSize: 11, marginTop: 2, marginBottom: 2 },
  codeKindRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  codeKindChip: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
    alignItems: 'center',
  },
  codeKindChipActive: {
    backgroundColor: 'rgba(168, 115, 61, 0.3)',
    borderColor: AppTheme.accentSoft,
  },
  codeKindChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeKindChipTextActive: { color: AppTheme.accentSoft },
  codeModeRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  codeModeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  codeModeChipActive: {
    backgroundColor: 'rgba(168, 115, 61, 0.3)',
    borderColor: AppTheme.accentSoft,
  },
  codeModeChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeModeChipTextActive: { color: AppTheme.accentSoft },
  embedCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
  },
  embedPrefixBadge: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '800',
    minWidth: 36,
  },
  embedCustomInput: {
    flex: 1,
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderColor: AppTheme.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  embedAddBtn: {
    backgroundColor: AppTheme.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  codeControls: { marginBottom: 4 },
  codeStepperBlock: { marginBottom: 4 },
  codeStepperTop: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 0 },
  codeMiniLabel: { color: AppTheme.textMuted, fontSize: 11, fontWeight: '600', width: 24 },
  codeValueText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  codeStepBtn: {
    backgroundColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  codeStepBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  codeSlider: { width: '100%', height: 28 },
  unitDirRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  unitDirChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  unitDirChipActive: {
    backgroundColor: 'rgba(168, 115, 61, 0.3)',
    borderColor: AppTheme.accentSoft,
  },
  unitDirChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  unitDirChipTextActive: { color: AppTheme.accentSoft },
  tagCategoryBlock: { marginBottom: 4 },
  bottomDockedContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  newlineDockBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
  },
  newlineDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  undoDockBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
  },
  undoDockBtnDisabled: {
    opacity: 0.55,
  },
  undoDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  dockedInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 14,
    minHeight: 44,
    maxHeight: 120,
  },
  dockedInput: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 16,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
  },
  sendButton: {
    backgroundColor: AppTheme.accentDeep,
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
