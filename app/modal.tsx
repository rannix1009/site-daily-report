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
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { useGlobalContext } from '@/context/GlobalContext';
import { IosNavBackButton, IosNavBar, IosNavTextButton, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { readOutdoorMode } from '@/constants/display-mode';
import { AiUsageSettings } from '@/components/ai-usage-settings';
import { AiQuotaSettings } from '@/components/ai-quota-settings';
import { AppButton } from '@/components/ui/app-button';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AiPrivacySettings } from '@/components/ai-privacy-settings';
import { DataBackupSettings } from '@/components/data-backup-settings';
import { CrashReportSettings } from '@/components/crash-report-settings';
import { DisplayModeSettings } from '@/components/display-mode-settings';
import { WeatherAlertSettingsSection } from '@/components/weather-alert-settings';
import { useIsPro } from '@/lib/subscription';
import { aiAllowances, aiQuota, minutesText, planSubtitle, transcribeQuota } from '@/constants/pro-plan';
import { usageLoaded, useUsage } from '@/lib/usageQuota';
import { countDeveloperTap, setDeveloperTools, useDeveloperTools } from '@/lib/developerTools';
import { showToast } from '@/lib/toast';

type VocabularyItem = {
  id: string;
  text: string;
};

/** 設定分成幾個小頁面（像 iPhone 的「設定」）；每一項改了就自動儲存，不用再按儲存 */
type SectionId = 'display' | 'weather' | 'vocabulary' | 'backup' | 'privacy' | 'usage' | 'cost' | 'crash';

type SectionRow = {
  id: SectionId | 'welcome' | 'pro';
  title: string;
  icon: keyof typeof Ionicons.glyphMap;
  /** aiLeft：今天 AI 還剩幾次；還沒讀到時是 null */
  subtitle: (vocabularyCount: number, pro: boolean, aiLeft: number | null, usage: ReturnType<typeof useUsage>) => string;
};

const SECTION_GROUPS: { title: string; rows: SectionRow[] }[] = [
  {
    title: '方案',
    rows: [
      { id: 'pro', title: '專業版', icon: 'sparkles-outline', subtitle: (_count, pro, aiLeft, usage) => planSubtitle(pro, aiLeft, usage) },
      // 每個人都看得到剩幾次；API 費用明細（AI 用量與成本）只在開發者工具裡
      { id: 'usage', title: 'AI 剩餘次數', icon: 'speedometer-outline', subtitle: (_count, pro, aiLeft, usage) => quotaSubtitle(pro, aiLeft, usage) },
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

/** 版本文字連點 7 下才會出現；一般使用者看不到 API 費用 */
const DEVELOPER_GROUP: { title: string; rows: SectionRow[] } = {
  title: '開發者（只有這台手機看得到）',
  rows: [
    { id: 'cost', title: 'AI 用量與成本', icon: 'bar-chart-outline', subtitle: () => '各功能的 API 費用明細' },
  ],
};

function quotaSubtitle(pro: boolean, aiLeft: number | null, usage: ReturnType<typeof useUsage>) {
  if (aiLeft === null) return '今天、本週與語音還剩多少';
  return `今天還能用 ${aiAllowances(usage, pro).available} 次 · 語音 ${minutesText(transcribeQuota(usage, pro).left)}`;
}

const SECTION_TITLES: Record<SectionId, string> = {
  display: '顯示方式',
  weather: '施工天氣提醒',
  vocabulary: 'AI 常用詞',
  backup: '資料備份',
  usage: 'AI 剩餘次數',
  cost: 'AI 用量與成本',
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

function SettingsScreen() {
  const router = useRouter();
  const { userVocabulary } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const formPadding = useInputBottomPadding(bottomInset);
  // 其他頁可以直接打開某一個小頁面，例如首頁天氣卡的「提醒設定」→ /modal?section=weather
  const params = useLocalSearchParams<{ section?: string }>();
  const [section, setSection] = useState<SectionId | null>(() =>
    params.section && params.section in SECTION_TITLES && params.section !== 'cost' ? params.section as SectionId : null);
  const developer = useDeveloperTools();
  const groups = developer ? [...SECTION_GROUPS, DEVELOPER_GROUP] : SECTION_GROUPS;
  const taps = useRef({ count: 0, at: 0 });
  // 版本文字連點 7 下：開啟／關閉開發者工具（不會有任何按鈕提示）
  const tapVersion = () => {
    const next = countDeveloperTap(taps.current, Date.now());
    taps.current = next;
    if (!next.toggle) return;
    void setDeveloperTools(!developer)
      .then(() => showToast(developer ? '已隱藏開發者工具' : '已開啟開發者工具'))
      .catch(() => showToast('開發者工具切換失敗，請再試一次', 'error'));
  };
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
      <Stack.Screen options={{ title: section ? SECTION_TITLES[section] : '設定' }} />
      {/* 標題列和 App 其他頁一樣用自己的 IosNavBar：按鈕文字置中、不會被 iOS 的玻璃按鈕框裁到 */}
      <IosNavBar
        title={section ? SECTION_TITLES[section] : '設定'}
        showHome={false}
        leftExtra={section
          ? <IosNavBackButton label="設定" accessibilityLabel="返回設定" onPress={() => { Keyboard.dismiss(); setSection(null); }} />
          : <IosNavTextButton label="完成" bold accessibilityLabel="完成，關閉設定" onPress={close} />}
      />
      <ScrollView
        key={section ?? 'list'}
        style={styles.content}
        contentContainerStyle={[styles.contentContainer, { paddingBottom: formPadding }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        contentInsetAdjustmentBehavior="never"
        showsVerticalScrollIndicator
      >
        {section === null && (
          <>
            {groups.map((group) => (
              <View key={group.title} style={styles.group}>
                <Text style={styles.groupTitle}>{group.title}</Text>
                <View style={styles.groupCard}>
                  {group.rows.map((row, index) => (
                    <TouchableOpacity
                      key={row.id}
                      style={[styles.row, index > 0 && styles.rowDivider]}
                      onPress={() => openRow(row.id)}
                      accessibilityRole="button"
                      accessibilityLabel={`${row.title}，${row.subtitle(vocabularyCount, pro, aiLeft, usage)}`}
                    >
                      <View style={styles.rowIcon}>
                        <Ionicons name={row.icon} size={20} color={AppTheme.accent} />
                      </View>
                      <View style={styles.rowTexts}>
                        <Text style={styles.rowTitle}>{row.title}</Text>
                        <Text style={styles.rowSubtitle} numberOfLines={1}>{row.subtitle(vocabularyCount, pro, aiLeft, usage)}</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ))}
            <Text style={styles.footer} onPress={tapVersion} suppressHighlighting>所有變更皆會自動儲存{version ? `　·　版本 ${version}` : ''}</Text>
          </>
        )}
        {section === 'display' && <DisplayModeSettings showTitle={false} />}
        {section === 'weather' && <WeatherAlertSettingsSection showTitle={false} />}
        {section === 'vocabulary' && <VocabularySettings />}
        {section === 'backup' && <DataBackupSettings showTitle={false} />}
        {section === 'usage' && <AiQuotaSettings />}
        {section === 'cost' && <AiUsageSettings />}
        {section === 'privacy' && <AiPrivacySettings showTitle={false} onOpenPolicy={() => router.push('/privacy')} />}
        {section === 'crash' && <CrashReportSettings showTitle={false} />}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

/** AI 常用詞（專有名詞）：新增、編輯、刪除都會自動儲存。樣子跟「標籤管理」一樣：每一列有「編輯」「刪除」按鈕 */
function VocabularySettings() {
  const { userVocabulary, setUserVocabulary } = useGlobalContext();
  const [vocabularyItems, setVocabularyItems] = useState<VocabularyItem[]>(() =>
    splitVocabulary(userVocabulary),
  );
  const [newVocabulary, setNewVocabulary] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string; problem: string } | null>(null);

  // 改了等半秒再存；離開這一頁時把還沒存的（包括輸入框裡還沒按新增的字）一起存起來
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

  const duplicate = (text: string, exceptId?: string) => vocabularyItems.some(
    (item) => item.id !== exceptId && item.text.toLocaleLowerCase() === text.toLocaleLowerCase(),
  );

  const addVocabulary = () => {
    const text = newVocabulary.trim();
    if (!text) return;
    if (duplicate(text)) {
      Alert.alert('已經有這個詞', `「${text}」已經在清單裡了。`);
      return;
    }
    setVocabularyItems((items) => [
      ...items,
      { id: `vocab_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, text },
    ]);
    setNewVocabulary('');
    showToast('已新增');
  };

  const saveEdit = () => {
    if (!editing) return;
    const text = editing.text.trim();
    if (!text) { setEditing({ ...editing, problem: '不能空白。不要這個詞的話，請按「刪除」。' }); return; }
    if (duplicate(text, editing.id)) { setEditing({ ...editing, problem: `「${text}」已經在清單裡了。` }); return; }
    setVocabularyItems((items) => items.map((item) => (item.id === editing.id ? { ...item, text } : item)));
    setEditing(null);
    showToast('已儲存');
  };

  const deleteVocabulary = (item: VocabularyItem) => {
    Alert.alert(`刪除「${item.text}」？`, '刪除後 AI 就不會特別參照這個詞。', [
      { text: '取消', style: 'cancel' },
      { text: '刪除', style: 'destructive', onPress: () => {
        setVocabularyItems((items) => items.filter((entry) => entry.id !== item.id));
        setEditing((current) => (current?.id === item.id ? null : current));
      } },
    ]);
  };

  return (
    <View style={styles.vocabulary}>
      <Text style={styles.description}>
        每組輸入一個專有名詞，例如材料編號、廠商或地名。語音和文字的 AI 分析都會參照這份清單，比較不會聽錯、寫錯。
      </Text>

      <View style={styles.vocabularyEntry}>
        <TextInput
          style={styles.vocabularyInput}
          placeholder="例如：TC1-S16-42"
          placeholderTextColor={AppTheme.textMuted}
          value={newVocabulary}
          onChangeText={setNewVocabulary}
          returnKeyType="done"
          onSubmitEditing={addVocabulary}
          maxLength={120}
          accessibilityLabel="新的專有名詞"
        />
        <AppButton title="新增專有名詞" size="compact" disabled={!newVocabulary.trim()} onPress={addVocabulary}
          icon={<Ionicons name="add" size={19} color={AppTheme.textOnPrimary} />} />
      </View>

      {vocabularyItems.length === 0 ? (
        <AppEmptyState title="還沒有專有名詞" icon="text-outline" message="在上面輸入後按「新增專有名詞」" />
      ) : (
        <>
          <Text style={styles.vocabularyCount}>已設定 {vocabularyItems.length} 個</Text>
          {vocabularyItems.map((item) => {
            const edit = editing?.id === item.id ? editing : null;
            return (
              <View key={item.id} style={styles.vocabularyEntry}>
                {edit ? (
                  <>
                    <Text style={styles.vocabularyEditTitle}>{`把「${item.text}」改成`}</Text>
                    <TextInput
                      style={styles.vocabularyInput}
                      value={edit.text}
                      onChangeText={(text) => setEditing({ ...edit, text, problem: '' })}
                      onSubmitEditing={saveEdit}
                      autoFocus
                      selectTextOnFocus
                      returnKeyType="done"
                      maxLength={120}
                      accessibilityLabel={`「${item.text}」的新寫法`}
                    />
                    {!!edit.problem && <Text accessibilityLiveRegion="polite" style={styles.vocabularyProblem}>{edit.problem}</Text>}
                    <View style={styles.vocabularyActions}>
                      <AppButton title="取消" variant="secondary" size="compact" onPress={() => setEditing(null)} />
                      <AppButton title="儲存" size="compact" disabled={!edit.text.trim()} onPress={saveEdit} />
                    </View>
                  </>
                ) : (
                  <View style={styles.vocabularyRow}>
                    <Text style={styles.vocabularyText} selectable>{item.text}</Text>
                    <View style={styles.vocabularyActions}>
                      <AppButton title="編輯" accessibilityLabel={`編輯 ${item.text}`} variant="secondary" size="compact"
                        onPress={() => setEditing({ id: item.id, text: item.text, problem: '' })} />
                      <AppButton title="刪除" accessibilityLabel={`刪除 ${item.text}`} variant="destructive" size="compact"
                        onPress={() => deleteVocabulary(item)} />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
        </>
      )}

      <Text style={styles.hint}>新增、編輯、刪除都會自動儲存。</Text>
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
  },
  // AI 常用詞：跟「標籤管理」同一套卡片、輸入框和按鈕
  vocabulary: { gap: 12 },
  vocabularyEntry: {
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    padding: 10,
    gap: 8,
  },
  vocabularyInput: {
    padding: 10,
    minHeight: 44,
    color: AppTheme.text,
    backgroundColor: AppTheme.inset,
    borderRadius: AppTheme.radius.sm,
    fontSize: 16,
  },
  vocabularyCount: {
    ...AppStyles.sectionTitle,
    marginLeft: 4,
  },
  vocabularyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  vocabularyText: { color: AppTheme.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  vocabularyEditTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  vocabularyActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 8 },
  vocabularyProblem: { color: AppTheme.danger, fontSize: 13 },
  hint: {
    ...AppTheme.typography.footnote,
    color: AppTheme.textMuted,
  },
});
