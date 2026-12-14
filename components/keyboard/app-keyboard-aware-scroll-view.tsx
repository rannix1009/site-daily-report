import React from 'react';
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller';

export function AppKeyboardAwareScrollView(props: React.ComponentPropsWithRef<typeof KeyboardAwareScrollView>) {
  return <KeyboardAwareScrollView keyboardShouldPersistTaps="handled" {...props} />;
}
