import { siteOptionBorder } from '@/components/site/siteOptionBorders';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
/**
 * 快速輸入：支援【相機標註】共用詞庫、表單自訂詞庫的預設值設定系統
 * 底部列為防呆預覽 + 複製／傳 LINE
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
import { SitePresetsSettingsModal } from '@/components/site/SitePresetsSettingsModal';
import { FastInputPanel } from '@/components/FastInputPanel';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { useLocalToday } from '@/hooks/use-local-today';
import { AppTheme } from '@/constants/app-theme';
import {
  PROJECT_NAME_KEY,
  loadSiteInputPrefs,
  type SiteInputPrefs,
} from '@/lib/siteInputPrefs';
import {
  loadSitePresets,
  saveSitePresets,
  type SitePresetCategory,
} from '@/lib/sitePresets';

const FAST_INPUT_DRAFT_KEY = 'fastInputDraft_v1';

type FastInputDraft = {
  reportDate?: string;
  textContent?: string;
};

export default function FastInputScreen() {
  const bottomInset = useIosBottomInset(8);
  const dockPadding = useInputBottomPadding(Math.max(bottomInset, 12));
  const today = useLocalToday();
  const [reportDate, setReportDate] = useState(today);
  useFocusEffect(useCallback(() => { setReportDate(today); }, [today]));
  const [projectName, setProjectName] = useState('未知');
  const [textContent, setTextContent] = useState('');
  
  // Settings
  const [rememberLastFloor, setRememberLastFloor] = useState(true);
  const [defaultFloor, setDefaultFloor] = useState('12');
  
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const hydratedRef = useRef(false);

  const undoStackRef = useRef<string[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const applyingUndoRef = useRef(false);
  const textContentRef = useRef('');

  useEffect(() => {
    textContentRef.current = textContent;
  }, [textContent]);

  const pushUndo = useCallback(() => {
    if (applyingUndoRef.current) return;
    const s = textContentRef.current;
    const last = undoStackRef.current[undoStackRef.current.length - 1];
    if (last === s) return;
    undoStackRef.current = [...undoStackRef.current.slice(-29), s];
    setCanUndo(true);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);

    applyingUndoRef.current = true;
    setTextContent(prev);
    requestAnimationFrame(() => {
      applyingUndoRef.current = false;
    });
  }, []);

  // Load preferences
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cats, prefs, draftRaw] = await Promise.all([
          loadSitePresets(),
          loadSiteInputPrefs(),
          AsyncStorage.getItem(FAST_INPUT_DRAFT_KEY),
        ]);
        if (cancelled) return;
        setSiteCategories(cats);
        setProjectName(prefs.projectName);
        setRememberLastFloor(prefs.rememberLastFloor);
        setDefaultFloor(prefs.defaultFloor || '12');
        if (draftRaw) {
          const draft = JSON.parse(draftRaw) as FastInputDraft;
          if (!draft || typeof draft !== 'object' || Array.isArray(draft) || typeof draft.textContent !== 'string') {
            throw new Error('快速輸入草稿格式無法辨識');
          }
          if (typeof draft.textContent === 'string') setTextContent(draft.textContent);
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
      const draft: FastInputDraft = { reportDate, textContent };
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

  /** 埋件代碼加入／刪除等：即時更新並持久化（MJ / PMJ 清單互不影響） */
  const handleUpdateCategories = useCallback((next: SitePresetCategory[]) => {
    setSiteCategories(next);
    saveSitePresets(next).catch((e) => console.log('save embed codes fail', e));
  }, []);

  const handleAppend = useCallback((phrase: string) => {
    const p = phrase.trim();
    if (!p) return;
    if (!applyingUndoRef.current) pushUndo();
    setTextContent((prev) => (prev ? prev + ' ' + p : p));
  }, [pushUndo]);

  const handleCopyToLine = async () => {
    const body = textContent.trim();
    if (!body) {
      Alert.alert('提示', '請先點選按鈕或輸入內容');
      return;
    }
    const full = [`【${reportDate}】${projectName}`, body].filter(Boolean).join('\n');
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

  const handleSaveSettings = async ({
    categories,
    prefs,
  }: {
    categories: SitePresetCategory[];
    prefs: SiteInputPrefs;
  }) => {
    const applied = categories.map((c) => ({
      ...c,
      items: [...c.items],
      visible: c.visible === false ? false : true,
    }));
    await saveSitePresets(applied);
    setSiteCategories(applied);

    setProjectName(prefs.projectName);
    setRememberLastFloor(prefs.rememberLastFloor);
    setDefaultFloor(prefs.defaultFloor || '12');
    setShowSettingsModal(false);
  };

  return (
    <IosScreen>
      <IosNavBar
        title="快速輸入"
        right={
          <IosNavIconButton
            accessibilityLabel="設定預設值"
            onPress={() => setShowSettingsModal(true)}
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
        defaultFloor={defaultFloor}
        rememberLastFloor={rememberLastFloor}
      />

        <View style={[styles.bottomDockedContainer, { paddingBottom: dockPadding }]}>
          <View style={styles.dockedInputWrapper}>
            <ClearableTextInput
              style={styles.dockedInput}
              value={textContent}
              onChangeText={(txt) => {
                if (!applyingUndoRef.current) pushUndo();
                setTextContent(txt);
              }}
              placeholder="預覽結果..."
              placeholderTextColor={AppTheme.textDim}
              multiline
            />
          </View>
          <TouchableOpacity
            style={styles.newlineDockBtn}
            onPress={() => {
              pushUndo();
              setTextContent((prev) => `${prev}\n`);
            }}
            accessibilityLabel="換行"
          >
            <Ionicons name="return-down-back" size={20} color={AppTheme.accentSoft} />
            <Text style={styles.newlineDockBtnText}>換行</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.undoDockBtn, !canUndo && styles.undoDockBtnDisabled]}
            onPress={handleUndo}
            disabled={!canUndo}
            accessibilityLabel="復原上一步"
          >
            <Ionicons name="arrow-undo" size={22} color={canUndo ? AppTheme.accentSoft : AppTheme.textDim} />
            <Text style={[styles.undoDockBtnText, !canUndo && { color: AppTheme.textDim }]}>復原</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.sendButton} onPress={handleCopyToLine} accessibilityLabel="複製並跳轉 LINE">
            <Ionicons name="paper-plane" size={22} color={AppTheme.textOnPrimary} style={{ marginLeft: 3 }} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {showSettingsModal && (
        <SitePresetsSettingsModal
          visible={showSettingsModal}
          onClose={() => setShowSettingsModal(false)}
          initialCategories={siteCategories}
          initialPrefs={{
            projectName,
            preferredBuilding: '',
            rememberLastFloor,
            defaultFloor,
          }}
          onSave={handleSaveSettings}
        />
      )}
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  bottomDockedContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingTop: 10,
    gap: 8,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  newlineDockBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
    ...siteOptionBorder,
  },
  newlineDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  undoDockBtn: {
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 48,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
    ...siteOptionBorder,
  },
  undoDockBtnDisabled: {
    opacity: 0.55,
  },
  undoDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  dockedInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 14,
    minHeight: 44,
    maxHeight: 120,
  },
  dockedInput: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 16,
    paddingVertical: 10,
    paddingTop: Platform.OS === 'ios' ? 12 : 10,
  },
  sendButton: {
    backgroundColor: AppTheme.primaryFill,
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    ...siteOptionBorder,
    borderColor: AppTheme.primaryFill,
  },
});
