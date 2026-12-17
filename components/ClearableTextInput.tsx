import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import {
  Pressable,
  StyleSheet,
  TextInput,
  type TextInputProps,
  View,
} from 'react-native';

import { AppTheme } from '@/constants/app-theme';
import { clearButtonPlacement } from '@/lib/clearButtonPlacement';

const BUTTON_SIZE = AppTheme.control.minimumHitSize;

export function ClearableTextInput(props: TextInputProps & {
  onClear?: () => void;
  /** 多行輸入框也把叉叉放在上下正中間（例如聊天列那種會長高的輸入框） */
  centerClearButton?: boolean;
}) {
  const { onClear, centerClearButton, style, onLayout, ...rest } = props;
  const [height, setHeight] = useState(0);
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
  // 內距拆成上下左右各自的值：網頁版遇到 padding／paddingHorizontal 會蓋掉右邊留給叉叉的空間，文字就會跑到叉叉底下
  const { padding, paddingHorizontal, paddingVertical } = innerStyle;
  innerStyle.paddingLeft = innerStyle.paddingLeft ?? paddingHorizontal ?? padding;
  innerStyle.paddingTop = innerStyle.paddingTop ?? paddingVertical ?? padding;
  innerStyle.paddingBottom = innerStyle.paddingBottom ?? paddingVertical ?? padding;
  delete innerStyle.padding;
  delete innerStyle.paddingHorizontal;
  delete innerStyle.paddingVertical;

  const placement = clearButtonPlacement(innerStyle, height, !!props.multiline, !!centerClearButton, BUTTON_SIZE);

  return (
    <View style={wrapperStyle}>
      <TextInput
        {...rest}
        clearButtonMode="never"
        multiline={props.multiline}
        style={[innerStyle, styles.inputClearance]}
        onLayout={(event) => {
          setHeight(event.nativeEvent.layout.height);
          onLayout?.(event);
        }}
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
            // 不要靠「把高度設成 undefined」來置中：網頁版會忽略，叉叉就會跑到最上面
            placement.centered ? styles.clearButtonCentered : { top: placement.top, height: BUTTON_SIZE },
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
    width: BUTTON_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  clearButtonCentered: { top: 0, bottom: 0 },
  pressed: { opacity: 0.45 },
});
