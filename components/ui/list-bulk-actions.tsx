import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTheme } from '@/constants/app-theme';

type Props = { itemCount: number; allExpanded: boolean; allCollapsed: boolean; onExpandAll(): void; onCollapseAll(): void; onCopyAll(): void };
export function ListBulkActions(props: Props) {
  if (!props.itemCount) return null;
  const actions = [
    { title: '展開', icon: 'expand-outline', press: props.onExpandAll, disabled: props.allExpanded },
    { title: '收合', icon: 'contract-outline', press: props.onCollapseAll, disabled: props.allCollapsed },
    { title: '複製全部', icon: 'copy-outline', press: props.onCopyAll, disabled: false },
  ] as const;
  return <View style={styles.row}>
    {actions.map(({title, icon, press, disabled}) => <Pressable key={title} accessibilityRole="button"
      accessibilityLabel={title} accessibilityState={{disabled}} disabled={disabled} onPress={press}
      style={({pressed}) => [styles.button, (disabled || pressed) && styles.muted]}>
      <Ionicons name={icon} size={15} color={AppTheme.accentSoft}/><Text style={styles.text}>{title}</Text>
    </Pressable>)}
  </View>;
}
const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexShrink: 1, justifyContent: 'flex-end', flexWrap: 'wrap', gap: 4 },
  button: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 36, paddingHorizontal: 6, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.elevated },
  text: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '600' }, muted: { opacity: 0.48 },
});
