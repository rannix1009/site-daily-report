import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Platform, StyleSheet, Text, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppTheme } from '@/constants/app-theme';
import { subscribeToast, toastDuration, type ToastMessage } from '@/lib/toast';

const useNativeDriver = Platform.OS !== 'web';

/** 全 App 共用的小提示，放在最外層；iPhone 上會蓋在設定頁、彈出面板上面 */
export function AppToastHost() {
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const opacity = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();

  useEffect(() => subscribeToast(setToast), []);

  useEffect(() => {
    if (!toast) return;
    AccessibilityInfo.announceForAccessibility(toast.message);
    opacity.setValue(0);
    Animated.timing(opacity, { toValue: 1, duration: 160, useNativeDriver }).start();
    const shown = toastDuration(toast.message);
    // 淡出動畫沒跑完（例如 App 在背景）也一定會收起來
    const fade = setTimeout(() => {
      Animated.timing(opacity, { toValue: 0, duration: 220, useNativeDriver }).start();
    }, shown);
    const hide = setTimeout(() => setToast(current => (current?.id === toast.id ? null : current)), shown + 260);
    return () => { clearTimeout(fade); clearTimeout(hide); };
  }, [opacity, toast]);

  if (!toast) return null;
  const error = toast.kind === 'error';
  const body = (
    <View pointerEvents="none" style={[styles.wrap, { bottom: insets.bottom + 88 }]}>
      <Animated.View style={[styles.toast, { opacity }]}>
        <Ionicons name={error ? 'alert-circle' : 'checkmark-circle'} size={20}
          color={error ? AppTheme.danger : AppTheme.success} />
        <Text style={styles.text}>{toast.message}</Text>
      </Animated.View>
    </View>
  );
  return Platform.OS === 'ios' ? <FullWindowOverlay>{body}</FullWindowOverlay> : body;
}

const styles = StyleSheet.create({
  wrap: {
    position: 'absolute',
    left: AppTheme.layout.screenPadding,
    right: AppTheme.layout.screenPadding,
    alignItems: 'center',
    zIndex: 9999,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: AppTheme.spacing.xs,
    maxWidth: 400,
    paddingHorizontal: AppTheme.spacing.md,
    paddingVertical: AppTheme.spacing.sm,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.elevated,
    borderWidth: 1,
    borderColor: AppTheme.border,
    boxShadow: AppTheme.shadow.floating,
  },
  text: { ...AppTheme.typography.subheadline, flexShrink: 1, color: AppTheme.text, fontWeight: '600' },
});
