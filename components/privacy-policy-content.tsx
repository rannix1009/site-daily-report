import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { AppTheme } from '@/constants/app-theme';
import {
  PRIVACY_POLICY_EFFECTIVE_DATE,
  PRIVACY_POLICY_INTRO,
  PRIVACY_POLICY_SECTIONS,
  privacyContactText,
} from '@/constants/privacy-policy';

/** The full privacy policy text, used by the privacy screen and the AI consent dialog. */
export function PrivacyPolicyContent() {
  return (
    <View>
      <Text style={styles.meta}>生效日期：{PRIVACY_POLICY_EFFECTIVE_DATE}</Text>
      <Text style={styles.paragraph}>{PRIVACY_POLICY_INTRO}</Text>
      {PRIVACY_POLICY_SECTIONS.map((section) => (
        <View key={section.heading} style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">{section.heading}</Text>
          {section.paragraphs?.map((text) => (
            <Text key={text} style={styles.paragraph}>{text}</Text>
          ))}
          {section.bullets?.map((text) => (
            <View key={text} style={styles.bulletRow}>
              <Text style={styles.bulletMark}>•</Text>
              <Text style={styles.bulletText}>{text}</Text>
            </View>
          ))}
          {section.closing?.map((text) => (
            <Text key={text} style={[styles.paragraph, styles.closing]}>{text}</Text>
          ))}
        </View>
      ))}
      <View style={styles.section}>
        <Text style={styles.heading} accessibilityRole="header">十、聯絡我們</Text>
        <Text style={styles.paragraph}>{privacyContactText()}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  meta: { color: AppTheme.textDim, fontSize: 13, marginBottom: 12 },
  section: { marginTop: 18 },
  heading: { color: AppTheme.text, fontSize: 16, fontWeight: '700', marginBottom: 8 },
  paragraph: { color: AppTheme.textSecondary, fontSize: 14, lineHeight: 22, marginBottom: 8 },
  closing: { marginTop: 4 },
  bulletRow: { flexDirection: 'row', gap: 8, marginBottom: 6, paddingRight: 4 },
  bulletMark: { color: AppTheme.accent, fontSize: 14, lineHeight: 22 },
  bulletText: { flex: 1, color: AppTheme.textSecondary, fontSize: 14, lineHeight: 22 },
});
