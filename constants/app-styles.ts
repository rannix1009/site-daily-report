import type { TextStyle, ViewStyle } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

/**
 * 全 App 共用的介面規則。
 * 各頁的按鈕、選取狀態、區塊標題都從這裡取樣式，改這裡就會一起變。
 *
 * - 主要按鈕：亮黃底＋深色字，每個畫面最多一個（新增、儲存、完成、送出）。
 * - 次要按鈕：深灰底＋細框＋黃字（加入、寫入、相簿匯入等）。
 * - 已選取：淡黃底＋黃框＋黃字；未選取：深色底＋灰框＋灰白字。
 * - 刪除：淡紅底＋紅字。
 */
export const AppStyles = {
  primaryButton: {
    backgroundColor: AppTheme.primaryFill,
    borderColor: AppTheme.primaryFill,
  } satisfies ViewStyle,
  primaryButtonText: {
    color: AppTheme.textOnPrimary,
  } satisfies TextStyle,

  secondaryButton: {
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  } satisfies ViewStyle,
  secondaryButtonText: {
    color: AppTheme.accent,
  } satisfies TextStyle,

  cancelButton: {
    backgroundColor: AppTheme.elevated,
    borderWidth: 1,
    borderColor: AppTheme.border,
  } satisfies ViewStyle,
  cancelButtonText: {
    color: AppTheme.text,
  } satisfies TextStyle,

  destructiveButton: {
    backgroundColor: AppTheme.dangerSoft,
    borderColor: AppTheme.dangerSoft,
  } satisfies ViewStyle,
  destructiveButtonText: {
    color: AppTheme.danger,
  } satisfies TextStyle,

  chip: {
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  } satisfies ViewStyle,
  chipText: {
    color: AppTheme.textSecondary,
  } satisfies TextStyle,
  chipSelected: {
    backgroundColor: AppTheme.selectedFill,
    borderWidth: 1,
    borderColor: AppTheme.selectedBorder,
  } satisfies ViewStyle,
  chipSelectedText: {
    color: AppTheme.selectedText,
  } satisfies TextStyle,

  /** 月曆上選中的日期：亮黃圓形＋深色字 */
  daySelected: {
    backgroundColor: AppTheme.primaryFill,
  } satisfies ViewStyle,
  daySelectedText: {
    color: AppTheme.textOnPrimary,
  } satisfies TextStyle,

  /** 一組卡片上方的區塊標題 */
  sectionTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: AppTheme.textSecondary,
  } satisfies TextStyle,

  /** 卡片裡面的標題 */
  cardTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
    color: AppTheme.text,
  } satisfies TextStyle,

  /** 輸入框旁的麥克風、送出等圓形按鈕 */
  roundAction: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.primaryFill,
  } satisfies ViewStyle,

  /** 彈出面板右上角的關閉／收合按鈕 */
  sheetCloseButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.elevated,
  } satisfies ViewStyle,
} as const;
