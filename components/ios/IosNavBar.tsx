import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { type ReactNode } from 'react';
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type ColorValue,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppTheme } from '@/constants/app-theme';

export const IOS_NAV_CONTENT_HEIGHT = 44;
export const IOS_HIT = AppTheme.control.minimumHitSize;

export type IosNavBarProps = {
  title: string;
  subtitle?: string;
  tint?: ColorValue;
  backgroundColor?: ColorValue;
  titleColor?: ColorValue;
  subtitleColor?: ColorValue;
  borderColor?: ColorValue;
  showHome?: boolean;
  onHome?: () => void;
  leftExtra?: ReactNode;
  right?: ReactNode;
  mode?: 'standard' | 'large';
  children?: ReactNode;
  style?: ViewStyle;
  showBorder?: boolean;
};

export function IosNavBar({
  title,
  subtitle,
  tint = AppTheme.accent,
  backgroundColor = AppTheme.surface,
  titleColor = AppTheme.text,
  subtitleColor = AppTheme.textMuted,
  borderColor = AppTheme.hairline,
  showHome = true,
  onHome,
  leftExtra,
  right,
  mode = 'standard',
  children,
  style,
  showBorder = true,
}: IosNavBarProps) {
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const handleBack = () => {
    if (onHome) {
      onHome();
      return;
    }
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const backButton = showHome ? (
    <IosNavBackButton label="首頁" accessibilityLabel="返回首頁" onPress={handleBack} tint={tint} />
  ) : null;

  return (
    <View
      style={[
        styles.wrap,
        showBorder && styles.border,
        {
          paddingTop: insets.top,
          backgroundColor,
          borderBottomColor: borderColor,
        },
        style,
      ]}
    >
      <View style={styles.toolbar}>
        <View style={styles.sideLeft}>
          {backButton}
          {leftExtra}
        </View>

        {mode === 'standard' ? (
          <View style={[styles.center, { pointerEvents: 'none' }]}>
            <Text style={[styles.title, { color: titleColor }]} numberOfLines={1}>
              {title}
            </Text>
            {subtitle ? (
              <Text style={[styles.subtitleSmall, { color: subtitleColor }]} numberOfLines={1}>
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}

        <View style={styles.sideRight}>
          {right ?? <View style={styles.hitPlaceholder} />}
        </View>
      </View>

      {mode === 'large' ? (
        <View style={styles.largeTitleBlock}>
          <Text style={[styles.largeTitle, { color: titleColor }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.largeSubtitle, { color: subtitleColor }]} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      ) : null}

      {children}
    </View>
  );
}

export function IosScreen({
  children,
  backgroundColor = AppTheme.bg,
  style,
}: {
  children: ReactNode;
  backgroundColor?: ColorValue;
  style?: ViewStyle;
}) {
  return <View style={[styles.screen, { backgroundColor }, style]}>{children}</View>;
}

export function useIosBottomInset(extra = 0) {
  const insets = useSafeAreaInsets();
  return Math.max(insets.bottom, AppTheme.spacing.sm) + extra;
}

export function IosNavIconButton({
  onPress,
  children,
  accessibilityLabel,
  disabled = false,
}: {
  onPress: () => void;
  children: ReactNode;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.hit, (pressed || disabled) && styles.pressed]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={4}
    >
      {children}
    </Pressable>
  );
}

/** 標題列左上的返回鍵：「‹ 首頁」或「‹ 返回」，全 App 同一種樣子 */
export function IosNavBackButton({
  label = '返回',
  onPress,
  accessibilityLabel,
  tint = AppTheme.accent,
  disabled = false,
}: {
  label?: string;
  onPress: () => void;
  accessibilityLabel?: string;
  tint?: ColorValue;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.backButton, (pressed || disabled) && styles.pressed]}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={4}
    >
      <Ionicons name="chevron-back" size={24} color={tint} />
      <Text style={[styles.backLabel, { color: tint }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

/** 標題列上的文字按鈕（選取、完成、標籤、關閉等）：無底色黃字 */
export function IosNavTextButton({
  label,
  onPress,
  accessibilityLabel,
  disabled = false,
  bold = false,
  tint = AppTheme.accent,
}: {
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
  disabled?: boolean;
  bold?: boolean;
  tint?: ColorValue;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.textButton, (pressed || disabled) && styles.pressed]}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      hitSlop={4}
    >
      <Text style={[styles.textButtonLabel, bold && styles.textButtonLabelBold, { color: tint }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  wrap: { zIndex: 10 },
  border: { borderBottomWidth: StyleSheet.hairlineWidth },
  toolbar: {
    minHeight: IOS_NAV_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: AppTheme.spacing.xxs,
  },
  sideLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    minWidth: IOS_HIT,
    zIndex: 2,
  },
  sideRight: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    minWidth: IOS_HIT,
    marginLeft: 'auto',
    zIndex: 2,
  },
  center: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 96,
  },
  title: {
    ...AppTheme.typography.headline,
    color: AppTheme.text,
    letterSpacing: -0.41,
    textAlign: 'center',
  },
  subtitleSmall: {
    ...AppTheme.typography.caption,
    fontWeight: '500',
    textAlign: 'center',
  },
  largeTitleBlock: {
    paddingHorizontal: AppTheme.spacing.md,
    paddingTop: AppTheme.spacing.xxs,
    paddingBottom: AppTheme.spacing.sm,
  },
  largeTitle: {
    ...AppTheme.typography.largeTitle,
    letterSpacing: 0.37,
  },
  largeSubtitle: {
    ...AppTheme.typography.subheadline,
    paddingTop: AppTheme.spacing.xxs,
  },
  hit: {
    width: IOS_HIT,
    height: IOS_HIT,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: IOS_HIT / 2,
  },
  hitPlaceholder: { width: IOS_HIT, height: IOS_HIT },
  backButton: {
    minWidth: IOS_HIT,
    height: IOS_HIT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: AppTheme.spacing.xs,
  },
  backLabel: {
    ...AppTheme.typography.body,
    marginLeft: -3,
  },
  textButton: {
    minWidth: IOS_HIT,
    height: IOS_HIT,
    paddingHorizontal: AppTheme.spacing.xs,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textButtonLabel: {
    ...AppTheme.typography.body,
  },
  textButtonLabelBold: {
    fontWeight: '600',
  },
  pressed: { opacity: 0.45 },
});
