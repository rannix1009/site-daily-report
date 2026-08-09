import React from 'react';
import { TextInput, TextInputProps, TouchableOpacity, View, StyleSheet, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

import { AppTheme } from '@/constants/app-theme';
export function ClearableTextInput(props: TextInputProps & { onClear?: () => void }) {
  const { onClear, style, ...rest } = props;
  
  const flatStyle = StyleSheet.flatten(style || {}) || {};
  const { 
    flex, marginLeft, marginRight, marginTop, marginBottom, 
    marginHorizontal, marginVertical, margin, width, alignSelf, flexBasis, flexGrow, flexShrink
  } = flatStyle as any;

  const wrapperStyle = {
    flex, marginLeft, marginRight, marginTop, marginBottom,
    marginHorizontal, marginVertical, margin, width, alignSelf, flexBasis, flexGrow, flexShrink,
    position: 'relative' as const,
    justifyContent: 'center' as const,
  };

  const innerStyle = { ...flatStyle };
  delete innerStyle.flex;
  delete innerStyle.marginLeft;
  delete innerStyle.marginRight;
  delete innerStyle.marginTop;
  delete innerStyle.marginBottom;
  delete innerStyle.marginHorizontal;
  delete innerStyle.marginVertical;
  delete innerStyle.margin;
  delete innerStyle.alignSelf;
  delete innerStyle.flexBasis;
  delete innerStyle.flexGrow;
  delete innerStyle.flexShrink;
  


  const multiline = props.multiline;

  return (
    <View style={wrapperStyle}>
      <TextInput 
        {...rest}
        style={[innerStyle, { paddingRight: 32 }]}
        multiline={multiline}
      />
      {!!props.value && (
        <TouchableOpacity
          style={{
            position: 'absolute',
            right: 8,
            top: multiline ? (innerStyle.paddingTop || innerStyle.padding || 12) : 0,
            bottom: multiline ? undefined : 0,
            justifyContent: 'center',
            zIndex: 10,
            elevation: 10,
          }}
          onPress={() => {
            if (props.onChangeText) props.onChangeText('');
            if (onClear) onClear();
          }}
          hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        >
          <Ionicons name="close-circle" size={18} color={AppTheme.textDim} />
        </TouchableOpacity>
      )}
    </View>
  );
}
