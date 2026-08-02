/**
 * 全站統一：深色咖啡色主題
 * 色票以深焙咖啡為底、奶油字、焦糖強調色，對比清楚且偏大眾喜好的溫暖深色 UI。
 */
export const AppTheme = {
  /** 最底背景（深 espresso） */
  bg: '#17110d',
  /** 導覽列／次層表面 */
  surface: '#221912',
  /** 卡片、區塊 */
  card: '#2a1f18',
  /** 輸入框、略抬升區塊 */
  elevated: '#342820',
  /** 更深一層的內嵌區 */
  inset: '#1c1510',

  /** 主要邊框 */
  border: '#4a382c',
  /** 細邊框／分隔線 */
  borderSoft: 'rgba(196, 152, 104, 0.22)',
  hairline: 'rgba(196, 152, 104, 0.16)',

  /** 奶油主文字 */
  text: '#f7f0e8',
  /** 次要文字 */
  textSecondary: '#c4b0a0',
  /** 輔助／placeholder */
  textMuted: '#9a8778',
  /** 反白（按鈕上） */
  textOnAccent: '#fffaf5',

  /** 主強調：焦糖金（全站 Home、主操作） */
  accent: '#c9955a',
  /** 深焦糖（主按鈕、選中） */
  accentStrong: '#a8733d',
  /** 淺焦糖（圖示、高亮） */
  accentSoft: '#e0b27a',
  /** 強調色半透明底 */
  accentMuted: 'rgba(201, 149, 90, 0.16)',
  /** 選中圓點／chip */
  accentPressed: 'rgba(201, 149, 90, 0.28)',

  /** 成功／完成（橄欖綠，貼合暖色系） */
  success: '#7d9b6a',
  successStrong: '#6a8758',
  /** 警告 */
  warning: '#d4a25a',
  /** 危險／刪除 */
  danger: '#c46b5a',
  dangerSoft: 'rgba(196, 107, 90, 0.18)',

  /** 遮罩 */
  overlay: 'rgba(12, 8, 5, 0.72)',
  /** 模態底 */
  modal: '#221912',

  /** LINE 送出可保留品牌綠，但略降飽和以不搶咖色主調 */
  line: '#06C755',

  /** 首頁各模組圖示色：皆落在咖啡暖色帶，略有層次但不跳色 */
  modules: {
    progress: '#c9955a',
    explore: '#d4a574',
    fast_input: '#b8895c',
    material: '#c4a06a',
    todo: '#d4b07a',
    forms: '#b8956a',
    history: '#c9955a',
  } as const,

  /** 材料狀態：已到料綠 · 已上樓紫 · 已安裝藍 */
  status: {
    pending: '#3d3229',
    delivered: '#5a9e6f',
    on_floor: '#8b6bb8',
    installed: '#4a7fb5',
  } as const,

  radius: {
    sm: 8,
    md: 12,
    lg: 14,
    xl: 16,
    pill: 999,
  },
} as const;

export type AppThemeType = typeof AppTheme;
