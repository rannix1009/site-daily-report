import { siteOptionBorder } from '@/components/site/siteOptionBorders';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
/**
 * 快速輸入：和【相機回報】共用工地詞庫，項目的排序、新增選項、刪除都直接在畫面上做。
 * 右上角設定：日期的連接符號、固定排在最前面的項目。
 * 底部：上排為換行／復原／下一動／複製／貼上／發送，下排為輸入框；發送只會送出輸入框裡的文字。
 */
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useRef, useState } from 'react';

import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { FastInputPanel } from '@/components/FastInputPanel';
import { FastInputSettingsSheet } from '@/components/FastInputSettingsSheet';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { useLocalToday } from '@/hooks/use-local-today';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { PROJECT_NAME_KEY, loadSiteInputPrefs } from '@/lib/siteInputPrefs';
import {
  DEFAULT_FAST_INPUT_SETTINGS,
  loadFastInputSettings,
  placeText,
  saveFastInputSettings,
  type FastInputSettings,
  type PinnedPart,
} from '@/lib/fastInputLayout';
import { loadFastInputSpace, QUICK_INPUT_SPACE_KEY, saveFastInputSpace } from '@/lib/fastInputSpacing';
import {
  loadSitePresets,
  saveSitePresets,
  type SitePresetCategory,
} from '@/lib/sitePresets';

const FAST_INPUT_DRAFT_KEY = 'fastInputDraft_v1';

type FastInputDraft = {
  reportDate?: string;
  textContent?: string;
  /** 開頭由固定項目組成的那幾段（讓之後輸入的固定項目能插到對的位置） */
  pinnedParts?: PinnedPart[];
};

type UndoStep = { text: string; parts: PinnedPart[] };

const isPinnedParts = (value: unknown): value is PinnedPart[] => Array.isArray(value) &&
  value.every((part) => part && typeof part.source === 'string' && typeof part.text === 'string');

export default function FastInputScreen() {
  const bottomInset = useIosBottomInset(8);
  const dockPadding = useInputBottomPadding(Math.max(bottomInset, 12));
  const today = useLocalToday();
  const [reportDate, setReportDate] = useState(today);
  useFocusEffect(useCallback(() => { setReportDate(today); }, [today]));
  const [projectName, setProjectName] = useState('未知');
  const [textContent, setTextContent] = useState('');
  
  const [defaultFloor, setDefaultFloor] = useState('12');
  const [layout, setLayout] = useState<FastInputSettings>(DEFAULT_FAST_INPUT_SETTINGS);
  /** 選項之間要不要自動加空格（預設開） */
  const [spaced, setSpaced] = useState(true);

  useEffect(() => {
    loadFastInputSpace(QUICK_INPUT_SPACE_KEY).then(setSpaced).catch(() => {});
  }, []);

  const changeSpaced = useCallback((next: boolean) => {
    setSpaced(next);
    saveFastInputSpace(QUICK_INPUT_SPACE_KEY, next).catch((e) => console.log('save quick input spacing fail', e));
  }, []);
  const [showSettings, setShowSettings] = useState(false);
  const partsRef = useRef<PinnedPart[]>([]);
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const hydratedRef = useRef(false);

  const undoStackRef = useRef<UndoStep[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  /** 按「復原」退回去的內容，可以按「下一動」再拿回來 */
  const redoStackRef = useRef<UndoStep[]>([]);
  const [canRedo, setCanRedo] = useState(false);
  const textContentRef = useRef('');

  useEffect(() => {
    textContentRef.current = textContent;
  }, [textContent]);

  const pushUndo = useCallback(() => {
    // 有新的輸入，之前復原掉的內容就不能再「下一動」拿回來
    if (redoStackRef.current.length > 0) {
      redoStackRef.current = [];
      setCanRedo(false);
    }
    const s = textContentRef.current;
    const last = undoStackRef.current[undoStackRef.current.length - 1];
    if (last?.text === s) return;
    undoStackRef.current = [...undoStackRef.current.slice(-29), { text: s, parts: partsRef.current }];
    setCanUndo(true);
  }, []);

  /** 把輸入框換成某一步的內容（復原／下一動共用） */
  const applyStep = useCallback((step: UndoStep) => {
    partsRef.current = step.parts;
    textContentRef.current = step.text;
    setTextContent(step.text);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);
    redoStackRef.current = [...redoStackRef.current.slice(-29), { text: textContentRef.current, parts: partsRef.current }];
    setCanRedo(true);
    applyStep(prev);
  }, [applyStep]);

  const handleRedo = useCallback(() => {
    const stack = redoStackRef.current;
    if (stack.length === 0) return;
    const next = stack[stack.length - 1];
    redoStackRef.current = stack.slice(0, -1);
    setCanRedo(redoStackRef.current.length > 0);
    undoStackRef.current = [...undoStackRef.current.slice(-29), { text: textContentRef.current, parts: partsRef.current }];
    setCanUndo(true);
    applyStep(next);
  }, [applyStep]);

  const handleNewline = useCallback(() => {
    pushUndo();
    const next = `${textContentRef.current}\n`;
    textContentRef.current = next;
    setTextContent(next);
  }, [pushUndo]);

  // Load preferences
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cats, prefs, draftRaw, settings] = await Promise.all([
          loadSitePresets(),
          loadSiteInputPrefs(),
          AsyncStorage.getItem(FAST_INPUT_DRAFT_KEY),
          loadFastInputSettings(),
        ]);
        if (cancelled) return;
        setSiteCategories(cats);
        setProjectName(prefs.projectName);
        setDefaultFloor(prefs.defaultFloor || '12');
        setLayout(settings);
        if (draftRaw) {
          const draft = JSON.parse(draftRaw) as FastInputDraft;
          if (!draft || typeof draft !== 'object' || Array.isArray(draft) || typeof draft.textContent !== 'string') {
            throw new Error('快速輸入草稿格式無法辨識');
          }
          if (typeof draft.textContent === 'string') setTextContent(draft.textContent);
          if (isPinnedParts(draft.pinnedParts)) partsRef.current = draft.pinnedParts;
        }
        hydratedRef.current = true;
        setDraftLoaded(true);
      } catch {
        if (!cancelled) Alert.alert('無法讀取快速輸入草稿', '這次輸入不會自動儲存。請複製文字或重新開啟頁面。');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (!hydratedRef.current) return;
      loadSitePresets()
        .then(setSiteCategories)
        .catch((e) => console.log('同步全站 preset 失敗', e));
    }, [])
  );

  const prefsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastPrefsFpRef = useRef('');
  useEffect(() => {
    if (!hydratedRef.current) return;
    const fp = projectName;
    if (fp === lastPrefsFpRef.current) return;
    if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    prefsTimerRef.current = setTimeout(() => {
      lastPrefsFpRef.current = fp;
      if (projectName.trim()) {
        AsyncStorage.setItem(PROJECT_NAME_KEY, projectName.trim()).catch(() => {});
      }
    }, 1500);
    return () => {
      if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    };
  }, [projectName]);

  useEffect(() => {
    if (!draftLoaded) return;
    const timer = setTimeout(() => {
      const draft: FastInputDraft = { reportDate, textContent, pinnedParts: textContent ? partsRef.current : [] };
      AsyncStorage.setItem(FAST_INPUT_DRAFT_KEY, JSON.stringify(draft)).catch((error) => {
        console.log('儲存快速輸入草稿失敗', error);
      });
    }, 500);
    return () => clearTimeout(timer);
  }, [draftLoaded, reportDate, textContent]);

  const handleToggleCategory = useCallback((catId: string) => {
    setSiteCategories((prev) => {
      const next = prev.map((c) => {
        if (c.id !== catId) return c;
        const currentlyShown = c.visible !== false;
        return { ...c, visible: !currentlyShown };
      });
      saveSitePresets(next).catch((e) => console.log('save fail', e));
      return next;
    });
  }, []);

  /** 畫面上加入／刪除選項、刪除項目、拖曳排序：即時更新並存起來（全站共用） */
  const handleUpdateCategories = useCallback((next: SitePresetCategory[]) => {
    setSiteCategories(next);
    saveSitePresets(next).catch((e) => console.log('save site presets fail', e));
  }, []);

  const updateLayout = useCallback((next: FastInputSettings) => {
    setLayout(next);
    saveFastInputSettings(next).catch((e) => console.log('save fast input settings fail', e));
  }, []);

  /** 點選的文字放進輸入框：固定的項目排在最前面（依設定的順序），其他接在後面 */
  const handleAppend = useCallback((phrase: string, source?: string) => {
    if (!phrase.trim()) return;
    pushUndo();
    const current = textContentRef.current;
    const next = placeText(current, current ? partsRef.current : [], phrase, source, layout.pinned, spaced);
    partsRef.current = next.parts;
    textContentRef.current = next.text;
    setTextContent(next.text);
  }, [layout.pinned, pushUndo, spaced]);

  /** 按「複製」後，按鈕短暫顯示「已複製」 */
  const [copied, setCopied] = useState(false);
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
  }, []);

  const handleCopy = useCallback(async () => {
    const body = textContentRef.current.trim();
    if (!body) return;
    try {
      const ok = await Clipboard.setStringAsync(body);
      if (ok === false) throw new Error('clipboard write refused');
      setCopied(true);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      Alert.alert('複製失敗', '無法複製到剪貼簿，請再試一次。');
    }
  }, []);

  /** 貼上：剪貼簿的文字接在輸入框最後面（照「選項之間加空格」的設定，可以按復原） */
  const pasteText = useCallback((text: string) => {
    if (!text.trim()) {
      Alert.alert('剪貼簿沒有文字', '請先在其他地方複製文字，再回來按「貼上」。');
      return;
    }
    handleAppend(text);
  }, [handleAppend]);

  /** 沒有系統貼上按鈕時（網頁、舊版 iOS、Android）：自己讀剪貼簿 */
  const handlePasteFromClipboard = useCallback(async () => {
    try {
      pasteText(await Clipboard.getStringAsync());
    } catch {
      Alert.alert('貼上失敗', '無法讀取剪貼簿，請再試一次。');
    }
  }, [pasteText]);

  const handleCopyToLine = async () => {
    const body = textContent.trim();
    if (!body) {
      Alert.alert('提示', '請先點選按鈕或輸入內容');
      return;
    }
    // 只送出輸入框裡的文字，不另外加「【日期】專案名稱」那一行
    const full = body;
    try {
      await Clipboard.setStringAsync(full);
      const lineUrl = `line://msg/text/${encodeURIComponent(full)}`;
      const canOpen = await Linking.canOpenURL(lineUrl);
      if (canOpen) await Linking.openURL(lineUrl);
      else Alert.alert('複製成功', '文字已複製到剪貼簿。\n(未偵測到 LINE，請手動開啟 App 貼上)');
    } catch {
      Alert.alert('發生錯誤', '複製或跳轉 LINE 失敗，請重試。');
    }
  };

  return (
    <IosScreen>
      <IosNavBar
        title="快速輸入"
        right={
          <IosNavIconButton
            accessibilityLabel="快速輸入設定"
            onPress={() => setShowSettings(true)}
          >
            <Ionicons name="settings-outline" size={22} color={AppTheme.accentSoft} />
          </IosNavIconButton>
        }
      />

      <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <FastInputPanel
        siteCategories={siteCategories}
        onAppend={handleAppend}
        onToggleCategory={handleToggleCategory}
        onUpdateCategories={handleUpdateCategories}
        currentText={textContent}
        reportDate={reportDate}
        onSelectDate={setReportDate}
        projectName={projectName}
        onSelectProject={setProjectName}
        projectWritesText
        defaultFloor={defaultFloor}
        editable
        dateSeparator={layout.dateSeparator}
        dateCollapsed={layout.dateCollapsed}
        onDateCollapsedChange={(dateCollapsed) => updateLayout({ ...layout, dateCollapsed })}
      />

        <View style={[styles.bottomDockedContainer, { paddingBottom: dockPadding }]}>
          {/* 輸入框上方的工具列：換行、復原、下一動、複製、貼上，最右邊是發送（六格一樣寬） */}
          <View style={styles.dockToolbar}>
            <DockToolButton icon="return-down-back" label="換行" accessibilityLabel="換行" onPress={handleNewline} />
            <DockToolButton icon="arrow-undo" label="復原" accessibilityLabel="復原上一步" onPress={handleUndo} disabled={!canUndo} />
            <DockToolButton icon="arrow-redo" label="下一動" accessibilityLabel="下一動，拿回剛才復原掉的內容" onPress={handleRedo} disabled={!canRedo} />
            <DockToolButton
              icon={copied ? 'checkmark-circle' : 'copy-outline'}
              label={copied ? '已複製' : '複製'}
              accessibilityLabel={copied ? '已複製' : '複製輸入框的文字'}
              onPress={handleCopy}
              disabled={!textContent.trim()}
            />
            {Clipboard.isPasteButtonAvailable ? (
              // iOS 16 以上用系統的貼上按鈕：直接貼上，不會每次跳出「允許貼上？」
              <View style={styles.dockToolBtn}>
                <Clipboard.ClipboardPasteButton
                  style={styles.pasteControl}
                  displayMode="iconOnly"
                  cornerStyle="medium"
                  acceptedContentTypes={['plain-text']}
                  backgroundColor={AppTheme.card}
                  foregroundColor={AppTheme.accentSoft}
                  onPress={(data) => {
                    if (data.type === 'text') pasteText(data.text);
                    else Alert.alert('只能貼上文字', '剪貼簿裡是圖片，快速輸入只能貼上文字。');
                  }}
                />
                <Text style={[styles.dockToolBtnText, { color: AppTheme.accentSoft }]} accessible={false}>貼上</Text>
              </View>
            ) : (
              <DockToolButton icon="clipboard-outline" label="貼上" accessibilityLabel="貼上剪貼簿的文字" onPress={handlePasteFromClipboard} />
            )}
            <TouchableOpacity
              style={styles.sendButton}
              onPress={handleCopyToLine}
              accessibilityRole="button"
              accessibilityLabel="發送"
              accessibilityHint="複製輸入框的文字並打開 LINE"
              hitSlop={4}
            >
              <Ionicons name="send" size={19} color={AppTheme.textOnPrimary} />
              <Text style={styles.sendButtonText}>發送</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.dockedInputWrapper}>
            <ClearableTextInput
              style={styles.dockedInput}
              value={textContent}
              onChangeText={(txt) => {
                // 跟畫面上的內容一樣（例如剛按復原／下一動），不算新的輸入
                if (txt === textContentRef.current) return;
                pushUndo();
                if (!txt) partsRef.current = [];
                textContentRef.current = txt;
                setTextContent(txt);
              }}
              placeholder="預覽結果..."
              placeholderTextColor={AppTheme.textDim}
              multiline
              centerClearButton
              // 網頁版的輸入框不會自己長高：依行數決定高度（最多 5 行），手機版會自動長高
              {...(Platform.OS === 'web' ? { rows: Math.min(5, textContent.split('\n').length) } : null)}
            />
          </View>
        </View>
      </KeyboardAvoidingView>

      {showSettings && (
        <FastInputSettingsSheet
          visible={showSettings}
          onClose={() => setShowSettings(false)}
          categories={siteCategories}
          settings={layout}
          onChange={updateLayout}
          spacing={{ value: spaced, onChange: changeSpaced }}
        />
      )}
    </IosScreen>
  );
}

/** 輸入框上方的小按鈕（上面圖示、下面文字，六格一樣寬） */
function DockToolButton({ icon, label, accessibilityLabel, onPress, disabled = false }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  accessibilityLabel: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const color = disabled ? AppTheme.textDim : AppTheme.accentSoft;
  return (
    <TouchableOpacity
      style={[styles.dockToolBtn, disabled && styles.dockToolBtnDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled }}
      hitSlop={4}
    >
      <Ionicons name={icon} size={19} color={color} />
      <Text style={[styles.dockToolBtnText, { color }]} numberOfLines={1}>{label}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  bottomDockedContainer: {
    paddingHorizontal: AppTheme.layout.screenPadding,
    paddingTop: 8,
    gap: 8,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  dockToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dockToolBtn: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    height: 52,
    paddingHorizontal: 2,
    borderRadius: 12,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  dockToolBtnDisabled: {
    opacity: 0.55,
  },
  dockToolBtnText: {
    fontSize: 12,
    fontWeight: '700',
  },
  /** 系統貼上按鈕（只有圖示）：一定要給寬高才會出現 */
  pasteControl: {
    width: '100%',
    height: 28,
  },
  dockedInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingLeft: 14,
    minHeight: 44,
  },
  dockedInput: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 16,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
    // 文字很多時在框裡捲動，不會長高蓋住上面的按鈕
    maxHeight: 118,
  },
  sendButton: {
    ...AppStyles.roundAction,
    flex: 1,
    minWidth: 0,
    gap: 2,
    width: undefined,
    height: 52,
    borderRadius: 12,
    // 跟其他按鈕一樣的框線和內距，六格才會一樣寬
    borderWidth: 1,
    borderColor: AppTheme.primaryFill,
    paddingHorizontal: 2,
  },
  sendButtonText: {
    color: AppTheme.textOnPrimary,
    fontSize: 12,
    fontWeight: '800',
  },
});
