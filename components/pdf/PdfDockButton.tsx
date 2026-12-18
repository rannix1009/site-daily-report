import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { AppTheme } from '@/constants/app-theme';

/** PDF 工具底部的按鈕（和「快速輸入」底部按鈕同一種樣子） */
export function PdfDockButton({ icon, label, onPress, disabled = false, primary = false, danger = false }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  primary?: boolean;
  danger?: boolean;
}) {
  const color = disabled ? AppTheme.textDim : primary ? AppTheme.textOnPrimary : danger ? AppTheme.danger : AppTheme.accentSoft;
  return <TouchableOpacity onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={{ disabled }} hitSlop={4}
    style={[styles.button, primary && styles.primary, disabled && styles.disabled]}>
    <Ionicons name={icon} size={19} color={color} />
    <Text style={[styles.label, { color }]} numberOfLines={1}>{label}</Text>
  </TouchableOpacity>;
}

const styles = StyleSheet.create({
  button: {
    flex: 1, minWidth: 0, height: 52, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 2,
    borderRadius: AppTheme.radius.lg, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card,
  },
  primary: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  disabled: { opacity: 0.55 },
  label: { fontSize: 12, fontWeight: '700' },
});
