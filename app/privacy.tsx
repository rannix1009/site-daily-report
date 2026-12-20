import { Stack, useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet } from 'react-native';

import { IosNavBackButton, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { PrivacyPolicyContent } from '@/components/privacy-policy-content';
import { AppTheme } from '@/constants/app-theme';

export default function PrivacyPolicyScreen() {
  const router = useRouter();
  const bottomInset = useIosBottomInset(24);
  return (
    <IosScreen>
      <Stack.Screen options={{ title: '隱私權政策' }} />
      <IosNavBar
        title="隱私權政策"
        showHome={false}
        leftExtra={<IosNavBackButton label="返回" accessibilityLabel="返回上一頁"
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />}
      />
      <ScrollView
        style={styles.container}
        contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}
        contentInsetAdjustmentBehavior="never"
      >
        <PrivacyPolicyContent />
      </ScrollView>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppTheme.bg },
  content: { paddingHorizontal: 18, paddingTop: 16 },
});
