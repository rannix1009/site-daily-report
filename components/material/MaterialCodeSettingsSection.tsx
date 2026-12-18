/**
 * 預設值設定裡的「材料編號」：材料可以改名、新增、刪除，也可以設定編號長什麼樣子。
 * 相機回報、快速輸入共用同一份，儲存後開著的頁面馬上更新。
 *
 * 編輯畫面另外開一張（放在設定視窗裡面，iPhone 才會疊在上面），輸入框都在上方，鍵盤不會擋住。
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
  Alert, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  checkCodeFormat,
  checkCodeMaterialName,
  CODE_DIGIT_OPTIONS,
  CODE_FORMAT_MAX_LENGTH,
  CODE_FORMAT_PRESETS,
  CODE_MAX_LIMIT,
  CODE_NAME_MAX_LENGTH,
  CODE_TOKENS,
  materialCodeExamples,
  type CodeMaterial,
} from '@/lib/materialCodeFormat';
import { saveCodeMaterials, useCodeMaterials } from '@/lib/materialCodeSettings';

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}
function ask(title: string, message: string, action: string, onYes: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onYes();
    return;
  }
  Alert.alert(title, message, [{ text: '取消', style: 'cancel' }, { text: action, style: 'destructive', onPress: onYes }]);
}

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const DIGIT_LABEL: Record<number, string> = { 1: '1', 2: '01', 3: '001', 4: '0001' };
const TOKEN_BUTTONS = [
  { token: CODE_TOKENS.number, label: '編號' },
  { token: CODE_TOKENS.floor, label: '樓層' },
  { token: CODE_TOKENS.dir, label: '方位' },
];

export function MaterialCodeSettingsSection() {
  const materials = useCodeMaterials();
  const [draft, setDraft] = useState<CodeMaterial | null>(null);
  const [isNew, setIsNew] = useState(false);

  const openEditor = (material: CodeMaterial | null) => {
    setIsNew(!material);
    setDraft(material ? { ...material } : {
      id: 'code-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      name: '', format: '{編號}', digits: 3, max: 100,
    });
  };
  const remove = (material: CodeMaterial) => {
    if (materials.length <= 1) {
      notify('至少要留一種材料', '「材料編號」需要至少一種材料可以選。可以改名或改格式，把它變成你要的材料。');
      return;
    }
    ask(`刪除「${material.name}」？`, '刪除後就不能再選這種材料。已經寫進文字或照片裡的編號不會改變。', '刪除', () => {
      saveCodeMaterials(materials.filter((item) => item.id !== material.id))
        .catch((error) => notify('刪除失敗', String(error?.message || error)));
    });
  };

  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle}>材料編號</Text>
      <Text style={styles.hint}>「材料編號」項目可以選的材料。相機回報和快速輸入共用，改好馬上生效。</Text>
      {materials.map((material) => {
        const example = materialCodeExamples(material);
        return (
          <View key={material.id} style={styles.card}>
            <View style={styles.cardText}>
              <Text style={styles.cardName} numberOfLines={1}>{material.name}</Text>
              <Text style={styles.cardMeta} numberOfLines={2}>
                例：{example.single}　區間：{example.range}
              </Text>
              <Text style={styles.cardFormat} numberOfLines={1}>格式 {material.format}・最大 {material.max} 號</Text>
            </View>
            <View style={styles.cardActions}>
              <Pressable onPress={() => openEditor(material)} accessibilityRole="button"
                accessibilityLabel={`編輯 ${material.name}`}
                style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
                <Ionicons name="create-outline" size={15} color={AppTheme.accentSoft} />
                <Text style={styles.smallButtonText}>編輯</Text>
              </Pressable>
              <Pressable onPress={() => remove(material)} accessibilityRole="button"
                accessibilityLabel={`刪除 ${material.name}`}
                style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}>
                <Ionicons name="trash-outline" size={15} color={AppTheme.danger} />
                <Text style={[styles.smallButtonText, styles.dangerText]}>刪除</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      <Pressable onPress={() => openEditor(null)} accessibilityRole="button" accessibilityLabel="新增材料"
        style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}>
        <Ionicons name="add" size={19} color={AppTheme.accentSoft} />
        <Text style={styles.addButtonText}>新增材料</Text>
      </Pressable>

      {draft && <MaterialCodeEditor draft={draft} isNew={isNew} materials={materials}
        onChange={setDraft} onClose={() => setDraft(null)} />}
    </View>
  );
}

function MaterialCodeEditor({ draft, isNew, materials, onChange, onClose }: {
  draft: CodeMaterial;
  isNew: boolean;
  materials: CodeMaterial[];
  onChange: (next: CodeMaterial) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [maxText, setMaxText] = useState(String(draft.max));
  /** 格式框目前選到哪裡（沒點過格式框時是 null，按「插入」就加在最後） */
  const selection = useRef<{ start: number; end: number } | null>(null);
  const formatCheck = checkCodeFormat(draft.format);
  const example = formatCheck.error ? null : materialCodeExamples({ ...draft, format: formatCheck.format });

  const update = (patch: Partial<CodeMaterial>) => {
    setError('');
    onChange({ ...draft, ...patch });
  };
  /** 把 {編號}{樓層}{方位} 放到游標的位置（沒點過格式框就加在最後） */
  const insertToken = (token: string) => {
    const length = draft.format.length;
    const start = selection.current ? clamp(selection.current.start, 0, length) : length;
    const end = selection.current ? clamp(selection.current.end, start, length) : length;
    update({ format: draft.format.slice(0, start) + token + draft.format.slice(end) });
    selection.current = { start: start + token.length, end: start + token.length };
  };
  /** 打字時自己算游標的位置（有些手機打字後不會回報游標） */
  const changeFormat = (format: string) => {
    const old = draft.format;
    if (selection.current) {
      const { start, end } = selection.current;
      const typed = format.length - (old.length - (end - start));
      const next = clamp(start + typed, 0, format.length);
      selection.current = { start: next, end: next };
    }
    update({ format });
  };
  const setMax = (value: number) => {
    const next = clamp(Math.round(value) || 1, 1, CODE_MAX_LIMIT);
    setMaxText(String(next));
    update({ max: next });
  };

  const save = async () => {
    const others = materials.filter((item) => item.id !== draft.id);
    const name = checkCodeMaterialName(draft.name, others);
    if (name.error) { setError(name.error); return; }
    const format = checkCodeFormat(draft.format);
    if (format.error) { setError(format.error); return; }
    const typedMax = parseInt(maxText, 10);
    const next: CodeMaterial = {
      ...draft, name: name.name, format: format.format,
      max: clamp(Number.isFinite(typedMax) ? typedMax : draft.max, 1, CODE_MAX_LIMIT),
    };
    setSaving(true);
    try {
      await saveCodeMaterials(isNew ? [...materials, next] : materials.map((item) => item.id === next.id ? next : item));
      onClose();
    } catch (saveError) {
      setError('儲存失敗：' + String((saveError as Error)?.message || saveError));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal visible animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.editorRoot} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <View style={[styles.editorSheet, { paddingTop: Math.max(insets.top, 12) + 8 }]}>
          <View style={styles.editorHeader}>
            <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="取消" hitSlop={8}
              style={({ pressed }) => [styles.headerButton, pressed && styles.pressed]}>
              <Text style={styles.headerCancel}>取消</Text>
            </Pressable>
            <Text style={styles.editorTitle} accessibilityRole="header">{isNew ? '新增材料' : '編輯材料'}</Text>
            <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button" accessibilityLabel="儲存"
              style={({ pressed }) => [styles.headerButton, styles.headerSave, (pressed || saving) && styles.pressed]}>
              <Text style={styles.headerSaveText}>儲存</Text>
            </Pressable>
          </View>

          <ScrollView style={styles.editorBody} contentContainerStyle={[styles.editorContent, { paddingBottom: insets.bottom + 24 }]}
            keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
            <Text style={styles.label}>材料名稱</Text>
            <TextInput style={styles.input} value={draft.name} onChangeText={(name) => update({ name })}
              placeholder="例如：預埋件、帷幕單元、鋼構" placeholderTextColor={AppTheme.textDim}
              maxLength={CODE_NAME_MAX_LENGTH} autoFocus={isNew} returnKeyType="done" accessibilityLabel="材料名稱" />

            <Text style={styles.label}>編號格式</Text>
            <TextInput style={[styles.input, styles.formatInput]} value={draft.format}
              onChangeText={changeFormat}
              onSelectionChange={(event) => { selection.current = { ...event.nativeEvent.selection }; }}
              placeholder="例如 M{編號}" placeholderTextColor={AppTheme.textDim} autoCapitalize="characters"
              autoCorrect={false} maxLength={CODE_FORMAT_MAX_LENGTH} accessibilityLabel="編號格式" />
            <View style={styles.tokenRow}>
              <Text style={styles.tokenLabel}>插入：</Text>
              {TOKEN_BUTTONS.map(({ token, label }) => (
                <Pressable key={token} onPress={() => insertToken(token)} accessibilityRole="button"
                  accessibilityLabel={`在格式裡插入${label}`}
                  style={({ pressed }) => [styles.tokenButton, pressed && styles.pressed]}>
                  <Text style={styles.tokenText}>＋{label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.explain}>
              {'{編號}'} 換成你選的號碼；{'{樓層}'} 換成選好的樓層（例如 12）；{'{方位}'} 換成 N／E／S／W。其他字會照打的樣子出現。
            </Text>

            <View style={styles.preview} accessibilityLiveRegion="polite">
              <Text style={styles.previewLabel}>預覽（樓層 12、方位 N）</Text>
              {example ? <>
                <Text style={styles.previewText}>單號：{example.single}</Text>
                <Text style={styles.previewText}>區間：{example.range}</Text>
              </> : <Text style={styles.previewError}>{formatCheck.error}</Text>}
            </View>

            <Text style={styles.label}>常用格式（點一下套用）</Text>
            <View style={styles.presetRow}>
              {CODE_FORMAT_PRESETS.map((preset) => {
                const sample = materialCodeExamples({ ...draft, ...preset }).single;
                const active = draft.format === preset.format && draft.digits === preset.digits;
                return (
                  <Pressable key={preset.format} onPress={() => update(preset)} accessibilityRole="button"
                    accessibilityLabel={`套用格式 ${sample}`} accessibilityState={{ selected: active }}
                    style={({ pressed }) => [styles.presetChip, active && styles.chipActive, pressed && styles.pressed]}>
                    <Text style={[styles.presetText, active && styles.chipActiveText]}>{sample}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>編號位數（不夠的前面補 0）</Text>
            <View style={styles.segmented} accessibilityRole="radiogroup">
              {CODE_DIGIT_OPTIONS.map((digits) => {
                const active = draft.digits === digits;
                return (
                  <Pressable key={digits} onPress={() => update({ digits })} accessibilityRole="radio"
                    accessibilityState={{ selected: active }} accessibilityLabel={`${digits} 位數，例如 ${DIGIT_LABEL[digits]}`}
                    style={({ pressed }) => [styles.segment, active && styles.chipActive, pressed && styles.pressed]}>
                    <Text style={[styles.segmentText, active && styles.chipActiveText]}>{DIGIT_LABEL[digits]}</Text>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>最大編號（滑桿最多拉到幾號）</Text>
            <View style={styles.maxRow}>
              <Pressable onPress={() => setMax(draft.max - 10)} accessibilityRole="button" accessibilityLabel="減 10"
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}>
                <Text style={styles.stepText}>−10</Text>
              </Pressable>
              <Pressable onPress={() => setMax(draft.max - 1)} accessibilityRole="button" accessibilityLabel="減 1"
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}>
                <Text style={styles.stepText}>−</Text>
              </Pressable>
              <TextInput style={[styles.input, styles.maxInput]} value={maxText} keyboardType="number-pad"
                onChangeText={(text) => { setMaxText(text.replace(/\D/g, '').slice(0, 3)); setError(''); }}
                onEndEditing={() => setMax(parseInt(maxText, 10) || draft.max)}
                onBlur={() => setMax(parseInt(maxText, 10) || draft.max)}
                accessibilityLabel={`最大編號，1 到 ${CODE_MAX_LIMIT}`} />
              <Pressable onPress={() => setMax(draft.max + 1)} accessibilityRole="button" accessibilityLabel="加 1"
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}>
                <Text style={styles.stepText}>＋</Text>
              </Pressable>
              <Pressable onPress={() => setMax(draft.max + 10)} accessibilityRole="button" accessibilityLabel="加 10"
                style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}>
                <Text style={styles.stepText}>＋10</Text>
              </Pressable>
            </View>

            {!!error && <Text style={styles.error} accessibilityLiveRegion="assertive">{error}</Text>}
            <Pressable onPress={() => void save()} disabled={saving} accessibilityRole="button"
              style={({ pressed }) => [AppStyles.primaryButton, styles.saveButton, (pressed || saving) && styles.pressed]}>
              <Text style={AppStyles.primaryButtonText}>{isNew ? '新增這種材料' : '儲存'}</Text>
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 14, marginBottom: 4 },
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 6 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 8 },
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, marginBottom: 6, borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border,
  },
  cardText: { flex: 1, minWidth: 0, gap: 2 },
  cardName: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  cardMeta: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '600' },
  cardFormat: { color: AppTheme.textMuted, fontSize: 12 },
  cardActions: { gap: 6 },
  smallButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, minHeight: 36, minWidth: 64,
    paddingHorizontal: 8, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border,
  },
  smallButtonText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  dangerText: { color: AppTheme.danger },
  addButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 44, borderRadius: AppTheme.radius.lg,
    borderWidth: 1, borderStyle: 'dashed', borderColor: AppTheme.accentBorder, backgroundColor: AppTheme.accentMuted,
  },
  addButtonText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  pressed: { opacity: 0.7 },

  editorRoot: { flex: 1, backgroundColor: AppTheme.overlay },
  editorSheet: { flex: 1, backgroundColor: AppTheme.surface },
  editorHeader: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: AppTheme.border,
  },
  headerButton: { minHeight: 40, minWidth: 64, paddingHorizontal: 12, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center' },
  headerCancel: { color: AppTheme.textSecondary, fontSize: 16, fontWeight: '600' },
  headerSave: { backgroundColor: AppTheme.primaryFill },
  headerSaveText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '700' },
  editorTitle: { flex: 1, textAlign: 'center', color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  editorBody: { flex: 1 },
  editorContent: { paddingHorizontal: 16, paddingTop: 6 },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '700', marginTop: 14, marginBottom: 6 },
  input: {
    minHeight: 46, paddingHorizontal: 12, borderRadius: AppTheme.radius.md, color: AppTheme.text, fontSize: 16,
    backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border,
  },
  formatInput: { fontVariant: ['tabular-nums'], letterSpacing: 0.5 },
  tokenRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  tokenLabel: { color: AppTheme.textMuted, fontSize: 13 },
  tokenButton: {
    minHeight: 36, paddingHorizontal: 12, borderRadius: AppTheme.radius.sm, justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted, borderWidth: 1, borderColor: AppTheme.accentBorder,
  },
  tokenText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  explain: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18, marginTop: 8 },
  preview: {
    marginTop: 12, padding: 12, gap: 3, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.inset,
    borderWidth: 1, borderColor: AppTheme.accentBorder,
  },
  previewLabel: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },
  previewText: { color: AppTheme.text, fontSize: 17, fontWeight: '700', fontVariant: ['tabular-nums'] },
  previewError: { color: AppTheme.danger, fontSize: 13, lineHeight: 19 },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  presetChip: {
    minHeight: 38, paddingHorizontal: 12, borderRadius: AppTheme.radius.md, justifyContent: 'center',
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border,
  },
  presetText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },
  chipActive: AppStyles.chipSelected,
  chipActiveText: { color: AppTheme.accentSoft },
  segmented: { flexDirection: 'row', gap: 6 },
  segment: {
    flex: 1, minHeight: 42, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border,
  },
  segmentText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },
  maxRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  stepButton: {
    minHeight: 44, minWidth: 44, paddingHorizontal: 6, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border,
  },
  stepText: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  maxInput: { flex: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: 4, textAlign: 'center', fontWeight: '700' },
  error: { color: AppTheme.danger, fontSize: 15, lineHeight: 21, marginTop: 14 },
  saveButton: { marginTop: 18, minHeight: 50, borderRadius: AppTheme.radius.lg, alignItems: 'center', justifyContent: 'center' },
});
