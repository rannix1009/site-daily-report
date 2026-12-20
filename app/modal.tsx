import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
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
import { readOutdoorMode } from '@/constants/display-mode';
import { AiPrivacySettings } from '@/components/ai-privacy-settings';
import { DataBackupSettings } from '@/components/data-backup-settings';
import { CrashReportSettings } from '@/components/crash-report-settings';
import { DisplayModeSettings } from '@/components/display-mode-settings';
import { WeatherAlertSettingsSection } from '@/components/weather-alert-settings';
import { useIsPro } from '@/lib/subscription';
import { aiQuota, planSubtitle } from '@/constants/pro-plan';
import { usageLoaded, useUsage } from '@/lib/usageQuota';

type VocabularyItem = {
  id: string;
  text: string;
};

/** 設定分成幾個小頁面（像 iPhone 的「設定」）；每一項改了就自動儲存，不用再按儲存 */
type SectionId = 'display' | 'weather' | 'vocabulary' | 'backup' | 'privacy' | 'crash';

type SectionRow = {
  id: SectionId | 'welcome' | 'pro';
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** aiLeft：今天 AI 還剩幾次；還沒讀到時是 null */
  subtitle: (vocabularyCount: number, pro: boolean, aiLeft: number | null) => string;
};

const SECTION_GROUPS: { title: string; rows: SectionRow[] }[] = [
  {
    title: '方案',
    rows: [
      { id: 'pro', title: '專業版', icon: 'sparkles-outline', subtitle: (_count, pro, aiLeft) => planSubtitle(pro, aiLeft) },
    ],
  },
  {
    title: '一般',
    rows: [
      { id: 'display', title: '顯示方式', icon: 'sunny-outline', subtitle: () => (readOutdoorMode() ? '戶外模式：開' : '戶外模式：關') },
      { id: 'welcome', title: '新手引導', icon: 'compass-outline', subtitle: () => '重新設定工程類別、專案名稱和棟別' },
    ],
  },
  {
    title: '工地',
    rows: [
      { id: 'weather', title: '施工天氣提醒', icon: 'rainy-outline', subtitle: () => '強風、大雨、高溫時提醒' },
      { id: 'vocabulary', title: 'AI 常用詞', icon: 'text-outline', subtitle: count => (count ? `已設定 ${count} 個專有名詞` : '讓 AI 認得工地的專有名詞') },
    ],
  },
  {
    title: '資料',
    rows: [
      { id: 'backup', title: '資料備份', icon: 'cloud-upload-outline', subtitle: () => '匯出備份檔、從備份檔還原' },
      { id: 'privacy', title: '資料與隱私', icon: 'shield-checkmark-outline', subtitle: () => 'AI 使用說明、隱私權政策' },
      { id: 'crash', title: '錯誤回報', icon: 'bug-outline', subtitle: () => 'App 出錯時的紀錄' },
    ],
  },
];

const SECTION_TITLES: Record<SectionId, string> = {
  display: '顯示方式',
  weather: '施工天氣提醒',
  vocabulary: 'AI 常用詞',
  backup: '資料備份',
  privacy: '資料與隱私',
  crash: '錯誤回報',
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

const joinVocabulary = (items: VocabularyItem[], pending = '') => Array.from(new Set([
  ...items.map((item) => item.text.trim()),
  pending.trim(),
].filter(Boolean))).join('\n');

export default function SettingsModal() {
  const { settingsStatus } = useGlobalContext();
  if (settingsStatus === 'ready') return <SettingsScreen />;
  return <View style={styles.container}>
    <Text style={styles.loading}>
      {settingsStatus === 'loading' ? '正在讀取設定…' : '讀取設定失敗，請重新開啟 App 再試一次。'}
    </Text>
  </View>;
}

function HeaderTextButton({ label, onPress, back }: { label: string; onPress: () => void; back?: boolean }) {
  return (
    <Pressable
      accessibilityLabel={back ? `返回${label}` : label}
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      style={styles.headerButton}
    >
      {back && <Ionicons name="chevron-back" size={22} color={AppTheme.accent} />}
      <Text style={styles.headerAction}>{label}</Text>
    </Pressable>
  );
}

function SettingsScreen() {
  const router = useRouter();
  const { userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const formPadding = useInputBottomPadding(bottomInset);
  // 其他頁可以直接打開某一個小頁面，例如首頁天氣卡的「提醒設定」→ /modal?section=weather
  const params = useLocalSearchParams<{ section?: string }>();
  const [section, setSection] = useState<SectionId | null>(() =>
    params.section && params.section in SECTION_TITLES ? params.section as SectionId : null);
  const vocabularyCount = splitVocabulary(userVocabulary).length;
  const pro = useIsPro();
  const usage = useUsage();
  const aiLeft = usageLoaded() ? aiQuota(usage, pro).left : null;
  const version = Constants.expoConfig?.version;

  const close = () => {
    Keyboard.dismiss();
    router.back();
  };
  const openRow = (id: SectionRow['id']) => {
    if (id === 'welcome') router.push('/welcome');
    else if (id === 'pro') router.push('/pro');
    else setSection(id);
  };

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <Stack.Screen
        options={{
          title: section ? SECTION_TITLES[section] : '設定',
          headerLeft: () => (section
            ? <HeaderTextButton label="設定" back onPress={() => { Keyboard.dismiss(); setSection(null); }} />
            : <HeaderTextButton label="完成" onPress={close} />),
        }}
      />
      <ScrollView
        key={section ?? 'list'}
        style={styles.content}
        contentContainerStyle={[styles.contentContainer, { paddingBottom: formPadding }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator
      >
        {section === null && (
          <>
            {SECTION_GROUPS.map((group) => (
              <View key={group.title} style={styles.group}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                <View style={styles.groupCard}>
                  {group.rows.map((row, index) => (
                    <TouchableOpacity
                      key={row.id}
                      style={[styles.row, index > 0 && styles.rowDivider]}
                      onPress={() => openRow(row.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`${row.title}，${row.subtitle(vocabularyCount, pro, aiLeft)}`}
                    >
                      <View style={styles.rowIcon}>
                        <Ionicons name={row.icon} size={20} color={AppTheme.accent} />
                      </View>
                      <View style={styles.rowTexts}>
                        <Text style={styles.rowTitle}>{row.title}</Text>
                        <Text style={styles.rowSubtitle} numberOfLines={1}>{row.subtitle(vocabularyCount, pro, aiLeft)}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
            <Text style={styles.footer}>每一項改了就會自動儲存{version ? `　·　版本 ${version}` : ''}</Text>
          </>
        )}
        {section === 'display' && <DisplayModeSettings showTitle={false} />}
        {section === 'weather' && <WeatherAlertSettingsSection showTitle={false} />}
        {section === 'vocabulary' && <VocabularySettings />}
        {section === 'backup' && <DataBackupSettings showTitle={false} />}
        {section === 'privacy' && <AiPrivacySettings showTitle={false} onOpenPolicy={() => router.push('/privacy')} />}
        {section === 'crash' && <CrashReportSettings showTitle={false} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** AI 常用詞（專有名詞）：新增、修改、刪除都會自動儲存 */
function VocabularySettings() {
  const { userVocabulary, setUserVocabulary } = useGlobalContext();
  const [vocabularyItems, setVocabularyItems] = useState<VocabularyItem[]>(() =>
    splitVocabulary(userVocabulary),
  );
  const [newVocabulary, setNewVocabulary] = useState('');

  // 打字時等半秒再存；離開這一頁時把還沒存的（包括輸入框裡還沒按新增的字）一起存起來
  const latest = useRef({ items: vocabularyItems, pending: newVocabulary, saved: userVocabulary, save: setUserVocabulary });
  latest.current = { ...latest.current, items: vocabularyItems, pending: newVocabulary, save: setUserVocabulary };
  useEffect(() => {
    const timer = setTimeout(() => {
      const next = joinVocabulary(vocabularyItems);
      if (next !== latest.current.saved) {
        latest.current.saved = next;
        latest.current.save(next);
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [vocabularyItems]);
  useEffect(() => () => {
    const { items, pending, saved, save } = latest.current;
    const next = joinVocabulary(items, pending);
    if (next !== saved) save(next);
  }, []);

  const addVocabulary = () => {
    const text = newVocabulary.trim();
    if (!text) return;

    const alreadyExists = vocabularyItems.some(
      (item) => item.text.toLocaleLowerCase() === text.toLocaleLowerCase(),
    );
    if (alreadyExists) {
      Alert.alert('已經有這個詞', `「${text}」已經在清單裡了。`);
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

  return (
    <View>
      <Text style={styles.description}>
        每組輸入一個專有名詞，例如材料編號、廠商或地名。語音和文字的 AI 分析都會參照這份清單，比較不會聽錯、寫錯。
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
          accessibilityLabel="新的專有名詞"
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
          <Text style={styles.emptyVocabularyText}>還沒有專有名詞，在上面輸入後按「新增」</Text>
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
                accessibilityLabel={`第 ${index + 1} 組專有名詞`}
              />
              <TouchableOpacity
                style={styles.deleteVocabularyButton}
                onPress={() => deleteVocabulary(item.id)}
                accessibilityLabel={`刪除第 ${index + 1} 組專有名詞`}
              >
                <Ionicons name="trash-outline" size={19} color={AppTheme.danger} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      <Text style={styles.hint}>可以直接修改每一組，改了就會自動儲存。</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  loading: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.textSecondary,
    padding: AppTheme.spacing.md,
  },
  headerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: AppTheme.control.minimumHitSize,
    paddingHorizontal: Platform.OS === 'web' ? AppTheme.spacing.md : 0,
  },
  headerAction: {
    ...AppTheme.typography.body,
    color: AppTheme.accent,
  },
  content: {
    flex: 1,
  },
  contentContainer: {
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingTop: 18,
  },
  group: {
    marginBottom: AppTheme.spacing.xl,
  },
  groupTitle: {
    ...AppStyles.sectionTitle,
    marginBottom: AppTheme.spacing.xs,
    marginLeft: 4,
  },
  groupCard: {
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: AppTheme.spacing.sm,
    minHeight: 60,
    paddingHorizontal: AppTheme.spacing.sm,
    paddingVertical: 10,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  rowIcon: {
    width: 34,
    height: 34,
    borderRadius: AppTheme.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  rowTexts: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    ...AppStyles.cardTitle,
  },
  rowSubtitle: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textMuted,
  },
  footer: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textDim,
    textAlign: 'center',
  },
  description: {
    ...AppTheme.typography.subheadline,
    color: AppTheme.textSecondary,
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
    minHeight: AppTheme.control.fieldHeight,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 13,
    color: AppTheme.text,
    fontSize: 15,
    borderCurve: 'continuous',
  },
  addVocabularyButton: {
    minHeight: AppTheme.control.fieldHeight,
    paddingHorizontal: 13,
    borderRadius: AppTheme.radius.lg,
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
    fontSize: 15,
    fontWeight: '700',
  },
  emptyVocabulary: {
    minHeight: 88,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    paddingHorizontal: AppTheme.spacing.md,
    backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderCurve: 'continuous',
  },
  emptyVocabularyText: {
    color: AppTheme.textMuted,
    fontSize: 13,
    fontWeight: '600',
    textAlign: 'center',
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
    borderRadius: AppTheme.radius.lg,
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
});
