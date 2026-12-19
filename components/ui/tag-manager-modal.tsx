import { useKeyboardState } from 'react-native-keyboard-controller';
import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, contrastingTextOn } from '@/constants/app-theme';
import { AppButton } from './app-button';
import { TAG_COLOR_OPTIONS } from '@/constants/tag-colors';

type Props = {
  visible: boolean; subtitle: string; tags: string[];
  /** What is being managed, e.g. 標籤 or 廠商. */
  noun?: string;
  priorities?: { key: string; label: string; color: string }[];
  newTagName: string; onClose(): void; onNewTagNameChange(name: string): void;
  onAddTag(): void; onDeleteTag(tag: string): void;
  /** 改名：名稱不能用時回傳原因，可以用就回傳 null。不給就不能改名 */
  onRenameTag?(from: string, to: string): string | null;
  /** 名稱的字數上限 */
  maxNameLength?: number;
  /** Leave the color props out for a list without colors, such as vendors. */
  newTagColor?: string; getTagColor?(tag: string): string;
  onNewTagColorChange?(color: string): void; onColorChange?(key: string, color: string): void;
};

function Palette({ value, change }: { value: string; change(color: string): void }) {
  return <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
    {TAG_COLOR_OPTIONS.map(({ color }, index) => <Pressable key={color} accessibilityRole="button"
      accessibilityLabel={`色票 ${index + 1}`} accessibilityState={{ selected: value === color }}
      onPress={() => change(color)} style={{ padding: 5 }}>
      <View style={{ backgroundColor: color, width: 24, height: 24, borderRadius: 12,
        alignItems: 'center', justifyContent: 'center' }}>
        {value === color && <Ionicons name="checkmark" color={contrastingTextOn(color)} size={16} />}
      </View>
    </Pressable>)}
  </View>;
}

export function TagManagerModal(p: Props) {
  const noun = p.noun ?? '標籤';
  const keyboardVisible = useKeyboardState(state => state.isVisible);
  const [renaming, setRenaming] = useState<{ tag: string; name: string; problem: string } | null>(null);
  function close() {
    Keyboard.dismiss();
    setRenaming(null);
    p.onClose();
  }
  function saveName() {
    if (!renaming || !p.onRenameTag) return;
    const name = renaming.name.trim();
    if (name === renaming.tag) {
      setRenaming(null);
      return;
    }
    const problem = p.onRenameTag(renaming.tag, name);
    if (problem) setRenaming({ ...renaming, problem });
    else {
      Keyboard.dismiss();
      setRenaming(null);
    }
  }
  return <Modal visible={p.visible} onRequestClose={close} presentationStyle="fullScreen" animationType="slide">
    <SafeAreaProvider style={styles.screen}>
    <SafeAreaView edges={keyboardVisible ? ['top', 'left', 'right'] : undefined} style={styles.screen} onAccessibilityEscape={close}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>{noun}管理</Text>
        <Pressable accessibilityRole="button" accessibilityLabel={`關閉${noun}管理`} onPress={close} style={styles.close} hitSlop={8}>
          <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
        </Pressable>
      </View>
      <KeyboardAvoidingView style={styles.body} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.list}>
        <Text style={{ color: AppTheme.textSecondary }}>{p.subtitle}</Text>
        <View style={styles.entry}>
          <TextInput accessibilityLabel={`新${noun}名稱`} placeholder={`新${noun}名稱`} placeholderTextColor={AppTheme.textMuted}
            style={styles.input} value={p.newTagName} onChangeText={p.onNewTagNameChange} maxLength={p.maxNameLength} />
          {p.newTagColor && p.onNewTagColorChange
            ? <Palette value={p.newTagColor} change={p.onNewTagColorChange} /> : null}
          <AppButton title={`新增${noun}`} size="compact" disabled={!p.newTagName.trim()} onPress={p.onAddTag} />
        </View>
        {p.tags.map(tag => {
          const color = p.getTagColor?.(tag);
          const editing = renaming?.tag === tag ? renaming : null;
          const dot = color ? <View style={[styles.entryDot, { backgroundColor: color }]} />
            : <Ionicons name="business-outline" size={15} color={AppTheme.textSecondary} />;
          return (
            <View key={tag} style={styles.entry}>
              {editing ? <View style={styles.renameBox}>
                <View style={styles.entryName}>
                  {dot}
                  <Text style={styles.renameTitle}>{`把「${tag}」改名為`}</Text>
                </View>
                <TextInput accessibilityLabel={`「${tag}」的新名稱`} placeholder="新的名稱" placeholderTextColor={AppTheme.textMuted}
                  style={styles.input} value={editing.name} autoFocus selectTextOnFocus returnKeyType="done" maxLength={p.maxNameLength}
                  onChangeText={name => setRenaming({ ...editing, name, problem: '' })} onSubmitEditing={saveName} />
                {!!editing.problem && <Text accessibilityLiveRegion="polite" style={styles.problem}>{editing.problem}</Text>}
                <Text style={styles.renameHint}>已經貼上這個{noun}的資料，也會一起改成新名稱。</Text>
                <View style={styles.renameActions}>
                  <AppButton title="取消" variant="secondary" size="compact" onPress={() => setRenaming(null)} />
                  <AppButton title="儲存名稱" size="compact" disabled={!editing.name.trim()} onPress={saveName} />
                </View>
              </View> : <View style={styles.entryHeading}>
                <View style={styles.entryName}>
                  {dot}
                  <Text style={styles.entryLabel}>{tag}</Text>
                </View>
                <View style={styles.entryActions}>
                  {p.onRenameTag && <AppButton title="改名" accessibilityLabel={`改名${noun} ${tag}`} variant="secondary" size="compact"
                    onPress={() => setRenaming({ tag, name: tag, problem: '' })} />}
                  <AppButton title="刪除" accessibilityLabel={`刪除${noun} ${tag}`} variant="destructive" size="compact" onPress={() => p.onDeleteTag(tag)} />
                </View>
              </View>}
              {color && p.onColorChange
                ? <Palette value={color} change={nextColor => p.onColorChange?.(tag, nextColor)} /> : null}
            </View>
          );
        })}
        {(p.priorities ?? []).map(item => <View key={item.key} style={styles.entry}>
          <View style={styles.entryName}>
            <View style={[styles.entryDot, { backgroundColor: item.color }]} />
            <Text style={styles.entryLabel}>{item.label}</Text>
          </View>
          <Palette value={item.color} change={color => p.onColorChange?.(item.key, color)} />
        </View>)}
      </ScrollView>
      <View style={styles.footer}>
        <Pressable accessibilityRole="button" onPress={close}
          style={({ pressed }) => [styles.done, pressed && styles.pressed]}>
          <Text style={styles.doneLabel}>完成</Text>
        </Pressable>
      </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </SafeAreaProvider>
  </Modal>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: AppTheme.bg },
  body: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 18, minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border },
  title: { color: AppTheme.text, fontSize: 20, fontWeight: '700' },
  close: AppStyles.sheetCloseButton,
  list: { padding: 18, gap: 12 },
  entry: { borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card, borderRadius: AppTheme.radius.lg, padding: 10, gap: 6 },
  entryHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  entryName: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 8 },
  entryActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  renameBox: { gap: 8 },
  renameTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  renameHint: { color: AppTheme.textSecondary, fontSize: 13 },
  renameActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  problem: { color: AppTheme.danger, fontSize: 13 },
  entryDot: { width: 13, height: 13, borderRadius: AppTheme.radius.sm },
  entryLabel: { color: AppTheme.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  input: { padding: 10, minHeight: 44, color: AppTheme.text, backgroundColor: AppTheme.inset, borderRadius: AppTheme.radius.sm, fontSize: 16 },
  footer: { paddingHorizontal: 18, paddingVertical: 8, borderTopWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border },
  done: { minHeight: AppTheme.control.buttonHeight, justifyContent: 'center', alignItems: 'center', borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.primaryFill },
  pressed: { opacity: 0.72 },
  doneLabel: { color: AppTheme.textOnPrimary, fontSize: 17, fontWeight: '700' },
});
