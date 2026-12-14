import { AppTheme } from '@/constants/app-theme';
import React from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { stampColors, stampDisplayText, type StampAppearance, type StampPosition } from '@/lib/photoStampPrefs';

type Props = {
  text: string; appearance: StampAppearance; width: number; height: number;
  anchor?: StampPosition; point?: { x: number; y: number }; color?: string; selected?: boolean;
  wrapStamp?: (stamp: React.ReactElement) => React.ReactNode;
};
export function PhotoStamp({ text, appearance, width, height, anchor, point, color, selected, wrapStamp }: Props) {
  const fontSize = Math.max(1, Math.min(width * 0.24, appearance.size * height));
  const paddingX = fontSize * 0.55;
  const paddingY = fontSize * 0.35;
  if (!text.trim() || width <= 0 || height <= 0) return null;
  const left = !anchor || anchor.endsWith('left');
  const right = anchor?.endsWith('right');
  const top = !anchor || anchor.startsWith('top');
  const offsetX = (point?.x || 0) * width;
  const offsetY = (point?.y || 0) * height;
  const retro = appearance.style === 'retro';
  const colors = stampColors(appearance);
  const ink = appearance.ink ?? (appearance.style === 'dark' || appearance.style === 'plain' ? color : undefined) ?? colors.ink;
  const border = appearance.border ?? 'none';
  const stamp = (
    <View style={{ maxWidth: '100%', transform: [{ translateX: offsetX }, { translateY: offsetY }] }}>
      <View style={{
        backgroundColor: colors.background,
        paddingHorizontal: paddingX, paddingVertical: paddingY, borderRadius: fontSize * 0.4,
      }}>
        <Text style={{
          fontSize, lineHeight: fontSize * 1.32, fontWeight: '800',
          color: ink,
          fontFamily: retro ? (Platform.OS === 'ios' ? 'Courier' : 'monospace') : undefined,
          letterSpacing: retro ? fontSize * 0.055 : undefined,
          fontVariant: retro ? ['tabular-nums'] : undefined,
          textAlign: right ? 'right' : !left ? 'center' : 'left',
          textShadowColor: retro ? '#652200' : appearance.style === 'plain' ? '#000' : 'transparent',
          textShadowOffset: { width: 0, height: 1 }, textShadowRadius: retro ? fontSize * 0.2 : 3,
        }}>{stampDisplayText(text, appearance.style)}</Text>
      </View>
      {border !== 'none' && <View style={[StyleSheet.absoluteFill, { borderWidth: Math.max(1, fontSize * 0.075),
        borderColor: ink, borderStyle: border, borderRadius: fontSize * 0.4 }]} />}
      {selected && <View style={{ position: 'absolute', top: -4, bottom: -4, left: -4, right: -4,
        borderWidth: 1, borderColor: AppTheme.accent, borderStyle: 'dashed', borderRadius: fontSize * 0.4 }} />}
    </View>
  );
  return <View pointerEvents={wrapStamp ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, {
    alignItems: left ? 'flex-start' : right ? 'flex-end' : 'center', justifyContent: top ? 'flex-start' : 'flex-end',
    paddingHorizontal: anchor ? width * 0.03 : 0, paddingVertical: anchor ? height * 0.03 : 0,
  }]}>
    {wrapStamp ? wrapStamp(stamp) : stamp}
  </View>;
}
