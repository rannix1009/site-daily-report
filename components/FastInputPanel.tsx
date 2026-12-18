import { SitePresetItemChoices } from '@/components/site/SitePresetItemFields';
import { siteOptionBorder, siteOptionControl } from '@/components/site/siteOptionBorders';
import { notify, useSitePresetEditing } from '@/components/site/useSitePresetEditing';
import { PresetEditBar } from '@/components/site/PresetEditBar';
import { PERCENT_DEFAULT, PercentControl, percentText } from '@/components/site/PercentControl';
/**
 * 快速輸入：與【相機回報】共用月曆、工地詞庫（全站共用的項目與選項）
 * 底部改為拼湊文字 + 複製／傳 LINE（無拍照）
 *
 * editable（快速輸入頁）：每個項目左邊的 ≡ 長按可拖曳排序，名稱右邊可直接加入選項，
 * 非必要項目有垃圾桶可刪除，長按選項可刪除該選項。其他頁的快速輸入只用來點選。
 */
import Slider from '@react-native-community/slider';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { TimeSelectField, TimeWheelPickerModal } from '@/components/ui/time-wheel-picker';
import { getLocalDateString } from '@/lib/dateUtils';
import { DATE_SOURCE, formatFastInputDate } from '@/lib/fastInputLayout';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex } from '@/constants/app-theme';
import {
  categoryIsShown,
  getBuildingItemsAll,
  getProjectItemsAll,
  isEmbedTypeCategory,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import { clampNum } from '@/lib/materialTypes';
import { CODE_DIR_LABEL, CODE_DIRS } from '@/lib/materialCodeFormat';
import { useMaterialCodePicker } from '@/lib/materialCodeSettings';

const FLOOR_MAX = 50;
const PROGRESS_MAX = 152;

const pad2 = (n: number) => n.toString().padStart(2, '0');
const timeText = (hour: number, minute: number) => `${pad2(hour)}:${pad2(minute)}`;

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
  /** 點專案名稱時也把名稱寫進文字（快速輸入頁用；其他頁只會選取） */
  projectWritesText?: boolean;
  onToggleCategory?: (catId: string) => void;
  /** 更新詞庫分類（加入／刪除選項、排序、刪除項目） */
  onUpdateCategories?: (next: SitePresetCategory[]) => void;
  defaultFloor?: string;
  rememberLastFloor?: boolean;
  currentText?: string;
  /** 快速輸入頁：按「編輯項目」後可在畫面上直接排序、加入選項、隱藏、刪除項目 */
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
  projectWritesText = false,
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
  const [progressNum, setProgressNum] = useState(1);
  const [progressTotal, setProgressTotal] = useState(PROGRESS_MAX);
  /** 百分比目前的 %數（滑桿、±5、±10） */
  const [percentValue, setPercentValue] = useState(PERCENT_DEFAULT);
  const [timeHour, setTimeHour] = useState(() => new Date().getHours());
  const [timeMinute, setTimeMinute] = useState(() => new Date().getMinutes());
  /** 正在用滾輪選哪個時間項目（項目名稱；null = 沒打開） */
  const [timePickerTitle, setTimePickerTitle] = useState<string | null>(null);

  const projectPresets = useMemo(() => getProjectItemsAll(siteCategories), [siteCategories]);
  const buildingPresets = useMemo(() => getBuildingItemsAll(siteCategories), [siteCategories]);
  /** MJ- / PMJ- 埋件編號不在快速輸入顯示（相機回報仍保留） */
  const allCategories = useMemo(
    () => sortCategories(siteCategories).filter((c) => !isEmbedTypeCategory(c)), [siteCategories]);
  // 和相機回報一樣：平常只顯示選項；按「編輯項目」才出現新增、修改、排序、隱藏、刪除的按鈕
  const [editingItems, setEditingItems] = useState(false);
  const editing = editable && editingItems;
  const shownCategories = useMemo(
    () => editing || !editable ? allCategories : allCategories.filter(categoryIsShown),
    [allCategories, editable, editing]);
  const hiddenCount = allCategories.length - shownCategories.length;

  const edit = useSitePresetEditing({
    siteCategories, shownCategories, editable: editing, onUpdateCategories,
    onToggleCategory: editable && !editing ? undefined : onToggleCategory, projectName, onSelectProject,
  });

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

  /** 材料編號：材料和格式在「預設值設定」裡設定（和相機回報共用） */
  const code = useMaterialCodePicker(parseInt(floorNumber, 10) || null);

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
    if (cat.kind === 'materialCode') return <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title} ${code.preview}`}
      disabled={!code.preview} onPress={() => {
        if (!code.preview) {
          notify(code.missingFloor ? '請先設定樓層' : '編號無效',
            code.missingFloor ? `「${code.material?.name ?? '材料'}」的編號會用到樓層，請先在「樓層」選好。` : '請檢查起迄號碼。');
          return;
        }
        write(code.preview, cat.id);
      }} />;
    if (cat.kind === 'progress') return <TitleButton label="寫入" accessibilityLabel={`寫入${cat.title}`}
      onPress={() => writeProgress(cat.id)} />;
    if (cat.kind === 'percent') return <TitleButton label="寫入"
      accessibilityLabel={`寫入${cat.title} ${percentText(percentValue)}`}
      onPress={() => write(percentText(percentValue), cat.id)} />;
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

  /** 各項目的內容 */
  const body = (cat: SitePresetCategory) => {
    if (edit.isEditingItems(cat)) return edit.itemEditor(cat);
    const openEditor = edit.editorOpener(cat);
    if (cat.role === 'project') return (
      <View style={styles.chipRow}>
        {projectPresets.length === 0 ? <Text style={styles.floorHint}>還沒有選項，在名稱右邊輸入後按 ＋ 加入</Text>
          : projectPresets.map((name) => chip(name, projectName === name, () => {
            onSelectProject(name);
            if (projectWritesText) write(name, cat.id);
          }, openEditor))}
      </View>
    );
    if (cat.role === 'building') return (
      <View style={styles.chipRow}>
        {buildingPresets.length === 0 ? <Text style={styles.floorHint}>還沒有選項，在名稱右邊輸入後按 ＋ 加入</Text>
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
        <TimeSelectField value={timeText(timeHour, timeMinute)} label={cat.title}
          onPress={() => setTimePickerTitle(cat.title)} />
        <Text style={styles.floorHint}>點上面的時間用滾輪選；「寫入」會寫入 {timeText(timeHour, timeMinute)}；「現在時間」直接寫入此刻的時間</Text>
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
    if (cat.kind === 'percent') return (
      <PercentControl value={percentValue} onChange={setPercentValue} presets={cat.items} onEditPresets={openEditor}
        onPick={(item) => {
          setPercentValue(Number(item));
          write(percentText(item), cat.id);
        }} />
    );
    if (cat.kind === 'materialCode') return (
      <>
        <View style={styles.codeKindRow}>
          {code.materials.map((material) => {
            const active = code.material?.id === material.id;
            return (
              <TouchableOpacity key={material.id} style={[styles.codeKindChip, active && styles.codeKindChipActive]}
                onPress={() => code.select(material.id)} accessibilityRole="button" accessibilityState={{ selected: active }}>
                <Text style={[styles.codeKindChipText, active && styles.codeKindChipTextActive]} numberOfLines={1}>
                  {material.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
        <RangeModeChips mode={code.rangeMode} onChange={code.setRangeMode} />
        {code.usesDir && (
          <View style={styles.unitDirRow}>
            {CODE_DIRS.map((d) => {
              const active = code.dir === d;
              return (
                <TouchableOpacity key={d} style={[styles.unitDirChip, active && styles.unitDirChipActive]}
                  onPress={() => code.setDir(d)} accessibilityRole="button" accessibilityState={{ selected: active }}>
                  <Text style={[styles.unitDirChipText, active && styles.unitDirChipTextActive]}>{CODE_DIR_LABEL[d]}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
        )}
        <View style={styles.codeControls}>
          <CodeStepper label={code.rangeMode === 'single' ? '編號' : '起'} value={code.start} min={1} max={code.max}
            formatDisplay={code.display} onDelta={(d) => code.setStart(code.start + d)} onCommit={code.setStart} />
          {code.rangeMode === 'range' && (
            <CodeStepper label="迄" value={code.end} min={1} max={code.max} formatDisplay={code.display}
              onDelta={(d) => code.setEnd(code.end + d)} onCommit={code.setEnd} />
          )}
        </View>
        {code.missingFloor && <Text style={styles.floorHint}>這種材料的編號會用到樓層，請先在「樓層」選好。</Text>}
        {editing && <Text style={styles.floorHint}>要改材料名稱、新增材料或編號格式：右上角 ⚙「預設值設定」→「材料編號」</Text>}
      </>
    );
    return <SitePresetItemChoices category={cat} onAppend={(text) => write(text, cat.id)} onEdit={openEditor} />;
  };

  /** 標題列：（≡ 由拖曳列提供）名稱、新增選項框、寫入等按鈕、顯示／收合、刪除 */
  const header = (cat: SitePresetCategory, shown: boolean) => edit.header(cat, shown, titleActions(cat, shown));

  const rows = shownCategories.map((cat, index) => {
    const shown = categoryIsShown(cat);
    return edit.card(cat, index, header(cat, shown), shown ? body(cat) : null);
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
        {...edit.scrollProps}
        style={styles.content}
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
      >
        {editable && (
          <View style={styles.editBarWrap}>
            <PresetEditBar editing={editing} hiddenCount={hiddenCount}
              onToggle={() => setEditingItems(value => !value)} />
          </View>
        )}
        {edit.listHint}
        <View style={styles.flowBlock}>{rows}</View>
        {edit.newCategoryRow}
        <View style={{ height: 24 }} />
      </Animated.ScrollView>
      {timePickerTitle !== null && (
        <TimeWheelPickerModal title={`選擇${timePickerTitle}`} initialTime={timeText(timeHour, timeMinute)}
          onClose={() => setTimePickerTitle(null)}
          onSelect={(time) => {
            const [hour, minute] = time.split(':').map(Number);
            setTimeHour(hour);
            setTimeMinute(minute);
          }} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  content: { flex: 1, paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 6 },
  flowBlock: { paddingTop: 2 },
  editBarWrap: { paddingTop: 4 },
  /** 標題列右側寫入：次要按鈕（深灰底＋灰框＋黃字） */
  titleWriteBtn: {
    backgroundColor: AppTheme.card,
    paddingHorizontal: 10,
    minHeight: 34,
    justifyContent: 'center',
    borderRadius: AppTheme.radius.sm,
    ...siteOptionBorder,
  },
  titleWriteBtnDisabled: { opacity: 0.45 },
  titleWriteBtnText: { color: AppTheme.accent, fontSize: 12, fontWeight: '700' },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  presetButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  presetButtonActive: AppStyles.chipSelected,
  presetButtonText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  floorHint: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2, marginBottom: 2 },
  codeKindRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  codeKindChip: {
    flexGrow: 1,
    flexBasis: '30%',
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: AppTheme.radius.sm,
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
    borderRadius: AppTheme.radius.sm,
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
    borderRadius: AppTheme.radius.sm,
    ...siteOptionBorder,
  },
  codeStepBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  codeSlider: { width: '100%', height: 28 },
  unitDirRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  unitDirChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  unitDirChipActive: AppStyles.chipSelected,
  unitDirChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  unitDirChipTextActive: { color: AppTheme.accentSoft },
});
