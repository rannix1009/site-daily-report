import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import {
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
import { AppTheme } from '@/constants/app-theme';

const AI_MODELS = ['gpt-5.6-luna', 'gpt-4o', 'gpt-4o-mini'];

export default function SettingsModal() {
  const router = useRouter();
  const { selectedModel, setSelectedModel, userVocabulary, setUserVocabulary } = useGlobalContext();
  const [localVocab, setLocalVocab] = useState(userVocabulary);

  const handleSave = () => {
    setUserVocabulary(localVocab.trim());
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
            <Text style={styles.title}>⚙️ 設定</Text>
            <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
              <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.content} keyboardShouldPersistTaps="handled">

            {/* ===== AI 模型選擇 ===== */}
            <Text style={styles.sectionTitle}>🤖 AI 模型</Text>
            <Text style={styles.description}>
              切換 AI 引擎，此設定會同步套用到所有分頁（首頁、語音日誌、現場翻譯）。
            </Text>
            <View style={styles.modelRow}>
              {AI_MODELS.map(m => (
                <TouchableOpacity
                  key={m}
                  onPress={() => setSelectedModel(m)}
                  style={[
                    styles.modelChip,
                    selectedModel === m && styles.modelChipActive,
                  ]}
                >
                  <Ionicons
                    name={selectedModel === m ? 'radio-button-on' : 'radio-button-off'}
                    size={18}
                    color={selectedModel === m ? AppTheme.accentSoft : AppTheme.textMuted}
                    style={{ marginRight: 8 }}
                  />
                  <Text style={[
                    styles.modelChipText,
                    selectedModel === m && styles.modelChipTextActive,
                  ]}>{m}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {/* ===== 分隔線 ===== */}
            <View style={styles.divider} />

            {/* ===== 專有名詞設定 ===== */}
            <Text style={styles.sectionTitle}>📝 專有名詞設定</Text>
            <Text style={styles.description}>
              在此輸入您專案中常用的專有名詞、廠商代號或特殊材料名稱。
              {'\n'}這些詞彙將會在您使用「語音輸入」時，大幅提升 AI 的辨識精準度！
            </Text>

            <View style={styles.inputContainer}>
              <TextInput
                style={styles.input}
                multiline
                placeholder="例如：亞焊, 植筋, 高空作業車, TC1-S16-42, ..."
                placeholderTextColor={AppTheme.textDim}
                value={localVocab}
                onChangeText={setLocalVocab}
                textAlignVertical="top"
              />
            </View>
            
            <Text style={styles.hint}>
              💡 提示：請使用逗號 (,) 或頓號 (、) 將不同的詞彙隔開。
            </Text>

            <TouchableOpacity style={styles.saveBtn} onPress={handleSave}>
              <Ionicons name="save-outline" size={20} color={AppTheme.white} style={{ marginRight: 8 }} />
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
    padding: 4,
  },
  content: {
    flex: 1,
    padding: 16,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: AppTheme.text,
    marginBottom: 8,
    marginTop: 4,
  },
  description: {
    fontSize: 14,
    color: AppTheme.textSecondary,
    lineHeight: 22,
    marginBottom: 16,
  },
  modelRow: {
    gap: 8,
    marginBottom: 8,
  },
  modelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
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
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: AppTheme.border,
    marginVertical: 20,
  },
  inputContainer: {
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    minHeight: 150,
    padding: 12,
    marginBottom: 8,
  },
  input: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 16,
    lineHeight: 24,
  },
  hint: {
    fontSize: 12,
    color: AppTheme.textDim,
    marginBottom: 24,
  },
  saveBtn: {
    flexDirection: 'row',
    backgroundColor: AppTheme.accentSoft,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 40,
  },
  saveBtnText: {
    color: AppTheme.white,
    fontSize: 16,
    fontWeight: '700',
  },
});
