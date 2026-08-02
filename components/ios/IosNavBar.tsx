import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { ReactNode } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppTheme } from '@/constants/app-theme';

/** iOS 導覽列內容高度（不含 status bar） */
export const IOS_NAV_CONTENT_HEIGHT = 44;
/** iOS 建議最小可點擊範圍 */
export const IOS_HIT = 44;

export type IosNavBarProps = {
  title: string;
  subtitle?: string;
  /** Home 圖示與強調色 */
  tint?: string;
  backgroundColor?: string;
  titleColor?: string;
  subtitleColor?: string;
  borderColor?: string;
  showHome?: boolean;
  onHome?: () => void;
  /** Home 右側的額外控制（例如返回上一層） */
  leftExtra?: ReactNode;
  right?: ReactNode;
  /**
   * standard：置中標題（iOS UINavigationBar）
   * large：左側大標題（iOS Large Title）
   */
  mode?: 'standard' | 'large';
  /** 導覽列下方延伸區（樓層控制、日期列等） */
  children?: ReactNode;
  style?: ViewStyle;
  showBorder?: boolean;
};

/**
 * iOS 風格導覽列：Safe Area、44pt 點擊區、置中／大標題、回首頁。
 * 預設套用全站深色咖啡主題。
 */
export function IosNavBar({
  title,
  subtitle,
  tint = AppTheme.accent,
  backgroundColor = AppTheme.bg,
  titleColor = AppTheme.text,
  subtitleColor = AppTheme.textSecondary,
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
  const handleHome = onHome ?? (() => router.replace('/'));

  const homeButton = showHome ? (
    <TouchableOpacity
      onPress={handleHome}
      style={styles.hit}
      accessibilityLabel="回到首頁"
      accessibilityRole="button"
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
    >
      <Ionicons name="home" size={22} color={tint} />
    </TouchableOpacity>
  ) : null;

  if (mode === 'large') {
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
            {homeButton}
            {leftExtra}
          </View>
          <View style={styles.sideRight}>{right}</View>
        </View>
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
        {children}
      </View>
    );
  }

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
          {homeButton}
          {leftExtra}
        </View>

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

        <View style={styles.sideRight}>
          {right ?? <View style={styles.hitPlaceholder} />}
        </View>
      </View>
      {children}
    </View>
  );
}

/** 畫面底層容器（統一背景） */
export function IosScreen({
  children,
  backgroundColor = AppTheme.bg,
  style,
}: {
  children: ReactNode;
  backgroundColor?: string;
  style?: ViewStyle;
}) {
  return <View style={[{ flex: 1, backgroundColor }, style]}>{children}</View>;
}

/**
 * iOS Home Indicator 底部安全間距。
 * 有實體 Home 鍵的裝置 bottom 可能為 0，仍保留少許間距。
 */
export function useIosBottomInset(extra = 0) {
  const insets = useSafeAreaInsets();
  const minPad = Platform.OS === 'ios' ? 12 : 8;
  return Math.max(insets.bottom, minPad) + extra;
}

/** 44×44 可點擊圖示按鈕（導覽列右側用） */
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
    <TouchableOpacity
      onPress={onPress}
      style={styles.hit}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      hitSlop={{ top: 4, bottom: 4, left: 4, right: 4 }}
    >
      {children}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wrap: {
    zIndex: 10,
  },
  border: {
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  toolbar: {
    minHeight: IOS_NAV_CONTENT_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 4,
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
    paddingHorizontal: 88,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
    letterSpacing: -0.41,
    textAlign: 'center',
  },
  subtitleSmall: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
    textAlign: 'center',
  },
  largeTitleBlock: {
    paddingHorizontal: 16,
    paddingTop: 2,
    paddingBottom: 10,
  },
  largeTitle: {
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: 0.37,
    lineHeight: 41,
  },
  largeSubtitle: {
    fontSize: 15,
    fontWeight: '400',
    marginTop: 4,
    lineHeight: 20,
  },
  hit: {
    width: IOS_HIT,
    height: IOS_HIT,
    justifyContent: 'center',
    alignItems: 'center',
  },
  hitPlaceholder: {
    width: IOS_HIT,
    height: IOS_HIT,
  },
});
