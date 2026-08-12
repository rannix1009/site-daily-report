/**
 * 全站統一：深色咖啡色主題（Deep Coffee）
 *
 * 設計原則（貼合大眾深色 App 喜好）：
 * - 背景用深 espresso，避免純黑刺眼
 * - 主文字奶油色，次要文字暖灰棕，對比足夠
 * - 強調色用焦糖金，溫暖且不刺眼
 * - 成功／危險保留可辨識色相，但飽和度貼暖色系
 * - 狀態色（材料進度）保留語義色相，略降飽和以免跳色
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
  /** 面板／深一階表面（WebView 表單等） */
  panel: '#1e130c',
  /** 區塊分隔深底 */
  panelDeep: '#1c140f',

  /** 主要邊框 */
  border: '#4a382c',
  /** 次要／偏深邊框 */
  borderMuted: '#3a2b21',
  /** 細邊框／分隔線 */
  borderSoft: 'rgba(196, 152, 104, 0.22)',
  hairline: 'rgba(196, 152, 104, 0.16)',

  /** 奶油主文字 */
  text: '#f7f0e8',
  /** 次要文字 */
  textSecondary: '#c4b0a0',
  /** 輔助／placeholder */
  textMuted: '#9a8778',
  /** 更淡／未選中圖示 */
  textDim: '#6b5744',
  /** 反白（按鈕上） */
  textOnAccent: '#fffaf5',
  /** 純白（少數高對比） */
  white: '#ffffff',
  /** 陰影／遮罩黑 */
  black: '#000000',

  /** 主強調：焦糖金（全站 Home、主操作） */
  accent: '#c9955a',
  /** 深焦糖（主按鈕、選中） */
  accentStrong: '#a8733d',
  /** 淺焦糖（圖示、高亮） */
  accentSoft: '#e0b27a',
  /** 更深按鈕（次主操作） */
  accentDeep: '#7d4f26',
  /** 強調色半透明底 */
  accentMuted: 'rgba(201, 149, 90, 0.16)',
  /** 選中圓點／chip */
  accentPressed: 'rgba(201, 149, 90, 0.28)',

  /** 成功／完成（橄欖綠，貼合暖色系） */
  success: '#7d9b6a',
  successStrong: '#6a8758',
  /** 警告 */
  warning: '#d4a25a',
  /** 錯誤／高優先度 */
  error: '#ff5c5c',
  /** 危險／刪除 */
  danger: '#c46b5a',
  dangerSoft: 'rgba(196, 107, 90, 0.18)',
  dangerBright: '#e88a7a',

  /** 遮罩 */
  overlay: 'rgba(12, 8, 5, 0.72)',
  /** 模態底 */
  modal: '#221912',

  /** LINE 送出保留品牌綠，略不搶咖色主調 */
  line: '#06C755',

  /** 首頁各模組圖示色：皆落在咖啡暖色帶 */
  modules: {
    progress: '#c9955a',
    explore: '#d4a574',
    fast_input: '#b8895c',
    material: '#c4a06a',
    todo: '#d4b07a',
    forms: '#b8956a',
    history: '#c9955a',
    flashcards: '#c9955a',
    translate: '#c4a06a',
  } as const,

  /**
   * 材料狀態：語義色保留，但略暖化避免冷藍灰跳色
   * 已到料綠 · 已上樓紫 · 已安裝藍
   */
  status: {
    pending: '#3d3229',
    delivered: '#5a9e6f',
    on_floor: '#8b6bb8',
    installed: '#4a7fb5',
  } as const,

  /** 分類色票（暖色為主，少數可辨識對比） */
  swatches: [
    '#c9955a',
    '#a8733d',
    '#d4a574',
    '#b8895c',
    '#7d9b6a',
    '#c46b5a',
    '#8b6bb8',
    '#4a7fb5',
    '#d4a25a',
    '#9a8778',
  ] as const,

  radius: {
    sm: 8,
    md: 12,
    lg: 14,
    xl: 16,
    pill: 999,
  },
} as const;

export type AppThemeType = typeof AppTheme;
