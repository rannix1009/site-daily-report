import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { Ionicons } from '@expo/vector-icons';
import { Stack, useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useGlobalContext } from '@/context/GlobalContext';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { AppButton } from '@/components/ui/app-button';
import { AI_CHAT_MODEL_LABEL } from '@/constants/ai-model';
import { AiPrivacySettings } from '@/components/ai-privacy-settings';
import { DataBackupSettings } from '@/components/data-backup-settings';
import { CrashReportSettings } from '@/components/crash-report-settings';
import { DisplayModeSettings } from '@/components/display-mode-settings';
import { WeatherAlertSettingsSection } from '@/components/weather-alert-settings';

type VocabularyItem = {
  id: string;
  text: string;
};

const splitVocabulary = (value: string): VocabularyItem[] => {
  const normalized = value
    .split(/[\r\n,，、;；]+/)
    .map((term) => term.trim())
    .filter(Boolean);

  return Array.from(new Set(normalized)).map((text, index) => ({
    id: `vocab_${index}_${text}`,
    text,
  }));
};

export default function SettingsModal() {
  const { settingsStatus } = useGlobalContext();
  if (settingsStatus === 'ready') return <SettingsForm />;
  return <View style={styles.container}>
    <Text style={styles.description}>
      {settingsStatus === 'loading' ? '正在讀取設定…' : '讀取設定失敗，請重新開啟 App 再試一次。'}
    </Text>
  </View>;
}

function SettingsForm() {
  const router = useRouter();
  const { userVocabulary, setUserVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const formPadding = useInputBottomPadding(bottomInset);
  const [vocabularyItems, setVocabularyItems] = useState<VocabularyItem[]>(() =>
    splitVocabulary(userVocabulary),
  );
  const [newVocabulary, setNewVocabulary] = useState('');
  const [isVocabularyExpanded, setIsVocabularyExpanded] = useState(true);

  const addVocabulary = () => {
    const text = newVocabulary.trim();
    if (!text) return;

    const alreadyExists = vocabularyItems.some(
      (item) => item.text.toLocaleLowerCase() === text.toLocaleLowerCase(),
    );
    if (alreadyExists) {
      Alert.alert('提示詞已存在', `「${text}」已經在專有名詞清單中。`);
      return;
    }

    setVocabularyItems((items) => [
      ...items,
      {
        id: `vocab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        text,
      },
    ]);
    setNewVocabulary('');
  };

  const updateVocabulary = (id: string, text: string) => {
    setVocabularyItems((items) =>
      items.map((item) => (item.id === id ? { ...item, text } : item)),
    );
  };

  const deleteVocabulary = (id: string) => {
    setVocabularyItems((items) => items.filter((item) => item.id !== id));
  };

  const handleSave = () => {
    const pendingText = newVocabulary.trim();
    const allTerms = [
      ...vocabularyItems.map((item) => item.text.trim()),
      ...(pendingText ? [pendingText] : []),
    ].filter(Boolean);
    const uniqueTerms = Array.from(new Set(allTerms));

    setUserVocabulary(uniqueTerms.join('\n'));
    Keyboard.dismiss();
    router.back();
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen
        options={{
          title: '設定',
          headerLeft: () => (
            <Pressable
              accessibilityLabel="關閉設定"
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => router.back()}
            >
              <Text style={styles.headerAction}>取消</Text>
            </Pressable>
          ),
        }}
      />
          <ScrollView
            style={styles.content}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: formPadding }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentInsetAdjustmentBehavior="automatic"
            showsVerticalScrollIndicator
          >
            <DisplayModeSettings />

            <TouchableOpacity
              style={styles.welcomeRow}
              onPress={() => router.push('/welcome')}
              accessibilityRole="button"
            >
              <Ionicons name="compass-outline" size={20} color={AppTheme.accent} />
              <Text style={styles.welcomeText}>重新設定工程類別、專案名稱和棟別（新手引導）</Text>
              <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
            </TouchableOpacity>

            <View style={styles.divider} />

            <WeatherAlertSettingsSection />

            <View style={styles.divider} />

            <TouchableOpacity
              style={styles.sectionToggle}
              onPress={() => {
                Keyboard.dismiss();
                setIsVocabularyExpanded((expanded) => !expanded);
              }}
              accessibilityRole="button"
              accessibilityState={{ expanded: isVocabularyExpanded }}
              accessibilityLabel={isVocabularyExpanded ? '收合專有名詞設定' : '展開專有名詞設定'}
            >
              <View style={styles.sectionToggleText}>
                <Text style={styles.sectionToggleTitle}>專有名詞設定</Text>
                <Text style={styles.sectionToggleSubtitle}>
                  {isVocabularyExpanded ? '點擊收合清單' : `已設定 ${vocabularyItems.length} 組，點擊展開編輯`}
                </Text>
              </View>
              <View style={styles.sectionToggleActions}>
                <View style={styles.countBadge}>
                  <Text style={styles.countBadgeText}>{vocabularyItems.length} 組</Text>
                </View>
                <View style={styles.chevronButton}>
                  <Ionicons
                    name={isVocabularyExpanded ? 'chevron-up' : 'chevron-down'}
                    size={18}
                    color={AppTheme.textSecondary}
                  />
                </View>
              </View>
            </TouchableOpacity>

            {isVocabularyExpanded && (
              <View style={styles.vocabularyExpandedContent}>
                <Text style={styles.description}>
                  每組輸入一個專有名詞或提示詞。語音與文字的 AI 分析都會參照這份清單。
                </Text>

                <View style={styles.addVocabularyRow}>
                  <TextInput
                    style={styles.addVocabularyInput}
                    placeholder="例如：TC1-S16-42"
                    placeholderTextColor={AppTheme.textDim}
                    value={newVocabulary}
                    onChangeText={setNewVocabulary}
                    returnKeyType="done"
                    onSubmitEditing={addVocabulary}
                    maxLength={120}
                  />
                  <TouchableOpacity
                    style={[
                      styles.addVocabularyButton,
                      !newVocabulary.trim() && styles.addVocabularyButtonDisabled,
                    ]}
                    onPress={addVocabulary}
                    disabled={!newVocabulary.trim()}
                    accessibilityLabel="新增專有名詞"
                  >
                    <Ionicons name="add" size={22} color={AppTheme.accent} />
                    <Text style={styles.addVocabularyButtonText}>新增</Text>
                  </TouchableOpacity>
                </View>

                {vocabularyItems.length === 0 ? (
                  <View style={styles.emptyVocabulary}>
                    <Ionicons name="text-outline" size={24} color={AppTheme.textMuted} />
                    <Text style={styles.emptyVocabularyText}>尚未新增提示詞</Text>
                  </View>
                ) : (
                  <View style={styles.vocabularyList}>
                    {vocabularyItems.map((item, index) => (
                      <View key={item.id} style={styles.vocabularyCard}>
                        <TextInput
                          style={styles.vocabularyCardInput}
                          value={item.text}
                          onChangeText={(text) => updateVocabulary(item.id, text)}
                          maxLength={120}
                          accessibilityLabel={`第 ${index + 1} 組提示詞`}
                        />
                        <TouchableOpacity
                          style={styles.deleteVocabularyButton}
                          onPress={() => deleteVocabulary(item.id)}
                          accessibilityLabel={`刪除第 ${index + 1} 組提示詞`}
                        >
                          <Ionicons name="trash-outline" size={19} color={AppTheme.danger} />
                        </TouchableOpacity>
                      </View>
                    ))}
                  </View>
                )}

                <Text style={styles.hint}>
                  可直接修改每一組內容，按下「儲存設定」後會套用到所有 AI 功能。
                </Text>
              </View>
            )}

            <View style={styles.divider} />

            <DataBackupSettings />

            <View style={styles.divider} />

            <AiPrivacySettings onOpenPolicy={() => router.push('/privacy')} />

            <View style={styles.divider} />

            <CrashReportSettings />

            <View style={styles.divider} />

            <Text style={styles.description}>AI 模型：<Text style={styles.modelName}>{AI_CHAT_MODEL_LABEL}</Text></Text>

            <View style={styles.saveButtonWrap}>
              <AppButton
                title="儲存設定"
                onPress={handleSave}
                fullWidth
                icon={<Ionicons name="checkmark" size={20} color={AppTheme.textOnPrimary} />}
              />
            </View>
          </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  inner: {
    flex: 1,
  },
  headerAction: {
    ...AppTheme.typography.body,
    color: AppTheme.accent,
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
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 22,
    backgroundColor: AppTheme.card,
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: 16,
    paddingTop: 18,
  },
  sectionToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: 64,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  sectionToggleText: {
    flex: 1,
    paddingRight: 10,
  },
  sectionToggleTitle: AppStyles.cardTitle,
  sectionToggleSubtitle: {
    color: AppTheme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    paddingTop: 3,
  },
  sectionToggleActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  chevronButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    backgroundColor: AppTheme.bg,
  },
  vocabularyExpandedContent: {
    paddingTop: 12,
  },
  countBadge: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: 999,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  countBadgeText: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  description: {
    fontSize: 14,
    color: AppTheme.textSecondary,
    lineHeight: 21,
    marginBottom: 14,
  },
  addVocabularyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
  },
  addVocabularyInput: {
    flex: 1,
    minHeight: 48,
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 13,
    color: AppTheme.text,
    fontSize: 15,
    borderCurve: 'continuous',
  },
  addVocabularyButton: {
    minHeight: 48,
    paddingHorizontal: 13,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    ...AppStyles.secondaryButton,
    borderCurve: 'continuous',
  },
  addVocabularyButtonDisabled: {
    opacity: 0.4,
  },
  addVocabularyButtonText: {
    ...AppStyles.secondaryButtonText,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyVocabulary: {
    minHeight: 88,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  emptyVocabularyText: {
    color: AppTheme.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  vocabularyList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  vocabularyCard: {
    width: '48.8%',
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingLeft: 8,
    borderRadius: 12,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  vocabularyCardInput: {
    flex: 1,
    minHeight: 44,
    minWidth: 0,
    paddingVertical: 4,
    color: AppTheme.text,
    fontSize: 14,
    lineHeight: 20,
  },
  deleteVocabularyButton: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 12,
    color: AppTheme.textDim,
    lineHeight: 18,
    marginTop: 10,
  },
  welcomeRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: AppTheme.control.minimumHitSize,
    marginTop: 10, paddingHorizontal: 13, paddingVertical: 10, borderRadius: 12,
    backgroundColor: AppTheme.card, borderWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  welcomeText: { flex: 1, color: AppTheme.text, fontSize: 14, lineHeight: 20 },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: AppTheme.border,
    marginVertical: 22,
  },
  modelName: { color: AppTheme.text, fontWeight: '700' },
  saveButtonWrap: { marginTop: AppTheme.spacing.xl },
});
