/**
 * 待辦事項設定（右上角齒輪）：
 * - 到期提醒：開啟或關閉（原本是標題列上只有鈴鐺圖示的按鈕）
 * - 選項之間加空格：在「新增待辦 → 快速輸入」點選項時套用，改了馬上生效
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { SpacingSwitchRow } from '@/components/site/SpacingSwitchRow';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';

export function TodoSettingsSheet({ visible, onClose, spacing, reminder }: {
  visible: boolean;
  onClose: () => void;
  spacing: { value: boolean; onChange: (spaced: boolean) => void };
  /** 到期提醒：目前狀態的說明，按了會詢問要開啟或關閉 */
  reminder?: { enabled: boolean; detail: string; onPress: () => void };
}) {
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.overlay}>
        <View style={styles.sheet}>
          <View style={styles.grabber} />
          <View style={styles.header}>
            <Text style={styles.title} accessibilityRole="header">待辦事項設定</Text>
            <TouchableOpacity onPress={onClose} style={AppStyles.sheetCloseButton} hitSlop={8} accessibilityLabel="關閉">
              <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
            </TouchableOpacity>
          </View>
          <View style={styles.body}>
            {reminder && <>
              <Text style={styles.section}>到期提醒</Text>
              <TouchableOpacity style={styles.row} onPress={reminder.onPress} accessibilityRole="button"
                accessibilityLabel={`到期提醒，${reminder.enabled ? '已開啟' : '已關閉'}`}>
                <Ionicons name={reminder.enabled ? 'notifications' : 'notifications-outline'} size={20} color={AppTheme.accent} />
                <View style={styles.rowTexts}>
                  <Text style={styles.rowTitle}>{reminder.enabled ? '已開啟' : '已關閉'}</Text>
                  <Text style={styles.rowDetail}>{reminder.detail}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
              </TouchableOpacity>
            </>}
            <Text style={styles.section}>快速輸入</Text>
            <Text style={styles.hint}>在「新增待辦 → <Ionicons name="flash" size={13} color={AppTheme.accent} /> 快速輸入」點選項時套用。</Text>
            <SpacingSwitchRow value={spacing.value} onChange={spacing.onChange} style={styles.spacingRow} />
          </View>
          <TouchableOpacity style={[AppStyles.primaryButton, styles.done]} onPress={onClose} accessibilityRole="button">
            <Text style={AppStyles.primaryButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
  },
  sheet: {
    backgroundColor: AppTheme.surface,
    borderRadius: AppTheme.radius.sheet,
    width: '100%',
    maxWidth: 420,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
    boxShadow: AppTheme.shadow.floating,
  },
  grabber: { width: 36, height: 5, borderRadius: 3, backgroundColor: AppTheme.borderMuted, alignSelf: 'center', marginTop: 8 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  title: { fontSize: 17, fontWeight: '700', color: AppTheme.text },
  body: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 8 },
  section: { ...AppStyles.sectionTitle, marginTop: 14, marginBottom: 4 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 8 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: AppTheme.spacing.sm, minHeight: 56,
    paddingHorizontal: AppTheme.spacing.sm, paddingVertical: 8, borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  rowTexts: { flex: 1, gap: 2 },
  rowTitle: { ...AppStyles.cardTitle },
  rowDetail: { ...AppTheme.typography.footnote, color: AppTheme.textMuted },
  spacingRow: { backgroundColor: AppTheme.card, borderColor: AppTheme.border, borderRadius: AppTheme.radius.lg, marginBottom: 0 },
  done: {
    marginHorizontal: 16, marginTop: 6, marginBottom: 14, minHeight: AppTheme.control.buttonHeight, borderRadius: AppTheme.radius.lg,
    alignItems: 'center', justifyContent: 'center',
  },
});
