import React, { type ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { AppTheme } from '@/constants/app-theme';

type AppButtonVariant = 'primary' | 'secondary' | 'destructive' | 'plain';
type AppButtonSize = 'regular' | 'compact';

type AppButtonProps = {
  title: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  icon?: ReactNode;
  variant?: AppButtonVariant;
  size?: AppButtonSize;
  fullWidth?: boolean;
  /**
   * 給「選一個」的切換按鈕用（例如 今天／本月、全部模板）：有給就不看 variant，
   * 選中＝黃框淡黃底、沒選中＝深灰底，跟全 App 的選項標籤一樣。
   */
  selected?: boolean;
};

const variantStyles: Record<AppButtonVariant, { button: ViewStyle; text: TextStyle }> = {
  primary: {
    button: { backgroundColor: AppTheme.primaryFill },
    text: { color: AppTheme.textOnPrimary },
  },
  secondary: {
    button: {
      backgroundColor: AppTheme.card,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: AppTheme.border,
    },
    text: { color: AppTheme.accent },
  },
  destructive: {
    button: { backgroundColor: AppTheme.dangerSoft },
    text: { color: AppTheme.danger },
  },
  plain: {
    button: { backgroundColor: 'transparent' },
    text: { color: AppTheme.accent },
  },
};

const toggleStyles = {
  on: {
    button: { backgroundColor: AppTheme.selectedFill, borderWidth: 1, borderColor: AppTheme.selectedBorder },
    text: { color: AppTheme.selectedText },
  },
  off: {
    button: { backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.borderSoft },
    text: { color: AppTheme.textSecondary },
  },
} satisfies Record<'on' | 'off', { button: ViewStyle; text: TextStyle }>;

export function AppButton({
  title,
  onPress,
  accessibilityLabel,
  disabled = false,
  loading = false,
  icon,
  variant = 'primary',
  size = 'regular',
  fullWidth = false,
  selected,
}: AppButtonProps) {
  const blocked = disabled || loading;
  const colors = selected === undefined ? variantStyles[variant] : selected ? toggleStyles.on : toggleStyles.off;

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityRole="button"
      accessibilityState={{ disabled: blocked, busy: loading, ...(selected === undefined ? {} : { selected }) }}
      disabled={blocked}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        size === 'compact' ? styles.compact : styles.regular,
        colors.button,
        fullWidth && styles.fullWidth,
        blocked && styles.disabled,
        pressed && !blocked && styles.pressed,
      ]}
    >
      {loading ? <ActivityIndicator color={colors.text.color} /> : icon}
      <Text style={[styles.label, size === 'compact' && styles.compactLabel, colors.text]}>
        {title}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: AppTheme.spacing.xs,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
  },
  regular: {
    minHeight: AppTheme.control.buttonHeight,
    paddingHorizontal: AppTheme.spacing.md,
  },
  compact: {
    minHeight: AppTheme.control.compactButtonHeight,
    paddingHorizontal: AppTheme.spacing.sm,
  },
  fullWidth: { width: '100%' },
  label: {
    ...AppTheme.typography.headline,
    textAlign: 'center',
  },
  compactLabel: {
    ...AppTheme.typography.subheadline,
    fontWeight: '600',
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.42 },
});
