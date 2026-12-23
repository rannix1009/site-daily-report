/**
 * 頁面底部的輸入列（快速輸入、相機回報共用，兩頁長得一樣）：
 * 上排六格一樣寬：換行／復原／下一動／複製／貼上，最右邊是這一頁的主要動作（發送、拍照）；
 * 下排是會長高的輸入框（最多 5 行，再多就在框裡捲動）。
 */
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Reanimated from 'react-native-reanimated';

import { ClearableTextInput } from '@/components/ClearableTextInput';
import { siteOptionBorder } from '@/components/site/siteOptionBorders';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { useKeyboardDockStyle } from '@/hooks/use-keyboard-dock-style';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

export type InputDockPrimary = {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  accessibilityHint?: string;
  onPress: () => void;
  disabled?: boolean;
};

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  /** 按輸入框右邊的叉叉之後（文字已經清成空白） */
  onClear?: () => void;
  onBlur?: () => void;
  placeholder: string;
  inputAccessibilityLabel: string;
  maxLength?: number;
  onNewline: () => void;
  onUndo: () => void;
  canUndo: boolean;
  onRedo: () => void;
  canRedo: boolean;
  /** 從剪貼簿讀到的文字（已確認不是空白） */
  onPasteText: (text: string) => void;
  primary: InputDockPrimary;
  /** 沒有鍵盤時，底部要留多少空間（iPhone 底部的安全距離）。鍵盤升起時會跟著鍵盤一起縮小。 */
  paddingBottom: number;
  /** 忙碌中（例如正在新增備忘錄）：按鈕和輸入框都暫時不能用 */
  busy?: boolean;
};

export function InputDock({
  value, onChangeText, onClear, onBlur, placeholder, inputAccessibilityLabel, maxLength,
  onNewline, onUndo, canUndo, onRedo, canRedo, onPasteText, primary, paddingBottom, busy = false,
}: Props) {
  /** 按「複製」後，按鈕短暫顯示「已複製」 */
  const [copied, setCopied] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimer.current) clearTimeout(copiedTimer.current);
  }, []);

  const copy = useCallback(async () => {
    const body = value.trim();
    if (!body) return;
    try {
      const ok = await Clipboard.setStringAsync(body);
      if (ok === false) throw new Error('clipboard write refused');
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      Alert.alert('複製失敗', '無法複製到剪貼簿，請再試一次。');
    }
  }, [value]);

  /** 貼上：iPhone 讀剪貼簿時，系統可能會先問「允許貼上？」 */
  const paste = useCallback(async () => {
    try {
      const text = await Clipboard.getStringAsync();
      if (text.trim()) {
        onPasteText(text);
        return;
      }
      // iPhone 選了「不允許貼上」時讀到的是空的，但剪貼簿其實有文字
      const blocked = text === '' && Platform.OS === 'ios' && (await Clipboard.hasStringAsync());
      if (blocked) {
        Alert.alert('沒有貼上', '剛才選了「不允許貼上」。\n想貼上的話，請再按一次「貼上」，然後選「允許貼上」。');
      } else {
        Alert.alert('剪貼簿沒有文字', '請先在其他地方複製文字，再回來按「貼上」。');
      }
    } catch {
      Alert.alert('貼上失敗', '無法讀取剪貼簿，請再試一次。');
    }
  }, [onPasteText]);

  const primaryDisabled = busy || !!primary.disabled;
  const dockSpace = useKeyboardDockStyle(paddingBottom);
  return (
    <Reanimated.View style={[styles.container, dockSpace]}>
      <View style={styles.toolbar}>
        <DockToolButton icon="return-down-back" label="換行" accessibilityLabel="換行" onPress={onNewline} disabled={busy} />
        <DockToolButton icon="arrow-undo" label="復原" accessibilityLabel="復原上一步" onPress={onUndo} disabled={busy || !canUndo} />
        <DockToolButton icon="arrow-redo" label="下一動" accessibilityLabel="下一動，拿回剛才復原掉的內容" onPress={onRedo}
          disabled={busy || !canRedo} />
        <DockToolButton
          icon={copied ? 'checkmark-circle' : 'copy-outline'}
          label={copied ? '已複製' : '複製'}
          accessibilityLabel={copied ? '已複製' : '複製輸入框的文字'}
          onPress={copy}
          disabled={busy || !value.trim()}
        />
        {/* 不用 iOS 系統的貼上按鈕：它在這個 App 裡顯示不出來、按了也沒反應 */}
        <DockToolButton icon="clipboard-outline" label="貼上" accessibilityLabel="貼上剪貼簿的文字" onPress={paste} disabled={busy} />
        <TouchableOpacity
          style={[styles.primaryButton, primaryDisabled && styles.disabled]}
          onPress={primary.onPress}
          disabled={primaryDisabled}
          accessibilityRole="button"
          accessibilityLabel={primary.accessibilityLabel}
          accessibilityHint={primary.accessibilityHint}
          accessibilityState={{ disabled: primaryDisabled }}
          hitSlop={4}
        >
          <Ionicons name={primary.icon} size={19} color={AppTheme.textOnPrimary} />
          <Text style={styles.primaryText} numberOfLines={1}>{primary.label}</Text>
        </TouchableOpacity>
      </View>
      <View style={styles.inputWrapper}>
        <ClearableTextInput
          style={styles.input}
          value={value}
          onChangeText={onChangeText}
          onClear={onClear}
          onBlur={onBlur}
          placeholder={placeholder}
          placeholderTextColor={AppTheme.textDim}
          accessibilityLabel={inputAccessibilityLabel}
          editable={!busy}
          maxLength={maxLength}
          multiline
          centerClearButton
          // 網頁版的輸入框不會自己長高：依行數決定高度（最多 5 行），手機版會自動長高
          {...(Platform.OS === 'web' ? { rows: Math.min(5, Math.max(1, value.split('\n').length)) } : null)}
        />
      </View>
    </Reanimated.View>
  );
}

/** 輸入框上方的小按鈕（上面圖示、下面文字，六格一樣寬） */
function DockToolButton({ icon, label, accessibilityLabel, onPress, disabled = false }: {
  icon: IconName;
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const color = disabled ? AppTheme.textDim : AppTheme.accentSoft;
  return (
    <TouchableOpacity
      style={[styles.toolButton, disabled && styles.disabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={4}
    >
      <Ionicons name={icon} size={19} color={color} />
      <Text style={[styles.toolText, { color }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingTop: 8,
    gap: 8,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  toolButton: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    height: 52,
    paddingHorizontal: 2,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  disabled: {
    opacity: 0.55,
  },
  toolText: {
    fontSize: 12,
    fontWeight: '700',
  },
  primaryButton: {
    ...AppStyles.roundAction,
    flex: 1,
    minWidth: 0,
    gap: 2,
    width: undefined,
    height: 52,
    borderRadius: AppTheme.radius.lg,
    // 跟其他按鈕一樣的框線和內距，六格才會一樣寬
    borderWidth: 1,
    borderColor: AppTheme.primaryFill,
    paddingHorizontal: 2,
  },
  primaryText: {
    color: AppTheme.textOnPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingLeft: 14,
    minHeight: 44,
  },
  input: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 16,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
    // 文字很多時在框裡捲動，不會長高蓋住上面的按鈕
    maxHeight: 118,
  },
});
