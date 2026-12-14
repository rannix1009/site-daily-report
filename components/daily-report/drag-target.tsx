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

export function ReportDragGrip(props: Props & { drag: ReportDrag }) {
  return native ? <NativeDragGrip {...props} /> : <ReportDragTarget {...props} />;
}

function NativeDragGrip({
  onPress, drag, children, accessibilityActions, onAccessibilityAction, style, accessibilityLabel, accessibilityHint,
}: Props & { drag: ReportDrag }) {
  const scroll = useContext(SortableScrollGesture);
  const active = useRef<{ drag: ReportDrag; origin: LayoutPoint; pressedAt: number; moved: boolean } | null>(null);

  function finish() {
    const gesture = active.current;
    if (!gesture) return;
    active.current = null;
    gesture.drag.cancel();
    scroll?.setDragging(false);
  }

  useEffect(() => () => {
    if (active.current) {
      active.current = null;
      scroll?.setDragging(false);
    }
  }, [scroll]);

  return <View style={style} accessibilityLabel={accessibilityLabel} accessibilityHint={accessibilityHint}
    accessible accessibilityRole="button" collapsable={false} onAccessibilityTap={onPress}
    accessibilityActions={[{ name: 'activate' }, ...(accessibilityActions ?? [])]}
    onAccessibilityAction={event => {
      if (event.nativeEvent.actionName === 'activate') onPress();
      else onAccessibilityAction?.(event);
    }}
    onStartShouldSetResponder={() => true}
    onResponderTerminationRequest={() => false}
    onResponderGrant={event => {
      const origin = touchPoint(event);
      active.current = { drag, origin, pressedAt: Date.now(), moved: false };
      // Take ownership on touch-down so the scroll view cannot start scrolling first.
      scroll?.setDragging(true);
      drag.start(origin);
    }}
    onResponderMove={event => {
      const gesture = active.current;
      if (!gesture) return;
      if (event.nativeEvent.touches.length !== 1) {
        finish();
        return;
      }
      const point = touchPoint(event);
      if (!gesture.moved) {
        if (!hasMoved(gesture.origin, point)) return;
        gesture.moved = true;
        void Haptics.selectionAsync().catch(() => {});
      }
      gesture.drag.update(point);
    }}
    onResponderRelease={event => {
      const gesture = active.current;
      if (!gesture) return;
      const point = touchPoint(event);
      const moved = gesture.moved || hasMoved(gesture.origin, point);
      const tapped = !moved && Date.now() - gesture.pressedAt <= gripTapDuration;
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
      pan.activateAfterLongPress(210);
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
    const tap = Gesture.Tap().maxDuration(240).maxDistance(9).runOnJS(true).onEnd((_event, success) => {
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
