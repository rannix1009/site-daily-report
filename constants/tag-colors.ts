import { AppTheme } from '@/constants/app-theme';

export const TAG_COLOR_OPTIONS = AppTheme.tagPalette.map(color => ({ color }));

const previousCoffeeTagPalette = ['#B85555', '#BD7A43', '#D99A36', '#937147', '#829655', '#58875E', '#59868C', '#637DA2', '#886BA2', '#AE6888'];
const previousGraphiteTagPalette = ['#F0A3AE', '#E6AB92', '#E8BC77', '#D0BDA3', '#B7C898', '#8FC8AA', '#93C9CC', '#FFAD66', '#C4B4ED', '#E2AED1', '#B4C1D4', '#AAB7F1'];
const previousIndustrialTagPalette = [
  '#F66A7B', '#FF9B4A', '#F5CC49', '#CBAC63', '#B3D83B', '#43C986',
  '#25CDC4', '#58A8FA', '#AA8AF2', '#F277BA', '#8EA5C0', '#8A93FF', '#E97819',
];
const previousWarmTagPalette = [
  '#D79595', '#D6A58B', '#E2C78B', '#BBAB77', '#ABB97E', '#91B39B',
  '#89B8B2', '#98B4CF', '#B4A2C9', '#C59AB4', '#A5AEBB', '#A0A4CC', '#BDB5A5',
];

export const SITE_PRESET_COLORS = [12, 10, 3, 8, 6, 5, 7, 0].map(index => AppTheme.tagPalette[index]);
const previousPresetColors = ['#A8733D', '#8A6A4A', '#6B5744', '#C9955A', '#9A8778', '#7D9B6A', '#B8895C', '#C46B5A'];

const previousTagColors: Record<string, string> = {
  ...Object.fromEntries(previousCoffeeTagPalette.map((color, index) => [color, AppTheme.tagPalette[index]])),
  ...Object.fromEntries(previousGraphiteTagPalette.map((color, index) => [color, AppTheme.tagPalette[index]])),
  ...Object.fromEntries(previousIndustrialTagPalette.map((color, index) => [color, AppTheme.tagPalette[index]])),
  ...Object.fromEntries(previousWarmTagPalette.map((color, index) => [color, AppTheme.tagPalette[index]])),
  ...Object.fromEntries(previousPresetColors.map((color, index) => [color, SITE_PRESET_COLORS[index]])),
  '#FFAD66': AppTheme.primaryFill,
  '#A45116': AppTheme.tagPalette[12],
  '#A6B1C0': AppTheme.tagPalette[10],
  '#655D4E': AppTheme.tagPalette[12],
  '#B4AC9E': AppTheme.tagPalette[10],
  '#C0B8AA': AppTheme.tagPalette[10],
  '#A1C5AA': AppTheme.tagPalette[5],
  '#E4ABB0': AppTheme.tagPalette[0],
  '#A94E45': AppTheme.tagPalette[0],
  '#A96E29': AppTheme.tagPalette[2],
  '#A65F32': AppTheme.tagPalette[1],
  '#91B6EF': AppTheme.tagPalette[7],
  '#AAC8F6': AppTheme.tagPalette[7],
  '#A9917F': AppTheme.tagPalette[10],
  '#B9C3D0': AppTheme.tagPalette[10],
  '#965B1F': AppTheme.tagPalette[3],
  '#775E86': AppTheme.tagPalette[8],
  '#FF6B00': AppTheme.tagPalette[1],
};

export function restoreTagColor(value: unknown, fallback: string) {
  if (typeof value !== 'string' || !/^#[0-9a-f]{6}$/i.test(value)) return fallback;
  return previousTagColors[value.toUpperCase()] ?? value;
}

export function getFallbackTagColor(tag: string) {
  const sum = Array.from(tag).reduce((total, letter) => total + letter.charCodeAt(0), 0);
  return AppTheme.tagPalette[sum % AppTheme.tagPalette.length];
}
