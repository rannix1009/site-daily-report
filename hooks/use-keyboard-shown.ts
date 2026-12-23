import { useEffect, useState } from 'react';
import { KeyboardController, KeyboardEvents } from 'react-native-keyboard-controller';

/**
 * 鍵盤「開始升起」就是 true、「開始收起」就是 false。
 * 不等鍵盤動畫結束才改，畫面上的東西才不會在鍵盤停下來之後又晚一步跳一下。
 */
export function useKeyboardShown() {
  const [shown, setShown] = useState(() => KeyboardController.isVisible());
  useEffect(() => {
    const show = KeyboardEvents.addListener('keyboardWillShow', () => setShown(true));
    const hide = KeyboardEvents.addListener('keyboardWillHide', () => setShown(false));
    // 掛上監聽之前鍵盤可能已經變了，再對一次
    setShown(KeyboardController.isVisible());
    return () => { show.remove(); hide.remove(); };
  }, []);
  return shown;
}
