import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { Platform, TextInput, useWindowDimensions, type TextInputProps } from 'react-native';
import { minimumSimpleTextHeight } from '@/lib/daily-report/simple-template';

export function AutoGrowingTextInput({ style, value, lineHeight, verticalInsets = 0, minimumHeight = 0, onLayout,
  ...props }: TextInputProps & { lineHeight: number; verticalInsets?: number; minimumHeight?: number }) {
  const input = useRef<TextInput>(null);
  const measuredWidth = useRef(0);
  const [webHeight, setWebHeight] = useState<number>();
  const { fontScale } = useWindowDimensions();
  const minHeight = Math.max(minimumHeight,
    minimumSimpleTextHeight(value ?? '', lineHeight * Math.max(1, fontScale), verticalInsets));
  const web = Platform.OS === 'web';

  const resizeWeb = useCallback(() => {
    const element = input.current as unknown as HTMLTextAreaElement | null;
    if (!element?.clientWidth) return;
    const previous = element.style.height;
    // Remove both height constraints so deleting text can shrink the textarea.
    const previousMinimum = element.style.minHeight;
    element.style.height = '0px';
    element.style.minHeight = '0px';
    const height = element.scrollHeight + element.offsetHeight - element.clientHeight;
    element.style.height = previous;
    element.style.minHeight = previousMinimum;
    setWebHeight(height);
  }, []);
  useLayoutEffect(() => { if (web) resizeWeb(); }, [minHeight, resizeWeb, value, web]);

  return <TextInput {...props} ref={input} value={value} multiline submitBehavior="newline" scrollEnabled={false}
    style={[style, { minHeight }, web && { height: webHeight, overflow: 'hidden' }]}
    onLayout={event => {
      onLayout?.(event);
      const { width } = event.nativeEvent.layout;
      if (!web || measuredWidth.current === width) return;
      measuredWidth.current = width;
      resizeWeb();
    }} />;
}
