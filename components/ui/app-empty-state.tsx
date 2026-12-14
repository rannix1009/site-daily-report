import { Ionicons } from '@expo/vector-icons';
import React, { type ComponentProps } from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

type AppEmptyStateProps = {
  title: string;
  message?: string;
  icon?: ComponentProps<typeof Ionicons>['name'];
  style?: ViewStyle;
};

export function AppEmptyState({
  title,
  message,
  icon = 'file-tray-outline',
  style,
}: AppEmptyStateProps) {
  return (
    <View style={[styles.container, style]} accessibilityRole="text">
      <View style={styles.iconCircle}>
        <Ionicons name={icon} size={28} color={AppTheme.textDim} />
      </View>
      <Text style={styles.title}>{title}</Text>
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: AppTheme.spacing.xl,
    paddingVertical: AppTheme.spacing.xxl,
    gap: AppTheme.spacing.xs,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.inset,
    marginBottom: AppTheme.spacing.xs,
  },
  title: {
    ...AppTheme.typography.headline,
    color: AppTheme.text,
    textAlign: 'center',
  },
  message: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.textMuted,
    textAlign: 'center',
    maxWidth: 300,
  },
});
