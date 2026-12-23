import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import {
  ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions,
  type TextInputProps,
} from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, colorWithAlpha } from '@/constants/app-theme';
import { useKeyboardDockStyle } from '@/hooks/use-keyboard-dock-style';
import { useKeyboardShown } from '@/hooks/use-keyboard-shown';

export const ENTRY_COMPOSER_DOCK_HEIGHT = 86;
// The panel is built from ordinary views, so plain text inputs work in it.
export const EntrySheetTextInput = TextInput;
// Content and note boxes are one line tall while empty. On iPhone a multiline
// input without a fixed height grows with its text; past six lines it stops
// growing and scrolls inside. 44 = one 22px line + 10px padding top and bottom
// + a 1px border.
export const ENTRY_GROWING_INPUT = {
  minHeight: 44, maxHeight: 154, paddingVertical: 10, fontSize: 16, lineHeight: 22,
} as const;

// A multiline input that follows ENTRY_GROWING_INPUT. On iPhone the box sizes
// itself from its text. A web textarea does not: it starts two rows tall and
// keeps its height, so on the web it starts at one row and takes the height of
// its content, returning to one line when emptied.
export function EntryGrowingTextInput({ ref, style, onContentSizeChange, ...props }: TextInputProps & {
  ref?: React.Ref<TextInput>;
}) {
  const [webHeight, setWebHeight] = useState<number | null>(null);
  if (Platform.OS !== 'web') {
    return <TextInput ref={ref} multiline {...props} style={style} onContentSizeChange={onContentSizeChange} />;
  }
  // 用呼叫端樣式裡的最小／最大高度；沒有寫就用預設值。
  const flat = StyleSheet.flatten(style) ?? {};
  const minHeight = typeof flat.minHeight === 'number' ? flat.minHeight : ENTRY_GROWING_INPUT.minHeight;
  const maxHeight = typeof flat.maxHeight === 'number' ? flat.maxHeight : ENTRY_GROWING_INPUT.maxHeight;
  // scrollHeight leaves out the border, so add room for it.
  const height = !props.value || webHeight == null ? minHeight : Math.min(maxHeight, Math.max(minHeight, webHeight + 2));
  return <TextInput ref={ref} multiline {...({ rows: 1 } as object)} {...props} style={[style, { height }]}
    onContentSizeChange={(event) => {
      setWebHeight(event.nativeEvent.contentSize.height);
      onContentSizeChange?.(event);
    }} />;
}
const OPEN_DURATION = 220;
const CLOSE_DURATION = 180;
export type EntryCreationMode = 'direct' | 'ai';
export type EntryComposerHandle = { open: () => void; close: () => void };

type ComposerProps = {
  title: string;
  inputLabel: string;
  placeholder: string;
  submitLabel: string;
  submitBlocked?: boolean;
  value: string;
  maxLength: number;
  bottomInset: number;
  mode: EntryCreationMode;
  aiReady: boolean;
  aiHint: string;
  recording: boolean;
  busyMessage: string | null;
  resultMessage: string;
  photos: string[];
  photoLimit: number;
  context?: React.ReactNode;
  children: React.ReactNode;
  onChangeText: (value: string) => void;
  onModeChange: (mode: EntryCreationMode) => void;
  onFastInput: () => void;
  onRecord: () => void;
  onCancelRecording?: () => void;
  onCancelProcessing?: () => void;
  onAddPhoto: () => void;
  onRemovePhoto: (uri: string) => void;
  onPreviewPhoto?: (uri: string) => void;
  onSubmit: () => void;
};

function ToolButton({ icon, label, onPress, disabled, recording }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress: () => void;
  disabled?: boolean;
  recording?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      aria-disabled={disabled}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.tool, recording && styles.toolRecording, pressed && styles.pressed, disabled && styles.disabled,
      ]}
    >
      <Ionicons name={icon} size={18} color={recording ? AppTheme.dangerBright : AppTheme.accentSoft} />
      <Text style={styles.toolText}>{label}</Text>
    </Pressable>
  );
}

export const EntryComposerSheet = forwardRef<EntryComposerHandle, ComposerProps>(function EntryComposerSheet(props, ref) {
  // The panel is a layer of ordinary views inside the screen, with a plain
  // ScrollView. It used to be a drag-driven bottom sheet, whose own touch
  // handling on iPhone kept the list from scrolling. It is not a Modal
  // because 快速輸入, tag management and photo preview open their own
  // Modals on top of it, and iOS cannot present a Modal over another one
  // from the same screen. It stays mounted so it opens without a delay.
  const input = useRef<TextInput | null>(null);
  const scroller = useRef<ScrollView>(null);
  const [expanded, setExpanded] = useState(false);
  const shown = useSharedValue(0);
  const { height: windowHeight } = useWindowDimensions();
  const { top: topInset } = useSafeAreaInsets();
  const keyboard = useReanimatedKeyboardAnimation();
  const keyboardVisible = useKeyboardShown();
  const footerSpace = useKeyboardDockStyle(Math.max(props.bottomInset, 12));
  const busy = Boolean(props.busyMessage);
  const editingLocked = busy || props.recording;
  const runKeyboardAction = (action: () => void) => {
    Keyboard.dismiss();
    action();
  };

  const open = (focusInput = false) => {
    scroller.current?.scrollTo({ y: 0, animated: false });
    setExpanded(true);
    shown.value = withTiming(1, { duration: OPEN_DURATION });
    if (focusInput && !editingLocked) requestAnimationFrame(() => input.current?.focus());
  };
  const close = () => {
    Keyboard.dismiss();
    setExpanded(false);
    shown.value = withTiming(0, { duration: CLOSE_DURATION });
  };
  useImperativeHandle(ref, () => ({ open, close }));

  const backdropStyle = useAnimatedStyle(() => ({ opacity: shown.value }));
  const sheetStyle = useAnimatedStyle(() => ({ transform: [{ translateY: (1 - shown.value) * windowHeight }] }));
  // The keyboard-controller height is 0 when the keyboard is hidden and
  // negative while it is shown. Padding the panel area by it keeps the
  // footer and the end of the list above the keyboard.
  const keyboardSpace = useAnimatedStyle(() => ({ paddingBottom: Math.max(0, -keyboard.height.value) }));

  const dock = (
    <View style={styles.dockRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.title}
        onPress={() => open(true)}
        style={({ pressed }) => [styles.draftButton, pressed && styles.pressed]}
      >
        <View style={styles.addIcon}>
          <Ionicons name={props.value.trim() ? 'create-outline' : 'add'} size={22} color={AppTheme.textOnPrimary} />
        </View>
        <Text numberOfLines={1} style={styles.draftText}>
          {props.value.trim() || props.title}
        </Text>
        <Ionicons name="chevron-up" size={17} color={AppTheme.textMuted} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={props.recording ? '停止錄音' : '開始錄音'}
        disabled={busy}
        onPress={() => { open(); props.onRecord(); }}
        style={({ pressed }) => [styles.dockMic, props.recording && styles.recordingMic, pressed && styles.pressed, busy && styles.disabled]}
      >
        <Ionicons name={props.recording ? 'stop' : 'mic'} size={22} color={props.recording ? AppTheme.white : AppTheme.textOnPrimary} />
      </Pressable>
    </View>
  );
  const heading = (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={styles.title}>{props.title}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={`收合${props.title}`} onPress={close}
        style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}>
        <View style={AppStyles.sheetCloseButton}>
          <Ionicons name="chevron-down" size={20} color={AppTheme.textSecondary} />
        </View>
      </Pressable>
    </View>
  );
  const content = (
    <>
      {props.context}
      <View style={styles.inputSection}>
        <Text style={styles.sectionTitle}>{props.inputLabel}</Text>
        <EntryGrowingTextInput
          accessibilityLabel={props.inputLabel}
          ref={input}
          style={styles.input}
          placeholder={props.placeholder}
          placeholderTextColor={AppTheme.textMuted}
          value={props.value}
          editable={!editingLocked}
          onChangeText={props.onChangeText}
          maxLength={props.maxLength}
          multiline
          scrollEnabled
          textAlignVertical="top"
        />
        <View style={styles.toolRow}>
          <ToolButton icon="flash" label="快速輸入" disabled={editingLocked} onPress={() => runKeyboardAction(props.onFastInput)} />
          <ToolButton icon={props.recording ? 'stop' : 'mic-outline'} label={props.recording ? '停止錄音' : '錄音'}
            disabled={busy} recording={props.recording} onPress={() => runKeyboardAction(props.onRecord)} />
          <ToolButton icon="camera-outline" label="加照片"
            disabled={editingLocked} onPress={() => runKeyboardAction(props.onAddPhoto)} />
        </View>
      </View>
      {(props.recording || busy || !!props.resultMessage) && (
        <View style={styles.status}>
          {busy && <ActivityIndicator size="small" color={AppTheme.accentSoft} />}
          {props.recording && <Ionicons name="radio-button-on" size={16} color={AppTheme.dangerBright} />}
          <Text accessibilityLiveRegion="polite" style={styles.statusText}>
            {props.recording ? '錄音中，完成後按「停止錄音」。' : props.busyMessage || props.resultMessage}
          </Text>
          {props.recording && props.onCancelRecording ? (
            <Pressable onPress={props.onCancelRecording} accessibilityRole="button" accessibilityLabel="取消錄音" hitSlop={8}>
              <Text style={styles.link}>取消</Text>
            </Pressable>
          ) : busy && props.onCancelProcessing && (
            <Pressable onPress={props.onCancelProcessing} accessibilityRole="button" accessibilityLabel="取消處理" hitSlop={8}>
              <Text style={styles.link}>取消</Text>
            </Pressable>
          )}
        </View>
      )}
      {props.photos.length > 0 && (
        <View style={styles.photoSection}>
          <Text style={styles.sectionTitle}>照片（{props.photos.length}/{props.photoLimit}）</Text>
          <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.photoRow}>
            {props.photos.map((uri, index) => (
              <View key={uri} style={styles.photoItem}>
                {props.onPreviewPhoto ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={`檢視照片 ${index + 1}`}
                    onPress={() => props.onPreviewPhoto?.(uri)}>
                    <Image source={{ uri }} style={styles.photo} contentFit="cover" />
                  </Pressable>
                ) : <Image source={{ uri }} style={styles.photo} contentFit="cover" />}
                <Pressable style={styles.removePhoto} accessibilityRole="button" accessibilityLabel={`移除照片 ${index + 1}`}
                  onPress={() => props.onRemovePhoto(uri)} disabled={editingLocked} hitSlop={6}>
                  <Ionicons name="close" size={16} color={AppTheme.white} />
                </Pressable>
              </View>
            ))}
          </ScrollView>
        </View>
      )}
      {props.children}
    </>
  );
  const needsAi = props.mode === 'ai' && !props.aiReady;
  const actionLabel = needsAi ? '開始 AI 整理' : props.submitLabel;
  const submitDisabled = editingLocked || props.submitBlocked || !props.value.trim();
  // 建立方式放在最下面、緊貼著送出按鈕：先選方式，再按按鈕。
  const footer = (
    <Animated.View style={[styles.footer, footerSpace]}>
      <View style={styles.modeLine}>
        <Text style={styles.modeLabel}>建立方式</Text>
        <View style={styles.modeRow} accessibilityRole="radiogroup" accessibilityLabel="建立方式">
          {([
            ['direct', '直接建立', 'create-outline'],
            ['ai', 'AI 整理', 'sparkles-outline'],
          ] as const).map(([mode, label, icon]) => {
            const checked = props.mode === mode;
            return (
              <Pressable key={mode} accessibilityRole="radio" accessibilityLabel={label}
                aria-checked={checked} aria-disabled={editingLocked}
                disabled={editingLocked} onPress={() => props.onModeChange(mode)}
                style={({ pressed }) => [styles.mode, checked && styles.modeSelected, pressed && styles.pressed]}>
                <Ionicons name={icon} size={16} color={checked ? AppTheme.accentSoft : AppTheme.textMuted} />
                <Text style={[styles.modeText, checked && styles.filledDraft]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>
      {/* 打字時鍵盤已經佔掉很多空間，先把說明收起來 */}
      {!keyboardVisible && <Text style={styles.hint} numberOfLines={2}>
        {props.mode === 'ai' ? props.aiHint : '照原文儲存。語音會先轉成文字供你確認。'}
      </Text>}
      <Pressable accessibilityRole="button" accessibilityLabel={actionLabel}
        aria-disabled={submitDisabled} disabled={submitDisabled}
        onPress={() => runKeyboardAction(props.onSubmit)}
        style={({ pressed }) => [styles.submit, pressed && styles.pressed, submitDisabled && styles.disabled]}>
        <Ionicons name={needsAi ? 'sparkles-outline' : 'checkmark'} size={21} color={AppTheme.textOnPrimary} />
        <Text style={styles.submitText}>{actionLabel}</Text>
      </Pressable>
    </Animated.View>
  );

  return (
    <>
      <View style={[styles.dock, { minHeight: ENTRY_COMPOSER_DOCK_HEIGHT + props.bottomInset, paddingBottom: props.bottomInset }]}
        aria-hidden={expanded} importantForAccessibility={expanded ? 'no-hide-descendants' : 'auto'}>
        {dock}
      </View>
      <View style={styles.layer} pointerEvents={expanded ? 'auto' : 'none'}
        aria-hidden={!expanded} importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, backdropStyle]}>
          <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
        </Animated.View>
        <Animated.View pointerEvents="box-none" style={[styles.sheetArea, { paddingTop: topInset + 8 }, keyboardSpace]}>
          <Animated.View style={[styles.sheet, sheetStyle]} accessibilityViewIsModal={expanded}>
            {heading}
            <ScrollView ref={scroller} style={styles.scroller} contentContainerStyle={styles.content}
              keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
              {content}
            </ScrollView>
            {footer}
          </Animated.View>
        </Animated.View>
      </View>
    </>
  );
});

type Choice = { key: string; label: string; color: string; selected: boolean; onPress: () => void };
export function EntryChoiceGroup({ title, choices, single = false, onManage, manageLabel = '管理標籤', icon, trailing }: {
  title: string;
  choices: Choice[];
  single?: boolean;
  onManage?: () => void;
  manageLabel?: string;
  /** Shown on unselected choices instead of the colored dot, e.g. for vendors, which have no color of their own. */
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  /** Placed after the last choice, e.g. an add button. */
  trailing?: React.ReactNode;
}) {
  return (
    <View style={styles.choiceGroup}>
      <View style={styles.choiceHeading}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {onManage && (
          <Pressable accessibilityRole="button" accessibilityLabel={manageLabel} onPress={() => { Keyboard.dismiss(); onManage(); }} hitSlop={8}>
            <Text style={styles.link}>管理</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.choices} accessibilityRole={single ? 'radiogroup' : undefined}>
        {choices.map(({ key, label, color, selected, onPress }) => {
          // 選取時：淡色底＋同色框＋同色字（和全 App 的選取樣式一致）
          const textColor = selected ? color : AppTheme.text;
          return (
            <Pressable key={key} onPress={onPress} accessibilityRole={single ? 'radio' : 'checkbox'} accessibilityLabel={label}
              aria-checked={selected}
              style={({ pressed }) => [styles.choice, selected && { borderColor: color, backgroundColor: colorWithAlpha(color, 0.16) },
                pressed && styles.pressed]}>
              {selected || !icon
                ? <Ionicons name={selected ? 'checkmark' : 'ellipse'} size={selected ? 15 : 9} color={selected ? textColor : color} />
                : <Ionicons name={icon} size={14} color={AppTheme.textSecondary} />}
              <Text style={[styles.choiceText, { color: textColor }]}>{label}</Text>
            </Pressable>
          );
        })}
        {trailing}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  dock: {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20, justifyContent: 'center',
    backgroundColor: AppTheme.surface, borderTopLeftRadius: AppTheme.radius.sheet, borderTopRightRadius: AppTheme.radius.sheet,
    borderTopWidth: 1, borderColor: AppTheme.borderMuted,
  },
  layer: { ...StyleSheet.absoluteFillObject, zIndex: 30, overflow: 'hidden' },
  backdrop: { backgroundColor: AppTheme.overlay },
  sheetArea: { ...StyleSheet.absoluteFillObject, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%', maxWidth: 580, height: '84%', flexShrink: 1, backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.sheet, borderTopRightRadius: AppTheme.radius.sheet, borderWidth: 1, borderBottomWidth: 0,
    borderColor: AppTheme.borderMuted, overflow: 'hidden',
  },
  addIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accent },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 3 },
  draftButton: {
    flex: 1, minHeight: 52, paddingLeft: 10, paddingRight: 14, borderRadius: AppTheme.radius.xl, borderWidth: 1, borderColor: AppTheme.borderMuted,
    backgroundColor: AppTheme.card, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  draftText: { flex: 1, color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  filledDraft: { color: AppTheme.accentSoft },
  // 麥克風：和全 App 一樣是亮黃圓形＋深色圖示
  dockMic: { ...AppStyles.roundAction, width: 52, height: 52, borderRadius: 26 },
  recordingMic: { backgroundColor: AppTheme.dangerStrong },
  heading: { paddingHorizontal: 16, paddingTop: 6, minHeight: 55, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '700', color: AppTheme.text },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroller: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 14, gap: 12 },
  inputSection: { gap: 7 },
  sectionTitle: { ...AppStyles.sectionTitle },
  input: {
    ...ENTRY_GROWING_INPUT, paddingHorizontal: 12, borderRadius: AppTheme.radius.lg, borderWidth: 1,
    borderColor: AppTheme.border, backgroundColor: AppTheme.bg, color: AppTheme.text,
  },
  toolRow: { flexDirection: 'row', gap: 6 },
  tool: {
    flex: 1, minHeight: 44, paddingHorizontal: 3, borderRadius: AppTheme.radius.md, flexDirection: 'row', gap: 4, alignItems: 'center',
    justifyContent: 'center', backgroundColor: AppTheme.card, borderColor: AppTheme.borderSoft, borderWidth: 1,
  },
  toolRecording: { backgroundColor: AppTheme.dangerSoft, borderColor: AppTheme.danger },
  toolText: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.accentMuted },
  statusText: { flex: 1, color: AppTheme.text, fontSize: 13, lineHeight: 18 },
  link: { fontSize: 15, fontWeight: '700', color: AppTheme.accentSoft },
  photoSection: { gap: 6 },
  photoRow: { gap: 8 },
  photoItem: { paddingTop: 3, paddingRight: 3 },
  photo: { width: 64, height: 64, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.bg },
  removePhoto: { position: 'absolute', top: 3, right: 3, backgroundColor: AppTheme.overlay, borderRadius: AppTheme.radius.lg, padding: 3 },
  modeLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  modeLabel: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  modeRow: { flex: 1, flexDirection: 'row', padding: 3, gap: 4, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.bg },
  mode: { flex: 1, minHeight: 38, borderRadius: AppTheme.radius.md, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  modeSelected: AppStyles.chipSelected,
  modeText: { color: AppTheme.textSecondary, fontWeight: '700', fontSize: 15 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  footer: { gap: 8, paddingTop: 10, paddingHorizontal: 16, backgroundColor: AppTheme.surface, borderTopWidth: 1, borderColor: AppTheme.borderMuted },
  submit: { minHeight: 47, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.primaryFill },
  submitText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '700' },
  choiceGroup: { gap: 6 },
  choiceHeading: { minHeight: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: {
    minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, borderRadius: AppTheme.radius.sm,
    borderWidth: 1, borderColor: AppTheme.borderSoft, backgroundColor: AppTheme.bg,
  },
  choiceText: { fontSize: 13, fontWeight: '600' },
  pressed: { opacity: .75 },
  disabled: { opacity: .48 },
});
