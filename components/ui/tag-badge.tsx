import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppTheme, colorWithAlpha, contrastingTextOn } from '@/constants/app-theme';

export function TagBadge({ label, color, style }: {
  label: string;
  color: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.badge, { backgroundColor: color }, style]}>
      <Text numberOfLines={1} style={[styles.label, { color: contrastingTextOn(color) }]}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    maxWidth: '100%',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: AppTheme.radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colorWithAlpha(AppTheme.white, 0.32),
  },
  label: { flexShrink: 1, fontSize: 12, fontWeight: '700' },
});
