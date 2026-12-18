/**
 * 圖面打點的「點位樣式」：外框形狀、外框線與顏色、寬度、高度、字體大小與粗細、文字顏色。
 * 放在圖面下方，調整時上方圖面即時更新。
 */
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  DEFAULT_MATERIAL_PIN_STYLE,
  MATERIAL_ISSUE_PIN_COLOR,
  MATERIAL_PIN_BORDER_COLORS,
  MATERIAL_PIN_BORDERS,
  MATERIAL_PIN_LIMITS,
  MATERIAL_PIN_SHAPES,
  MATERIAL_PIN_TEXT_COLORS,
  materialPinBox,
  materialPinTextColor,
  type MaterialPinStyle,
} from '@/lib/materialPinStyle';

type Props = {
  style: MaterialPinStyle;
  materialLabel: string;
  sampleLabel: string;
  sampleColor: string;
  sampleTextColor: string;
  disabled?: boolean;
  onChange(style: MaterialPinStyle): void;
};

function Choices<T extends string>({ label, options, value, disabled, onPick }: {
  label: string; options: { id: T; label: string }[]; value: T; disabled?: boolean; onPick(id: T): void;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.choices} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {options.map((option) => {
          const selected = option.id === value;
          return (
            <Pressable key={option.id} accessibilityRole="radio" accessibilityState={{ selected, disabled }}
              accessibilityLabel={`${label}：${option.label}`} disabled={disabled} onPress={() => onPick(option.id)}
              style={({ pressed }) => [styles.choice, selected && AppStyles.chipSelected, pressed && styles.pressed]}>
              <Text style={[styles.choiceText, selected && AppStyles.chipSelectedText]}>{option.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function SizeRow({ label, value, limit, disabled, onChange }: {
  label: string; value: number; limit: { min: number; max: number }; disabled?: boolean; onChange(value: number): void;
}) {
  const set = (next: number) => onChange(Math.min(limit.max, Math.max(limit.min, Math.round(next))));
  return (
    <View style={styles.field}>
      <View style={styles.sizeHeader}>
        <Text style={styles.label}>{label}</Text>
        <Text style={styles.sizeValue}>{value}</Text>
      </View>
      <View style={styles.sizeRow}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}減少`} disabled={disabled || value <= limit.min}
          onPress={() => set(value - 1)} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
          <Ionicons name="remove" size={20} color={value <= limit.min ? AppTheme.textMuted : AppTheme.accentSoft} />
        </Pressable>
        <Slider accessibilityLabel={label} style={styles.slider} minimumValue={limit.min} maximumValue={limit.max}
          step={1} value={value} disabled={disabled} onValueChange={set}
          minimumTrackTintColor={AppTheme.accentSoft} maximumTrackTintColor={AppTheme.border} />
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}增加`} disabled={disabled || value >= limit.max}
          onPress={() => set(value + 1)} style={({ pressed }) => [styles.step, pressed && styles.pressed]}>
          <Ionicons name="add" size={20} color={value >= limit.max ? AppTheme.textMuted : AppTheme.accentSoft} />
        </Pressable>
      </View>
    </View>
  );
}

/** 範例點位：放大兩倍畫，方便看清楚外框和字體（圖面上的實際大小依縮放而定）。 */
function SamplePin({ style, label, color, textColor }: { style: MaterialPinStyle; label: string; color: string; textColor: string }) {
  const box = materialPinBox(style);
  const zoom = Math.min(2, 150 / box.long, 44 / box.thickness);
  return (
    <View style={[styles.sample, {
      width: box.long * zoom, height: box.thickness * zoom, borderRadius: box.radius * zoom,
      borderWidth: box.border * zoom, borderColor: box.borderColor, backgroundColor: color,
      paddingHorizontal: box.pad * zoom,
    }]}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.25} allowFontScaling={false}
        style={{ color: textColor, fontSize: Math.max(1, box.font * zoom), fontWeight: box.fontWeight }}>{label}</Text>
    </View>
  );
}

export function MaterialPinStylePanel({ style, materialLabel, sampleLabel, sampleColor, sampleTextColor, disabled, onChange }: Props) {
  const update = (patch: Partial<MaterialPinStyle>) => onChange({ ...style, ...patch });
  const isDefault = JSON.stringify(style) === JSON.stringify(DEFAULT_MATERIAL_PIN_STYLE);
  return (
    <View style={styles.panel}>
      <Text style={styles.title}>點位樣式</Text>
      <Text style={styles.hint}>套用到「{materialLabel}」所有樓層的點位，上方圖面會跟著即時改變。</Text>
      <View style={styles.samples} accessible accessibilityLabel="點位樣式預覽">
        <View style={styles.sampleItem}>
          <SamplePin style={style} label={sampleLabel} color={sampleColor}
            textColor={materialPinTextColor(style, sampleTextColor, false)} />
          <Text style={styles.sampleCaption}>一般</Text>
        </View>
        <View style={styles.sampleItem}>
          <SamplePin style={style} label={sampleLabel} color={MATERIAL_ISSUE_PIN_COLOR}
            textColor={materialPinTextColor(style, sampleTextColor, true)} />
          <Text style={styles.sampleCaption}>有缺失</Text>
        </View>
      </View>
      <Choices label="外框形狀" options={MATERIAL_PIN_SHAPES} value={style.shape} disabled={disabled}
        onPick={(shape) => update({ shape })} />
      <Choices label="外框線" options={MATERIAL_PIN_BORDERS} value={style.border} disabled={disabled}
        onPick={(border) => update({ border })} />
      {style.border !== 'none' && (
        <Choices label="外框顏色" options={MATERIAL_PIN_BORDER_COLORS} value={style.borderColor} disabled={disabled}
          onPick={(borderColor) => update({ borderColor })} />
      )}
      <SizeRow label="寬度" value={style.width} limit={MATERIAL_PIN_LIMITS.width} disabled={disabled}
        onChange={(width) => update({ width })} />
      <SizeRow label="高度" value={style.height} limit={MATERIAL_PIN_LIMITS.height} disabled={disabled}
        onChange={(height) => update({ height })} />
      <SizeRow label="字體大小" value={style.fontSize} limit={MATERIAL_PIN_LIMITS.fontSize} disabled={disabled}
        onChange={(fontSize) => update({ fontSize })} />
      <Choices label="字體粗細" options={[{ id: 'regular', label: '一般' }, { id: 'bold', label: '粗體' }]}
        value={style.bold ? 'bold' : 'regular'} disabled={disabled} onPick={(weight) => update({ bold: weight === 'bold' })} />
      <Choices label="文字顏色" options={MATERIAL_PIN_TEXT_COLORS} value={style.textColor} disabled={disabled}
        onPick={(textColor) => update({ textColor })} />
      <Text style={styles.hint}>字太大或編號太長放不下時，會自動縮小到放得下；文字顏色「自動」會跟著進度標籤，有缺失的點位一律紅底白字。</Text>
      <AppButton title="恢復預設樣式" size="compact" variant="plain" disabled={disabled || isDefault}
        onPress={() => onChange({ ...DEFAULT_MATERIAL_PIN_STYLE })} />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: {
    gap: 12, padding: 14, borderRadius: AppTheme.radius.lg, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.surface,
  },
  title: { color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  hint: { color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  samples: {
    flexDirection: 'row', gap: 12, padding: 12, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.white,
    alignItems: 'center', justifyContent: 'center', flexWrap: 'wrap',
  },
  sampleItem: { alignItems: 'center', gap: 6, minWidth: 96 },
  sample: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sampleCaption: { color: '#555555', fontSize: 12, fontWeight: '600' },
  field: { gap: 6 },
  label: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    minHeight: AppTheme.control.minimumHitSize, minWidth: 56, paddingHorizontal: 14, borderRadius: AppTheme.radius.md,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.bg, alignItems: 'center', justifyContent: 'center',
  },
  choiceText: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  pressed: { opacity: 0.7 },
  sizeHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sizeValue: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700', fontVariant: ['tabular-nums'] },
  sizeRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  step: {
    width: AppTheme.control.minimumHitSize, height: AppTheme.control.minimumHitSize, borderRadius: AppTheme.radius.md,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.bg, alignItems: 'center', justifyContent: 'center',
  },
  slider: { flex: 1, height: 40 },
});
