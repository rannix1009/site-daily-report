import * as Haptics from 'expo-haptics';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { Platform, Pressable, View, type GestureResponderEvent, type ViewProps } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import type { LayoutPoint, LayoutRect } from '@/lib/daily-report/layout';
import { SortableScrollGesture } from './sortable-scroll';

export type ReportDrag = {
  start: (point: LayoutPoint) => void;
  update: (point: LayoutPoint) => void;
  drop: (point: LayoutPoint) => void;
  cancel: () => void;
};

type Props = Pick<ViewProps, 'style' | 'accessibilityLabel' | 'accessibilityHint' | 'accessibilityActions' | 'accessibilityState'
  | 'onAccessibilityAction'> & {
  onPress: () => void;
  drag?: ReportDrag;
  pressedStyle?: ViewProps['style'];
  webTouchAction?: 'none' | 'pan-y';
  webDragAxis?: 'vertical' | 'both';
  children: ReactNode;
};

const native = Platform.OS !== 'web';
const gripMovement = 5;
const gripTapDuration = 240;
// 施工日報的卡片要按住這麼久才會開始移動；還沒到時間就滑動手指，就當作捲動畫面
export const DRAG_HOLD_MS = 420;
const holdSlop = 10;

export type DragView = Pick<View, 'measureInWindow'>;

export function measureDragView(view: DragView | null | undefined) {
  return new Promise<LayoutRect | undefined>(resolve => {
    if (!view) { resolve(undefined); return; }
    view.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x, y, width, height } : undefined));
  });
}

function touchPoint({ nativeEvent }: GestureResponderEvent): LayoutPoint {
  return { x: nativeEvent.pageX, y: nativeEvent.pageY };
}

function hasMoved(origin: LayoutPoint, point: LayoutPoint): boolean {
  return Math.hypot(point.x - origin.x, point.y - origin.y) >= gripMovement;
}

type GripProps = Props & {
  drag: ReportDrag;
  /** 按住多久（毫秒）才開始拖曳；0 表示一碰就能拖 */
  holdDuration?: number;
};

export function ReportDragGrip(props: GripProps) {
  return native ? <NativeDragGrip {...props} /> : <ReportDragTarget {...props} />;
}

type GripTouch = {
  drag: ReportDrag; origin: LayoutPoint; pressedAt: number; moved: boolean;
  /** 已經開始拖曳（畫面捲動鎖住） */
  picked: boolean;
  /** 按住時間還沒到就滑動了：這次是捲動畫面，不拖曳 */
  scrolling: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

function NativeDragGrip({
  onPress, drag, children, accessibilityActions, onAccessibilityAction, style, accessibilityLabel, accessibilityHint,
  holdDuration = 0,
}: GripProps) {
  const scroll = useContext(SortableScrollGesture);
  const active = useRef<GripTouch | null>(null);

  function pick(gesture: GripTouch) {
    gesture.picked = true;
    // Take ownership so the scroll view cannot start scrolling while dragging.
    scroll?.setDragging(true);
    gesture.drag.start(gesture.origin);
  }

  function finish() {
    const gesture = active.current;
    if (!gesture) return;
    active.current = null;
    if (gesture.timer) clearTimeout(gesture.timer);
    if (!gesture.picked) return;
    gesture.drag.cancel();
    scroll?.setDragging(false);
  }

  useEffect(() => () => {
    const gesture = active.current;
    if (!gesture) return;
    active.current = null;
    if (gesture.timer) clearTimeout(gesture.timer);
    if (gesture.picked) scroll?.setDragging(false);
  }, [scroll]);

  return <View style={style} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
    accessible accessibilityRole="button" collapsable={false} onAccessibilityTap={onPress}
    accessibilityActions={[{ name: 'activate' }, ...(accessibilityActions ?? [])]}
    onAccessibilityAction={event => {
      if (event.nativeEvent.actionName === 'activate') onPress();
      else onAccessibilityAction?.(event);
    }}
    onStartShouldSetResponder={() => true}
    // 還沒按住到開始拖曳前，捲動畫面可以接手這次觸控
    onResponderTerminationRequest={() => holdDuration > 0 && !active.current?.picked}
    onResponderGrant={event => {
      const gesture: GripTouch = { drag, origin: touchPoint(event), pressedAt: Date.now(), moved: false, picked: false, scrolling: false };
      active.current = gesture;
      if (holdDuration <= 0) {
        pick(gesture);
        return;
      }
      gesture.timer = setTimeout(() => {
        gesture.timer = undefined;
        if (active.current !== gesture || gesture.scrolling) return;
        pick(gesture);
        void Haptics.selectionAsync().catch(() => {});
      }, holdDuration);
    }}
    onResponderMove={event => {
      const gesture = active.current;
      if (!gesture) return;
      if (event.nativeEvent.touches.length !== 1) {
        finish();
        return;
      }
      const point = touchPoint(event);
      if (!gesture.picked) {
        // 按住時間還沒到就滑動：讓畫面捲動，這次不拖曳
        if (!gesture.scrolling && Math.hypot(point.x - gesture.origin.x, point.y - gesture.origin.y) >= holdSlop) {
          gesture.scrolling = true;
          if (gesture.timer) clearTimeout(gesture.timer);
          gesture.timer = undefined;
        }
        return;
      }
      if (!gesture.moved) {
        if (!hasMoved(gesture.origin, point)) return;
        gesture.moved = true;
        if (holdDuration <= 0) void Haptics.selectionAsync().catch(() => {});
      }
      gesture.drag.update(point);
    }}
    onResponderRelease={event => {
      const gesture = active.current;
      if (!gesture) return;
      const point = touchPoint(event);
      if (!gesture.picked) {
        // 沒按到時間就放開：沒滑動就當作點一下
        const tapped = !gesture.scrolling && !hasMoved(gesture.origin, point);
        finish();
        if (tapped) onPress();
        return;
      }
      const moved = gesture.moved || hasMoved(gesture.origin, point);
      const tapped = holdDuration <= 0 && !moved && Date.now() - gesture.pressedAt <= gripTapDuration;
      if (moved) gesture.drag.drop(point);
      finish();
      if (tapped) onPress();
    }}
    onResponderTerminate={finish}>
    {children}
  </View>;
}

export function ReportDragTarget({
  onPress, drag, style, pressedStyle, webTouchAction = 'none', webDragAxis = 'vertical', children,
  accessibilityActions, onAccessibilityAction, ...props
}: Props) {
  const scroll = useContext(SortableScrollGesture);
  const current = useRef({ drag, onPress });
  const active = useRef<ReportDrag | null>(null);
  const lastDrag = useRef(-Infinity);
  const canDrag = !!drag;

  useLayoutEffect(() => { current.current = { drag, onPress }; }, [drag, onPress]);
  useEffect(() => () => { if (active.current) scroll?.setDragging(false); }, [scroll]);

  const gesture = useMemo(() => {
    const pan = Gesture.Pan().maxPointers(1).shouldCancelWhenOutside(false).runOnJS(true);
    if (native) {
      pan.activateAfterLongPress(DRAG_HOLD_MS);
      if (scroll?.gesture) pan.blocksExternalGesture(scroll.gesture);
    } else if (webDragAxis === 'vertical') {
      pan.activeOffsetY([-6, 6]);
    } else {
      pan.minDistance(6);
    }
    pan.onStart(event => {
      active.current = current.current.drag ?? null;
      if (!active.current) return;
      scroll?.setDragging(true);
      active.current.start({ x: event.absoluteX, y: event.absoluteY });
      if (native) void Haptics.selectionAsync().catch(() => {});
    }).onUpdate(event => {
      active.current?.update({ x: event.absoluteX, y: event.absoluteY });
    }).onEnd((event, success) => {
      if (success) active.current?.drop({ x: event.absoluteX, y: event.absoluteY });
    }).onFinalize(() => {
      if (!active.current) return;
      active.current.cancel();
      active.current = null;
      lastDrag.current = Date.now();
      scroll?.setDragging(false);
    });

    if (!native) return pan;
    const tap = Gesture.Tap().maxDuration(DRAG_HOLD_MS).maxDistance(9).runOnJS(true).onEnd((_event, success) => {
      if (success) current.current.onPress();
    });
    return Gesture.Exclusive(pan, tap);
  }, [scroll, webDragAxis]);

  if (!canDrag) return <Pressable {...props} accessibilityRole="button" onPress={onPress}
    style={({ pressed }) => [style, pressed && pressedStyle]}
    accessibilityActions={accessibilityActions} onAccessibilityAction={onAccessibilityAction}>{children}</Pressable>;

  return <GestureDetector gesture={gesture} touchAction={webTouchAction}>
    {native
      ? <View {...props} style={style} accessible accessibilityRole="button" onAccessibilityTap={onPress} collapsable={false}
        accessibilityActions={[{ name: 'activate' }, ...(accessibilityActions ?? [])]}
        onAccessibilityAction={event => {
          if (event.nativeEvent.actionName === 'activate') onPress();
          else onAccessibilityAction?.(event);
        }}>
        {children}
      </View>
      : <Pressable {...props} accessibilityRole="button" collapsable={false}
        style={({ pressed }) => [style, pressed && pressedStyle]}
        accessibilityActions={accessibilityActions} onAccessibilityAction={onAccessibilityAction}
        onPress={() => { if (!active.current && Date.now() - lastDrag.current > 240) onPress(); }}>
        {children}
      </Pressable>}
  </GestureDetector>;
}
