import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { AppSwitch } from '@/components/ui/app-switch';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  ensureAiConsent,
  hasAiConsent,
  isAiConsentDeclinedError,
  setAiConsent,
  subscribeAiConsent,
} from '@/lib/aiConsent';

/** Settings rows: turn AI data sharing on or off, and open the privacy policy. */
export function AiPrivacySettings({ onOpenPolicy, showTitle = true }: { onOpenPolicy: () => void; showTitle?: boolean }) {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    hasAiConsent().then((value) => {
      if (active) setGranted(value);
    });
    const unsubscribe = subscribeAiConsent(setGranted);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const toggle = async (next: boolean) => {
    setBusy(true);
    try {
      // Turning it on shows the same disclosure as the first AI request.
      if (next) await ensureAiConsent();
      else await setAiConsent(false);
    } catch (error) {
      if (!isAiConsentDeclinedError(error)) throw error;
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={styles.wrap}>
      {showTitle && <Text style={styles.sectionTitle}>資料與隱私</Text>}
      <View style={styles.card}>
        <View style={styles.row}>
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>允許 AI 功能傳送資料</Text>
            <Text style={styles.rowSubtitle}>
              {granted
                ? '使用 AI 時，所需的文字、錄音或圖片會傳送給 OpenAI 處理。'
                : '目前不會傳送任何資料給 AI。使用 AI 功能時會先詢問你。'}
            </Text>
          </View>
          <AppSwitch
            value={Boolean(granted)}
            disabled={granted === null || busy}
            onValueChange={(next) => void toggle(next)}
            accessibilityLabel="允許 AI 功能傳送資料"
          />
        </View>
        <View style={styles.separator} />
        <Pressable
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          onPress={onOpenPolicy}
          accessibilityRole="button"
          accessibilityLabel="查看隱私權政策"
        >
          <Text style={[styles.rowTitle, styles.rowTextFlex]}>隱私權政策</Text>
          <Ionicons name="chevron-forward" size={18} color={AppTheme.textDim} />
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 4 },
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 8, marginLeft: 4 },
  card: {
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  row: { minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 13, paddingVertical: 10 },
  rowText: { flex: 1 },
  rowTextFlex: { flex: 1 },
  rowTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  rowSubtitle: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, paddingTop: 3 },
  separator: { height: StyleSheet.hairlineWidth, backgroundColor: AppTheme.border, marginLeft: 13 },
  pressed: { backgroundColor: AppTheme.elevated },
});
