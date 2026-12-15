import { Ionicons } from '@expo/vector-icons';
import BottomSheet, {
  BottomSheetBackdrop,
  BottomSheetScrollView,
  BottomSheetTextInput,
  type BottomSheetBackdropProps,
  type BottomSheetScrollViewMethods,
  useBottomSheetTimingConfigs,
} from '@gorhom/bottom-sheet';
import { Image } from 'expo-image';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import React, { forwardRef, useCallback, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppTheme, contrastingTextOn } from '@/constants/app-theme';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';

export const ENTRY_COMPOSER_DOCK_HEIGHT = 86;
export const EntrySheetTextInput = Platform.OS === 'web' ? TextInput : BottomSheetTextInput;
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
  const sheet = useRef<BottomSheet>(null);
  const focusOnOpen = useRef(false);
  const input = useRef<{ focus(): void } | null>(null);
  const scroller = useRef<BottomSheetScrollViewMethods>(null);
  const progress = useSharedValue(0);
  const timing = useBottomSheetTimingConfigs({ duration: 205 });
  // Both layers stay mounted. Fade them on the UI thread as soon as a
  // drag or button press moves the sheet, without waiting for onChange.
  const dockTransition = useAnimatedStyle(() => ({
    opacity: Math.max(0, 1 - progress.value * 8),
    pointerEvents: progress.value > 0.12 ? 'none' : 'auto',
  }));
  const bodyTransition = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, progress.value * 5)),
    pointerEvents: progress.value > 0.12 ? 'auto' : 'none',
  }));
  const [expanded, setExpanded] = useState(false);
  const { top: topInset } = useSafeAreaInsets();
  const bottomPadding = useInputBottomPadding(Math.max(props.bottomInset, 12));
  const snapPoints = useMemo(() => [ENTRY_COMPOSER_DOCK_HEIGHT + props.bottomInset, '84%'], [props.bottomInset]);
  const busy = Boolean(props.busyMessage);
  const editingLocked = busy || props.recording;
  const runKeyboardAction = (action: () => void) => {
    Keyboard.dismiss();
    action();
  };

  const open = (focusInput = false) => {
    focusOnOpen.current = focusInput;
    if (Platform.OS === 'web') setExpanded(true);
    else {
      scroller.current?.scrollTo({ y: 0, animated: false });
      sheet.current?.snapToIndex(1);
    }
  };
  const close = () => {
    Keyboard.dismiss();
    focusOnOpen.current = false;
    if (Platform.OS === 'web') setExpanded(false);
    else sheet.current?.snapToIndex(0);
  };
  useImperativeHandle(ref, () => ({ open, close }));

  const renderBackdrop = useCallback((backdrop: BottomSheetBackdropProps) => (
    <BottomSheetBackdrop {...backdrop} appearsOnIndex={1} disappearsOnIndex={0} opacity={0.35} pressBehavior={0} />
  ), []);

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
        <Ionicons name="chevron-down" size={22} color={AppTheme.textSecondary} />
      </Pressable>
    </View>
  );
  const content = (
    <>
      {props.context}
      <View style={styles.inputSection}>
        <Text style={styles.sectionTitle}>{props.inputLabel}</Text>
        <EntrySheetTextInput
          accessibilityLabel={props.inputLabel}
          ref={node => { input.current = node ?? null; }}
          autoFocus={Platform.OS === 'web' && focusOnOpen.current && !editingLocked}
          onFocus={() => { focusOnOpen.current = false; }}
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
          <ToolButton icon="flash-outline" label="快速輸入" disabled={editingLocked} onPress={() => runKeyboardAction(props.onFastInput)} />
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
      <View style={styles.settings}>
        <Text style={styles.sectionTitle}>建立方式</Text>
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
                <Ionicons name={icon} size={17} color={checked ? AppTheme.accentSoft : AppTheme.textMuted} />
                <Text style={[styles.modeText, checked && styles.filledDraft]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
        <Text style={styles.hint}>
          {props.mode === 'ai' ? props.aiHint : '照原文儲存。語音會先轉成文字供你確認。'}
        </Text>
      </View>
      {props.children}
    </>
  );
  const needsAi = props.mode === 'ai' && !props.aiReady;
  const actionLabel = needsAi ? '開始 AI 整理' : props.submitLabel;
  const submitDisabled = editingLocked || props.submitBlocked || !props.value.trim();
  const footer = (
    <View style={[styles.footer, { paddingBottom: bottomPadding }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={actionLabel}
        aria-disabled={submitDisabled} disabled={submitDisabled}
        onPress={() => runKeyboardAction(props.onSubmit)}
        style={({ pressed }) => [styles.submit, pressed && styles.pressed, submitDisabled && styles.disabled]}>
        <Ionicons name={needsAi ? 'sparkles-outline' : 'checkmark'} size={21} color={AppTheme.textOnPrimary} />
        <Text style={styles.submitText}>{actionLabel}</Text>
      </Pressable>
    </View>
  );

  if (Platform.OS === 'web') {
    return (
      <>
        <View style={[styles.webDock, { paddingBottom: props.bottomInset }]}>{dock}</View>
        <Modal visible={expanded} transparent animationType="none" onRequestClose={close}>
          <View style={styles.overlay}>
            <Pressable accessible={false} style={StyleSheet.absoluteFill} onPress={close} />
            <View style={styles.webSheet} accessibilityViewIsModal>
              {heading}
              <ScrollView style={styles.webScroller} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
                {content}
              </ScrollView>
              {footer}
            </View>
          </View>
        </Modal>
      </>
    );
  }
  // Only the handle drags the sheet. When the content could drag it too, a
  // swipe up with the keyboard open first closed the keyboard, and while the
  // sheet settled the library locked the list and jumped it back to the top,
  // so the fields below the input could not be reached. With content panning
  // off, the list scrolls like any other. The header button and the backdrop
  // still collapse the sheet. topInset keeps the sheet below the status bar
  // when the keyboard pushes it up.
  return (
    <BottomSheet ref={sheet} index={0} snapPoints={snapPoints} enableDynamicSizing={false} enableOverDrag={false}
      enableContentPanningGesture={false} topInset={topInset}
      animatedIndex={progress} animationConfigs={timing}
      enablePanDownToClose={false} animateOnMount={false} enableBlurKeyboardOnGesture
      keyboardBehavior="interactive" keyboardBlurBehavior="restore" android_keyboardInputMode="adjustResize"
      backdropComponent={renderBackdrop} backgroundStyle={styles.sheetBackground} handleIndicatorStyle={styles.handle}
      onChange={(index) => {
        if (index < 0) return;
        setExpanded(index > 0);
        const shouldFocus = focusOnOpen.current && !editingLocked;
        focusOnOpen.current = false;
        if (index === 0) Keyboard.dismiss();
        else if (shouldFocus) input.current?.focus();
      }}>
      <Animated.View style={[styles.scroller, bodyTransition]} accessibilityElementsHidden={!expanded}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}>
        {heading}
        <BottomSheetScrollView ref={scroller} style={styles.scroller} contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {content}
        </BottomSheetScrollView>
        {footer}
      </Animated.View>
      <Animated.View style={[styles.nativeDock, dockTransition]} accessibilityElementsHidden={expanded}
        importantForAccessibility={expanded ? 'no-hide-descendants' : 'auto'}>
        {dock}
      </Animated.View>
    </BottomSheet>
  );
});

type Choice = { key: string; label: string; color: string; selected: boolean; onPress: () => void };
export function EntryChoiceGroup({ title, choices, single = false, onManage }: {
  title: string;
  choices: Choice[];
  single?: boolean;
  onManage?: () => void;
}) {
  return (
    <View style={styles.choiceGroup}>
      <View style={styles.choiceHeading}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {onManage && (
          <Pressable accessibilityRole="button" accessibilityLabel="管理標籤" onPress={() => { Keyboard.dismiss(); onManage(); }} hitSlop={8}>
            <Text style={styles.link}>管理</Text>
          </Pressable>
        )}
      </View>
      <View style={styles.choices} accessibilityRole={single ? 'radiogroup' : undefined}>
        {choices.map(({ key, label, color, selected, onPress }) => {
          const textColor = selected ? contrastingTextOn(color) : AppTheme.text;
          return (
            <Pressable key={key} onPress={onPress} accessibilityRole={single ? 'radio' : 'checkbox'} accessibilityLabel={label}
              aria-checked={selected}
              style={({ pressed }) => [styles.choice, selected && { borderColor: color, backgroundColor: color },
                pressed && styles.pressed]}>
              <Ionicons name={selected ? 'checkmark' : 'ellipse'} size={selected ? 15 : 9} color={selected ? textColor : color} />
              <Text style={[styles.choiceText, { color: textColor }]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  webDock: {
    position: 'absolute', left: 0, right: 0, bottom: 0, zIndex: 20, minHeight: ENTRY_COMPOSER_DOCK_HEIGHT,
    justifyContent: 'center', backgroundColor: AppTheme.surface, borderTopWidth: 1, borderColor: AppTheme.borderMuted,
  },
  nativeDock: { position: 'absolute', top: 0, left: 0, right: 0 },
  addIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accent },
  dockRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginHorizontal: 16, marginTop: 3 },
  draftButton: {
    flex: 1, minHeight: 52, paddingLeft: 10, paddingRight: 14, borderRadius: 18, borderWidth: 1, borderColor: AppTheme.borderMuted,
    backgroundColor: AppTheme.card, flexDirection: 'row', alignItems: 'center', gap: 10,
  },
  draftText: { flex: 1, color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  filledDraft: { color: AppTheme.accentSoft },
  dockMic: { width: 52, height: 52, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accent },
  recordingMic: { backgroundColor: AppTheme.dangerStrong },
  overlay: { flex: 1, justifyContent: 'flex-end', alignItems: 'center', backgroundColor: AppTheme.overlay },
  webSheet: {
    width: '100%', maxWidth: 580, maxHeight: '88%', backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 22, borderTopRightRadius: 22, borderWidth: 1, borderColor: AppTheme.borderMuted, overflow: 'hidden',
  },
  sheetBackground: { backgroundColor: AppTheme.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22 },
  handle: { backgroundColor: AppTheme.textDim, width: 34, height: 4 },
  heading: { paddingHorizontal: 16, minHeight: 49, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { fontSize: 20, fontWeight: '800', color: AppTheme.text },
  closeButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroller: { flex: 1 },
  webScroller: { flexGrow: 0, flexShrink: 1 },
  content: { paddingHorizontal: 16, paddingTop: 4, paddingBottom: 14, gap: 12 },
  inputSection: { gap: 7 },
  sectionTitle: { color: AppTheme.text, fontSize: 14, fontWeight: '700' },
  input: {
    minHeight: 78, height: 82, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, borderWidth: 1,
    borderColor: AppTheme.border, backgroundColor: AppTheme.bg, color: AppTheme.text, fontSize: 16, lineHeight: 22,
  },
  toolRow: { flexDirection: 'row', gap: 6 },
  tool: {
    flex: 1, minHeight: 44, paddingHorizontal: 3, borderRadius: 10, flexDirection: 'row', gap: 4, alignItems: 'center',
    justifyContent: 'center', backgroundColor: AppTheme.card, borderColor: AppTheme.borderSoft, borderWidth: 1,
  },
  toolRecording: { backgroundColor: AppTheme.dangerSoft, borderColor: AppTheme.danger },
  toolText: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 9, borderRadius: 8, backgroundColor: AppTheme.accentMuted },
  statusText: { flex: 1, color: AppTheme.text, fontSize: 13, lineHeight: 18 },
  link: { fontSize: 14, fontWeight: '700', color: AppTheme.accentSoft },
  photoSection: { gap: 6 },
  photoRow: { gap: 8 },
  photoItem: { paddingTop: 3, paddingRight: 3 },
  photo: { width: 64, height: 64, borderRadius: 8, backgroundColor: AppTheme.bg },
  removePhoto: { position: 'absolute', top: 3, right: 3, backgroundColor: AppTheme.overlay, borderRadius: 12, padding: 3 },
  settings: { gap: 7 },
  modeRow: { flexDirection: 'row', padding: 3, gap: 4, borderRadius: 12, backgroundColor: AppTheme.bg },
  mode: { flex: 1, minHeight: 40, borderRadius: 9, flexDirection: 'row', gap: 7, alignItems: 'center', justifyContent: 'center' },
  modeSelected: { backgroundColor: AppTheme.accentMuted, borderWidth: 1, borderColor: AppTheme.accentPressed },
  modeText: { color: AppTheme.textSecondary, fontWeight: '700', fontSize: 14 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  footer: { paddingTop: 8, paddingHorizontal: 16, backgroundColor: AppTheme.surface, borderTopWidth: 1, borderColor: AppTheme.borderMuted },
  submit: { minHeight: 47, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: AppTheme.primaryFill },
  submitText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '800' },
  choiceGroup: { gap: 6 },
  choiceHeading: { minHeight: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  choice: {
    minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, borderRadius: 8,
    borderWidth: 1, borderColor: AppTheme.borderSoft, backgroundColor: AppTheme.bg,
  },
  choiceText: { fontSize: 13, fontWeight: '600' },
  pressed: { opacity: .75 },
  disabled: { opacity: .48 },
});
