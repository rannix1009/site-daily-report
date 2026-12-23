import { Ionicons } from '@expo/vector-icons';
import { useRef, useState, type ComponentProps } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { IOS_NAV_CONTENT_HEIGHT } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';

export type NavMenuItem = {
  key: string;
  label: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  disabled?: boolean;
};

/**
 * 標題列右上角的「選項」按鈕：按了往下打開一張小選單。
 * 選單關掉之後才執行選到的動作，這樣動作要再打開別的視窗（iPhone 不能同時開兩個）也不會失敗。
 */
export function NavMenuButton({ label = '選項', accessibilityLabel, items }: {
  label?: string;
  accessibilityLabel?: string;
  items: NavMenuItem[];
}) {
  const [open, setOpen] = useState(false);
  const insets = useSafeAreaInsets();
  /** 選單關掉之後要做的事 */
  const pending = useRef<(() => void) | null>(null);
  const runPending = () => {
    const action = pending.current;
    pending.current = null;
    action?.();
  };
  const choose = (item: NavMenuItem) => {
    pending.current = item.onPress;
    setOpen(false);
    // iPhone 等選單真的關掉（onDismiss）再做；其他平台沒有 onDismiss，下一輪就做
    if (Platform.OS !== 'ios') setTimeout(runPending, 0);
  };
  const shown = items.filter(item => !item.disabled);
  return <>
    <Pressable onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ expanded: open }} hitSlop={4} disabled={!shown.length}
      style={({ pressed }) => [styles.button, (pressed || !shown.length) && styles.dim]}>
      <Ionicons name="ellipsis-horizontal-circle-outline" size={20} color={AppTheme.accent} />
      <Text style={styles.buttonText} numberOfLines={1} maxFontSizeMultiplier={1.2}>{label}</Text>
    </Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} onDismiss={runPending}>
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setOpen(false)} accessibilityRole="button"
        accessibilityLabel="關閉選單" />
      <View style={[styles.menu, { top: insets.top + IOS_NAV_CONTENT_HEIGHT - 2, right: Math.max(insets.right, 8) }]}
        accessibilityViewIsModal>
        {shown.map((item, index) => <Pressable key={item.key} onPress={() => choose(item)} accessibilityRole="menuitem"
          accessibilityLabel={item.label}
          style={({ pressed }) => [styles.item, index > 0 && styles.itemLine, pressed && styles.itemPressed]}>
          <Ionicons name={item.icon} size={20} color={AppTheme.accentSoft} />
          <Text style={styles.itemText} numberOfLines={1}>{item.label}</Text>
        </Pressable>)}
      </View>
    </Modal>
  </>;
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44, paddingHorizontal: 8, flexDirection: 'row', alignItems: 'center', gap: 4,
  },
  buttonText: { color: AppTheme.accent, fontSize: 15, fontWeight: '600' },
  dim: { opacity: 0.5 },
  menu: {
    position: 'absolute', minWidth: 200, paddingVertical: 4, borderRadius: 12, backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
    shadowColor: AppTheme.black, shadowOpacity: 0.35, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  item: { minHeight: 48, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  itemLine: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border },
  itemPressed: { backgroundColor: AppTheme.accentMuted },
  itemText: { color: AppTheme.text, fontSize: 16, fontWeight: '600' },
});
