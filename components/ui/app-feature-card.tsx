import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, View, type ColorValue, type ViewStyle } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

type AppFeatureCardProps = {
  title: string;
  subtitle: string;
  icon: ComponentProps<typeof Ionicons>['name'];
  tint: ColorValue;
  onPress: () => void;
  style?: ViewStyle;
  /** 圖示右邊的小標籤，例如「專業版」 */
  badge?: string;
};

export function AppFeatureCard({ title, subtitle, icon, tint, onPress, style, badge }: AppFeatureCardProps) {
  return (
    <Pressable
      // 說明用 \n 分成兩行；念給視障者聽時換成逗號
      accessibilityLabel={`${title}${badge ? `（${badge}）` : ''}，${subtitle.replace(/\n/g, '，')}`}
      accessibilityRole="button"
      onPress={onPress}
      onPressIn={() => {
        if (process.env.EXPO_OS === 'ios') {
          void Haptics.selectionAsync();
        }
      }}
      style={({ pressed }) => [styles.card, style, pressed && styles.pressed]}
    >
      <View style={styles.top}>
        <View style={styles.iconContainer}>
          <Ionicons name={icon} size={23} color={tint} />
        </View>
        {!!badge && <Text style={styles.badge}>{badge}</Text>}
      </View>
      <View style={styles.copy}>
        <Text style={styles.title} numberOfLines={1}>{title}</Text>
        <Text style={styles.subtitle} numberOfLines={2}>{subtitle}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={AppTheme.textDim} style={styles.chevron} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 112,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.xl,
    borderCurve: 'continuous',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    padding: AppTheme.spacing.sm,
    boxShadow: AppTheme.shadow.card,
  },
  pressed: {
    opacity: 0.72,
    transform: [{ scale: 0.985 }],
  },
  iconContainer: {
    backgroundColor: AppTheme.bg,
    width: 40,
    height: 40,
    borderRadius: AppTheme.radius.lg,
    borderCurve: 'continuous',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: AppTheme.spacing.xs,
  },
  top: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  badge: {
    color: AppTheme.accent,
    fontSize: 11,
    fontWeight: '700',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.accentBorder,
    borderRadius: AppTheme.radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  copy: { flex: 1, paddingRight: AppTheme.spacing.sm },
  chevron: { position: 'absolute', right: AppTheme.spacing.sm, top: AppTheme.spacing.md },
  title: {
    ...AppTheme.typography.headline,
    color: AppTheme.text,
  },
  subtitle: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textMuted,
    paddingTop: 2,
  },
});
