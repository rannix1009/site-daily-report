import { AppTheme, colorWithAlpha } from '@/constants/app-theme';

export const siteOptionBorder = { borderWidth: 1, borderColor: colorWithAlpha(AppTheme.accent, 0.35) };

export const siteOptionGroup = {
  ...siteOptionBorder,
  backgroundColor: AppTheme.surface,
  borderRadius: 12,
  padding: 8,
  marginBottom: 8,
};

export const siteOptionControl = {
  ...siteOptionBorder,
  backgroundColor: AppTheme.inset,
  borderRadius: 8,
  paddingHorizontal: 6,
  paddingVertical: 3,
};
