import { useKeyboardShown } from '@/hooks/use-keyboard-shown';

/** A docked keyboard already covers the bottom safe area. */
export function useInputBottomPadding(restingPadding: number) {
  const keyboardVisible = useKeyboardShown();
  return keyboardVisible ? 6 : restingPadding;
}
