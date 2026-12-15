import { AppTheme } from '@/constants/app-theme';

// 卡片與按鈕的外框：和其他頁一樣用灰色（黃框只留給「已選取」）
export const siteOptionBorder = { borderWidth: 1, borderColor: AppTheme.border };

export const siteOptionGroup = {
  ...siteOptionBorder,
  backgroundColor: AppTheme.card,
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
