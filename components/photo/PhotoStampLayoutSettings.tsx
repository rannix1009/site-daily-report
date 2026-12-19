import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, LinearTransition, runOnJS, type SharedValue, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { PhotoStamp } from '@/components/photo/PhotoStamp';
import { AppTheme as c } from '@/constants/app-theme';
import {
  addStampItemField, buildStampText, getStampLines, isItemStampField, moveStampField, removeStampItemField,
  stampFields, stampItemCategoryId, stampItemField, stampLayoutFromLines, stampPositionAt, stampPositionList,
  stampPositions, toggleStampField,
  type StampAppearance, type StampDropTarget, type StampField, type StampLayout, type StampPosition,
} from '@/lib/photoStampPrefs';
import { isEmbedTypeCategory, sortCategories, type SitePresetCategory } from '@/lib/sitePresets';

const previewHeight = 138;
const settle = { duration: 140, easing: Easing.out(Easing.cubic) };
const reorderTransition = LinearTransition.duration(165).easing(Easing.out(Easing.cubic));
const baseSample: Record<keyof typeof stampFields, string> = {
  date: '日期', project: '專案名稱', building: 'C1 棟', caption: '工項說明',
};

type Rect = { x: number; y: number; w: number; h: number };
/** kind：0 不顯示、1 行內插入的直線、2 兩行之間的橫線、3 最下方「另起一行」框 */
type DropIndicator = { kind: 0 | 1 | 2 | 3; x: number; y: number; w: number; h: number };
type DropResult = { target: StampDropTarget | null; indicator: DropIndicator };
const noIndicator: DropIndicator = { kind: 0, x: 0, y: 0, w: 0, h: 0 };
const noRect: Rect = { x: 0, y: 0, w: 0, h: 0 };

/** 可以加進顯示格式的項目：專案名稱、棟別本來就有卡片，舊的 MJ／PMJ 不算 */
export function stampItemCandidates(categories: SitePresetCategory[]) {
  return sortCategories(categories).filter((category) =>
    category.role !== 'project' && category.role !== 'building' && !isEmbedTypeCategory(category));
}

function StampDropGuide({ position, active }: {
  position: StampPosition;
  active: ReturnType<typeof useSharedValue<StampPosition | null>>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: active.value === null ? 0 : active.value === position ? 1 : 0.24,
  }));
  return <Animated.View style={[styles.zone, style]} />;
}

/**
 * 依手指位置（以卡片區左上角為原點）算出卡片會放到哪裡。
 * 放在兩行之間＝另起一行；放在某一行上＝插進那一行；放到最下方＝最後另起一行。
 */
function findStampDrop(
  fingerX: number,
  fingerY: number,
  field: StampField,
  lines: StampField[][],
  rows: Rect[],
  cards: Partial<Record<StampField, Rect>>,
  zone: Rect | null,
  width: number,
): DropResult {
  'worklet';
  const none: DropResult = { target: null, indicator: noIndicator };
  const count = lines.length;
  for (let i = 0; i < count; i++) if (!rows[i]) return none;
  if (!count) return none;
  let ownLine = -1;
  for (let i = 0; i < count; i++) if (lines[i].indexOf(field) >= 0) ownLine = i;
  const alone = ownLine >= 0 && lines[ownLine].length === 1;
  const newLine = (at: number, y: number, kind: 2 | 3): DropResult => {
    if (alone && (at === ownLine || at === ownLine + 1)) return none;
    if (kind === 3 && zone) {
      return { target: { newLine: at }, indicator: { kind, x: zone.x, y: zone.y, w: zone.w, h: zone.h } };
    }
    return { target: { newLine: at }, indicator: { kind: 2, x: 4, y: y - 1.5, w: Math.max(0, width - 8), h: 3 } };
  };
  const first = rows[0];
  const last = rows[count - 1];
  if (fingerY < first.y + 6) return newLine(0, first.y - 3, 2);
  for (let i = 0; i < count - 1; i++) {
    const middle = (rows[i].y + rows[i].h + rows[i + 1].y) / 2;
    if (Math.abs(fingerY - middle) <= 9) return newLine(i + 1, middle, 2);
  }
  if (fingerY > last.y + last.h - 6) return newLine(count, last.y + last.h + 3, 3);

  let line = count - 1;
  for (let i = 0; i < count; i++) {
    if (fingerY < rows[i].y + rows[i].h + 4) {
      line = i;
      break;
    }
  }
  const row = rows[line];
  const others = lines[line].filter((item) => item !== field);
  if (!others.length) return none;
  const localX = fingerX - row.x;
  const localY = fingerY - row.y;
  let index = 0;
  for (let i = 0; i < others.length; i++) {
    const rect = cards[others[i]];
    if (!rect) continue;
    const centerY = rect.y + rect.h / 2;
    if (centerY < localY - rect.h / 2 || (Math.abs(centerY - localY) <= rect.h / 2 && rect.x + rect.w / 2 < localX)) {
      index++;
    }
  }
  if (line === ownLine && index === lines[line].indexOf(field)) return none;
  const anchor = index === 0 ? cards[others[0]] : cards[others[index - 1]];
  if (!anchor) return { target: { line, index }, indicator: noIndicator };
  const x = row.x + (index === 0 ? anchor.x - 4.5 : anchor.x + anchor.w + 1.5);
  return { target: { line, index }, indicator: { kind: 1, x, y: row.y + anchor.y, w: 3, h: anchor.h } };
}

/** 這張卡片現在在第幾行（找不到回傳 -1） */
function lineOf(lines: StampField[][], field: StampField) {
  'worklet';
  for (let i = 0; i < lines.length; i++) if (lines[i].indexOf(field) >= 0) return i;
  return -1;
}

/** 拖曳時跟著手指走的卡片（真正的卡片留在原位變淡，不會被移動或重排，iPhone 才不會把拖曳中斷） */
type Ghost = { rect: Rect; dx: number; dy: number; visible: boolean };

function StampFieldCard({
  field, label, line, lines, currentLines, hidden, removable, rows, cards, zone, boardWidth, indicator, ghost,
  onBegin, onFinish, onToggle, onRemove,
}: {
  field: StampField;
  label: string;
  line: number;
  lines: StampField[][];
  /** 現在的排列（手勢裡讀這個，才不會用到舊的排列） */
  currentLines: SharedValue<StampField[][]>;
  hidden: boolean;
  removable: boolean;
  rows: SharedValue<Rect[]>;
  cards: SharedValue<Partial<Record<StampField, Rect>>>;
  zone: SharedValue<Rect | null>;
  boardWidth: SharedValue<number>;
  indicator: SharedValue<DropIndicator>;
  ghost: SharedValue<Ghost>;
  onBegin: (field: StampField) => void;
  onFinish: (field: StampField, target: StampDropTarget | null) => void;
  onToggle: (field: StampField) => void;
  onRemove: (field: StampField) => void;
}) {
  const active = useSharedValue(false);
  const start = useSharedValue({ x: 0, y: 0, absoluteX: 0, absoluteY: 0 });
  const target = useSharedValue<StampDropTarget | null>(null);

  // 手勢只在卡片第一次出現時建立：排列改變時不重建手勢（重建後 iPhone 和網頁都可能還在用舊的設定），
  // 拖的時候才從 currentLines 找這張卡片現在在第幾行。onBegin／onFinish 由外層保證不會換。
  const gesture = useMemo(() => Gesture.Pan()
    .activateAfterLongPress(180)
    .maxPointers(1)
    .onBegin((event) => {
      start.value = { x: event.x, y: event.y, absoluteX: event.absoluteX, absoluteY: event.absoluteY };
    })
    .onStart(() => {
      const line = lineOf(currentLines.value, field);
      const row = rows.value[line];
      const card = cards.value[field];
      active.value = true;
      target.value = null;
      ghost.value = {
        rect: row && card ? { x: row.x + card.x, y: row.y + card.y, w: card.w, h: card.h } : noRect,
        dx: 0, dy: 0, visible: Boolean(row && card),
      };
      runOnJS(onBegin)(field);
    })
    .onUpdate((event) => {
      if (!active.value) return;
      const dx = event.absoluteX - start.value.absoluteX;
      const dy = event.absoluteY - start.value.absoluteY;
      ghost.value = { ...ghost.value, dx, dy };
      const all = currentLines.value;
      const row = rows.value[lineOf(all, field)];
      const card = cards.value[field];
      if (!row || !card) return;
      const result = findStampDrop(
        row.x + card.x + start.value.x + dx,
        row.y + card.y + start.value.y + dy,
        field, all, rows.value, cards.value, zone.value, boardWidth.value,
      );
      target.value = result.target;
      indicator.value = result.indicator;
    })
    .onFinalize(() => {
      if (!active.value) return;
      active.value = false;
      const dropped = target.value;
      target.value = null;
      indicator.value = noIndicator;
      ghost.value = { ...ghost.value, visible: false };
      runOnJS(onFinish)(field, dropped);
    }), [active, boardWidth, cards, currentLines, field, ghost, indicator, onBegin, onFinish, rows, start, target, zone]);

  const dimmed = useAnimatedStyle(() => ({ opacity: active.value ? 0.35 : 1 }));

  const moveActions = [
    ...(line > 0 ? [{ name: 'moveUp', label: '移到上一行' }] : []),
    ...(line < lines.length - 1 || lines[line].length > 1 ? [{ name: 'moveDown', label: '移到下一行' }] : []),
  ];

  return (
    <Animated.View
      layout={reorderTransition}
      onLayout={({ nativeEvent: { layout } }) => {
        const rect = { x: layout.x, y: layout.y, w: layout.width, h: layout.height };
        // 不能寫成 cards.value = { ...cards.value, … }：iPhone 上好幾張卡片同時量好時，
        // 讀到的是還沒寫進去的舊值，最後只剩一張卡片的位置，拖曳就找不到要放哪裡。
        // modify 會依序在同一條執行緒上改，不會互相蓋掉。
        cards.modify((current) => {
          'worklet';
          return { ...current, [field]: rect };
        });
      }}
      style={styles.cardSlot}
    >
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`第 ${line + 1} 行，${label}${hidden ? '，已隱藏' : ''}`}
          accessibilityHint="按住拖曳可調整位置"
          accessibilityActions={moveActions}
          onAccessibilityAction={({ nativeEvent: { actionName } }) => {
            if (actionName === 'moveUp') onFinish(field, { line: line - 1, index: lines[line - 1].length });
            if (actionName === 'moveDown') {
              onFinish(field, line < lines.length - 1 ? { line: line + 1, index: 0 } : { newLine: lines.length });
            }
          }}
          style={[styles.fieldCard, removable && styles.fieldCardItem, hidden && styles.fieldCardHidden, dimmed]}
        >
          <Ionicons name="reorder-two" size={16} color={hidden ? c.textDim : c.textMuted} />
          <Text style={[styles.fieldText, hidden && styles.fieldTextHidden]} numberOfLines={1}>{label}</Text>
          <Pressable
            onPress={() => onToggle(field)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={hidden ? `顯示${label}` : `隱藏${label}`}
            style={styles.iconButton}
          >
            <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={18} color={hidden ? c.textDim : c.accentSoft} />
          </Pressable>
          {removable && (
            <Pressable
              onPress={() => onRemove(field)}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`從顯示格式拿掉${label}`}
              style={styles.iconButton}
            >
              <Ionicons name="close-circle" size={18} color={c.textMuted} />
            </Pressable>
          )}
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** 浮水印欄位卡片區：每一列＝照片上的一行，按住卡片拖曳排列，點眼睛隱藏，自己加的項目可以按 ⊗ 拿掉 */
function StampFieldBoard({ layout, labelOf, change, onDragActiveChange }: {
  layout: StampLayout;
  labelOf: (field: StampField) => string;
  change: (value: StampLayout) => void;
  onDragActiveChange: (active: boolean) => void;
}) {
  const lines = useMemo(() => getStampLines(layout), [layout]);
  const hidden = layout.hidden ?? [];
  const rows = useSharedValue<Rect[]>([]);
  const cards = useSharedValue<Partial<Record<StampField, Rect>>>({});
  const zone = useSharedValue<Rect | null>(null);
  const boardWidth = useSharedValue(0);
  const indicator = useSharedValue<DropIndicator>(noIndicator);
  const ghost = useSharedValue<Ghost>({ rect: noRect, dx: 0, dy: 0, visible: false });
  /** 正在拖曳哪張卡片（只用來顯示浮起來那張卡片的文字） */
  const [dragging, setDragging] = useState<StampField | null>(null);
  const currentLines = useSharedValue(lines);
  /** 最新的排列和設定：手勢不會重建，放開時從這裡拿最新的 */
  const latest = useRef({ lines, layout, change, onDragActiveChange });
  useLayoutEffect(() => {
    latest.current = { lines, layout, change, onDragActiveChange };
    currentLines.value = lines;
  }, [change, currentLines, layout, lines, onDragActiveChange]);

  // 卡片換到別的位置後，量到的位置要重新量
  const arrangement = JSON.stringify(lines);
  useLayoutEffect(() => {
    const count = lines.length;
    rows.modify((current) => {
      'worklet';
      current.splice(count);
      return current;
    });
  }, [arrangement, lines.length, rows]);

  const begin = useCallback((field: StampField) => {
    setDragging(field);
    latest.current.onDragActiveChange(true);
    Haptics.selectionAsync().catch(() => {});
  }, []);

  const finish = useCallback((field: StampField, target: StampDropTarget | null) => {
    const { lines: now, layout: current, change: save, onDragActiveChange: notify } = latest.current;
    setDragging(null);
    notify(false);
    if (!target) return;
    const next = moveStampField(now, field, target);
    if (JSON.stringify(next) === JSON.stringify(now)) return;
    Haptics.selectionAsync().catch(() => {});
    save(stampLayoutFromLines(current, next));
  }, []);

  const toggle = useCallback((field: StampField) => change(toggleStampField(layout, field)), [change, layout]);
  const remove = useCallback((field: StampField) => {
    if (isItemStampField(field)) change(removeStampItemField(layout, field));
  }, [change, layout]);

  const markerStyle = useAnimatedStyle(() => {
    const value = indicator.value;
    return {
      opacity: value.kind === 1 || value.kind === 2 ? 1 : 0,
      left: value.x, top: value.y, width: value.w, height: value.h,
    };
  });
  const zoneStyle = useAnimatedStyle(() => indicator.value.kind === 3
    ? { borderColor: c.accentSoft, backgroundColor: c.accentMuted }
    : { borderColor: c.borderMuted, backgroundColor: 'transparent' });
  const ghostStyle = useAnimatedStyle(() => {
    const value = ghost.value;
    return {
      opacity: value.visible ? 1 : 0,
      width: value.rect.w,
      height: value.rect.h,
      transform: [
        { translateX: value.rect.x + value.dx },
        { translateY: value.rect.y + value.dy },
        { scale: 1.05 },
      ],
    };
  });

  return (
    <View style={styles.board} onLayout={({ nativeEvent }) => { boardWidth.value = nativeEvent.layout.width; }}>
      {lines.map((line, lineIndex) => (
        <View
          key={lineIndex}
          style={styles.line}
          onLayout={({ nativeEvent: { layout: box } }) => {
            const rect = { x: box.x, y: box.y, w: box.width, h: box.height };
            // 每一行同時量好，用 modify 依序寫入（原因見卡片的 onLayout）
            rows.modify((current) => {
              'worklet';
              current[lineIndex] = rect;
              return current;
            });
          }}
        >
          <View pointerEvents="none" style={styles.lineNumber}>
            <Text style={styles.lineNumberText}>{lineIndex + 1}</Text>
          </View>
          {line.map((field) => (
            <StampFieldCard
              key={field}
              field={field}
              label={labelOf(field)}
              line={lineIndex}
              lines={lines}
              currentLines={currentLines}
              hidden={hidden.includes(field)}
              removable={isItemStampField(field)}
              rows={rows}
              cards={cards}
              zone={zone}
              boardWidth={boardWidth}
              indicator={indicator}
              ghost={ghost}
              onBegin={begin}
              onFinish={finish}
              onToggle={toggle}
              onRemove={remove}
            />
          ))}
        </View>
      ))}
      <Animated.View
        pointerEvents="none"
        onLayout={({ nativeEvent: { layout: box } }) => {
          zone.value = { x: box.x, y: box.y, w: box.width, h: box.height };
        }}
        style={[styles.newLineZone, zoneStyle]}
      >
        <Ionicons name="add" size={16} color={c.textMuted} />
        <Text style={styles.newLineText}>拖到這裡＝另起一行</Text>
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.marker, markerStyle]} />
      <Animated.View pointerEvents="none" style={[styles.ghost, ghostStyle]}>
        <View style={[styles.fieldCard, styles.fieldCardLifted]}>
          <Ionicons name="reorder-two" size={16} color={c.textMuted} />
          <Text style={styles.fieldText} numberOfLines={1}>{dragging ? labelOf(dragging) : ''}</Text>
        </View>
      </Animated.View>
    </View>
  );
}

export function PhotoStampLayoutSettings({ layout, appearance, categories, change, onDragActiveChange }: {
  layout: StampLayout;
  appearance: StampAppearance;
  /** 全站的項目（用來加入「其他項目」卡片） */
  categories: SitePresetCategory[];
  change: (value: StampLayout) => void;
  onDragActiveChange: (active: boolean) => void;
}) {
  const [previewWidth, setPreviewWidth] = useState(0);
  const viewport = useSharedValue({ width: 0, height: 0 });
  const handleSize = useSharedValue({ width: 0, height: 0 });
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const dragStart = useSharedValue({ x: 0, y: 0, fingerX: 0, fingerY: 0, left: 0, top: 0 });
  const destination = useSharedValue<StampPosition | null>(null);

  const candidates = useMemo(() => stampItemCandidates(categories), [categories]);
  const titleById = useMemo(() => new Map(candidates.map((category) => [category.id, category.title])), [candidates]);
  const labelOf = useCallback((field: StampField) => isItemStampField(field)
    ? titleById.get(stampItemCategoryId(field)) ?? '已刪除的項目'
    : stampFields[field], [titleById]);
  const addable = candidates.filter((category) => !layout.order.includes(stampItemField(category.id)));
  const sample = useMemo(() => {
    const values: Partial<Record<StampField, string>> = { ...baseSample };
    for (const field of layout.order) if (isItemStampField(field)) values[field] = labelOf(field);
    return values;
  }, [labelOf, layout.order]);
  const previewText = buildStampText(layout, sample);

  useLayoutEffect(() => {
    offsetX.value = 0;
    offsetY.value = 0;
  }, [layout.position, offsetX, offsetY]);

  const drag = useMemo(() => {
    const drop = (position: StampPosition) => change({ ...layout, position });
    const move = (absoluteX: number, absoluteY: number) => {
      'worklet';
      const start = dragStart.value;
      const { width, height } = viewport.value;
      const stamp = handleSize.value;
      const dx = absoluteX - start.fingerX;
      const dy = absoluteY - start.fingerY;
      offsetX.value = Math.max(-start.left, Math.min(width - start.left - stamp.width, dx));
      offsetY.value = Math.max(-start.top, Math.min(height - start.top - stamp.height, dy));
      return stampPositionAt((start.x + dx) / width, (start.y + dy) / height);
    };
    return Gesture.Pan()
      .minDistance(3)
      .maxPointers(1)
      .onBegin(({ x, y, absoluteX, absoluteY }) => {
        const { width, height } = viewport.value;
        const stamp = handleSize.value;
        const left = layout.position.endsWith('left') ? width * 0.03
          : layout.position.endsWith('right') ? width * 0.97 - stamp.width : (width - stamp.width) / 2;
        const top = layout.position.startsWith('top') ? height * 0.03 : height * 0.97 - stamp.height;
        dragStart.value = {
          x: left + Math.max(0, Math.min(stamp.width, x)), y: top + Math.max(0, Math.min(stamp.height, y)),
          left, top, fingerX: absoluteX, fingerY: absoluteY,
        };
      })
      .onStart(({ absoluteX, absoluteY }) => {
        if (!viewport.value.width || !handleSize.value.width) return;
        offsetX.value = 0;
        offsetY.value = 0;
        destination.value = layout.position;
        destination.value = move(absoluteX, absoluteY);
        runOnJS(onDragActiveChange)(true);
      })
      .onUpdate(({ absoluteX, absoluteY }) => {
        if (destination.value) destination.value = move(absoluteX, absoluteY);
      })
      .onEnd(({ absoluteX, absoluteY }, success) => {
        if (!success || !destination.value) return;
        const position = move(absoluteX, absoluteY);
        if (position !== layout.position) {
          runOnJS(drop)(position);
          destination.value = null;
          runOnJS(onDragActiveChange)(false);
        }
      })
      .onFinalize(() => {
        if (!destination.value) return;
        destination.value = null;
        offsetX.value = withTiming(0, settle);
        offsetY.value = withTiming(0, settle);
        runOnJS(onDragActiveChange)(false);
      });
  }, [change, destination, dragStart, handleSize, layout, offsetX, offsetY, onDragActiveChange, viewport]);
  const stampMotion = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }],
  }));

  return (
    <View style={styles.card}>
      <Text style={styles.heading}>照片浮水印</Text>
      <Text style={styles.hint}>拖曳預覽中的浮水印來設定位置。</Text>
      <View onLayout={({ nativeEvent: { layout: { width, height } } }) => {
        viewport.value = { width, height };
        setPreviewWidth(width);
      }} style={styles.sample}>
        <View pointerEvents="none" style={styles.guides}>
          {stampPositionList.map((position) => <StampDropGuide key={position} position={position} active={destination} />)}
        </View>
        {!previewText && (
          <Text style={styles.emptyPreview}>所有欄位都隱藏了，照片不會加上浮水印</Text>
        )}
        <PhotoStamp width={previewWidth} height={previewHeight} anchor={layout.position}
          appearance={{ ...appearance, size: Math.max(0.071, appearance.size) }}
          text={previewText} selected
          wrapStamp={(stamp) => (
            <GestureDetector gesture={drag} touchAction="none">
              <Animated.View collapsable={false} style={[styles.stampHandle, stampMotion]}
                onLayout={({ nativeEvent: { layout: { width, height } } }) => { handleSize.value = { width, height }; }}
                accessible accessibilityRole="adjustable" accessibilityLabel="浮水印位置"
                accessibilityValue={{ text: stampPositions[layout.position] }}
                accessibilityActions={[{ name: 'increment', label: '下一個位置' }, { name: 'decrement', label: '上一個位置' }]}
                onAccessibilityAction={({ nativeEvent: { actionName } }) => {
                  const step = actionName === 'increment' ? 1 : -1;
                  const index = stampPositionList.indexOf(layout.position);
                  const position = stampPositionList[Math.max(0, Math.min(stampPositionList.length - 1, index + step))];
                  change({ ...layout, position });
                }}>
                {stamp}
              </Animated.View>
            </GestureDetector>
          )} />
      </View>
      <Text style={styles.positionLabel}>{stampPositions[layout.position]}</Text>

      <Text style={styles.label}>顯示格式</Text>
      <Text style={styles.hint}>
        按住卡片約半秒，等卡片浮起來再拖曳排列：同一列的卡片印在同一行。點眼睛可隱藏，隱藏的欄位不會印在照片上。
      </Text>
      <StampFieldBoard layout={layout} labelOf={labelOf} change={change} onDragActiveChange={onDragActiveChange} />

      <Text style={[styles.label, styles.addLabel]}>加入其他項目</Text>
      <Text style={styles.hint}>
        點一下加入卡片。加入後，工項說明裡屬於這個項目的文字（例如 12F、14:30、50%）會改印在這張卡片的位置；按 ⊗ 可拿掉。
      </Text>
      {addable.length ? (
        <View style={styles.addRow}>
          {addable.map((category) => (
            <Pressable
              key={category.id}
              onPress={() => change(addStampItemField(layout, stampItemField(category.id)))}
              accessibilityRole="button"
              accessibilityLabel={`把${category.title}加入顯示格式`}
              style={({ pressed }) => [styles.addChip, category.color ? { borderColor: category.color } : null,
                pressed && styles.addChipPressed]}
            >
              <Ionicons name="add" size={15} color={c.accent} />
              <Text style={styles.addChipText} numberOfLines={1}>{category.title}</Text>
            </Pressable>
          ))}
        </View>
      ) : (
        <Text style={styles.hint}>所有項目都已經加入了。</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 10, gap: 7, backgroundColor: c.card, borderRadius: 12, marginBottom: 8 },
  heading: { color: c.text, fontSize: 17, fontWeight: '700' },
  label: { color: c.text, fontSize: 15, fontWeight: '600' },
  addLabel: { marginTop: 6 },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  positionLabel: { color: c.accentSoft, fontSize: 12, textAlign: 'center' },
  sample: { height: previewHeight, overflow: 'hidden', borderRadius: 8, backgroundColor: c.elevated },
  guides: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', flexWrap: 'wrap' },
  zone: { width: '33.333%', height: '50%', borderWidth: 1, borderColor: c.accentSoft, backgroundColor: c.accentMuted },
  emptyPreview: {
    ...StyleSheet.absoluteFillObject, textAlign: 'center', textAlignVertical: 'center', paddingTop: 58,
    color: c.textMuted, fontSize: 13,
  },
  stampHandle: { maxWidth: '100%' },
  board: { gap: 8 },
  line: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 6, minHeight: 46, padding: 5, paddingLeft: 26,
    borderRadius: 10, borderWidth: 1, borderColor: c.border, backgroundColor: c.inset,
  },
  lineNumber: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 24, alignItems: 'center', justifyContent: 'center' },
  lineNumberText: { color: c.textMuted, fontSize: 12, fontWeight: '700' },
  cardSlot: { maxWidth: '100%' },
  fieldCard: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingLeft: 6, paddingRight: 2,
    borderRadius: 8, borderWidth: 1, borderColor: c.borderMuted, backgroundColor: c.card,
  },
  /** 自己加入的項目卡片：淡淡的黃框，和基本的四張區分 */
  fieldCardItem: { borderColor: c.accentMuted },
  fieldCardHidden: { backgroundColor: c.bg, borderStyle: 'dashed' },
  fieldCardLifted: { flex: 1, borderColor: c.accentSoft, backgroundColor: c.elevated, boxShadow: c.shadow.floating },
  fieldText: { color: c.text, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  fieldTextHidden: { color: c.textDim, textDecorationLine: 'line-through' },
  iconButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  newLineZone: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 40,
    borderRadius: 10, borderWidth: 1, borderStyle: 'dashed',
  },
  newLineText: { color: c.textMuted, fontSize: 13 },
  marker: { position: 'absolute', zIndex: 20, borderRadius: 2, backgroundColor: c.accent },
  /** 浮起來的卡片：放在卡片區最後面，本來就疊在最上層，不用改 zIndex */
  ghost: { position: 'absolute', left: 0, top: 0 },
  addRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  addChip: {
    flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 34, paddingLeft: 6, paddingRight: 10,
    borderRadius: 8, borderWidth: 1, borderColor: c.borderMuted, backgroundColor: c.inset,
  },
  addChipPressed: { opacity: 0.6 },
  addChipText: { color: c.text, fontSize: 13, fontWeight: '600' },
});
