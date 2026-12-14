import { Platform } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

export const Colors = {
  light: {
    text: AppTheme.text,
    background: AppTheme.bg,
    tint: AppTheme.accent,
    icon: AppTheme.textSecondary,
    tabIconDefault: AppTheme.textDim,
    tabIconSelected: AppTheme.accent,
  },
  dark: {
    text: AppTheme.text,
    background: AppTheme.bg,
    tint: AppTheme.accent,
    icon: AppTheme.textSecondary,
    tabIconDefault: AppTheme.textDim,
    tabIconSelected: AppTheme.accent,
  },
};

export const Fonts = Platform.select({
  ios: {
    sans: 'system-ui',
    serif: 'ui-serif',
    rounded: 'ui-rounded',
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
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, sans-serif",
    mono: "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', monospace",
  },
});
