/**
 * 「選項之間加空格」開關（待辦事項、快速輸入、相機回報共用同一個樣子）。
 * 整列都可以點，下面的小字用例子說明現在是哪一種。
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppTheme } from '@/constants/app-theme';

export function SpacingSwitchRow({ value, onChange, style }: {
  value: boolean;
  onChange: (spaced: boolean) => void;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable style={[styles.row, style]} onPress={() => onChange(!value)} accessible={false}>
      <Ionicons name="code-working-outline" size={20} color={AppTheme.textSecondary} />
      <View style={styles.text}>
        <Text style={styles.label}>選項之間加空格</Text>
        <Text style={styles.hint} numberOfLines={1}>
          {value ? '開：C棟 3F 灌漿（中間有空格）' : '關：C棟3F灌漿（連在一起）'}
        </Text>
      </View>
      <AppSwitch accessibilityLabel="選項之間加空格" value={value} onValueChange={onChange} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 8, minHeight: 48,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.panel,
  },
  text: { flex: 1, minWidth: 0 },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  hint: { color: AppTheme.textDim, fontSize: 13, marginTop: 2 },
});
