/**
 * 「百分比」項目卡片的內容（快速輸入、相機回報共用）：
 * - 上面：目前的 %數、−10／−5／+5／+10 按鈕、0～100 的滑桿（標題列的「寫入」會寫入目前的 %數）
 * - 下面：常用 %數（10%、20%、25%…），點一下直接寫入，滑桿也會跟著移過去；長按可修改／刪除
 * 常用 %數可以在項目名稱右邊的「新增選項」輸入數字後按 ＋ 自訂加入。
 */
import Slider from '@react-native-community/slider';
import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { siteOptionBorder, siteOptionControl } from '@/components/site/siteOptionBorders';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex } from '@/constants/app-theme';

export const PERCENT_MIN = 0;
export const PERCENT_MAX = 100;
export const PERCENT_DEFAULT = 50;
const STEPS = [-10, -5, 5, 10] as const;

export const clampPercent = (value: number) =>
  Math.min(PERCENT_MAX, Math.max(PERCENT_MIN, Math.round(Number.isFinite(value) ? value : PERCENT_DEFAULT)));

/** 寫進文字的樣子：50 → 50% */
export const percentText = (value: number | string) => `${value}%`;

export function PercentControl({
  value,
  onChange,
  presets,
  onPick,
  onEditPresets,
}: {
  /** 目前的 %數（0～100） */
  value: number;
  onChange: (value: number) => void;
  /** 常用 %數（數字字串，不含 %） */
  presets: string[];
  /** 點常用 %數：寫入這個 %數 */
  onPick: (value: string) => void;
  /** 長按常用 %數：打開「修改／刪除」 */
  onEditPresets?: () => void;
}) {
  const [local, setLocal] = useState(value);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) setLocal(value);
  }, [value, dragging]);

  const shown = clampPercent(dragging ? local : value);

  return (
    <>
      <View style={styles.stepperBlock}>
        <View style={styles.stepperTop}>
          <Text style={styles.miniLabel}>%數</Text>
          <Text style={styles.valueText} accessibilityLabel={`目前 ${shown}%`}>{percentText(shown)}</Text>
          {STEPS.map((step) => (
            <TouchableOpacity key={step} style={styles.stepBtn} onPress={() => onChange(clampPercent(shown + step))}
              accessibilityRole="button" accessibilityLabel={`百分比${step > 0 ? '加' : '減'} ${Math.abs(step)}`}>
              <Text style={styles.stepBtnText}>{step > 0 ? `+${step}` : step}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Slider
          style={styles.slider}
          minimumValue={PERCENT_MIN}
          maximumValue={PERCENT_MAX}
          step={1}
          value={shown}
          onValueChange={(next) => {
            setDragging(true);
            setLocal(clampPercent(next));
          }}
          onSlidingComplete={(next) => {
            const settled = clampPercent(next);
            setLocal(settled);
            setDragging(false);
            onChange(settled);
          }}
          minimumTrackTintColor={AppTheme.accentSoft}
          maximumTrackTintColor={AppThemeHex.border}
          thumbTintColor={AppTheme.accentSoft}
          accessibilityLabel="百分比滑桿"
        />
      </View>
      <View style={styles.chipRow}>
        {presets.length === 0 ? (
          <Text style={styles.hint}>還沒有常用 %數，在名稱右邊輸入數字（例如 30）後按 ＋ 加入</Text>
        ) : presets.map((item) => {
          const active = Number(item) === shown;
          return (
            <TouchableOpacity key={item} style={[styles.chip, active && styles.chipActive]}
              onPress={() => onPick(item)} onLongPress={onEditPresets} delayLongPress={420}
              accessibilityRole="button" accessibilityLabel={`寫入 ${percentText(item)}`}
              accessibilityState={{ selected: active }}
              accessibilityHint={onEditPresets ? '長按可修改或刪除常用 %數' : undefined}>
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{percentText(item)}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  stepperBlock: { ...siteOptionControl, marginBottom: 6 },
  stepperTop: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  miniLabel: { color: AppTheme.textMuted, fontSize: 11, fontWeight: '600', width: 26 },
  valueText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 13,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  stepBtn: {
    backgroundColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.sm,
    ...siteOptionBorder,
  },
  stepBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  slider: { width: '100%', height: 28 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 2 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  chipActive: AppStyles.chipSelected,
  chipText: { color: AppTheme.text, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  chipTextActive: { color: AppTheme.accentSoft },
  hint: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2, marginBottom: 2 },
});
