import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, View, type TextInputProps } from 'react-native';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppTheme } from '@/constants/app-theme';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';

export function EntryFastInputModal({ visible, title, bottomInset, value, canUndo, onChange, onUndo, onClose, children,
  confirm, inputMode, spacing }: {
  visible: boolean;
  title: string;
  bottomInset: number;
  value: string;
  canUndo: boolean;
  onChange: (text: string) => void;
  onUndo: () => void;
  onClose: () => void;
  children: React.ReactNode;
  confirm?: { apply: () => void; disabled: boolean };
  inputMode?: TextInputProps['inputMode'];
  /** 有傳才顯示「選項之間加空格」開關 */
  spacing?: { value: boolean; onChange: (spaced: boolean) => void };
}) {
  const bottomPadding = useInputBottomPadding(Math.max(bottomInset, 12));
  const finish = () => { Keyboard.dismiss(); onClose(); };
  const apply = () => { Keyboard.dismiss(); confirm?.apply(); };
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={finish}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[styles.sheet, inputMode && styles.compactSheet, { paddingBottom: bottomPadding }]} accessibilityViewIsModal>
          <View style={styles.header}>
            {confirm && <Pressable accessibilityRole="button" accessibilityLabel="取消快速填入"
              style={styles.undo} onPress={finish}>
              <Ionicons name="close" size={21} color={AppTheme.textSecondary} />
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel="復原快速輸入" accessibilityState={{ disabled: !canUndo }}
              style={styles.undo} onPress={onUndo} disabled={!canUndo}>
              <Ionicons name="arrow-undo-outline" size={21} color={canUndo ? AppTheme.accentSoft : AppTheme.textDim} />
            </Pressable>
            <Text accessibilityRole="header" style={styles.title}>{title}</Text>
            <Pressable accessibilityRole="button" disabled={confirm?.disabled} style={styles.done} onPress={confirm ? apply : finish}>
              <Text style={[styles.doneText, confirm?.disabled && styles.disabled]}>{confirm ? '填入' : '完成'}</Text>
            </Pressable>
          </View>
          <ClearableTextInput
            style={styles.input}
            accessibilityLabel="快速輸入文字"
            value={value}
            onChangeText={onChange}
            inputMode={inputMode}
            multiline={!inputMode}
            scrollEnabled={!inputMode}
            placeholder={inputMode ? '選擇常用數字或直接輸入…' : '點選下方詞組，或直接輸入…'}
            placeholderTextColor={AppTheme.textMuted}
          />
          {spacing && <Pressable style={styles.spaceRow} onPress={() => spacing.onChange(!spacing.value)}
            accessible={false}>
            <Ionicons name="code-working-outline" size={20} color={AppTheme.textSecondary} />
            <View style={styles.spaceText}>
              <Text style={styles.spaceLabel}>選項之間加空格</Text>
              <Text style={styles.spaceHint} numberOfLines={1}>
                {spacing.value ? '開：C棟 3F 灌漿（中間有空格）' : '關：C棟3F灌漿（連在一起）'}
              </Text>
            </View>
            <AppSwitch accessibilityLabel="選項之間加空格" value={spacing.value} onValueChange={spacing.onChange} />
          </Pressable>}
          <View style={styles.panel}>{children}</View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: AppTheme.overlay },
  sheet: {
    width: '100%', maxWidth: Platform.OS === 'web' ? 640 : undefined, height: '92%', backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 18, borderTopRightRadius: 18, borderWidth: 1, borderColor: AppTheme.borderMuted, overflow: 'hidden',
  },
  compactSheet: { height: '58%' },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 52 },
  undo: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  done: { minWidth: 52, minHeight: 44, justifyContent: 'center', alignItems: 'center' },
  doneText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  disabled: { color: AppTheme.textDim },
  input: {
    marginHorizontal: 12, marginBottom: 8, height: 64, paddingHorizontal: 10, paddingVertical: 8, textAlignVertical: 'top',
    borderRadius: 10, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.bg, color: AppTheme.text, fontSize: 16,
  },
  spaceRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 12, marginBottom: 8, minHeight: 48,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10, borderWidth: 1, borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.panel,
  },
  spaceText: { flex: 1, minWidth: 0 },
  spaceLabel: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  spaceHint: { color: AppTheme.textDim, fontSize: 13, marginTop: 2 },
  panel: { flex: 1, minHeight: 0 },
});
