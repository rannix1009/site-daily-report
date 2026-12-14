import React, { forwardRef, useCallback, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { cancelAnimation, runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { addDays } from '@/lib/dateUtils';

type Step = -1 | 1;
export type DatePagerHandle = { move: (step: Step) => void };
type Props = {
  page: Date;
  unit: 'week' | 'month';
  onPageChange: (page: Date) => void;
  renderPage: (page: Date) => React.ReactNode;
};
const offsets = [-1, 0, 1] as const;

/** Keep just the neighbouring dates mounted, regardless of how far the user browses. */
export const DatePager = forwardRef<DatePagerHandle, Props>(function DatePager({ page, unit, onPageChange, renderPage }, ref) {
  const [width, setWidth] = useState(0);
  const translation = useSharedValue(0);
  const settling = useSharedValue(false);
  const stamp = page.getTime();
  const current = useRef(stamp);
  const dates = useMemo(() => {
    const anchor = new Date(stamp);
    return offsets.map(offset => unit === 'week' ? addDays(anchor, offset * 7)
      : new Date(anchor.getFullYear(), anchor.getMonth() + offset, 1));
  }, [stamp, unit]);

  useLayoutEffect(() => {
    current.current = stamp;
    cancelAnimation(translation);
    translation.value = 0;
    settling.value = false;
    return () => cancelAnimation(translation);
  }, [stamp, width, translation, settling]);

  const commit = useCallback((step: Step) => {
    if (current.current === stamp) onPageChange(dates[step + 1]);
  }, [dates, onPageChange, stamp]);

  const settle = useCallback((step: -1 | 0 | 1) => {
    'worklet';
    if (!width || settling.value) return;
    settling.value = true;
    translation.value = withTiming(-step * width, { duration: 185 }, finished => {
      if (!finished) return;
      if (step) runOnJS(commit)(step);
      else settling.value = false;
    });
  }, [width, settling, translation, commit]);
  useImperativeHandle(ref, () => ({ move: settle }), [settle]);
  const pan = useMemo(() => Gesture.Pan().activeOffsetX([-10, 10]).failOffsetY([-14, 14])
    .onUpdate(e => {
      if (!settling.value) translation.value = Math.max(-width, Math.min(width, e.translationX));
    }).onEnd(e => {
      const dx = e.translationX;
      const turn = Math.abs(dx) >= width * 0.23 || (Math.abs(dx) > 12 && dx * e.velocityX > 0 && Math.abs(e.velocityX) > 500);
      settle(turn ? (dx < 0 ? 1 : -1) : 0);
    }).onFinalize((_e, success) => {
      if (!success && translation.value !== 0 && !settling.value) settle(0);
    }), [settle, settling, translation, width]);
  const track = useAnimatedStyle(() => ({ transform: [{ translateX: translation.value - width }] }));

  return <GestureHandlerRootView style={styles.viewport} onLayout={e => setWidth(e.nativeEvent.layout.width)}>
    {width > 0 && <GestureDetector gesture={pan} touchAction="pan-y">
      <Animated.View collapsable={false} style={[styles.track, { width: width * 3 }, track]}>
        {dates.map((date, i) => <View key={date.getTime()} style={{ width }} pointerEvents={i === 1 ? 'auto' : 'none'}
          accessibilityElementsHidden={i !== 1} importantForAccessibility={i === 1 ? 'auto' : 'no-hide-descendants'} aria-hidden={i !== 1}>
          {renderPage(date)}
        </View>)}
      </Animated.View>
    </GestureDetector>}
  </GestureHandlerRootView>;
});
const styles = StyleSheet.create({
  viewport: { overflow: 'hidden', alignSelf: 'stretch' },
  track: { flexDirection: 'row', alignItems: 'flex-start' },
});
