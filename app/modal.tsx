import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

import { useGlobalContext } from '@/app/context/GlobalContext';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';

const AI_MODELS = ['gpt-5.6-luna', 'gpt-4o', 'gpt-4o-mini'];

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
  const router = useRouter();
  const { selectedModel, setSelectedModel, userVocabulary, setUserVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const [localModel, setLocalModel] = useState(selectedModel);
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
    setSelectedModel(localModel);
    Keyboard.dismiss();
    router.back();
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
        <View style={styles.inner}>
          <View style={styles.header}>
            <Text style={styles.title}>設定</Text>
            <TouchableOpacity
              onPress={() => router.back()}
              style={styles.closeBtn}
              accessibilityLabel="關閉設定"
            >
              <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.content}
            contentContainerStyle={[styles.contentContainer, { paddingBottom: bottomInset }]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="interactive"
            contentInsetAdjustmentBehavior="automatic"
            showsVerticalScrollIndicator={false}
          >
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
                    placeholder="輸入一組提示詞，例如：TC1-S16-42"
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
                    <Ionicons name="add" size={22} color={AppTheme.white} />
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
                        <View style={styles.vocabularyIndexBadge}>
                          <Text style={styles.vocabularyIndexText}>{index + 1}</Text>
                        </View>
                        <TextInput
                          style={styles.vocabularyCardInput}
                          value={item.text}
                          onChangeText={(text) => updateVocabulary(item.id, text)}
                          multiline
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

            <Text style={styles.sectionTitle}>AI 模型</Text>
            <Text style={styles.description}>選擇所有功能預設使用的 AI 模型。</Text>
            <View style={styles.modelRow}>
              {AI_MODELS.map((model) => {
                const isSelected = localModel === model;
                return (
                  <TouchableOpacity
                    key={model}
                    onPress={() => setLocalModel(model)}
                    style={[styles.modelChip, isSelected && styles.modelChipActive]}
                    accessibilityState={{ selected: isSelected }}
                  >
                    <Ionicons
                      name={isSelected ? 'radio-button-on' : 'radio-button-off'}
                      size={19}
                      color={isSelected ? AppTheme.accentSoft : AppTheme.textMuted}
                    />
                    <Text style={[styles.modelChipText, isSelected && styles.modelChipTextActive]}>
                      {model}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Ionicons name="checkmark" size={20} color={AppTheme.white} />
              <Text style={styles.saveBtnText}>儲存設定</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </TouchableWithoutFeedback>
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
    borderRadius: 14,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  sectionToggleText: {
    flex: 1,
    paddingRight: 10,
  },
  sectionToggleTitle: {
    color: AppTheme.text,
    fontSize: 16,
    fontWeight: '700',
  },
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
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: AppTheme.text,
    marginBottom: 8,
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
    backgroundColor: AppTheme.accentSoft,
    borderCurve: 'continuous',
  },
  addVocabularyButtonDisabled: {
    opacity: 0.4,
  },
  addVocabularyButtonText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '700',
  },
  emptyVocabulary: {
    minHeight: 88,
    borderRadius: 14,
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
    gap: 8,
  },
  vocabularyCard: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 10,
    paddingRight: 4,
    paddingVertical: 4,
    borderRadius: 13,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  vocabularyIndexBadge: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(224, 178, 122, 0.14)',
  },
  vocabularyIndexText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  vocabularyCardInput: {
    flex: 1,
    minHeight: 44,
    paddingVertical: 10,
    color: AppTheme.text,
    fontSize: 15,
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
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: AppTheme.border,
    marginVertical: 22,
  },
  modelRow: {
    gap: 8,
    marginBottom: 8,
  },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppTheme.card,
    paddingHorizontal: 14,
    minHeight: 50,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    borderCurve: 'continuous',
  },
  modelChipActive: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: 'rgba(224, 178, 122, 0.1)',
  },
  modelChipText: {
    fontSize: 15,
    fontWeight: '500',
    color: AppTheme.textSecondary,
  },
  modelChipTextActive: {
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },
  saveBtn: {
    flexDirection: 'row',
    gap: 7,
    backgroundColor: AppTheme.accentSoft,
    borderRadius: 12,
    minHeight: 50,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 22,
    borderCurve: 'continuous',
  },
  saveBtnText: {
    color: AppTheme.white,
    fontSize: 16,
    fontWeight: '700',
  },
});
