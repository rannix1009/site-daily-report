import { createContext, useCallback, useContext, useMemo, useRef, useState, type ComponentProps } from 'react';
import { Platform, type ScrollView } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';

export const SortableScrollGesture = createContext<{
  gesture?: ReturnType<typeof Gesture.Native>;
  setDragging: (active: boolean) => void;
} | null>(null);

function NativeSortableScroller(props: ComponentProps<typeof Animated.ScrollView>) {
  const scroll = useContext(SortableScrollGesture);
  const view = <Animated.ScrollView {...props} />;
  return scroll?.gesture ? <GestureDetector gesture={scroll.gesture}>{view}</GestureDetector> : view;
}

type Props = Omit<ComponentProps<typeof AppKeyboardAwareScrollView>, 'ref'> & { coordinateNativePan?: boolean };

export function SortableScrollView({ coordinateNativePan = false, ...props }: Props) {
  const scrollRef = useRef<ScrollView>(null);
  const dragCount = useRef(0);
  const [locked, setLocked] = useState(false);
  const scrollEnabled = props.scrollEnabled !== false;
  const canCancelContentTouches = props.canCancelContentTouches !== false;
  const setDragging = useCallback((active: boolean) => {
    const wasLocked = dragCount.current > 0;
    dragCount.current = Math.max(0, dragCount.current + (active ? 1 : -1));
    const isLocked = dragCount.current > 0;
    if (wasLocked === isLocked) return;
    // Apply immediately to the native view, then keep the rendered props in sync.
    scrollRef.current?.getNativeScrollRef()?.setNativeProps({
      scrollEnabled: scrollEnabled && !isLocked,
      canCancelContentTouches: canCancelContentTouches && !isLocked,
    });
    setLocked(isLocked);
  }, [scrollEnabled, canCancelContentTouches]);
  const scroll = useMemo(() => ({
    gesture: coordinateNativePan ? Gesture.Native() : undefined,
    setDragging,
  }), [coordinateNativePan, setDragging]);
  if (Platform.OS === 'web') return <AppKeyboardAwareScrollView {...props} />;

  return <SortableScrollGesture.Provider value={scroll}>
    <AppKeyboardAwareScrollView {...props} ref={scrollRef}
      ScrollViewComponent={coordinateNativePan ? NativeSortableScroller : props.ScrollViewComponent}
      scrollEnabled={scrollEnabled && !locked} canCancelContentTouches={canCancelContentTouches && !locked} />
  </SortableScrollGesture.Provider>;
}
