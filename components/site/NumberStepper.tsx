/**
 * 數字調整列（快速輸入、相機回報共用）：樓層、完成進度、材料編號、百分比
 *
 * 上排：左邊是名稱和目前的數字（數字用大字），右邊是 −10／−1／+1／+10。
 *   名稱不固定寬度，手機字體放大時也不會被切掉或擠成兩行；
 *   一排放不下時，按鈕整排換到下一行，文字和數字不會擠在一起。
 * 下排：滑桿。拖曳中只更新畫面，放手才回寫，避免連續 setState 造成發熱。
 */
import Slider from '@react-native-community/slider';
import React, { memo, useEffect, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { siteOptionBorder, siteOptionControl } from '@/components/site/siteOptionBorders';
import { AppTheme, AppThemeHex } from '@/constants/app-theme';
import { clampNum } from '@/lib/materialTypes';

const STEPS = [-10, -1, 1, 10] as const;

export const NumberStepper = memo(function NumberStepper({
  label,
  value,
  min,
  max,
  formatDisplay,
  onDelta,
  onCommit,
  steps = STEPS,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  formatDisplay: (n: number) => string;
  onDelta: (d: number) => void;
  onCommit: (v: number) => void;
  /** 按鈕的加減量，預設 −10／−1／+1／+10 */
  steps?: readonly number[];
}) {
  const [local, setLocal] = useState(value);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) setLocal(value);
  }, [value, dragging]);

  const shown = clampNum(dragging ? local : value, min, max);
  const text = formatDisplay(shown);

  return (
    <View style={styles.block}>
      <View style={styles.top}>
        <View style={styles.reading} accessible accessibilityLabel={`${label} ${text}`}>
          <Text style={styles.label} numberOfLines={1}>{label}</Text>
          <Text style={styles.value} numberOfLines={1}>{text}</Text>
        </View>
        <View style={styles.buttons}>
          {steps.map((step) => (
            <TouchableOpacity key={step} style={styles.button} onPress={() => onDelta(step)}
              accessibilityRole="button" accessibilityLabel={`${label} ${step > 0 ? '加' : '減'} ${Math.abs(step)}`}>
              <Text style={styles.buttonText} numberOfLines={1}>{step > 0 ? `+${step}` : `−${Math.abs(step)}`}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>
      <Slider
        style={styles.slider}
        minimumValue={min}
        maximumValue={max}
        step={1}
        value={shown}
        onValueChange={(v) => {
          setDragging(true);
          setLocal(Math.round(v));
        }}
        onSlidingComplete={(v) => {
          const n = Math.round(v);
          setLocal(n);
          setDragging(false);
          onCommit(n);
        }}
        minimumTrackTintColor={AppTheme.accentSoft}
        maximumTrackTintColor={AppThemeHex.border}
        thumbTintColor={AppTheme.accentSoft}
        accessibilityLabel={`${label}滑桿`}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  block: { ...siteOptionControl, paddingHorizontal: 10, paddingTop: 8, paddingBottom: 2, marginBottom: 6 },
  top: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: 12,
    rowGap: 6,
  },
  reading: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexShrink: 1, minWidth: 0 },
  label: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '600', flexShrink: 0 },
  value: { color: AppTheme.text, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'], flexShrink: 1 },
  buttons: { flexDirection: 'row', gap: 6, marginLeft: 'auto' },
  button: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.border,
    borderRadius: AppTheme.radius.sm,
    ...siteOptionBorder,
  },
  buttonText: { color: AppTheme.text, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  slider: { width: '100%', height: 32, marginTop: 2 },
});
