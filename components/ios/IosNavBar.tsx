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
    <Pressable
      onPress={handleBack}
      style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
      accessibilityLabel="返回首頁"
      accessibilityRole="button"
      hitSlop={4}
    >
      <Ionicons name="chevron-back" size={24} color={tint} />
      <Text style={[styles.backLabel, { color: tint }]} numberOfLines={1}>首頁</Text>
    </Pressable>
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
}: {
  onPress: () => void;
  children: ReactNode;
  accessibilityLabel?: string;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.hit, pressed && styles.pressed]}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={4}
    >
      {children}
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
  pressed: { opacity: 0.45 },
});
