import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTheme, contrastingTextOn } from '@/constants/app-theme';
import { drawingSize, resizeDrawing } from '@/lib/photoObjectStyle';
import { borderChoices, type PhotoBorder } from '@/lib/photoStampPrefs';
import type { PhotoEditorAnnotation } from './PhotoEditorModal';

export const photoColors = [
  AppTheme.white, AppTheme.text, AppTheme.primaryFill, AppTheme.tagPalette[1],
  AppTheme.tagPalette[0], AppTheme.tagPalette[5], AppTheme.tagPalette[7], AppTheme.black,
];
const names = ['白色', '淺灰', '黃色', '橘色', '粉紅', '綠色', '藍色', '黑色'];

export function ColorRow({ value, change }: { value: string; change: (value: string) => void }) {
  return <View style={s.row}>
    {photoColors.map((color, i) => (
      <Pressable key={color} accessibilityRole="button" accessibilityLabel={names[i]}
        accessibilityState={{ selected: color === value }} onPress={() => change(color)} style={s.hit}>
        <View style={[s.dot, { backgroundColor: color }]}>
          {color === value && <Ionicons name="checkmark" size={18} color={contrastingTextOn(color)} />}
        </View>
      </Pressable>
    ))}
  </View>;
}

function Option({ label, selected, press }: { label: string; selected: boolean; press: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={press}
    style={[s.option, selected && s.active]}>
    <Text style={[s.label, selected && s.gold]}>{label}</Text>
  </Pressable>;
}

export function BorderRow({ value, change, strokeOnly }: {
  value: PhotoBorder; change: (border: PhotoBorder) => void; strokeOnly?: boolean;
}) {
  return <View style={s.row}>
    <Text style={s.label}>{strokeOnly ? '線條' : '邊框'}</Text>
    {(Object.keys(borderChoices) as PhotoBorder[]).map(key => strokeOnly && key === 'none' ? null :
      <Option key={key} label={borderChoices[key]} selected={value === key} press={() => change(key)} />)}
  </View>;
}

type ObjectAnno = Exclude<PhotoEditorAnnotation, { kind: 'watermark' }>;
type Props = {
  item: ObjectAnno; preview: (a: ObjectAnno | null) => void; commit: (a: ObjectAnno) => void;
  editText: () => void;
  editDimension?: () => void;
};

export function ObjectControls({ item, preview, commit, editText, editDimension }: Props) {
  const slider = (title: string, value: number, min: number, max: number, make: (value: number) => ObjectAnno) => (
    <View style={s.row}>
      <Text style={s.label}>{title}</Text>
      <Slider style={s.slider} accessibilityLabel={title} minimumValue={min} maximumValue={max}
        value={Math.min(max, Math.max(min, value))} step={0.001}
        minimumTrackTintColor={AppTheme.accentSoft} maximumTrackTintColor={AppTheme.border}
        thumbTintColor={AppTheme.accentSoft}
        onValueChange={v => preview(make(v))}
        onSlidingComplete={v => {
          preview(null);
          if (Math.abs(v - value) > 0.00001) commit(make(v));
        }} />
    </View>
  );
  return <>
    <ColorRow value={item.color} change={color => { if (color !== item.color) commit({ ...item, color }); }} />
    {item.kind === 'text' ? <>
      <View style={s.row}>
        <Option label="改文字" selected={false} press={editText} />
        <Option label="粗體" selected={item.bold !== false} press={() => commit({ ...item, bold: item.bold === false })} />
        <Option label="陰影" selected={item.shadow !== false} press={() => commit({ ...item, shadow: item.shadow === false })} />
      </View>
      <BorderRow value={item.border ?? 'none'} change={border => commit({ ...item, border })} />
      {slider('字級', item.fontSize, .015, .14, fontSize => ({ ...item, fontSize }))}
    </> : <>
      {item.kind === 'dim' && <View style={s.row}>
        <Option label="改尺寸" selected={false} press={() => editDimension?.()} />
        {item.reference && <Text style={[s.note, s.reference]}>這條是比例基準</Text>}
      </View>}
      {item.kind === 'brush' ?
        <View style={s.row}>
          <Option label="實色筆" selected={!item.marker} press={() => commit({ ...item, marker: false })} />
          <Option label="螢光筆" selected={!!item.marker} press={() => commit({ ...item, marker: true })} />
        </View> :
        <BorderRow value={item.border ?? 'solid'} strokeOnly={item.kind === 'arrow' || item.kind === 'line' || item.kind === 'dim'} change={border => commit({ ...item, border })} />}
      {item.kind !== 'brush' && item.border === 'none'
        ? <Text style={s.note}>無框時保留半透明色塊，方便標示範圍。</Text>
        : slider('粗細', item.width, .002, .05, width => ({ ...item, width }))}
      {item.kind === 'dim' && slider('字級', item.fontSize, .015, .1, fontSize => ({ ...item, fontSize }))}
      {drawingSize(item) > 0 && slider('大小', drawingSize(item), .01, 1, size => resizeDrawing(item, size))}
    </>}
  </>;
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 37 },
  label: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600' },
  gold: { color: AppTheme.accentSoft },
  note: { color: AppTheme.textMuted, fontSize: 12, paddingVertical: 6 },
  reference: { flex: 1, textAlign: 'center', color: AppTheme.accentSoft },
  slider: { flex: 1, height: 37, minWidth: 40 },
  option: { flex: 1, minHeight: 36, justifyContent: 'center', alignItems: 'center',
    borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.borderSoft },
  active: { borderColor: AppTheme.accent, backgroundColor: AppTheme.accentMuted },
  hit: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 25, height: 25, alignItems: 'center', justifyContent: 'center', borderRadius: 13,
    borderWidth: 1, borderColor: AppTheme.controlBorder },
});
