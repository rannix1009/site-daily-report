/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

function loadThemeModule(file, imports = {}) {
  const { outputText } = ts.transpileModule(readFileSync(join(__dirname, '..', file), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const exports = {};
  runInNewContext(outputText, { exports, require: name => imports[name] });
  return exports;
}

const themeModule = loadThemeModule('constants/app-theme.ts');
const { AppTheme: theme, contrastingTextOn } = themeModule;
const { restoreTagColor, SITE_PRESET_COLORS } = loadThemeModule('constants/tag-colors.ts', { '@/constants/app-theme': themeModule });

function luminance(hex) {
  const [r, g, b] = hex.slice(1).match(/../g).map(pair => {
    const value = parseInt(pair, 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(first, second) {
  const [min, max] = [luminance(first), luminance(second)].sort((a, b) => a - b);
  return (max + 0.05) / (min + 0.05);
}

test('參考圖的五個色碼套用到工業黑黃主題', () => {
  assert.equal(theme.bg, '#202124');
  assert.equal(theme.card, '#303236');
  assert.equal(theme.primaryFill, '#E9B949');
  assert.equal(theme.accentSoft, '#F2D58A');
  assert.equal(theme.text, '#E8E8E5');
  assert.ok(contrast(theme.textOnPrimary, theme.primaryFill) >= 4.5);
});

test('文字及主題操作色在常用深色背景上達到 4.5 比 1', () => {
  for (const bg of ['bg', 'card', 'elevated', 'inset']) {
    for (const fg of ['text', 'textSecondary', 'textMuted', 'textDim', 'accent', 'success', 'warning', 'danger']) {
      assert.ok(contrast(theme[fg], theme[bg]) >= 4.5, `${fg} on ${bg}`);
    }
    assert.ok(contrast(theme.controlBorder, theme[bg]) >= 3, bg);
  }
  for (const bg of ['accentStrong', 'successStrong', 'warningStrong', 'dangerStrong']) {
    assert.ok(contrast(theme.textOnAccent, theme[bg]) >= 4.5, `textOnAccent on ${bg}`);
  }
});

test('材料進度及自訂標籤背景可選用高對比文字', () => {
  for (const color of [...Object.values(theme.status), ...theme.swatches, ...theme.tagPalette]) {
    assert.ok(contrast(contrastingTextOn(color), color) >= 4.5, color);
  }
  assert.ok(contrast(theme.textSecondary, theme.status.pending) >= 4.5);
  for (const color of Object.values(theme.status)) {
    assert.ok(contrast(theme.white, color) >= 4.5, color);
  }
});

test('舊版色票可讀入對應新色，自訂色可沿用，無效值有預設', () => {
  assert.equal(restoreTagColor('#829655', theme.accent), theme.tagPalette[4]);
  assert.equal(restoreTagColor('#a94e45', theme.accent), theme.tagPalette[0]);
  assert.equal(restoreTagColor('#91B6EF', theme.accent), theme.tagPalette[7]);
  assert.equal(restoreTagColor('#F0A3AE', theme.accent), theme.tagPalette[0]);
  assert.equal(restoreTagColor('#93c9cc', theme.accent), theme.tagPalette[6]);
  assert.equal(restoreTagColor('#FFAD66', theme.accent), theme.primaryFill);
  assert.equal(restoreTagColor('#e97819', theme.accent), theme.primaryFill);
  assert.equal(restoreTagColor('#25cdc4', theme.accent), theme.tagPalette[6]);
  assert.equal(restoreTagColor('#58a8fa', theme.accent), theme.tagPalette[7]);
  assert.equal(restoreTagColor('#bdb5a5', theme.accent), theme.primaryFill);
  assert.equal(restoreTagColor('#D79595', theme.accent), theme.tagPalette[0]);
  assert.equal(restoreTagColor('#98B4CF', theme.accent), theme.tagPalette[7]);
  assert.equal(restoreTagColor('#a8733d', theme.accent), SITE_PRESET_COLORS[0]);
  assert.equal(restoreTagColor('#c9955a', theme.accent), SITE_PRESET_COLORS[3]);
  assert.notEqual(restoreTagColor('#E6AB92', theme.accent), restoreTagColor('#FFAD66', theme.accent));
  assert.equal(restoreTagColor('#457AA0', theme.accent), '#457AA0');
  assert.equal(restoreTagColor('invalid', theme.accent), theme.accent);
  assert.equal(new Set(theme.tagPalette).size, theme.tagPalette.length);
});

test('標籤色票在深色卡片上有足夠的辨識度', () => {
  for (const color of theme.tagPalette) {
    assert.ok(contrast(color, theme.card) >= 3, color);
    assert.equal(restoreTagColor(color, theme.accent), color);
  }
});

test('戶外模式：字和底色的對比至少 7 比 1，按鈕比一般模式大', () => {
  let scaled = false;
  const outdoor = loadThemeModule('constants/app-theme.ts', {
    '@/constants/display-mode': { readOutdoorMode: () => true, enableOutdoorText: () => { scaled = true; } },
  });
  const { AppTheme: dark, OUTDOOR_MODE } = outdoor;
  assert.equal(OUTDOOR_MODE, true);
  assert.equal(scaled, true);
  for (const background of [dark.bg, dark.surface, dark.card, dark.elevated, dark.inset]) {
    for (const text of [dark.text, dark.textSecondary, dark.textMuted, dark.textDim]) {
      assert.ok(contrast(text, background) >= 7, `${text} on ${background}`);
    }
    assert.ok(contrast(dark.accent, background) >= 7, `accent on ${background}`);
  }
  assert.ok(dark.control.buttonHeight > theme.control.buttonHeight);
  assert.ok(dark.control.minimumHitSize >= 48);
  assert.equal(themeModule.OUTDOOR_MODE, false, '讀不到設定時是一般模式');
});
