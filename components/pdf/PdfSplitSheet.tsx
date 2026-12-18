import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppTheme } from '@/constants/app-theme';

/** 「分割」的選項：選取的頁另存一份，或每一頁各存一份 */
export function PdfSplitSheet({ visible, selectedCount, selectedLabel, total, onSelected, onEach, onClose }: {
  visible: boolean;
  selectedCount: number;
  selectedLabel: string;
  total: number;
  onSelected: () => void;
  onEach: () => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="關閉分割選單" />
    <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
      <Text style={styles.title}>分割 PDF</Text>
      <Text style={styles.hint}>分割出來的是新檔案，原本的檔案不會改變；有標註的頁面會一起帶過去。</Text>
      <Option icon="checkbox-outline" title={selectedCount ? `把選取的 ${selectedCount} 頁存成一個新 PDF` : '把選取的頁存成一個新 PDF'}
        detail={selectedCount ? `第 ${selectedLabel} 頁，存好後直接打開分享` : '請先關掉這裡，點頁面右上角的圓圈選取要的頁'}
        disabled={!selectedCount} onPress={onSelected} />
      <Option icon="copy-outline" title={`每一頁各存成一個 PDF（共 ${total} 個）`}
        detail="做好後列在頁面最下方「分割出來的檔案」，可以一個一個分享" disabled={!total} onPress={onEach} />
      <Pressable onPress={onClose} accessibilityRole="button" style={styles.cancel}>
        <Text style={styles.cancelText}>取消</Text>
      </Pressable>
    </View>
  </Modal>;
}

function Option({ icon, title, detail, disabled, onPress }: {
  icon: React.ComponentProps<typeof Ionicons>['name']; title: string; detail: string; disabled: boolean; onPress: () => void;
}) {
  return <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" accessibilityLabel={title}
    accessibilityState={{ disabled }} style={({ pressed }) => [styles.option, disabled && styles.disabled, pressed && styles.pressed]}>
    <Ionicons name={icon} size={24} color={disabled ? AppTheme.textDim : AppTheme.accentSoft} />
    <View style={styles.optionText}>
      <Text style={[styles.optionTitle, disabled && styles.dimText]}>{title}</Text>
      <Text style={styles.optionDetail}>{detail}</Text>
    </View>
  </Pressable>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: AppTheme.overlay },
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0, gap: 10, padding: 16,
    borderTopLeftRadius: AppTheme.radius.xl, borderTopRightRadius: AppTheme.radius.xl, backgroundColor: AppTheme.surface,
  },
  title: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  hint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18 },
  option: {
    flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: AppTheme.radius.lg,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card,
  },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.7 },
  optionText: { flex: 1, gap: 3 },
  optionTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  dimText: { color: AppTheme.textDim },
  optionDetail: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  cancel: { height: 48, alignItems: 'center', justifyContent: 'center' },
  cancelText: { color: AppTheme.accentSoft, fontSize: 16, fontWeight: '600' },
});
