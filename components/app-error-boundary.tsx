import { Ionicons } from '@expo/vector-icons';
import type { ErrorBoundaryProps } from 'expo-router';
import React, { useEffect } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppButton } from '@/components/ui/app-button';
import { AppTheme } from '@/constants/app-theme';
import { reloadApp } from '@/lib/appReload';
import { recordCrash } from '@/lib/crashReport';

/**
 * Shown by Expo Router instead of closing the app when a screen throws while
 * rendering (exported as ErrorBoundary from app/_layout.tsx). Saved data is on
 * the phone and untouched, so the user can retry or restart.
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  // 畫面出錯也記下來，讓開發者知道要修哪裡
  useEffect(() => { recordCrash(error, { fatal: false, source: 'screen' }); }, [error]);
  return (
    <View style={styles.container}>
      <ScrollView contentContainerStyle={styles.content}>
        <Ionicons name="warning-outline" size={44} color={AppTheme.warning} />
        <Text style={styles.title} accessibilityRole="header">這個畫面發生錯誤</Text>
        <Text style={styles.body}>
          你的資料仍保存在手機上，沒有遺失。請先試著重新載入；如果一直出現，請重新啟動 App。
        </Text>
        <View style={styles.buttons}>
          <AppButton title="重新載入" onPress={() => void retry()} fullWidth />
          <AppButton title="重新啟動 App" variant="secondary" onPress={() => void reloadApp()} fullWidth />
        </View>
        <Text style={styles.detail} selectable>
          錯誤訊息：{error?.message || String(error)}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppTheme.bg },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 14 },
  title: { color: AppTheme.text, fontSize: 20, fontWeight: '700', textAlign: 'center' },
  body: { color: AppTheme.textSecondary, fontSize: 15, lineHeight: 22, textAlign: 'center' },
  buttons: { alignSelf: 'stretch', gap: 10, marginTop: 6 },
  detail: { color: AppTheme.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 8 },
});
