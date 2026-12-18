import { enableOutdoorText, readOutdoorMode } from '@/constants/display-mode';

/**
 * 戶外模式（設定頁可以開關）：在 App 一打開、所有畫面建立樣式之前就讀好，
 * 讓整個 App 的顏色、字的大小和按鈕大小一起改變。讀不到時用一般模式。
 */
export const OUTDOOR_MODE = (() => {
  try {
    return readOutdoorMode();
  } catch {
    return false;
  }
})();
if (OUTDOOR_MODE) {
  try {
    enableOutdoorText();
  } catch {
    // 字放大失敗時只用高對比顏色
  }
}

const graphite = OUTDOOR_MODE ? '#000000' : '#202124';
const industrialYellow = OUTDOOR_MODE ? '#FFC83D' : '#E9B949';
const frame = '#4B4D51';
const white = '#FFFFFF';

export function colorWithAlpha(color: string, opacity: number) {
  return color + Math.round(opacity * 255).toString(16).padStart(2, '0');
}

type GraphitePalette = Record<
  'bg' | 'surface' | 'card' | 'elevated' | 'inset' | 'panel' | 'panelDeep' | 'border' | 'borderMuted' | 'borderSoft'
  | 'hairline' | 'controlBorder' | 'text' | 'textSecondary' | 'textMuted' | 'textDim', string>;

/** 戶外模式：底色更黑、字更白、框線更亮，大太陽下也看得清楚 */
export const OutdoorGraphite: GraphitePalette = {
  bg: '#000000',
  surface: '#0E0F11',
  card: '#1A1B1E',
  elevated: '#26282C',
  inset: '#000000',
  panel: '#141517',
  panelDeep: '#000000',
  border: '#8C8F96',
  borderMuted: '#7A7D84',
  borderSoft: '#62656B',
  hairline: '#55585E',
  controlBorder: '#D0D3D9',
  text: '#FFFFFF',
  textSecondary: '#FFFFFF',
  textMuted: '#EEEFF1',
  textDim: '#DEE0E4',
};

const NormalGraphite: GraphitePalette = {
  bg: graphite,
  surface: '#27292D',
  card: '#303236',
  elevated: '#393B40',
  inset: '#191A1D',
  panel: '#2B2D31',
  panelDeep: '#151619',
  border: frame,
  borderMuted: '#55585E',
  borderSoft: '#42444A',
  hairline: '#3B3D42',
  controlBorder: '#8A8D95',
  text: '#E8E8E5',
  textSecondary: '#D3D5DA',
  textMuted: '#C4C6CC',
  textDim: '#B2B4BA',
};

const IndustrialGraphite: GraphitePalette = OUTDOOR_MODE ? OutdoorGraphite : NormalGraphite;

export const WEB_APP_MAX_WIDTH = 428;

/**
 * Plain-string equivalents for JavaScript libraries that cannot parse native
 * iOS ColorValue objects (for example React Navigation color mixing, Picker,
 * and the community Slider typings).
 */
export const AppThemeHex = IndustrialGraphite;

export function contrastingTextOn(background: string, fallback = '#FFFFFF') {
  if (!/^#[0-9a-f]{6}$/i.test(background)) return fallback;
  const [red, green, blue] = [1, 3, 5].map(index => {
    const value = parseInt(background.slice(index, index + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return luminance > 0.179 ? '#000000' : '#FFFFFF';
}

const accentStrong = '#65521E';
const accentDeep = '#38352B';
const success = '#66D6A2';
const warning = '#FFBD72';
const danger = '#FF8795';
const tagPalette: readonly string[] = [
  '#FF7586', '#FF9C57', '#F6E264', '#D3AE78', '#A5D957', '#52D79B',
  '#42D5DF', '#67B1FF', '#BC97FF', '#F479C0', '#9FB4CD', '#929EFF', industrialYellow,
];

/**
 * Site Daily Report iOS Design System
 *
 * Industrial graphite and yellow shared by native and web.
 */
export const AppTheme = {
  ...IndustrialGraphite,
  textOnAccent: IndustrialGraphite.text,
  primaryFill: industrialYellow,
  textOnPrimary: graphite,
  white,
  black: '#000000',

  accent: industrialYellow,
  accentStrong,
  accentSoft: OUTDOOR_MODE ? '#FFE08A' : '#F2D58A',
  accentDeep,
  accentMuted: colorWithAlpha(industrialYellow, 0.12),
  accentPressed: colorWithAlpha(industrialYellow, 0.24),
  accentBorder: colorWithAlpha(industrialYellow, 0.69),

  // 已選取（全 App 統一）：淡黃底＋黃框＋黃字。實心亮黃只留給主要按鈕。
  selectedFill: colorWithAlpha(industrialYellow, 0.12),
  selectedBorder: OUTDOOR_MODE ? '#FFE08A' : '#F2D58A',
  selectedText: OUTDOOR_MODE ? '#FFE08A' : '#F2D58A',

  // 第二種說話者／資訊色（翻譯頁的中文方），避免用紅色造成「刪除」的誤會。
  info: '#67B1FF',
  infoStrong: '#2C5784',

  // Semantic feedback colors keep status distinct from yellow actions.
  success,
  successStrong: '#285844',
  successSoft: colorWithAlpha(success, 0.15),
  warning,
  warningStrong: '#6E481F',
  warningSoft: colorWithAlpha(warning, 0.15),
  error: danger,
  danger,
  dangerStrong: '#783541',
  dangerSoft: colorWithAlpha(danger, 0.15),
  dangerBright: danger,

  overlay: colorWithAlpha(IndustrialGraphite.panelDeep, 0.82),
  modal: IndustrialGraphite.surface,
  line: '#06C755',

  status: {
    pending: '#485265',
    delivered: '#28634D',
    on_floor: '#594879',
    installed: '#725820',
  } as const,

  tagPalette,

  swatches: [
    accentStrong, accentDeep, '#725820', '#485265', '#783541',
    '#6E481F', '#285844', '#594879', '#28565E', '#4B4E53',
  ] as const,

  spacing: {
    xxs: 4,
    xs: 8,
    sm: 12,
    md: 16,
    lg: 20,
    xl: 24,
    xxl: 32,
  },

  /**
   * 圓角只用這幾種：小標籤 8、輸入框 10、按鈕和一般卡片 12、大卡片 16、
   * 底部彈出面板和對話框 24、膠囊／圓形 999。
   */
  radius: {
    sm: 8,
    md: 10,
    lg: 12,
    xl: 16,
    sheet: 24,
    pill: 999,
  },

  layout: {
    /** 每一頁內容的左右留白 */
    screenPadding: 16,
  },

  // 戶外模式的按鈕和輸入框更大，戴手套也好按
  control: OUTDOOR_MODE ? {
    minimumHitSize: 48,
    fieldHeight: 54,
    buttonHeight: 56,
    compactButtonHeight: 42,
  } : {
    minimumHitSize: 44,
    fieldHeight: 48,
    buttonHeight: 50,
    compactButtonHeight: 36,
  },

  typography: {
    largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700' as const },
    title1: { fontSize: 28, lineHeight: 34, fontWeight: '700' as const },
    title2: { fontSize: 22, lineHeight: 28, fontWeight: '700' as const },
    title3: { fontSize: 20, lineHeight: 25, fontWeight: '600' as const },
    headline: { fontSize: 17, lineHeight: 22, fontWeight: '600' as const },
    body: { fontSize: 17, lineHeight: 22, fontWeight: '400' as const },
    callout: { fontSize: 16, lineHeight: 21, fontWeight: '400' as const },
    subheadline: { fontSize: 15, lineHeight: 20, fontWeight: '400' as const },
    footnote: { fontSize: 13, lineHeight: 18, fontWeight: '400' as const },
    caption: { fontSize: 12, lineHeight: 16, fontWeight: '400' as const },
  },

  shadow: {
    card: '0 1px 3px rgba(0, 0, 0, 0.30)',
    floating: '0 8px 24px rgba(0, 0, 0, 0.42)',
  },
} as const;

export type AppThemeType = typeof AppTheme;
