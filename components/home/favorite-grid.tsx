import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useState, type ComponentProps } from 'react';
import { PixelRatio, Platform, Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  Easing, measure, runOnJS, scrollTo, useAnimatedReaction, useAnimatedStyle, useSharedValue, withTiming,
  type AnimatedRef, type SharedValue,
} from 'react-native-reanimated';
import { AppTheme as c } from '@/constants/app-theme';
import { FAVORITE_GAP, gridHeight, gridSlot, moveId, slotAt } from '@/lib/favoriteGrid';

export type GridFeature = { id: string; title: string; subtitle: string; icon: string };
type IconName = ComponentProps<typeof Ionicons>['name'];

/* 和首頁的功能方塊同一個高度、同樣的樣子（圖示、名稱、兩行說明），使用者一看就對得上首頁。
   首頁方塊的高度：上下留白 12＋圖示 40＋間距 8＋名稱一行＋兩行說明（字放大時跟著變高）。 */
const tileHeightFor = (fontScale: number) => Math.ceil(12 * 2 + 40 + 8 + (22 + 2 + 36) * fontScale + 2);
const settle = { duration: 160, easing: Easing.out(Easing.cubic) };
const tick = () => { Haptics.selectionAsync().catch(() => {}); };

/** 方塊的內容：和首頁 AppFeatureCard 一樣的圖示、名稱、說明 */
function TileFace({ item, action }: { item: GridFeature; action: 'remove' | 'add' }) {
  return <>
    <View style={styles.icon}>
      <Ionicons name={item.icon as IconName} size={23} color={c.primaryFill} />
    </View>
    <Text style={styles.title} numberOfLines={1}>{item.title}</Text>
    <Text style={styles.subtitle} numberOfLines={2}>{item.subtitle}</Text>
    {action === 'add' && <View style={styles.corner} pointerEvents="none">
      <Ionicons name="add-circle" size={24} color={c.accent} />
    </View>}
  </>;
}

function DraggableTile({ item, index, count, columns, width, tileHeight, order, active, scrollRef, scrollOffset, contentHeight,
  onDragActiveChange, onDrop, onMove, onRemove }: {
  item: GridFeature; index: number; count: number; columns: number; width: number; tileHeight: number;
  order: SharedValue<string[]>; active: SharedValue<string>;
  scrollRef: AnimatedRef<Animated.ScrollView>; scrollOffset: SharedValue<number>; contentHeight: SharedValue<number>;
  onDragActiveChange: (active: boolean) => void; onDrop: (ids: string[]) => void;
  onMove: (from: number, to: number) => void; onRemove: () => void;
}) {
  const x = useSharedValue(0), y = useSharedValue(0);
  const startX = useSharedValue(0), startY = useSharedValue(0), startScroll = useSharedValue(0);
  const viewportTop = useSharedValue(0), viewportHeight = useSharedValue(0);
  const nativeMeasure = Platform.OS !== 'web';
  const id = item.id;

  // 排到第幾格就移到那一格；第一次出現直接放好，之後（別的方塊拖過來、刪掉或加入）滑過去
  useAnimatedReaction(() => order.value.indexOf(id), (slot, previous) => {
    if (slot < 0 || active.value === id) return;
    const place = gridSlot(slot, columns, width, tileHeight);
    if (previous === null) { x.value = place.x; y.value = place.y; }
    else { x.value = withTiming(place.x, settle); y.value = withTiming(place.y, settle); }
  }, [columns, width, tileHeight]);

  const began = useCallback(() => { tick(); onDragActiveChange(true); }, [onDragActiveChange]);
  const dropped = useCallback((ids: string[]) => { onDrop(ids); onDragActiveChange(false); }, [onDrop, onDragActiveChange]);

  const gesture = useMemo(() => Gesture.Pan()
    .enabled(count > 1)
    .maxPointers(1)
    .activateAfterLongPress(220)
    .onStart(() => {
      active.value = id;
      startX.value = x.value;
      startY.value = y.value;
      startScroll.value = scrollOffset.value;
      const viewport = nativeMeasure ? measure(scrollRef) : null;
      if (viewport) { viewportTop.value = viewport.pageY; viewportHeight.value = viewport.height; }
      runOnJS(began)();
    })
    .onUpdate(event => {
      // 拖到畫面上下邊緣時自動捲動，和其他拖曳排序一樣
      const top = viewportTop.value, height = viewportHeight.value, edge = 72;
      let next = scrollOffset.value;
      const maxScroll = Math.max(0, contentHeight.value - height);
      if (height > 0 && event.absoluteY < top + edge) {
        next = Math.max(0, next - 14 * Math.min(1, (top + edge - event.absoluteY) / edge));
      } else if (height > 0 && event.absoluteY > top + height - edge) {
        next = Math.min(maxScroll, next + 14 * Math.min(1, (event.absoluteY - (top + height - edge)) / edge));
      }
      if (next !== scrollOffset.value) { scrollOffset.value = next; scrollTo(scrollRef, 0, next, false); }
      const rows = Math.ceil(count / columns);
      const maxX = (columns - 1) * (width + FAVORITE_GAP), maxY = (rows - 1) * (tileHeight + FAVORITE_GAP);
      const nextX = Math.max(-width * .2, Math.min(maxX + width * .2, startX.value + event.translationX));
      const nextY = Math.max(-tileHeight * .3, Math.min(maxY + tileHeight * .3,
        startY.value + event.translationY + next - startScroll.value));
      x.value = nextX;
      y.value = nextY;
      const target = slotAt(nextX, nextY, count, columns, width, tileHeight);
      if (target !== order.value.indexOf(id)) {
        order.value = moveId(order.value, id, target);
        runOnJS(tick)();
      }
    })
    .onFinalize(() => {
      if (active.value !== id) return;
      const place = gridSlot(Math.max(0, order.value.indexOf(id)), columns, width, tileHeight);
      x.value = withTiming(place.x, settle);
      y.value = withTiming(place.y, settle, () => { active.value = ''; });
      runOnJS(dropped)(order.value.slice());
    }), [active, began, columns, contentHeight, count, dropped, id, nativeMeasure, order, scrollOffset, scrollRef,
    startScroll, startX, startY, tileHeight, viewportHeight, viewportTop, width, x, y]);

  const moving = useAnimatedStyle(() => {
    const lifted = active.value === id;
    return {
      zIndex: lifted ? 10 : 1,
      borderColor: lifted ? c.accent : c.borderSoft,
      transform: [{ translateX: x.value }, { translateY: y.value }, { scale: withTiming(lifted ? 1.05 : 1, { duration: 120 }) }],
    };
  });

  return <Animated.View style={[styles.tile, styles.floating, { width, height: tileHeight }, moving]}>
    <GestureDetector gesture={gesture}>
      <Animated.View style={styles.face} accessible accessibilityRole="adjustable"
        accessibilityLabel={`首頁第 ${index + 1} 個，${item.title}`}
        accessibilityHint={count > 1 ? '長按後拖曳到想要的位置' : undefined}
        accessibilityActions={[
          ...(index > 0 ? [{ name: 'decrement', label: '往前移' }] : []),
          ...(index + 1 < count ? [{ name: 'increment', label: '往後移' }] : []),
        ]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (nativeEvent.actionName === 'decrement' && index > 0) onMove(index, index - 1);
          if (nativeEvent.actionName === 'increment' && index + 1 < count) onMove(index, index + 1);
        }}>
        <TileFace item={item} action="remove" />
      </Animated.View>
    </GestureDetector>
    <Pressable accessibilityRole="button" accessibilityLabel={`把${item.title}從首頁移除`} hitSlop={6}
      style={styles.corner} onPress={onRemove}>
      <Ionicons name="remove-circle" size={24} color={c.danger} />
    </Pressable>
  </Animated.View>;
}

/**
 * 「自訂常用功能」放在首頁的功能：排成和首頁一樣的方塊（手機兩欄、iPad 四欄，由左到右、由上到下），
 * 長按方塊就能拖到想要的位置，其他方塊會自動讓位。
 */
export function FavoriteGrid({ items, columns, scrollRef, scrollOffset, contentHeight, onChange, onRemove,
  onDragActiveChange }: {
  items: GridFeature[]; columns: number;
  scrollRef: AnimatedRef<Animated.ScrollView>; scrollOffset: SharedValue<number>; contentHeight: SharedValue<number>;
  onChange: (ids: string[]) => void; onRemove: (id: string) => void; onDragActiveChange: (active: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  const tileHeight = tileHeightFor(PixelRatio.getFontScale());
  const ids = items.map(item => item.id);
  const key = ids.join('|');
  const order = useSharedValue<string[]>(ids);
  const active = useSharedValue('');
  // 加入、移除或放開後，以畫面上的清單為準
  useEffect(() => { order.value = key ? key.split('|') : []; }, [key, order]);
  const tileWidth = width > 0 ? (width - FAVORITE_GAP * (columns - 1)) / columns : 0;
  const onLayout = (event: LayoutChangeEvent) => setWidth(event.nativeEvent.layout.width);
  const move = useCallback((from: number, to: number) => {
    const next = ids.slice();
    const [picked] = next.splice(from, 1);
    next.splice(to, 0, picked);
    tick();
    onChange(next);
  }, [ids, onChange]);
  return <View onLayout={onLayout} style={{ height: gridHeight(items.length, columns, tileHeight) }}>
    {tileWidth > 0 && items.map((item, index) => <DraggableTile key={item.id} item={item} index={index}
      count={items.length} columns={columns} width={tileWidth} tileHeight={tileHeight} order={order} active={active} scrollRef={scrollRef}
      scrollOffset={scrollOffset} contentHeight={contentHeight} onDragActiveChange={onDragActiveChange}
      onDrop={onChange} onMove={move} onRemove={() => onRemove(item.id)} />)}
  </View>;
}

/** 「其他功能」：同樣的方塊，點一下加到首頁（排在最後面） */
export function AddableGrid({ items, columns, onAdd }: { items: GridFeature[]; columns: number; onAdd: (id: string) => void }) {
  const basis = columns === 4 ? '23.5%' : '48%';
  const tileHeight = tileHeightFor(PixelRatio.getFontScale());
  return <View style={styles.wrap}>
    {items.map(item => <Pressable key={item.id} accessibilityRole="button" accessibilityLabel={`把${item.title}加到首頁`}
      onPress={() => onAdd(item.id)}
      style={({ pressed }) => [styles.tile, styles.loose, { flexBasis: basis, maxWidth: basis, height: tileHeight }, pressed && styles.pressed]}>
      <TileFace item={item} action="add" />
    </Pressable>)}
  </View>;
}

const styles = StyleSheet.create({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: FAVORITE_GAP },
  tile: {
    backgroundColor: c.card,
    borderRadius: c.radius.xl,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.borderSoft,
    boxShadow: c.shadow.card,
  },
  floating: { position: 'absolute', left: 0, top: 0 },
  loose: { padding: c.spacing.sm, opacity: 0.8 },
  face: { flex: 1, padding: c.spacing.sm },
  icon: {
    backgroundColor: c.bg, width: 40, height: 40, borderRadius: c.radius.lg, borderCurve: 'continuous',
    alignItems: 'center', justifyContent: 'center', marginBottom: c.spacing.xs,
  },
  title: { ...c.typography.headline, color: c.text, paddingRight: 22, flexShrink: 0 },
  subtitle: { ...c.typography.footnote, color: c.textMuted, paddingTop: 2, flexShrink: 0 },
  corner: { position: 'absolute', top: 2, right: 2, width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
});
