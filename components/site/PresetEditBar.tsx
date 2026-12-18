import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

/**
 * 選項清單上方的「編輯項目」列（相機回報、快速輸入共用）。
 * 平常只顯示選項；按「編輯項目」才出現新增、修改、排序、隱藏、刪除的按鈕，避免誤刪。
 */
export function PresetEditBar({ editing, hiddenCount, onToggle, idleText = '點選項就會寫進下面的文字' }: {
  editing: boolean;
  /** 隱藏起來的項目數量（不在編輯時提示） */
  hiddenCount: number;
  onToggle: () => void;
  idleText?: string;
}) {
  const text = editing
    ? '編輯中：可以新增、修改、排序、隱藏或刪除項目'
    : hiddenCount ? `另有 ${hiddenCount} 個隱藏的項目` : idleText;
  return (
    <View style={styles.bar}>
      <Text style={styles.text} numberOfLines={2}>{text}</Text>
      <TouchableOpacity style={[styles.button, editing && styles.buttonActive]}
        onPress={onToggle} accessibilityRole="button"
        accessibilityState={{ selected: editing }}
        accessibilityLabel={editing ? '完成編輯項目' : '編輯項目'}>
        <Ionicons name={editing ? 'checkmark' : 'create-outline'} size={16}
          color={editing ? AppTheme.textOnPrimary : AppTheme.accent} />
        <Text style={[styles.buttonText, editing && styles.buttonTextActive]}>
          {editing ? '完成' : '編輯項目'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8 },
  text: { flex: 1, color: AppTheme.textMuted, fontSize: 13, lineHeight: 18 },
  button: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    minHeight: AppTheme.control.compactButtonHeight, paddingHorizontal: 12, borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.accentBorder,
  },
  buttonActive: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  buttonText: { color: AppTheme.accent, fontSize: 15, fontWeight: '700' },
  buttonTextActive: { color: AppTheme.textOnPrimary },
});
