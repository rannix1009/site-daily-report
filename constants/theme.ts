/**
 * Expo 預設 Colors 對齊全站深色咖啡主題（見 app-theme.ts）。
 */

import { Platform } from 'react-native';
import { AppTheme } from '@/constants/app-theme';

const tintColorLight = AppTheme.accentStrong;
const tintColorDark = AppTheme.accentSoft;

export const Colors = {
  light: {
    text: '#2a1f18',
    background: '#faf6f1',
    tint: tintColorLight,
    icon: '#6b5744',
    tabIconDefault: '#9a8778',
    tabIconSelected: tintColorLight,
  },
  dark: {
    text: AppTheme.text,
    background: AppTheme.bg,
    tint: tintColorDark,
    icon: AppTheme.textSecondary,
    tabIconDefault: AppTheme.textMuted,
    tabIconSelected: AppTheme.accent,
  },
};

export const Fonts = Platform.select({
  ios: {
    /** iOS `UIFontDescriptorSystemDesignDefault` */
    sans: 'system-ui',
    /** iOS `UIFontDescriptorSystemDesignSerif` */
    serif: 'ui-serif',
    /** iOS `UIFontDescriptorSystemDesignRounded` */
    rounded: 'ui-rounded',
    /** iOS `UIFontDescriptorSystemDesignMonospaced` */
    mono: 'ui-monospace',
  },
  default: {
    sans: 'normal',
    serif: 'serif',
    rounded: 'normal',
    mono: 'monospace',
  },
  web: {
    sans: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif: "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
