import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import { useAnimatedStyle } from 'react-native-reanimated';

/**
 * 貼在畫面最下面的按鈕列（或輸入框）用的底部留白。
 * 沒有鍵盤時留出 iPhone 底部的安全距離（resting）；鍵盤升起時，留白跟著鍵盤一起一格一格縮成 open。
 * 以前要等鍵盤完全停下來才把留白拿掉，按鈕會晚一步往下跳；這樣跟著鍵盤同步，不會跳。
 * 要放在 Reanimated 的 Animated.View 上。
 */
export function useKeyboardDockStyle(resting: number, open = 6) {
  const { progress } = useReanimatedKeyboardAnimation();
  return useAnimatedStyle(() => {
    const amount = Math.min(1, Math.max(0, progress.value));
    return { paddingBottom: resting + (open - resting) * amount };
  }, [resting, open]);
}
