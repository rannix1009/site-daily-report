import { SitePresetItemChoices } from '@/components/site/SitePresetItemFields';
import { siteOptionBorder, siteOptionGroup, siteOptionControl } from '@/components/site/siteOptionBorders';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
/**
 * 快速輸入：與【相機回報】共用月曆、工地詞庫（全站共用的項目與選項）
 * 底部改為拼湊文字 + 複製／傳 LINE（無拍照）
 *
 * editable（快速輸入頁）：每個項目左邊的 ≡ 長按可拖曳排序，名稱右邊可直接加入選項，
 * 非必要項目有垃圾桶可刪除，長按選項可刪除該選項。其他頁的快速輸入只用來點選。
 */
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { getLocalDateString } from '@/lib/dateUtils';
import { DATE_SOURCE, formatFastInputDate } from '@/lib/fastInputLayout';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex } from '@/constants/app-theme';
import {
  categoryIsShown,
  createCustomCategory,
  getBuildingItemsAll,
  getProjectItemsAll,
  isEmbedTypeCategory,
  isRequiredCategory,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import type { DragRowPosition } from '@/lib/sitePresetOrder';
import {
  clampNum,
  MaterialCodeKind,
  UnitDir,
  UNIT_DIR_LABEL,
  UNIT_DIRS,
} from '@/lib/materialTypes';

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
const PROGRESS_MAX = 152;

const pad2 = (n: number) => n.toString().padStart(2, '0');
const pad3 = (n: number) => n.toString().padStart(3, '0');
const timeText = (hour: number, minute: number) => `${pad2(hour)}:${pad2(minute)}`;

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

/** 刪除前確認（網頁版 Alert 沒有按鈕，改用瀏覽器的確認視窗） */
function confirmAction(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: '取消', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ], { cancelable: true });
}
function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}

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
        {[-10, -1, 1, 10].map((step) => (
          <TouchableOpacity key={step} style={styles.codeStepBtn} onPress={() => onDelta(step)}
            accessibilityRole="button" accessibilityLabel={`${label} ${step > 0 ? '加' : '減'} ${Math.abs(step)}`}>
            <Text style={styles.codeStepBtnText}>{step > 0 ? `+${step}` : step}</Text>
          </TouchableOpacity>
        ))}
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
        maximumTrackTintColor={AppThemeHex.border}
        thumbTintColor={AppTheme.accentSoft}
      />
    </View>
  );
});

/** 單號／區間切換 */
function RangeModeChips({ mode, onChange }: { mode: 'single' | 'range'; onChange: (mode: 'single' | 'range') => void }) {
  return (
    <View style={styles.codeModeRow}>
      {(['single', 'range'] as const).map((value) => (
        <TouchableOpacity key={value} style={[styles.codeModeChip, mode === value && styles.codeModeChipActive]}
          onPress={() => onChange(value)} accessibilityRole="button" accessibilityState={{ selected: mode === value }}>
          <Text style={[styles.codeModeChipText, mode === value && styles.codeModeChipTextActive]}>
            {value === 'single' ? '單號' : '區間'}
          </Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

/** 標題列右側的小按鈕（寫入、現在時間…） */
function TitleButton({ label, onPress, disabled, accessibilityLabel }: {
  label: string; onPress: () => void; disabled?: boolean; accessibilityLabel?: string;
}) {
  return (
    <TouchableOpacity style={[styles.titleWriteBtn, disabled && styles.titleWriteBtnDisabled]} onPress={onPress}
      disabled={disabled} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}>
      <Text style={styles.titleWriteBtnText}>{label}</Text>
    </TouchableOpacity>
  );
}

export type FastInputPanelProps = {
  siteCategories: SitePresetCategory[];
  /** source：這段文字來自哪個項目（分類 id，日期為 'date'），快速輸入頁用來排固定位置 */
  onAppend: (text: string, source?: string) => void;
  reportDate?: string;
  onSelectDate?: (iso: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
  onToggleCategory?: (catId: string) => void;
  /** 更新詞庫分類（加入／刪除選項、排序、刪除項目） */
  onUpdateCategories?: (next: SitePresetCategory[]) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
  currentText?: string;
  /** 快速輸入頁：在畫面上直接排序、加入選項、刪除項目 */
  editable?: boolean;
  /** 日期的連接符號，預設「.」（115.12.17） */
  dateSeparator?: string;
  /** 上方日期列是否收起（由外部記住） */
  dateCollapsed?: boolean;
  onDateCollapsedChange?: (collapsed: boolean) => void;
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
  currentText,
  editable = false,
  dateSeparator = '.',
  dateCollapsed,
  onDateCollapsedChange,
}: FastInputPanelProps) {
  const lastActionRef = useRef<'date' | 'other'>('other');
  const lastDateYearRef = useRef<string | null>(null);

  useEffect(() => {
    if (!currentText) {
      lastActionRef.current = 'other';
      lastDateYearRef.current = null;
    }
  }, [currentText]);

  const write = useCallback((value: string, source?: string) => {
    const text = value.trim();
    if (!text) return;
    lastActionRef.current = 'other';
    onAppend(text, source);
  }, [onAppend]);

  const [insertDate, setInsertDate] = useState(() => getLocalDateString(new Date()));

  /** 樓層起號（單號時只用這個）；一開始就有值，「寫入」不會是灰的 */
  const [floorNumber, setFloorNumber] = useState(() =>
    String(clampNum(parseInt(defaultFloor, 10) || 1, 1, FLOOR_MAX)));
  /** 樓層迄號（區間模式） */
  const [floorEnd, setFloorEnd] = useState(floorNumber);
  const [floorRangeMode, setFloorRangeMode] = useState<'single' | 'range'>('single');
  const [currentBuilding, setCurrentBuilding] = useState('');
  const [codeKind, setCodeKind] = useState<MaterialCodeKind>('embed');
  const [codeRangeMode, setCodeRangeMode] = useState<'single' | 'range'>('single');
  const [mlStart, setMlStart] = useState(1);
  const [mlEnd, setMlEnd] = useState(1);
  const [unitDir, setUnitDir] = useState<UnitDir>('N');
  const [unitStart, setUnitStart] = useState(1);
  const [unitEnd, setUnitEnd] = useState(1);
  const [progressNum, setProgressNum] = useState(1);
  const [progressTotal, setProgressTotal] = useState(PROGRESS_MAX);
  const [timeHour, setTimeHour] = useState(() => new Date().getHours());
  const [timeMinute, setTimeMinute] = useState(() => new Date().getMinutes());
  /** 各項目名稱右邊「新增選項」輸入框的內容 */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** 正在「修改／刪除」選項的項目（一次一個） */
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 修改中的選項文字（第幾個 → 文字）；用 ref 讓「完成」和離開輸入框不會重複存 */
  const itemDraftsRef = useRef<Record<number, string>>({});
  const [, setDraftTick] = useState(0);
  /** 剛刪除的選項，可按「復原」放回去 */
  const [removed, setRemoved] = useState<{ catId: string; item: string; index: number;
    system: NonNullable<SitePresetCategory['itemSystems']>[number] } | null>(null);
  const [newCategory, setNewCategory] = useState('');

  const projectPresets = useMemo(() => getProjectItemsAll(siteCategories), [siteCategories]);
  const buildingPresets = useMemo(() => getBuildingItemsAll(siteCategories), [siteCategories]);
  /** MJ- / PMJ- 埋件編號不在快速輸入顯示（相機回報仍保留） */
  const shownCategories = useMemo(
    () => sortCategories(siteCategories).filter((c) => !isEmbedTypeCategory(c)), [siteCategories]);

  // ── 拖曳排序（editable）──
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const rowPositions = useSharedValue<DragRowPosition[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onScroll = useAnimatedScrollHandler({ onScroll: (event) => { scrollOffset.value = event.contentOffset.y; } });

  const update = useCallback((next: SitePresetCategory[]) => onUpdateCategories?.(next), [onUpdateCategories]);

  /** 在畫面上的順序移動；隱藏的 MJ／PMJ 留在原本的相對位置 */
  const moveCategory = useCallback((from: number, to: number) => {
    const all = sortCategories(siteCategories);
    const source = shownCategories[from];
    const target = shownCategories[to];
    if (!source || !target) return;
    const next = all.filter((c) => c.id !== source.id);
    const at = next.findIndex((c) => c.id === target.id);
    next.splice(from < to ? at + 1 : at, 0, source);
    update(next.map((c, order) => ({ ...c, order })));
  }, [shownCategories, siteCategories, update]);

  const addItem = (cat: SitePresetCategory) => {
    const text = (drafts[cat.id] || '').trim();
    if (!text) return;
    if (cat.items.includes(text)) {
      notify('已經有這個選項', `「${cat.title}」裡已經有「${text}」了。`);
      return;
    }
    update(siteCategories.map((c) => c.id !== cat.id ? c : {
      ...c, items: [...c.items, text],
      itemSystems: c.itemSystems ? [...c.items.map((_, i) => c.itemSystems?.[i] ?? null), null] : undefined,
    }));
    setDrafts((prev) => ({ ...prev, [cat.id]: '' }));
  };

  const setItemDraft = (index: number, text: string) => {
    itemDraftsRef.current = { ...itemDraftsRef.current, [index]: text };
    setDraftTick((tick) => tick + 1);
  };

  /**
   * 把修改中的文字存起來，需要時再刪掉第 removeIndex 個選項（一次寫回，不會互相蓋掉）。
   * 空白或和其他選項重複的修改不會存，並跳出說明。
   */
  const saveItems = (cat: SitePresetCategory, removeIndex?: number) => {
    const pending = itemDraftsRef.current;
    itemDraftsRef.current = {};
    setDraftTick((tick) => tick + 1);
    const items = [...cat.items];
    let problem = '';
    let renamedProject: string | null = null;
    for (const [key, text] of Object.entries(pending)) {
      const index = Number(key);
      const value = text.trim();
      const original = cat.items[index];
      if (original === undefined || value === original) continue;
      if (!value) { problem = '選項不能是空白的，已改回原本的文字。要刪除選項，請按右邊的垃圾桶。'; continue; }
      if (items.some((other, i) => i !== index && other === value)) {
        problem = `「${cat.title}」裡已經有「${value}」了，已改回原本的文字。`;
        continue;
      }
      items[index] = value;
      if (cat.role === 'project' && projectName === original) renamedProject = value;
    }
    const systems = cat.itemSystems ? cat.items.map((_, i) => cat.itemSystems?.[i] ?? null) : undefined;
    const changed = removeIndex !== undefined || items.some((item, i) => item !== cat.items[i]);
    if (changed) {
      const keep = (_: unknown, i: number) => i !== removeIndex;
      update(siteCategories.map((c) => c.id !== cat.id ? c : {
        ...c, items: items.filter(keep), itemSystems: systems?.filter(keep),
      }));
    }
    if (renamedProject) onSelectProject(renamedProject);
    if (problem) notify('沒有存這個修改', problem);
    return items;
  };

  const startEditing = (cat: SitePresetCategory) => {
    const current = editingId ? siteCategories.find((c) => c.id === editingId) : undefined;
    if (current && current.id !== cat.id) saveItems(current);
    itemDraftsRef.current = {};
    setRemoved(null);
    setEditingId(cat.id);
  };

  const finishEditing = (cat: SitePresetCategory) => {
    saveItems(cat);
    setRemoved(null);
    setEditingId(null);
  };

  /** 直接刪除，下面會出現「復原」可以放回去 */
  const removeItem = (cat: SitePresetCategory, index: number) => {
    const items = saveItems(cat, index);
    setRemoved({ catId: cat.id, item: items[index], index, system: cat.itemSystems?.[index] ?? null });
  };

  const undoRemove = (cat: SitePresetCategory) => {
    if (!removed || removed.catId !== cat.id) return;
    if (cat.items.includes(removed.item)) {
      notify('不用復原', `「${cat.title}」裡已經有「${removed.item}」了。`);
      setRemoved(null);
      return;
    }
    const at = Math.min(removed.index, cat.items.length);
    const items = [...cat.items];
    items.splice(at, 0, removed.item);
    const systems = cat.itemSystems || removed.system
      ? cat.items.map((_, i) => cat.itemSystems?.[i] ?? null) : undefined;
    systems?.splice(at, 0, removed.system ?? null);
    update(siteCategories.map((c) => c.id !== cat.id ? c : { ...c, items, itemSystems: systems }));
    setRemoved(null);
  };

  const removeCategory = (cat: SitePresetCategory) => {
    const count = cat.items.length;
    confirmAction(`刪除「${cat.title}」`,
      (count ? `裡面的 ${count} 個選項會一起刪除。` : '') + '這是全站共用的項目，相機回報、待辦等頁面也會一起移除。',
      '刪除', () => update(siteCategories.filter((c) => c.id !== cat.id)));
  };

  const addCategory = () => {
    const title = newCategory.trim();
    if (!title) return;
    if (siteCategories.some((c) => c.title === title)) {
      notify('已經有這個項目', `已經有「${title}」了，請換一個名稱。`);
      return;
    }
    const order = siteCategories.reduce((max, c) => Math.max(max, c.order), -1) + 1;
    update([...siteCategories, { ...createCustomCategory(title), order }]);
    setNewCategory('');
  };

  /** 樓層寫入字串：單號 12F；區間 12F~24F */
  const floorWritePhrase = useMemo(() => {
    const s = parseInt(floorNumber, 10);
    if (isNaN(s) || s < 1) return '';
    const start = clampNum(s, 1, FLOOR_MAX);
    if (floorRangeMode === 'single') return `${start}F`;
    const e = parseInt(floorEnd || floorNumber, 10);
    if (isNaN(e) || e < 1) return `${start}F`;
    const end = clampNum(e, 1, FLOOR_MAX);
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    if (a === b) return `${a}F`;
    return `${a}F~${b}F`;
  }, [floorNumber, floorEnd, floorRangeMode]);

  const floorStartNum = clampNum(parseInt(floorNumber || '1', 10) || 1, 1, FLOOR_MAX);
  const floorEndNum = clampNum(parseInt(floorEnd || floorNumber || '1', 10) || 1, 1, FLOOR_MAX);

  const setFloorStartOnly = (n: number) => {
    const clamped = clampNum(n, 1, FLOOR_MAX);
    setFloorNumber(String(clamped));
    if (floorRangeMode === 'single') setFloorEnd(String(clamped));
  };
  const setFloorEndOnly = (n: number) => setFloorEnd(String(clampNum(n, 1, FLOOR_MAX)));
  const setFloorRangeModeSafe = (mode: 'single' | 'range') => {
    setFloorRangeMode(mode);
    if (mode === 'range') setFloorEnd(floorNumber || floorEnd || '1');
  };

  /** 點選日曆：寫入民國年日期（115.7.19，連接符號可在設定改），連續點同一年只寫月日 */
  const handleSelectDate = (iso: string) => {
    if (onSelectDate) onSelectDate(iso);
    else setInsertDate(iso);
    const year = iso.split('-')[0];
    const sameYear = lastActionRef.current === 'date' && lastDateYearRef.current === year;
    onAppend(formatFastInputDate(iso, dateSeparator, sameYear), DATE_SOURCE);
    lastActionRef.current = 'date';
    lastDateYearRef.current = year;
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
  const mlMax = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
  const setMlStartSafe = (v: number) => {
    const next = clampNum(v, 1, mlMax);
    setMlStart(next);
    if (codeRangeMode === 'single') setMlEnd(next);
  };
  const setUnitStartSafe = (v: number) => {
    const next = clampNum(v, 1, UNIT_SEQ_MAX);
    setUnitStart(next);
    if (codeRangeMode === 'single') setUnitEnd(next);
  };

  const writeProgress = (source: string) => {
    if (progressTotal === 0) {
      notify('進度無效', '總數不可為 0');
      return;
    }
    const pct = Math.round((progressNum / progressTotal) * 100);
    write(`${progressNum}/${progressTotal}完成${pct}%`, source);
  };

  const writeNow = (source: string) => {
    const now = new Date();
    setTimeHour(now.getHours());
    setTimeMinute(now.getMinutes());
    write(timeText(now.getHours(), now.getMinutes()), source);
  };

  /** 標題右側：各項目的寫入等按鈕 */
  const titleActions = (cat: SitePresetCategory, shown: boolean) => {
    if (!shown) return null;
    if (cat.kind === 'floor') return <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title}`}
      onPress={() => write(floorWritePhrase, cat.id)} disabled={!floorWritePhrase} />;
    if (cat.kind === 'materialCode') return <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title}`}
      disabled={!materialCodePreview} onPress={() => {
        if (!materialCodePreview) {
          notify(codeKind === 'unit' ? '請先設定樓層' : '編號無效',
            codeKind === 'unit' ? '單元編號需要樓層（例如 TC1-N13-05）' : '請檢查起迄與方位');
          return;
        }
        write(materialCodePreview, cat.id);
      }} />;
    if (cat.kind === 'progress') return <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title}`}
      onPress={() => writeProgress(cat.id)} />;
    if (cat.kind === 'time') return <>
      <TitleButton label="現在時間" onPress={() => writeNow(cat.id)} accessibilityLabel="寫入現在時間" />
      <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title} ${timeText(timeHour, timeMinute)}`}
        onPress={() => write(timeText(timeHour, timeMinute), cat.id)} />
    </>;
    return null;
  };

  const chip = (label: string, active: boolean, onPress: () => void, onLongPress?: () => void) => (
    <TouchableOpacity key={label} style={[styles.presetButton, active && styles.presetButtonActive]} onPress={onPress}
      onLongPress={onLongPress} delayLongPress={420} accessibilityRole="button" accessibilityState={{ selected: active }}
      accessibilityHint={onLongPress ? '長按可修改或刪除選項' : undefined}>
      <Text style={[styles.presetButtonText, active && styles.presetButtonTextActive]}>{label}</Text>
    </TouchableOpacity>
  );

  /** ＋ 右邊的筆圖示：打開「修改／刪除」；打開中再按一次就完成 */
  const editIconBtn = (cat: SitePresetCategory, shown: boolean) => {
    const editing = editingId === cat.id;
    const empty = cat.items.length === 0 && !editing;
    return (
      <TouchableOpacity style={[styles.addBtn, editing && styles.editIconActive, empty && styles.titleWriteBtnDisabled]}
        disabled={empty} onPress={() => {
          if (editing) { finishEditing(cat); return; }
          startEditing(cat);
          // 項目被收合時，順便打開才看得到修改畫面
          if (!shown && onToggleCategory) onToggleCategory(cat.id);
        }} accessibilityRole="button"
        accessibilityLabel={editing ? `完成修改${cat.title}的選項` : `修改或刪除${cat.title}的選項`}
        accessibilityState={{ disabled: empty, selected: editing }}>
        <Ionicons name={editing ? 'checkmark' : 'create-outline'} size={18}
          color={editing ? AppTheme.textOnPrimary : AppTheme.textSecondary} />
      </TouchableOpacity>
    );
  };

  /** 修改／刪除選項：每個選項一行，直接改文字，右邊垃圾桶刪除 */
  const itemEditor = (cat: SitePresetCategory) => (
    <View style={[styles.editBox, cat.color ? { borderColor: cat.color } : null]}>
      <View style={styles.editHead}>
        <Text style={styles.editTitle}>修改選項</Text>
        <Text style={styles.editHint}>點文字直接修改，按垃圾桶刪除</Text>
      </View>
      {cat.items.length === 0 && <Text style={styles.floorHint}>目前沒有選項，在上面的「新增選項」輸入後按 ＋ 加入</Text>}
      {cat.items.map((item, index) => (
        <View key={`${index}-${item}`} style={styles.editRow}>
          <Text style={styles.editNumber}>{index + 1}</Text>
          <TextInput style={[styles.addInput, styles.editInput]} value={itemDraftsRef.current[index] ?? item}
            onChangeText={(text) => setItemDraft(index, text)} onBlur={() => saveItems(cat)}
            onSubmitEditing={() => saveItems(cat)} returnKeyType="done" maxLength={40} selectTextOnFocus={false}
            accessibilityLabel={`修改選項 ${item}`} />
          <TouchableOpacity style={styles.iconBtn} onPress={() => removeItem(cat, index)} accessibilityRole="button"
            accessibilityLabel={`刪除選項 ${item}`}>
            <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
          </TouchableOpacity>
        </View>
      ))}
      {removed?.catId === cat.id && (
        <View style={styles.undoRow}>
          <Text style={styles.undoText} numberOfLines={1}>已刪除「{removed.item}」</Text>
          <TouchableOpacity style={styles.undoBtn} onPress={() => undoRemove(cat)} accessibilityRole="button"
            accessibilityLabel={`復原 ${removed.item}`}>
            <Ionicons name="arrow-undo" size={14} color={AppTheme.accent} />
            <Text style={styles.titleWriteBtnText}>復原</Text>
          </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity style={styles.editDone} onPress={() => finishEditing(cat)} accessibilityRole="button"
        accessibilityLabel={`完成修改${cat.title}的選項`}>
        <Text style={styles.editDoneText}>完成</Text>
      </TouchableOpacity>
    </View>
  );

  /** 各項目的內容 */
  const body = (cat: SitePresetCategory) => {
    if (editable && editingId === cat.id && cat.kind === 'preset') return itemEditor(cat);
    const openEditor = editable ? () => startEditing(cat) : undefined;
    if (cat.role === 'project') return (
      <View style={styles.chipRow}>
        {projectPresets.length === 0 ? <Text style={styles.floorHint}>尚無選項，在名稱右邊輸入後按 ＋ 加入</Text>
          : projectPresets.map((name) => chip(name, projectName === name, () => onSelectProject(name), openEditor))}
      </View>
    );
    if (cat.role === 'building') return (
      <View style={styles.chipRow}>
        {buildingPresets.length === 0 ? <Text style={styles.floorHint}>尚無選項，在名稱右邊輸入後按 ＋ 加入</Text>
          : buildingPresets.map((building) => chip(building, currentBuilding === building, () => {
            setCurrentBuilding(building);
            write(building, cat.id);
          }, openEditor))}
      </View>
    );
    if (cat.kind === 'floor') return (
      <>
        <RangeModeChips mode={floorRangeMode} onChange={setFloorRangeModeSafe} />
        <CodeStepper label={floorRangeMode === 'single' ? '樓' : '起'} value={floorStartNum} min={1} max={FLOOR_MAX}
          formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`} onDelta={(d) => setFloorStartOnly(floorStartNum + d)}
          onCommit={setFloorStartOnly} />
        {floorRangeMode === 'range' && (
          <CodeStepper label="迄" value={floorEndNum} min={1} max={FLOOR_MAX}
            formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`} onDelta={(d) => setFloorEndOnly(floorEndNum + d)}
            onCommit={setFloorEndOnly} />
        )}
      </>
    );
    if (cat.kind === 'time') return (
      <>
        <CodeStepper label="時" value={timeHour} min={0} max={23} formatDisplay={(n) => `${pad2(n)} 時`}
          onDelta={(d) => setTimeHour((v) => clampNum(v + d, 0, 23))} onCommit={setTimeHour} />
        <CodeStepper label="分" value={timeMinute} min={0} max={59} formatDisplay={(n) => `${pad2(n)} 分`}
          onDelta={(d) => setTimeMinute((v) => clampNum(v + d, 0, 59))} onCommit={setTimeMinute} />
        <Text style={styles.floorHint}>「寫入」會寫入 {timeText(timeHour, timeMinute)}；「現在時間」直接寫入此刻的時間</Text>
      </>
    );
    if (cat.kind === 'progress') return (
      <>
        <CodeStepper label="數量" value={progressNum} min={1} max={PROGRESS_MAX} formatDisplay={(n) => n.toString()}
          onDelta={(d) => setProgressNum((v) => clampNum(v + d, 1, PROGRESS_MAX))} onCommit={setProgressNum} />
        <CodeStepper label="總數" value={progressTotal} min={1} max={PROGRESS_MAX} formatDisplay={(n) => n.toString()}
          onDelta={(d) => setProgressTotal((v) => clampNum(v + d, 1, PROGRESS_MAX))} onCommit={setProgressTotal} />
      </>
    );
    if (cat.kind === 'materialCode') return (
      <>
        <View style={styles.codeKindRow}>
          {(['embed', 'secondary', 'unit'] as MaterialCodeKind[]).map((k) => {
            const active = codeKind === k;
            return (
              <TouchableOpacity key={k} style={[styles.codeKindChip, active && styles.codeKindChipActive]}
                onPress={() => setCodeKind(k)} accessibilityRole="button" accessibilityState={{ selected: active }}>
                <Text style={[styles.codeKindChipText, active && styles.codeKindChipTextActive]}>
                  {MATERIAL_CODE_META[k].label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <RangeModeChips mode={codeRangeMode} onChange={setCodeRangeModeSafe} />
        {(codeKind === 'embed' || codeKind === 'secondary') && (
          <View style={styles.codeControls}>
            <CodeStepper label={codeRangeMode === 'single' ? '編號' : '起'} value={mlStart} min={1} max={mlMax}
              formatDisplay={(n) => `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`}
              onDelta={(d) => setMlStartSafe(mlStart + d)} onCommit={setMlStartSafe} />
            {codeRangeMode === 'range' && (
              <CodeStepper label="迄" value={mlEnd} min={1} max={mlMax}
                formatDisplay={(n) => `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`}
                onDelta={(d) => setMlEnd((v) => clampNum(v + d, 1, mlMax))}
                onCommit={(v) => setMlEnd(clampNum(v, 1, mlMax))} />
            )}
          </View>
        )}
        {codeKind === 'unit' && (
          <View style={styles.codeControls}>
            <View style={styles.unitDirRow}>
              {UNIT_DIRS.map((d) => {
                const active = unitDir === d;
                return (
                  <TouchableOpacity key={d} style={[styles.unitDirChip, active && styles.unitDirChipActive]}
                    onPress={() => setUnitDir(d)} accessibilityRole="button" accessibilityState={{ selected: active }}>
                    <Text style={[styles.unitDirChipText, active && styles.unitDirChipTextActive]}>{UNIT_DIR_LABEL[d]}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <CodeStepper label={codeRangeMode === 'single' ? '序號' : '起'} value={clampNum(unitStart, 1, UNIT_SEQ_MAX)}
              min={1} max={UNIT_SEQ_MAX} formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
              onDelta={(d) => setUnitStartSafe(unitStart + d)} onCommit={setUnitStartSafe} />
            {codeRangeMode === 'range' && (
              <CodeStepper label="迄" value={clampNum(unitEnd, 1, UNIT_SEQ_MAX)} min={1} max={UNIT_SEQ_MAX}
                formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
                onDelta={(d) => setUnitEnd((v) => clampNum(v + d, 1, UNIT_SEQ_MAX))}
                onCommit={(v) => setUnitEnd(clampNum(v, 1, UNIT_SEQ_MAX))} />
            )}
          </View>
        )}
      </>
    );
    return <SitePresetItemChoices category={cat} onAppend={(text) => write(text, cat.id)} onEdit={openEditor} />;
  };

  /** 標題列：（≡ 由拖曳列提供）名稱、新增選項框、寫入等按鈕、顯示／收合、刪除 */
  const header = (cat: SitePresetCategory, shown: boolean) => {
    const takesItems = cat.kind === 'preset';
    const draft = drafts[cat.id] || '';
    return (
      <>
        <Text style={[styles.fieldLabelInline, editable && takesItems ? styles.fieldLabelFit : styles.fieldLabelGrow]}
          numberOfLines={1}>
          {cat.title}
        </Text>
        {editable && takesItems && (
          <View style={styles.addBox}>
            <TextInput style={styles.addInput} value={draft} placeholder="新增選項" placeholderTextColor={AppTheme.textDim}
              onChangeText={(text) => setDrafts((prev) => ({ ...prev, [cat.id]: text }))}
              onSubmitEditing={() => addItem(cat)} submitBehavior="submit" returnKeyType="done" maxLength={40}
              accessibilityLabel={`在${cat.title}新增選項`} />
            <TouchableOpacity style={[styles.addBtn, !draft.trim() && styles.titleWriteBtnDisabled]} disabled={!draft.trim()}
              onPress={() => addItem(cat)} accessibilityRole="button" accessibilityLabel={`加入到${cat.title}`}>
              <Ionicons name="add" size={18} color={AppTheme.accent} />
            </TouchableOpacity>
            {editIconBtn(cat, shown)}
          </View>
        )}
        <View style={styles.titleRightActions}>
          {titleActions(cat, shown)}
          {onToggleCategory && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => onToggleCategory(cat.id)}
              accessibilityRole="button" accessibilityLabel={shown ? `收合${cat.title}` : `展開${cat.title}`}>
              <Ionicons name={shown ? 'eye-outline' : 'eye-off-outline'} size={18}
                color={shown ? AppTheme.accentSoft : AppTheme.textDim} />
            </TouchableOpacity>
          )}
          {editable && !isRequiredCategory(cat) && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => removeCategory(cat)}
              accessibilityRole="button" accessibilityLabel={`刪除項目 ${cat.title}`}>
              <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
            </TouchableOpacity>
          )}
        </View>
      </>
    );
  };

  const rows = shownCategories.map((cat, index) => {
    const shown = categoryIsShown(cat);
    const content = shown ? <View style={styles.sectionBody}>{body(cat)}</View> : null;
    const accent = cat.color ? { borderLeftColor: cat.color } : null;
    if (editable) return (
      <DraggableSettingsRow key={cat.id} index={index} count={shownCategories.length} estimatedRowHeight={110}
        positions={rowPositions} dropIndicator={dropIndicator} scrollRef={scrollRef} scrollOffset={scrollOffset}
        scrollContentHeight={contentHeight} onMove={moveCategory} onDragActiveChange={setDragging}
        moveLabel={`項目 ${cat.title}`} accessibleMove containerStyle={[styles.sectionBlock, accent]}
        rowStyle={styles.fieldLabelRow} handleStyle={styles.dragHandle} below={content}>
        {header(cat, shown)}
      </DraggableSettingsRow>
    );
    return (
      <View key={cat.id} style={[styles.sectionBlock, accent]}>
        <View style={styles.fieldLabelRow}>{header(cat, shown)}</View>
        {content}
      </View>
    );
  });

  return (
    <View style={{ flex: 1, backgroundColor: AppTheme.bg }}>
      <ReportDateStrip
        selectedDate={reportDate ?? insertDate}
        onSelectDate={handleSelectDate}
        closeCalendarOnSelect={false}
        footerText=""
        compact
        collapsible
        collapsedCaption="點日期寫入（可連點）"
        collapsed={dateCollapsed}
        onCollapsedChange={onDateCollapsedChange}
      />

      <Animated.ScrollView
        ref={scrollRef}
        style={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!dragging}
        onScroll={onScroll}
        scrollEventThrottle={16}
        onContentSizeChange={(_, height) => { contentHeight.value = height; }}
      >
        {editable && (
          <Text style={styles.listHint}>長按左邊 ≡ 拖曳排序 · 名稱右邊可加入選項 · ＋ 右邊的筆可修改／刪除選項</Text>
        )}
        <View style={styles.flowBlock}>{rows}</View>
        {editable && (
          <View style={styles.newCategoryRow}>
            <TextInput style={[styles.addInput, styles.newCategoryInput]} value={newCategory} onChangeText={setNewCategory}
              placeholder="新增一個項目，例如：施工方法" placeholderTextColor={AppTheme.textDim} maxLength={20}
              onSubmitEditing={addCategory} returnKeyType="done" accessibilityLabel="新項目名稱" />
            <TouchableOpacity style={[styles.titleWriteBtn, !newCategory.trim() && styles.titleWriteBtnDisabled]}
              disabled={!newCategory.trim()} onPress={addCategory} accessibilityRole="button" accessibilityLabel="新增項目">
              <Text style={styles.titleWriteBtnText}>＋ 新增項目</Text>
            </TouchableOpacity>
          </View>
        )}
        <View style={{ height: 24 }} />
      </Animated.ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 6 },
  flowBlock: { paddingTop: 2 },
  listHint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginBottom: 6 },
  /** 每個項目一張卡片，左邊的色條和它的選項同色 */
  sectionBlock: { ...siteOptionGroup, borderLeftWidth: 3 },
  sectionBody: { marginTop: 2 },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    marginBottom: 2,
  },
  dragHandle: { width: 30, minHeight: 34, marginRight: 0, borderRadius: 8 },
  fieldLabelInline: {
    fontSize: 14,
    fontWeight: '700',
    color: AppTheme.text,
  },
  fieldLabelGrow: { flex: 1 },
  /** 有新增框時，名稱只佔自己的寬度（最多約 6 個字），讓輸入框拿剩下的空間 */
  fieldLabelFit: { flexShrink: 0, maxWidth: 96 },
  titleRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  iconBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  addBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  addInput: {
    flex: 1,
    minWidth: 0,
    height: 34,
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 0,
    fontSize: 13,
    color: AppTheme.text,
    backgroundColor: AppTheme.inset,
    ...siteOptionBorder,
  },
  addBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  /** 筆圖示在「修改／刪除」打開時：黃底打勾，按一下就完成 */
  editIconActive: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  editBox: {
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderRadius: 10,
    backgroundColor: AppTheme.inset,
    padding: 8,
    gap: 6,
  },
  editHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  editTitle: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  editHint: { color: AppTheme.textMuted, fontSize: 12 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  editNumber: { width: 18, textAlign: 'right', color: AppTheme.textDim, fontSize: 12, fontVariant: ['tabular-nums'] },
  editInput: { height: 38, fontSize: 14, backgroundColor: AppTheme.card },
  undoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
  },
  undoText: { flex: 1, color: AppTheme.textSecondary, fontSize: 12 },
  undoBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 30, paddingHorizontal: 8 },
  editDone: { ...AppStyles.primaryButton, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  editDoneText: { ...AppStyles.primaryButtonText, fontSize: 14 },
  newCategoryRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  newCategoryInput: { height: 38 },
  /** 標題列右側寫入：次要按鈕（深灰底＋灰框＋黃字） */
  titleWriteBtn: {
    backgroundColor: AppTheme.card,
    paddingHorizontal: 10,
    minHeight: 34,
    justifyContent: 'center',
    borderRadius: 8,
    ...siteOptionBorder,
  },
  titleWriteBtnDisabled: { opacity: 0.45 },
  titleWriteBtnText: { color: AppTheme.accent, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  presetButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  presetButtonActive: AppStyles.chipSelected,
  presetButtonText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  floorHint: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2, marginBottom: 2 },
  codeKindRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  codeKindChip: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    alignItems: 'center',
    ...siteOptionBorder,
  },
  codeKindChipActive: AppStyles.chipSelected,
  codeKindChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeKindChipTextActive: { color: AppTheme.accentSoft },
  codeModeRow: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  codeModeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  codeModeChipActive: AppStyles.chipSelected,
  codeModeChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeModeChipTextActive: { color: AppTheme.accentSoft },
  codeControls: { marginBottom: 4 },
  codeStepperBlock: { ...siteOptionControl, marginBottom: 5 },
  codeStepperTop: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 0 },
  codeMiniLabel: { color: AppTheme.textMuted, fontSize: 11, fontWeight: '600', width: 26 },
  codeValueText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  codeStepBtn: {
    backgroundColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    ...siteOptionBorder,
  },
  codeStepBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  codeSlider: { width: '100%', height: 28 },
  unitDirRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  unitDirChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  unitDirChipActive: AppStyles.chipSelected,
  unitDirChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  unitDirChipTextActive: { color: AppTheme.accentSoft },
});
