import { Ionicons } from '@expo/vector-icons';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { measureDragView, ReportDragGrip, type DragView, type ReportDrag } from '@/components/daily-report/drag-target';
import { SortableScrollGesture } from '@/components/daily-report/sortable-scroll';
import { IosNavBackButton, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c, colorWithAlpha } from '@/constants/app-theme';
import { findLayoutInsertSlot, type LayoutInsertSlot, type LayoutPoint, type LayoutRect } from '@/lib/daily-report/layout';
import { buildMaterialCodes, MATERIAL_CODE_LENGTH, parseMaterialCodeExamples, partitionMaterialCodes,
  readPastedMaterialCodes, type CodeContextField, type CodeSegment } from '@/lib/materialCodeGenerator';
import type { DragRowPosition } from '@/lib/sitePresetOrder';
import { getBuildingItemsAll, loadSitePresets } from '@/lib/sitePresets';
import { loadSiteInputPrefs } from '@/lib/siteInputPrefs';

const modes = { examples: '首尾範例', segments: '自訂組合', paste: '貼上清單' } as const;
/** 三種方式各自的圖示和一句話說明（上下排列，選一種） */
const modeInfo = {
  examples: { icon: 'swap-vertical-outline', hint: '輸入第一筆和最後一筆編號，中間的自動補齊。例如 TC1-E23-01 到 TC1-E23-30。' },
  segments: { icon: 'construct-outline', hint: '用卡片拼出編號規則（固定文字、流水號、樓層等），編號比較複雜時用。' },
  paste: { icon: 'clipboard-outline', hint: '已經有編號清單（從 Excel 或 LINE 複製），直接貼上，一行一筆。' },
} as const;
const segmentTypes = [
  { kind: 'text', label: '固定文字', detail: 'GJ、TC1、23', icon: 'text-outline', color: c.tagPalette[7] },
  { kind: 'sequence', label: '流水編號', detail: '001、002、003', icon: 'keypad-outline', color: c.tagPalette[5] },
  { kind: 'options', label: '自訂選項', detail: 'N、W、S、E', icon: 'list-outline', color: c.tagPalette[8] },
  { kind: 'separator', label: '分隔符號', detail: '-、_、/、空格', icon: 'remove-outline', color: c.textSecondary },
  { kind: 'context', label: '自動帶入', detail: '樓層、棟別、材料', icon: 'layers-outline', color: c.tagPalette[1] },
  { kind: 'list', label: '指定清單', detail: '01、03、07、12', icon: 'list-circle-outline', color: c.tagPalette[9] },
] as const;
const contextLabels = { floor: '樓層', building: '棟別', material: '材料類別' } as const;
type Mode = keyof typeof modes;
type SegmentRow = { id: number; segment: CodeSegment };
type CardType = (typeof segmentTypes)[number];
type CardDrag = { card: CardType; point: LayoutPoint; moving: boolean; releasedAt?: LayoutPoint;
  layout?: { area: LayoutRect; viewport: LayoutRect; slots: LayoutInsertSlot[] } };
const maxCards = 12;
const floatingCardWidth = 146;

function newSegment(kind: CodeSegment['kind']): CodeSegment {
  if (kind === 'sequence') return { kind, first: '01', last: '05', digits: '', step: '1', exclude: '' };
  if (kind === 'context') return { kind, source: 'floor' };
  return { kind, value: kind === 'separator' ? '-' : '' };
}

function NumberingInput({ label, value, change, placeholder, numeric, multiline, limit, half }: {
  label: string; value: string; change: (text: string) => void; placeholder?: string;
  numeric?: boolean; multiline?: boolean; limit?: number; half?: boolean;
}) {
  return <View style={[styles.field, half && styles.halfField]}>
    <Text style={styles.label}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} onChangeText={change} placeholder={placeholder}
      placeholderTextColor={c.textMuted} style={[styles.input, multiline && styles.multiline]} multiline={multiline}
      autoCorrect={false} autoCapitalize="none" keyboardType={numeric ? 'number-pad' : 'default'} maxLength={limit} />
  </View>;
}

export function MaterialCodeGenerator({ category, floor, existingCodes, onAdd }: {
  category: string; floor: string; existingCodes: string[];
  onAdd: (codes: string[]) => Promise<number>;
}) {
  const [visible, setVisible] = useState(false);
  const [mode, setMode] = useState<Mode>('examples');
  const [first, setFirst] = useState('');
  const [last, setLast] = useState('');
  const [pasted, setPasted] = useState('');
  const [rows, setRows] = useState<SegmentRow[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [building, setBuilding] = useState<string | null>(null);
  const [buildings, setBuildings] = useState<string[]>([]);
  const [preferredBuilding, setPreferredBuilding] = useState('');
  const [dragging, setDragging] = useState(false);
  const [landing, setLanding] = useState<LayoutInsertSlot>();
  const [floatingCard, setFloatingCard] = useState<CardType>();
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const counter = useRef(0);
  const writeLock = useRef(false);
  const revealEditor = useRef<number | null>(null);
  const viewport = useRef<View>(null);
  const dropArea = useRef<View>(null);
  const slotViews = useRef(new Map<string | null, DragView>());
  const paletteDrag = useRef<CardDrag | null>(null);
  const palettePosition = useSharedValue({ x: 0, y: 0 });
  const floatingStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: palettePosition.value.x }, { translateY: palettePosition.value.y }],
  }));
  const paletteScroll = useMemo(() => ({ setDragging }), []);
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const scrollContentHeight = useSharedValue(0);
  const positions = useSharedValue<DragRowPosition[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const onScroll = useAnimatedScrollHandler(event => { scrollOffset.value = event.contentOffset.y; });
  const bottom = useIosBottomInset(2);
  const parsed = useMemo(() => parseMaterialCodeExamples(first, last), [first, last]);
  const currentBuilding = building ?? (preferredBuilding || (buildings.length === 1 ? buildings[0] : ''));
  const result = useMemo(() => {
    if (mode === 'paste') return readPastedMaterialCodes(pasted);
    if (mode === 'examples' && parsed.error) return { codes: [], error: parsed.error };
    return buildMaterialCodes(mode === 'examples' ? parsed.segments : rows.map(row => row.segment),
      { floor, building: currentBuilding, material: category });
  }, [category, currentBuilding, floor, mode, parsed, pasted, rows]);
  const { additions, duplicateCount } = useMemo(() => partitionMaterialCodes(result.codes, existingCodes), [result.codes, existingCodes]);
  const editingRow = rows.find(row => row.id === editingId);
  const editingCard = editingRow && segmentTypes.find(card => card.kind === editingRow.segment.kind);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    void Promise.all([loadSitePresets(), loadSiteInputPrefs()]).then(([categories, prefs]) => {
      if (active) {
        setPreferredBuilding(prefs.preferredBuilding);
        setBuildings([...new Set(getBuildingItemsAll(categories))]);
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [visible]);
  const formatSegment = (segment: CodeSegment) => {
    if (segment.kind === 'context') {
      return { floor, building: currentBuilding, material: category }[segment.source] || '請選擇棟別';
    }
    if (segment.kind === 'sequence') return [segment.first, segment.last].join(' ～ ');
    return segment.value === ' ' ? '空格' : segment.value || '未設定';
  };

  function updateSegment(id: number, segment: CodeSegment) {
    setRows(current => current.map(row => row.id === id ? { id, segment } : row));
    setFeedback('');
  }

  const moveSegment = useCallback((from: number, to: number) => {
    if (writeLock.current || from === to) return;
    setRows(items => {
      if (!items[from] || !items[to]) return items;
      const next = [...items];
      const [row] = next.splice(from, 1);
      next.splice(to, 0, row);
      return next;
    });
    setFeedback('');
  }, []);

  function addSegment(kind: CodeSegment['kind'], beforeId: string | null = null) {
    if (writeLock.current || rows.length >= maxCards) return;
    Keyboard.dismiss();
    const id = ++counter.current;
    setRows(current => {
      if (current.length >= maxCards) return current;
      const index = beforeId === null ? -1 : current.findIndex(row => String(row.id) === beforeId);
      const offset = index < 0 ? current.length : index;
      return [...current.slice(0, offset), { id, segment: newSegment(kind) }, ...current.slice(offset)];
    });
    setEditingId(id);
    setFeedback('');
  }

  function clearPaletteDrag() {
    paletteDrag.current = null;
    setFloatingCard(undefined);
    setLanding(undefined);
  }

  function dropSlot(drag: CardDrag, point: LayoutPoint) {
    const layout = drag.layout;
    return layout && findLayoutInsertSlot(point, layout.area, layout.viewport, layout.slots);
  }

  function placeCard(drag: CardDrag, point: LayoutPoint) {
    const slot = dropSlot(drag, point);
    clearPaletteDrag();
    if (slot) addSegment(drag.card.kind, slot.beforeId);
  }

  function updatePaletteDrag(drag: CardDrag) {
    if (!drag.layout || !drag.moving) return;
    const frame = drag.layout.viewport;
    palettePosition.value = {
      x: Math.max(0, Math.min(frame.width - floatingCardWidth, drag.point.x - frame.x - floatingCardWidth / 2)),
      y: Math.max(0, Math.min(frame.height - 48, drag.point.y - frame.y - 54)),
    };
    setFloatingCard(drag.card);
    setLanding(dropSlot(drag, drag.point));
  }

  function dragCard(card: CardType): ReportDrag {
    let gesture: CardDrag | undefined;
    return {
      start: (point) => {
        const drag: CardDrag = { card, point, moving: false };
        gesture = drag;
        paletteDrag.current = drag;
        const measuredSlots = Promise.all(Array.from(slotViews.current, async ([beforeId, view]) => {
          const rect = await measureDragView(view);
          return rect && { ...rect, beforeId };
        }));
        void Promise.all([measureDragView(dropArea.current), measureDragView(viewport.current), measuredSlots])
          .then(([area, frame, slots]) => {
            if (paletteDrag.current !== drag) return;
            if (!area || !frame) { clearPaletteDrag(); return; }
            drag.layout = { area, viewport: frame, slots: slots.filter((slot): slot is LayoutInsertSlot => !!slot) };
            if (drag.releasedAt) placeCard(drag, drag.releasedAt);
            else updatePaletteDrag(drag);
          });
      },
      update: (point) => {
        if (!gesture || paletteDrag.current !== gesture) return;
        gesture.point = point;
        gesture.moving = true;
        updatePaletteDrag(gesture);
      },
      drop: (point) => {
        if (!gesture || paletteDrag.current !== gesture) return;
        if (gesture.layout) placeCard(gesture, point);
        else gesture.releasedAt = point;
      },
      cancel: () => {
        if (gesture && paletteDrag.current === gesture && !gesture.releasedAt) clearPaletteDrag();
      },
    };
  }

  function insertSlot(beforeId: string | null, empty = false) {
    const highlighted = !!landing && landing.beforeId === beforeId;
    return <View collapsable={false} ref={view => {
      if (view) slotViews.current.set(beforeId, view);
      else slotViews.current.delete(beforeId);
    }} style={[styles.insertSlot, empty && styles.emptySlot, highlighted && styles.highlightSlot]}>
      {empty && <Text style={styles.secondary}>{highlighted ? '放開以加入卡片' : '將卡片拖到這裡'}</Text>}
    </View>;
  }

  function close() {
    if (writeLock.current) return;
    Keyboard.dismiss();
    clearPaletteDrag();
    setDragging(false);
    setVisible(false);
  }

  async function save() {
    if (writeLock.current || !additions.length) return;
    writeLock.current = true;
    Keyboard.dismiss();
    setSaving(true);
    setFeedback('');
    setSaveFailed(false);
    try {
      const count = await onAdd(additions);
      setFeedback(count ? `已新增 ${count} 筆編號。` : '這批編號已經在此樓層。');
    } catch {
      setSaveFailed(true);
      setFeedback('無法儲存這批編號，請再試一次。');
    } finally {
      writeLock.current = false;
      setSaving(false);
    }
  }

  return <>
    <AppButton title="批次生成編號" icon={<Ionicons name="flash" size={18} color={c.textOnPrimary} />}
      onPress={() => { setFeedback(''); setVisible(true); }} />
    <Modal visible={visible} animationType="slide" onRequestClose={close}>
      <GestureHandlerRootView style={styles.flex}>
        <IosScreen>
          <IosNavBar title="批次生成編號" subtitle={`${category} · ${floor}`} showHome={false}
            leftExtra={<IosNavBackButton accessibilityLabel="返回樓層" onPress={close} />}
          />
          <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View ref={viewport} style={styles.flex} collapsable={false}>
            <SortableScrollGesture.Provider value={paletteScroll}>
            <Animated.ScrollView ref={scrollRef} style={styles.flex} contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled" scrollEnabled={!dragging} onScroll={onScroll} scrollEventThrottle={16}
              onContentSizeChange={(_, height) => { scrollContentHeight.value = height; }}>
              <Text style={styles.secondary}>選一種方式產生編號，下面會先預覽，確認後按最下面的「新增」。</Text>
              <View style={styles.modeList} accessibilityRole="radiogroup">{(Object.keys(modes) as Mode[]).map(key => {
                const selected = mode === key;
                return <Pressable key={key} accessibilityRole="radio" accessibilityLabel={modes[key]} accessibilityHint={modeInfo[key].hint}
                  accessibilityState={{ selected, disabled: saving }} disabled={saving}
                  style={({ pressed }) => [styles.mode, selected && styles.selected, pressed && styles.pressedCard]}
                  onPress={() => { setMode(key); setFeedback(''); }}>
                  <Ionicons name={modeInfo[key].icon} size={22} color={selected ? c.accentSoft : c.textSecondary} />
                  <View style={styles.flex}>
                    <Text style={[styles.modeText, selected && styles.accent]}>{modes[key]}</Text>
                    <Text style={styles.modeHint}>{modeInfo[key].hint}</Text>
                  </View>
                  <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? c.accentSoft : c.textMuted} />
                </Pressable>;
              })}</View>

              {mode === 'examples' && <View style={styles.card}>
                <NumberingInput label="第一筆編號" value={first} change={text => { setFirst(text); setFeedback(''); }}
                  placeholder="例如 TC1-E23-01" limit={MATERIAL_CODE_LENGTH} />
                <NumberingInput label="最後一筆編號" value={last} change={text => { setLast(text); setFeedback(''); }}
                  placeholder="例如 TC1-E23-30" limit={MATERIAL_CODE_LENGTH} />
                {parsed.segments.length > 0 && <>
                  <View style={styles.chips}>{parsed.segments.map((segment, i) => (
                    <Text key={i} style={styles.chip}>{formatSegment(segment)}</Text>
                  ))}</View>
                  <AppButton title="用這個格式自訂" size="compact" variant="secondary" disabled={saving} onPress={() => {
                    const next = parsed.segments.map(segment => ({ id: ++counter.current, segment }));
                    positions.value = [];
                    setRows(next);
                    setEditingId(next.find(row => row.segment.kind === 'sequence')?.id ?? next[0]?.id ?? null);
                    setMode('segments');
                    setFeedback('');
                  }} />
                </>}
              </View>}

              {mode === 'segments' && <>
                <View style={styles.palette}>
                  <Text style={styles.heading}>卡片庫</Text>
                  <Text style={styles.secondary}>{rows.length >= maxCards ? '已達 12 張卡片上限。' : '拖到下方編排，或點一下加入。'}</Text>
                  <View style={styles.typeGrid}>{segmentTypes.map(card => {
                    const design = [styles.typeButton, { borderColor: colorWithAlpha(card.color, .55),
                      backgroundColor: colorWithAlpha(card.color, .10) }];
                    const disabled = saving || rows.length >= maxCards;
                    if (disabled) return <View key={card.kind} style={[...design, styles.disabledCard]}>
                      <CardFace card={card} />
                    </View>;
                    return <ReportDragGrip key={card.kind} style={design} pressedStyle={styles.pressedCard}
                      accessibilityLabel={'加入' + card.label} accessibilityHint="按住可拖到編號組合"
                      webDragAxis="both" onPress={() => addSegment(card.kind)} drag={dragCard(card)}>
                      <CardFace card={card} />
                    </ReportDragGrip>;
                  })}</View>
                </View>
                <View ref={dropArea} collapsable={false} style={[styles.dropArea, landing && styles.dropAreaActive]}>
                <Text style={styles.heading}>編號組合</Text>
                <View>{rows.map(({ id, segment }, index) => {
                  const kind = segmentTypes.find(type => type.kind === segment.kind)!;
                  return <Fragment key={id}>{insertSlot(String(id))}
                    <DraggableSettingsRow index={index} count={rows.length} estimatedRowHeight={56}
                    positions={positions} scrollRef={scrollRef} scrollOffset={scrollOffset} scrollContentHeight={scrollContentHeight}
                    onMove={moveSegment} onDragActiveChange={setDragging} moveLabel={kind.label}
                    accessibleMove disabled={saving} pressDelay={Platform.OS === 'web' ? 0 : 180} dropIndicator={dropIndicator}
                    rowStyle={[styles.segmentRow, {
                      borderColor: colorWithAlpha(kind.color, editingId === id ? 1 : .5),
                      backgroundColor: colorWithAlpha(kind.color, .12),
                    }]} handleStyle={styles.handle}>
                    <Pressable style={styles.segmentMain} accessibilityRole="button" accessibilityLabel={`編輯第 ${index + 1} 段${kind.label}`}
                      accessibilityState={{ expanded: editingId === id }} onPress={() => {
                        revealEditor.current = id;
                        setEditingId(id);
                      }}>
                      <Ionicons name={kind.icon} size={18} color={kind.color} />
                      <View style={styles.flex}>
                        <Text style={styles.label} numberOfLines={1}>{index + 1}. {kind.label}</Text>
                        <Text style={styles.secondary} numberOfLines={1}>{formatSegment(segment)}</Text>
                      </View>
                    </Pressable>
                    <Pressable disabled={saving} style={styles.remove} accessibilityRole="button"
                      accessibilityLabel={`移除第 ${index + 1} 段${kind.label}`} onPress={() => {
                        setRows(current => current.filter(row => row.id !== id));
                        if (id === editingId) setEditingId(null);
                        setFeedback('');
                      }}><Ionicons name="close-outline" size={20} color={c.textMuted} /></Pressable>
                  </DraggableSettingsRow></Fragment>;
                })}{insertSlot(null, !rows.length)}</View>
                {/* 組合後的樣子：改了卡片馬上看得到結果 */}
                <View style={styles.comboResult} accessibilityLiveRegion="polite">
                  <Text style={styles.comboLabel}>組合後的編號</Text>
                  {!rows.length ? <Text style={styles.secondary}>加入卡片後，這裡會顯示組出來的編號。</Text>
                    : result.error ? <Text style={styles.error}>{result.error}</Text>
                    : result.codes.length ? <>
                      <Text selectable style={styles.comboCode}>
                        {result.codes.length > 1 ? `${result.codes[0]}  →  ${result.codes.at(-1)}` : result.codes[0]}
                      </Text>
                      <Text style={styles.secondary}>
                        {result.codes.length > 1 ? `第一筆 → 最後一筆，共 ${result.codes.length} 筆` : '共 1 筆'}
                      </Text>
                    </> : <Text style={styles.secondary}>還組不出編號，請檢查卡片的內容。</Text>}
                </View>
                </View>
                {editingRow && editingCard && <View key={editingRow.id} style={[styles.card, { borderColor: editingCard.color }]}
                  onLayout={event => {
                    if (revealEditor.current !== editingRow.id) return;
                    revealEditor.current = null;
                    scrollRef.current?.scrollTo({ y: Math.max(0, event.nativeEvent.layout.y - 8), animated: true });
                  }}>
                  <View style={styles.headingRow}>
                    <Text style={styles.heading}>{editingCard.label}</Text>
                    <AppButton title="完成" size="compact" variant="plain" onPress={() => { setEditingId(null); Keyboard.dismiss(); }} />
                  </View>
                  <SegmentFields segment={editingRow.segment} change={next => updateSegment(editingRow.id, next)}
                    buildings={buildings} currentBuilding={currentBuilding} setBuilding={setBuilding} />
                </View>}
              </>}

              {mode === 'paste' && <View style={styles.card}>
                <NumberingInput label="一行一筆編號" value={pasted} change={text => { setPasted(text); setFeedback(''); }}
                  placeholder={'JTTT607 5.14\nTC1-E23-01\nTC1-E23-07'} multiline limit={81000} />
              </View>}

              {result.error ? <Text accessibilityRole="alert" style={styles.error}>{result.error}</Text> : null}
              {result.codes.length > 0 && <View style={styles.card}>
                <Text style={styles.heading}>預覽 · 可新增 {additions.length} 筆</Text>
                {duplicateCount > 0 && <Text style={styles.secondary}>{duplicateCount} 筆重複編號會略過</Text>}
                {(additions.length ? additions : result.codes).slice(0, 6).map((code, i) => (
                  <Text key={i} selectable style={styles.previewCode}>{code}</Text>
                ))}
                {additions.length > 6 && <Text style={styles.secondary}>還有 {additions.length - 6} 筆 · 最後一筆 {additions.at(-1)}</Text>}
              </View>}
            </Animated.ScrollView>
            </SortableScrollGesture.Provider>
            {floatingCard && <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
              style={[styles.typeButton, styles.floatingCard, floatingStyle, { borderColor: floatingCard.color }]}>
              <CardFace card={floatingCard} />
            </Animated.View>}
            </View>
            <View style={[styles.footer, { paddingBottom: bottom }]}>
              {!!feedback && <Text accessibilityLiveRegion="polite" style={saveFailed ? styles.error : styles.accent}>{feedback}</Text>}
              <AppButton title={additions.length ? `新增 ${additions.length} 筆到 ${floor}` : '新增編號'}
                disabled={!additions.length} loading={saving} onPress={() => void save()} />
            </View>
          </KeyboardAvoidingView>
        </IosScreen>
      </GestureHandlerRootView>
    </Modal>
  </>;
}

function CardFace({ card }: { card: CardType }) {
  return <>
    <View style={[styles.cardSymbol, { backgroundColor: colorWithAlpha(card.color, .18) }]}>
      <Ionicons name={card.icon} size={18} color={card.color} />
    </View>
    <View style={styles.flex}>
      <Text style={styles.label} numberOfLines={1}>{card.label}</Text>
      <Text style={styles.cardDetail} numberOfLines={1}>{card.detail}</Text>
    </View>
  </>;
}

function SegmentFields({ segment, change, buildings, currentBuilding, setBuilding }: {
  segment: CodeSegment; change: (value: CodeSegment) => void; buildings: string[];
  currentBuilding: string; setBuilding: (value: string) => void;
}) {
  if (segment.kind === 'sequence') return <>
    <View style={styles.formRow}>
      <NumberingInput label="起點" value={segment.first} change={first => change({ ...segment, first })} placeholder="01 或 A" limit={9} half />
      <NumberingInput label="終點" value={segment.last} change={last => change({ ...segment, last })} placeholder="30 或 E" limit={9} half />
    </View>
    <View style={styles.formRow}>
      <NumberingInput label="數字位數" value={segment.digits} change={digits => change({ ...segment, digits })} placeholder="自動" numeric limit={1} half />
      <NumberingInput label="間隔" value={segment.step} change={step => change({ ...segment, step })} numeric limit={9} half />
    </View>
    <NumberingInput label="排除編號（選填）" value={segment.exclude} change={exclude => change({ ...segment, exclude })} placeholder="例如 03、08~10" limit={5000} />
  </>;
  if (segment.kind === 'context') return <>
    <View style={styles.chips}>{(Object.keys(contextLabels) as CodeContextField[]).map(source => (
      <AppButton key={source} title={contextLabels[source]} size="compact" selected={segment.source === source}
        onPress={() => change({ kind: 'context', source })} />
    ))}</View>
    {segment.source === 'building' && <>
      {buildings.length > 0 && <View style={styles.chips}>{buildings.map(name => <AppButton key={name} title={name} size="compact"
        selected={currentBuilding === name} onPress={() => setBuilding(name)} />)}</View>}
      <NumberingInput label="帶入的棟別" value={currentBuilding} change={setBuilding} placeholder="選擇或輸入棟別" limit={30} />
    </>}
  </>;
  return <>
    {segment.kind === 'separator' && <View style={styles.chips}>{['-', '_', '/', '.', ' ', ''].map(value => (
      <AppButton key={value} title={value === ' ' ? '空格' : value || '無'} size="compact"
        selected={segment.value === value} onPress={() => change({ ...segment, value })} />
    ))}</View>}
    <NumberingInput label={segment.kind === 'separator' ? '自訂符號' : segment.kind === 'text' ? '文字' : '以逗號或換行分隔'}
      value={segment.value} change={value => change({ ...segment, value })}
      placeholder={segment.kind === 'options' ? '例如 N、W、S、E' : segment.kind === 'list' ? '例如 01~05、08、11~13' : undefined}
      multiline={segment.kind === 'options' || segment.kind === 'list'}
      limit={segment.kind === 'separator' ? 8 : segment.kind === 'text' ? MATERIAL_CODE_LENGTH : 5000} />
  </>;
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  content: { padding: 14, paddingBottom: 20, gap: 12 },
  modeList: { gap: 8 },
  mode: { borderRadius: 12, minHeight: 64, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12,
    paddingVertical: 10, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
  modeText: { color: c.text, fontSize: 16, fontWeight: '700' },
  modeHint: { color: c.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  comboResult: { marginTop: 6, padding: 10, gap: 4, borderRadius: 8, backgroundColor: c.card, borderWidth: 1, borderColor: c.border },
  comboLabel: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
  comboCode: { color: c.accentSoft, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  selected: { backgroundColor: c.accentMuted, borderColor: c.accentSoft },
  card: { backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: 12, padding: 11, gap: 9 },
  field: { minWidth: 0, gap: 4 },
  halfField: { flex: 1 },
  formRow: { flexDirection: 'row', gap: 8 },
  label: { color: c.text, fontSize: 15, fontWeight: '700' },
  input: { minHeight: 45, borderWidth: 1, borderColor: c.border, borderRadius: 8, paddingVertical: 8, paddingHorizontal: 10,
    backgroundColor: c.inset, color: c.text, fontSize: 16 },
  multiline: { minHeight: 144, textAlignVertical: 'top' },
  chips: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignItems: 'center' },
  chip: { color: c.accentSoft, padding: 7, backgroundColor: c.accentMuted, borderRadius: 8 },
  palette: { gap: 5 },
  dropArea: { borderWidth: 1, borderColor: c.border, borderRadius: 10, backgroundColor: c.inset, padding: 7, gap: 3 },
  dropAreaActive: { borderColor: c.accentSoft },
  insertSlot: { height: 6, borderRadius: 4 },
  emptySlot: { height: 58, justifyContent: 'center', alignItems: 'center', borderWidth: 1,
    borderStyle: 'dashed', borderColor: c.controlBorder, backgroundColor: c.surface },
  highlightSlot: { backgroundColor: c.accentPressed, borderColor: c.accentSoft, borderWidth: 1, borderStyle: 'solid' },
  segmentRow: { flexDirection: 'row', alignItems: 'center', gap: 3, borderWidth: 1, borderColor: c.border,
    borderRadius: 10, minHeight: 50, backgroundColor: c.card },
  handle: { minWidth: 44, marginRight: 1, backgroundColor: 'transparent' },
  segmentMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 5 },
  remove: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  headingRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heading: { color: c.text, fontSize: 15, fontWeight: '700' },
  typeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  typeButton: { flexBasis: '47%', flexGrow: 1, minHeight: 51, flexDirection: 'row', gap: 6, alignItems: 'center',
    paddingHorizontal: 8, backgroundColor: c.card, borderWidth: 1, borderColor: c.border, borderRadius: 8 },
  cardSymbol: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 8 },
  cardDetail: { color: c.textSecondary, fontSize: 12 },
  disabledCard: { opacity: .55 },
  pressedCard: { opacity: .72 },
  floatingCard: { position: 'absolute', top: 0, left: 0, width: floatingCardWidth, zIndex: 7,
    backgroundColor: c.elevated, elevation: 6 },
  secondary: { color: c.textMuted, fontSize: 13 },
  previewCode: { color: c.text, fontSize: 15, fontVariant: ['tabular-nums'] },
  accent: { color: c.accentSoft },
  error: { color: c.dangerBright, fontSize: 15 },
  footer: { padding: 12, paddingTop: 8, gap: 6, borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.border, backgroundColor: c.surface },
});
