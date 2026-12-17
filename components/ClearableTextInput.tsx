import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { AppTheme } from '@/constants/app-theme';

export function ClearableTextInput(props: TextInputProps & {
  onClear?: () => void;
  /** 多行輸入框也把叉叉放在上下正中間（例如聊天列那種會長高的輸入框） */
  centerClearButton?: boolean;
}) {
  const { onClear, centerClearButton, style, ...rest } = props;
  const flatStyle = StyleSheet.flatten(style || {}) || {};
  const {
    flex,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    marginHorizontal,
    marginVertical,
    margin,
    width,
    alignSelf,
    flexBasis,
    flexGrow,
    flexShrink,
  } = flatStyle as any;

  const wrapperStyle = {
    flex,
    marginLeft,
    marginRight,
    marginTop,
    marginBottom,
    marginHorizontal,
    marginVertical,
    margin,
    width,
    alignSelf,
    flexBasis,
    flexGrow,
    flexShrink,
    position: 'relative' as const,
    justifyContent: 'center' as const,
  };

  const innerStyle: Record<string, any> = { ...flatStyle };
  [
    'flex',
    'marginLeft',
    'marginRight',
    'marginTop',
    'marginBottom',
    'marginHorizontal',
    'marginVertical',
    'margin',
    'alignSelf',
    'flexBasis',
    'flexGrow',
    'flexShrink',
  ].forEach((key) => delete innerStyle[key]);

  return (
    <View style={wrapperStyle}>
      <TextInput
        {...rest}
        clearButtonMode="never"
        multiline={props.multiline}
        style={[innerStyle, styles.inputClearance]}
      />
      {!!props.value && (
        <Pressable
          accessibilityLabel="清除輸入內容"
          accessibilityRole="button"
          hitSlop={6}
          onPress={() => {
            props.onChangeText?.('');
            onClear?.();
          }}
          style={({ pressed }) => [
            styles.clearButton,
            props.multiline && !centerClearButton
              ? { top: Number(innerStyle.paddingTop || innerStyle.padding || 8) }
              : styles.clearButtonCentered,
            pressed && styles.pressed,
          ]}
        >
          <Ionicons name="close-circle" size={18} color={AppTheme.textDim} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  inputClearance: { paddingRight: AppTheme.control.minimumHitSize },
  clearButton: {
    position: 'absolute',
    right: 0,
    width: AppTheme.control.minimumHitSize,
    height: AppTheme.control.minimumHitSize,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  clearButtonCentered: { top: 0, bottom: 0, height: undefined },
  pressed: { opacity: 0.45 },
});
