import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, LinearTransition, runOnJS, type SharedValue, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { PhotoStamp } from '@/components/photo/PhotoStamp';
import { AppTheme as c } from '@/constants/app-theme';
import {
  buildStampText, getStampLines, moveStampField, stampFields, stampLayoutFromLines, stampPositionAt,
  stampPositionList, stampPositions, toggleStampField,
  type StampAppearance, type StampDropTarget, type StampField, type StampLayout, type StampPosition,
} from '@/lib/photoStampPrefs';

const previewHeight = 138;
const settle = { duration: 140, easing: Easing.out(Easing.cubic) };
const reorderTransition = LinearTransition.duration(165).easing(Easing.out(Easing.cubic));
const sample = { date: '日期', project: '專案名稱', building: 'C1 棟', caption: '工項說明' };

type Rect = { x: number; y: number; w: number; h: number };
/** kind：0 不顯示、1 行內插入的直線、2 兩行之間的橫線、3 最下方「另起一行」框 */
type DropIndicator = { kind: 0 | 1 | 2 | 3; x: number; y: number; w: number; h: number };
type DropResult = { target: StampDropTarget | null; indicator: DropIndicator };
const noIndicator: DropIndicator = { kind: 0, x: 0, y: 0, w: 0, h: 0 };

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

function StampFieldCard({
  field, line, lines, hidden, lifted, rows, cards, zone, boardWidth, indicator, onBegin, onFinish, onToggle,
}: {
  field: StampField;
  line: number;
  lines: StampField[][];
  hidden: boolean;
  lifted: boolean;
  rows: SharedValue<Rect[]>;
  cards: SharedValue<Partial<Record<StampField, Rect>>>;
  zone: SharedValue<Rect | null>;
  boardWidth: SharedValue<number>;
  indicator: SharedValue<DropIndicator>;
  onBegin: (field: StampField) => void;
  onFinish: (field: StampField, target: StampDropTarget | null) => void;
  onToggle: (field: StampField) => void;
}) {
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const active = useSharedValue(false);
  const start = useSharedValue({ x: 0, y: 0, absoluteX: 0, absoluteY: 0 });
  const target = useSharedValue<StampDropTarget | null>(null);
  const label = stampFields[field];
  const arrangement = JSON.stringify(lines);

  // 排列一改變，React 會把卡片排到新位置；同一次畫面更新把拖曳位移歸零，卡片就不會跳回原位
  useLayoutEffect(() => {
    offsetX.value = 0;
    offsetY.value = 0;
  }, [arrangement, offsetX, offsetY]);

  const gesture = useMemo(() => Gesture.Pan()
    .activateAfterLongPress(160)
    .maxPointers(1)
    .onBegin((event) => {
      start.value = { x: event.x, y: event.y, absoluteX: event.absoluteX, absoluteY: event.absoluteY };
    })
    .onStart(() => {
      active.value = true;
      target.value = null;
      runOnJS(onBegin)(field);
    })
    .onUpdate((event) => {
      if (!active.value) return;
      const dx = event.absoluteX - start.value.absoluteX;
      const dy = event.absoluteY - start.value.absoluteY;
      offsetX.value = dx;
      offsetY.value = dy;
      const row = rows.value[line];
      const card = cards.value[field];
      if (!row || !card) return;
      const result = findStampDrop(
        row.x + card.x + start.value.x + dx,
        row.y + card.y + start.value.y + dy,
        field, lines, rows.value, cards.value, zone.value, boardWidth.value,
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
      if (!dropped) {
        offsetX.value = withTiming(0, settle);
        offsetY.value = withTiming(0, settle);
      }
      runOnJS(onFinish)(field, dropped);
    }), [active, boardWidth, cards, field, indicator, line, lines, offsetX, offsetY, onBegin, onFinish, rows, start, target, zone]);

  const motion = useAnimatedStyle(() => ({
    transform: [{ translateX: offsetX.value }, { translateY: offsetY.value }, { scale: active.value ? 1.05 : 1 }],
  }));

  const moveActions = [
    ...(line > 0 ? [{ name: 'moveUp', label: '移到上一行' }] : []),
    ...(line < lines.length - 1 || lines[line].length > 1 ? [{ name: 'moveDown', label: '移到下一行' }] : []),
  ];

  return (
    <Animated.View
      layout={lifted ? undefined : reorderTransition}
      onLayout={({ nativeEvent: { layout } }) => {
        cards.value = { ...cards.value, [field]: { x: layout.x, y: layout.y, w: layout.width, h: layout.height } };
      }}
      style={[styles.cardSlot, lifted && styles.cardSlotLifted]}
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
          style={[styles.fieldCard, hidden && styles.fieldCardHidden, lifted && styles.fieldCardLifted, motion]}
        >
          <Ionicons name="reorder-two" size={16} color={hidden ? c.textDim : c.accentSoft} />
          <Text style={[styles.fieldText, hidden && styles.fieldTextHidden]} numberOfLines={1}>{label}</Text>
          <Pressable
            onPress={() => onToggle(field)}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={hidden ? `顯示${label}` : `隱藏${label}`}
            style={styles.eyeButton}
          >
            <Ionicons name={hidden ? 'eye-off-outline' : 'eye-outline'} size={18} color={hidden ? c.textDim : c.accentSoft} />
          </Pressable>
        </Animated.View>
      </GestureDetector>
    </Animated.View>
  );
}

/** 浮水印欄位卡片區：每一列＝照片上的一行，按住卡片拖曳排列，點眼睛隱藏 */
function StampFieldBoard({ layout, change, onDragActiveChange }: {
  layout: StampLayout;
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
  const [dragging, setDragging] = useState<StampField | null>(null);

  const begin = useCallback((field: StampField) => {
    setDragging(field);
    onDragActiveChange(true);
    Haptics.selectionAsync().catch(() => {});
  }, [onDragActiveChange]);

  const finish = useCallback((field: StampField, target: StampDropTarget | null) => {
    setDragging(null);
    onDragActiveChange(false);
    if (!target) return;
    const next = moveStampField(lines, field, target);
    if (JSON.stringify(next) === JSON.stringify(lines)) return;
    Haptics.selectionAsync().catch(() => {});
    change(stampLayoutFromLines(layout, next));
  }, [change, layout, lines, onDragActiveChange]);

  const toggle = useCallback((field: StampField) => change(toggleStampField(layout, field)), [change, layout]);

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

  return (
    <View style={styles.board} onLayout={({ nativeEvent }) => { boardWidth.value = nativeEvent.layout.width; }}>
      {lines.map((line, lineIndex) => (
        <View
          key={lineIndex}
          style={[styles.line, dragging && line.includes(dragging) && styles.lineLifted]}
          onLayout={({ nativeEvent: { layout: box } }) => {
            const next = [...rows.value];
            next[lineIndex] = { x: box.x, y: box.y, w: box.width, h: box.height };
            rows.value = next;
          }}
        >
          <View pointerEvents="none" style={styles.lineNumber}>
            <Text style={styles.lineNumberText}>{lineIndex + 1}</Text>
          </View>
          {line.map((field) => (
            <StampFieldCard
              key={field}
              field={field}
              line={lineIndex}
              lines={lines}
              hidden={hidden.includes(field)}
              lifted={dragging === field}
              rows={rows}
              cards={cards}
              zone={zone}
              boardWidth={boardWidth}
              indicator={indicator}
              onBegin={begin}
              onFinish={finish}
              onToggle={toggle}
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
    </View>
  );
}

export function PhotoStampLayoutSettings({ layout, appearance, change, onDragActiveChange }: {
  layout: StampLayout;
  appearance: StampAppearance;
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
          <Text style={styles.emptyPreview}>四個欄位都隱藏了，照片不會加上浮水印</Text>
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
        按住卡片拖曳排列：同一列的卡片印在同一行。點眼睛可隱藏，隱藏的欄位不會印在照片上。
      </Text>
      <StampFieldBoard layout={layout} change={change} onDragActiveChange={onDragActiveChange} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 10, gap: 7, backgroundColor: c.card, borderRadius: 12, marginBottom: 8 },
  heading: { color: c.text, fontSize: 17, fontWeight: '700' },
  label: { color: c.text, fontSize: 14, fontWeight: '600' },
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
  lineLifted: { zIndex: 10 },
  lineNumber: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 24, alignItems: 'center', justifyContent: 'center' },
  lineNumberText: { color: c.textMuted, fontSize: 12, fontWeight: '700' },
  cardSlot: { maxWidth: '100%' },
  cardSlotLifted: { zIndex: 10 },
  fieldCard: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 34, paddingLeft: 6, paddingRight: 2,
    borderRadius: 8, borderWidth: 1, borderColor: c.borderMuted, backgroundColor: c.card,
  },
  fieldCardHidden: { backgroundColor: c.bg, borderStyle: 'dashed' },
  fieldCardLifted: { borderColor: c.accentSoft, backgroundColor: c.elevated, boxShadow: c.shadow.floating },
  fieldText: { color: c.text, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  fieldTextHidden: { color: c.textDim, textDecorationLine: 'line-through' },
  eyeButton: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  newLineZone: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, height: 40,
    borderRadius: 10, borderWidth: 1, borderStyle: 'dashed',
  },
  newLineText: { color: c.textMuted, fontSize: 13 },
  // 拖曳中那一列會浮到最上層，插入線要再高一層才不會被蓋住
  marker: { position: 'absolute', zIndex: 20, borderRadius: 2, backgroundColor: c.accent },
});
