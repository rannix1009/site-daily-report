import { useKeyboardState } from 'react-native-keyboard-controller';

/** A docked keyboard already covers the bottom safe area. */
export function useInputBottomPadding(restingPadding: number) {
  const keyboardVisible = useKeyboardState(state => state.isVisible);
  return keyboardVisible ? 6 : restingPadding;
}
