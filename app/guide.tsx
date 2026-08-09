import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { AppTheme } from '@/constants/app-theme';

export default function GuideModal() {
  const router = useRouter();
  const { content } = useLocalSearchParams<{ content: string }>();

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>📖 APP 使用導覽</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
          <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
        </TouchableOpacity>
      </View>

      <ScrollView 
        style={styles.content} 
        contentContainerStyle={{ paddingBottom: 40 }}
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.guideText}>
          {content || '目前沒有導覽內容，請返回上一頁重試。'}
        </Text>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingTop: 24,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: AppTheme.text,
  },
  closeBtn: {
    padding: 4,
  },
  content: {
    flex: 1,
    padding: 20,
  },
  guideText: {
    fontSize: 16,
    color: AppTheme.text,
    lineHeight: 28,
  },
});
