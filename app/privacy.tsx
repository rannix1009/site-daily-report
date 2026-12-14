import { Stack } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { PrivacyPolicyContent } from '@/components/privacy-policy-content';
import { AppTheme } from '@/constants/app-theme';

export default function PrivacyPolicyScreen() {
  const bottomInset = useIosBottomInset(24);
  return (
    <>
      <Stack.Screen options={{ title: '隱私權政策' }} />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}
        contentInsetAdjustmentBehavior="automatic"
      >
        <PrivacyPolicyContent />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppTheme.bg },
  content: { paddingHorizontal: 18, paddingTop: 16 },
});
