import { Ionicons } from '@expo/vector-icons';
import { useLayoutEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, LinearTransition, runOnJS, useAnimatedStyle, useSharedValue, withTiming,
} from 'react-native-reanimated';
import { PhotoStamp } from '@/components/photo/PhotoStamp';
import { siteOptionBorder } from '@/components/site/siteOptionBorders';
import { AppTheme as c } from '@/constants/app-theme';
import {
  buildStampText, getStampLineBreaks, stampFields, stampPositionAt, stampPositionList, stampPositions,
  type StampAppearance, type StampField, type StampLayout, type StampPosition,
} from '@/lib/photoStampPrefs';

const previewHeight = 138;
const settle = { duration: 140, easing: Easing.out(Easing.cubic) };
const reorderTransition = LinearTransition.duration(165).easing(Easing.out(Easing.cubic));
const sample = { date: '日期', project: '專案名稱', building: 'C1 棟', caption: '工項說明' };

function StampDropGuide({ position, active }: {
  position: StampPosition;
  active: ReturnType<typeof useSharedValue<StampPosition | null>>;
}) {
  const style = useAnimatedStyle(() => ({
    opacity: active.value === null ? 0 : active.value === position ? 1 : 0.24,
  }));
  return <Animated.View style={[styles.zone, style]} />;
}

export function PhotoStampLayoutSettings({ layout, appearance, change, onDragActiveChange }: {
  layout: StampLayout;
  appearance: StampAppearance;
  change: (value: StampLayout) => void;
  onDragActiveChange: (active: boolean) => void;
}) {
  const [previewWidth, setPreviewWidth] = useState(0);
  const [picked, setPicked] = useState<StampField | null>(null);
  const breaks = getStampLineBreaks(layout);
  const viewport = useSharedValue({ width: 0, height: 0 });
  const handleSize = useSharedValue({ width: 0, height: 0 });
  const offsetX = useSharedValue(0);
  const offsetY = useSharedValue(0);
  const dragStart = useSharedValue({ x: 0, y: 0, fingerX: 0, fingerY: 0, left: 0, top: 0 });
  const destination = useSharedValue<StampPosition | null>(null);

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

  const selectField = (field: StampField) => {
    if (picked === field) {
      setPicked(null);
      return;
    }
    if (!picked) {
      setPicked(field);
      return;
    }
    const order = layout.order.map((item) => item === picked ? field : item === field ? picked : item);
    change({ ...layout, order });
    setPicked(null);
  };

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
        <PhotoStamp width={previewWidth} height={previewHeight} anchor={layout.position}
          appearance={{ ...appearance, size: Math.max(0.071, appearance.size) }}
          text={buildStampText(layout, sample)} selected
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

      <Text style={styles.label}>顯示順序</Text>
      <Text style={styles.hint} accessibilityLiveRegion="polite">
        {picked ? `已選取「${stampFields[picked]}」，再點另一個欄位即可交換。` : '依序點兩個欄位，可交換位置。'}
      </Text>
      <View style={styles.grid}>
        {layout.order.map((field, index) => (
          <Animated.View key={field} layout={reorderTransition} style={styles.fieldSlot}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: picked === field }}
              accessibilityLabel={`第 ${index + 1} 個欄位 ${stampFields[field]}`}
              onPress={() => selectField(field)} style={[styles.field, picked === field && styles.active]}>
              <Text style={styles.number}>{index + 1}.</Text>
              <Text style={styles.label}>{stampFields[field]}</Text>
              {picked === field && <Ionicons name="swap-horizontal" size={16} color={c.accentSoft} />}
            </Pressable>
          </Animated.View>
        ))}
      </View>
      <Text style={styles.label}>換行設定</Text>
      <View>
        {breaks.map((newLine, index) => {
          const fields = `${stampFields[layout.order[index]]} → ${stampFields[layout.order[index + 1]]}`;
          return <Pressable key={index} accessibilityRole="button"
            accessibilityLabel={`${fields}，${newLine ? '換行' : '同一行'}`}
            accessibilityHint="點一下切換同行或換行"
            onPress={() => {
              const lineBreaks = getStampLineBreaks(layout);
              lineBreaks[index] = !newLine;
              change({ ...layout, lineBreaks });
            }} style={styles.breakRow}>
            <Text style={styles.breakFields}>{fields}</Text>
            <Text style={[styles.breakChoice, !newLine && styles.sameLine]}>{newLine ? '↵ 換行' : '同一行'}</Text>
          </Pressable>;
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { padding: 10, gap: 7, backgroundColor: c.card, borderRadius: 12 },
  heading: { color: c.text, fontSize: 17, fontWeight: '700' },
  label: { color: c.text, fontSize: 14, fontWeight: '600' },
  hint: { color: c.textMuted, fontSize: 13, lineHeight: 18 },
  positionLabel: { color: c.accentSoft, fontSize: 12, textAlign: 'center' },
  sample: { height: previewHeight, overflow: 'hidden', borderRadius: 8, backgroundColor: c.elevated },
  guides: { ...StyleSheet.absoluteFillObject, flexDirection: 'row', flexWrap: 'wrap' },
  zone: { width: '33.333%', height: '50%', borderWidth: 1, borderColor: c.accentSoft, backgroundColor: c.accentMuted },
  stampHandle: { maxWidth: '100%' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  fieldSlot: { flexBasis: '47%', flexGrow: 1, minWidth: 0 },
  field: { ...siteOptionBorder, minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 8, paddingHorizontal: 8, backgroundColor: c.inset },
  active: { backgroundColor: c.accentMuted, borderColor: c.accentSoft },
  number: { color: c.accentSoft, fontSize: 14, fontWeight: '700' },
  breakRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  breakFields: { flex: 1, color: c.textSecondary, fontSize: 13 },
  breakChoice: { minWidth: 74, textAlign: 'center', padding: 7, color: c.textSecondary, backgroundColor: c.inset,
    borderRadius: 8, fontSize: 13, fontWeight: '700' },
  sameLine: { backgroundColor: c.accentMuted, color: c.accentSoft },
});
