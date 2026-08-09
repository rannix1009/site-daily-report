/**
 * 預設值設定 Modal（相機回報／快速輸入共用）
 * A 常用偏好｜B 詞庫（改名／排序／隱藏／自訂分類）
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import type { SiteInputPrefs } from '@/lib/siteInputPrefs';
import { AppTheme } from '@/constants/app-theme';
import {
  createCustomCategory,
  getBuildingItems,
  moveCategory,
  movePresetItem,
  normalizeEmbedTypeCode,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';

function isEmbedTypeCat(c: SitePresetCategory): boolean {
  return (
    c.role === 'embedType' ||
    c.role === 'mjType' ||
    c.role === 'pmjType' ||
    c.id === 'embedType' ||
    c.id === 'mjType' ||
    c.id === 'pmjType'
  );
}

export type SitePresetsSettingsModalProps = {
  visible: boolean;
  onClose: () => void;
  onSave: (payload: {
    categories: SitePresetCategory[];
    prefs: SiteInputPrefs;
  }) => void | Promise<void>;
  initialCategories: SitePresetCategory[];
  initialPrefs: SiteInputPrefs;
};

export function SitePresetsSettingsModal({
  visible,
  onClose,
  onSave,
  initialCategories,
  initialPrefs,
}: SitePresetsSettingsModalProps) {
  const [localCats, setLocalCats] = useState<SitePresetCategory[]>([]);
  const [prefs, setPrefs] = useState<SiteInputPrefs>(initialPrefs);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [newItems, setNewItems] = useState<Record<string, string>>({});
  const [newCatTitle, setNewCatTitle] = useState('');
  const [keyboardPad, setKeyboardPad] = useState(0);
  const settingsScrollRef = useRef<ScrollView>(null);

  /** 聚焦輸入框時把內容捲到鍵盤上方，避免看不到自己打的字 */
  const scrollInputIntoView = useCallback((opts?: { y?: number; toEnd?: boolean }) => {
    const delay = Platform.OS === 'ios' ? 280 : 180;
    setTimeout(() => {
      const scroll = settingsScrollRef.current;
      if (!scroll) return;
      if (opts?.toEnd) {
        scroll.scrollToEnd({ animated: true });
        return;
      }
      if (typeof opts?.y === 'number') {
        scroll.scrollTo({ y: Math.max(0, opts.y), animated: true });
        return;
      }
      scroll.scrollToEnd({ animated: true });
    }, delay);
  }, []);

  useEffect(() => {
    if (!visible) return;
    setLocalCats(sortCategories(initialCategories).map((c) => ({ ...c, items: [...c.items] })));
    setPrefs({ ...initialPrefs });
    setExpandedId(null);
    setNewItems({});
    setNewCatTitle('');
    setKeyboardPad(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // 鍵盤高度 → ScrollView 底部留白，讓最下方輸入框也能捲上來
  useEffect(() => {
    if (!visible) return;
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const onShow = (e: { endCoordinates?: { height?: number } }) => {
      const h = e?.endCoordinates?.height ?? 0;
      setKeyboardPad(Math.max(0, Math.round(h * 0.35)));
    };
    const onHide = () => setKeyboardPad(0);
    const subShow = Keyboard.addListener(showEvent, onShow);
    const subHide = Keyboard.addListener(hideEvent, onHide);
    return () => {
      subShow.remove();
      subHide.remove();
    };
  }, [visible]);

  const buildingItems = getBuildingItems(localCats);

  const updateCat = (id: string, patch: Partial<SitePresetCategory>) => {
    setLocalCats((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const addItem = (id: string) => {
    const raw = (newItems[id] || '').trim();
    if (!raw) return;
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        // MJ / PMJ 各自獨立：只寫入代碼本體，不帶前綴
        const text = isEmbedTypeCat(c) ? normalizeEmbedTypeCode(raw) : raw;
        if (!text || c.items.includes(text)) return c;
        return { ...c, items: [...c.items, text] };
      })
    );
    setNewItems((prev) => ({ ...prev, [id]: '' }));
  };

  const removeItem = (id: string, idx: number) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== id) return c;
        const removed = c.items[idx];
        if (c.role === 'building' && removed) {
          setPrefs((p) => (p.preferredBuilding === removed ? { ...p, preferredBuilding: '' } : p));
        }
        return { ...c, items: c.items.filter((_, i) => i !== idx) };
      })
    );
  };

  /** 編輯子項目文字（即時寫入列表） */
  const updateItem = (catId: string, idx: number, text: string) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== catId) return c;
        if (c.items[idx] === text) return c;
        return { ...c, items: c.items.map((it, i) => (i === idx ? text : it)) };
      })
    );
  };

  /** 埋件分類 placeholder 提示獨立清單 */
  const itemPlaceholderFor = (cat: SitePresetCategory) => {
    if (cat.role === 'mjType' || cat.id === 'mjType') return '代碼（如 01、80A，勿含 MJ-）';
    if (cat.role === 'pmjType' || cat.id === 'pmjType') return '代碼（如 01、80A，勿含 PMJ-）';
    return '選項名稱';
  };

  /**
   * 失焦／完成編輯時：
   * - 去掉前後空白
   * - 空白則刪除該選項
   * - 與同分類其他選項重複則刪除此列（保留較早那筆）
   * - 若改到目前預設棟別名稱則同步 prefs
   */
  const commitItemEdit = (catId: string, idx: number) => {
    const cat = localCats.find((c) => c.id === catId);
    if (!cat || idx < 0 || idx >= cat.items.length) return;
    const oldVal = cat.items[idx];
    let raw = (oldVal || '').trim();
    if (isEmbedTypeCat(cat)) {
      raw = normalizeEmbedTypeCode(raw);
    }

    if (!raw) {
      if (cat.role === 'building' && prefs.preferredBuilding === oldVal) {
        setPrefs((p) => ({ ...p, preferredBuilding: '' }));
      }
      setLocalCats((prev) =>
        prev.map((c) => (c.id === catId ? { ...c, items: c.items.filter((_, i) => i !== idx) } : c))
      );
      return;
    }

    const dupIdx = cat.items.findIndex((it, i) => i !== idx && it.trim() === raw);
    if (dupIdx >= 0) {
      if (cat.role === 'building' && (prefs.preferredBuilding === oldVal || prefs.preferredBuilding === raw)) {
        setPrefs((p) => ({ ...p, preferredBuilding: raw }));
      }
      setLocalCats((prev) =>
        prev.map((c) => (c.id === catId ? { ...c, items: c.items.filter((_, i) => i !== idx) } : c))
      );
      return;
    }

    if (raw !== oldVal) {
      if (cat.role === 'building' && prefs.preferredBuilding === oldVal) {
        setPrefs((p) => ({ ...p, preferredBuilding: raw }));
      }
      setLocalCats((prev) =>
        prev.map((c) =>
          c.id === catId ? { ...c, items: c.items.map((it, i) => (i === idx ? raw : it)) } : c
        )
      );
    }
  };

  const handleMove = (index: number, dir: -1 | 1) => {
    setLocalCats((prev) => moveCategory(prev, index, dir));
  };

  const handleMoveItem = (catId: string, itemIndex: number, dir: -1 | 1) => {
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== catId) return c;
        return { ...c, items: movePresetItem(c.items, itemIndex, dir) };
      })
    );
  };

  const handleDeleteCat = (cat: SitePresetCategory) => {
    if (cat.system) {
      Alert.alert('系統分類', '系統分類不可刪除。顯示／收合請在「快速輸入」各標題右側操作。');
      return;
    }
    Alert.alert('刪除分類', `確定刪除「${cat.title}」與其中所有選項？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => setLocalCats((prev) => prev.filter((c) => c.id !== cat.id)),
      },
    ]);
  };

  const handleAddCustom = () => {
    const title = newCatTitle.trim();
    if (!title) {
      Alert.alert('請輸入分類名稱', '例如：施工方法、方位');
      return;
    }
    const cat = createCustomCategory(title);
    setLocalCats((prev) => sortCategories([...prev, cat]));
    setNewCatTitle('');
    setExpandedId(cat.id);
  };

  const handleSave = async () => {
    Keyboard.dismiss();
    const projectName = prefs.projectName.trim() || '雙星';
    let preferredBuilding = prefs.preferredBuilding;
    // 儲存時用完整 localCats 取棟別清單（含已隱藏），避免偏好被誤清
    const buildingCat = localCats.find((c) => c.role === 'building');
    const buildingList = buildingCat?.items ?? [];
    if (preferredBuilding && !buildingList.includes(preferredBuilding)) preferredBuilding = '';
    let defaultFloor = (prefs.defaultFloor || '').replace(/\D/g, '');
    if (defaultFloor) {
      defaultFloor = String(Math.min(50, Math.max(1, parseInt(defaultFloor, 10))));
    }
    // 深拷貝並正規化 visible，確保隱藏狀態一定寫入
    const categoriesToSave = sortCategories(localCats).map((c) => ({
      ...c,
      items: [...c.items],
      visible: c.visible === false ? false : true,
    }));
    try {
      await Promise.resolve(
        onSave({
          categories: categoriesToSave,
          prefs: {
            projectName,
            preferredBuilding,
            rememberLastFloor: prefs.rememberLastFloor,
            defaultFloor,
          },
        })
      );
      onClose();
    } catch (e) {
      console.log('設定儲存失敗', e);
      Alert.alert('儲存失敗', '請重試一次');
    }
  };

  const sorted = sortCategories(localCats);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
      statusBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.settingsKeyboardRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.settingsModalCard}>
            <View style={styles.settingsModalHeader}>
              <Text style={styles.modalTitle}>預設值設定</Text>
              <TouchableOpacity onPress={onClose} style={{ padding: 4 }} accessibilityLabel="關閉">
                <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>

            <ScrollView
              ref={settingsScrollRef}
              style={styles.settingsModalBody}
              contentContainerStyle={styles.settingsModalBodyContent}
              showsVerticalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="interactive"
              nestedScrollEnabled
            >
              <Text style={styles.settingsSectionLabel}>常用偏好</Text>
              <Text style={styles.settingsSectionHint}>開頁時帶入（有未完成草稿時仍以草稿為準）</Text>

              <Text style={styles.settingsFieldLabel}>預設專案名稱</Text>
              <TextInput
                style={styles.settingsInput}
                value={prefs.projectName}
                onChangeText={(v) => setPrefs((p) => ({ ...p, projectName: v }))}
                placeholder="例如：雙星"
                placeholderTextColor={AppTheme.textMuted}
                returnKeyType="done"
                onFocus={() => scrollInputIntoView({ y: 0 })}
              />

              <Text style={styles.settingsFieldLabel}>預設棟別</Text>
              <View style={styles.settingsChipRow}>
                <TouchableOpacity
                  style={[styles.settingsChip, !prefs.preferredBuilding && styles.settingsChipActive]}
                  onPress={() => setPrefs((p) => ({ ...p, preferredBuilding: '' }))}
                >
                  <Text
                    style={[
                      styles.settingsChipText,
                      !prefs.preferredBuilding && styles.settingsChipTextActive,
                    ]}
                  >
                    不指定
                  </Text>
                </TouchableOpacity>
                {buildingItems.map((b) => {
                  const active = prefs.preferredBuilding === b;
                  return (
                    <TouchableOpacity
                      key={b}
                      style={[styles.settingsChip, active && styles.settingsChipActive]}
                      onPress={() => setPrefs((p) => ({ ...p, preferredBuilding: b }))}
                    >
                      <Text style={[styles.settingsChipText, active && styles.settingsChipTextActive]}>
                        {b}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {buildingItems.length === 0 && (
                <Text style={styles.settingsEmptyHint}>請先在下方「棟別」詞庫新增選項</Text>
              )}

              <Text style={styles.settingsFieldLabel}>樓層偏好</Text>
              <TouchableOpacity
                style={styles.settingsToggleRow}
                onPress={() => setPrefs((p) => ({ ...p, rememberLastFloor: !p.rememberLastFloor }))}
                activeOpacity={0.75}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.settingsToggleTitle}>記住上次樓層</Text>
                  <Text style={styles.settingsToggleSub}>關閉後改用下方固定預設樓層</Text>
                </View>
                <View style={[styles.settingsSwitch, prefs.rememberLastFloor && styles.settingsSwitchOn]}>
                  <View
                    style={[
                      styles.settingsSwitchKnob,
                      prefs.rememberLastFloor && styles.settingsSwitchKnobOn,
                    ]}
                  />
                </View>
              </TouchableOpacity>

              {!prefs.rememberLastFloor && (
                <>
                  <Text style={styles.settingsFieldLabel}>固定預設樓層（1–50）</Text>
                  <TextInput
                    style={styles.settingsInput}
                    value={prefs.defaultFloor}
                    onChangeText={(v) =>
                      setPrefs((p) => ({ ...p, defaultFloor: v.replace(/\D/g, '') }))
                    }
                    placeholder="例如：12"
                    placeholderTextColor={AppTheme.textMuted}
                    keyboardType="number-pad"
                    returnKeyType="done"
                    onFocus={() => scrollInputIntoView({ y: 180 })}
                  />
                </>
              )}

              <Text style={[styles.settingsSectionLabel, { marginTop: 22 }]}>工地詞庫（全站共用）</Text>
              <Text style={styles.settingsSectionHint}>
                可改名、排序、增刪選項。顯示／收合請在「快速輸入」標題列操作。系統分類不可刪。
              </Text>

              {sorted.map((cat, index) => {
                const canMoveUp = index > 0;
                const canMoveDown = index < sorted.length - 1;

                if (cat.kind === 'floor' || cat.kind === 'materialCode') {
                  return (
                    <View key={cat.id} style={styles.settingsGroupBlock}>
                      <View style={styles.settingsGroupRow}>
                        <View style={styles.settingsOrderCol}>
                          <TouchableOpacity
                            style={[
                              styles.settingsOrderBtn,
                              !canMoveUp && styles.settingsOrderBtnDisabled,
                            ]}
                            onPress={() => canMoveUp && handleMove(index, -1)}
                            disabled={!canMoveUp}
                            accessibilityLabel="分類上移"
                          >
                            <Ionicons
                              name="chevron-up"
                              size={20}
                              color={canMoveUp ? AppTheme.accentSoft : AppTheme.border}
                            />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[
                              styles.settingsOrderBtn,
                              !canMoveDown && styles.settingsOrderBtnDisabled,
                            ]}
                            onPress={() => canMoveDown && handleMove(index, 1)}
                            disabled={!canMoveDown}
                            accessibilityLabel="分類下移"
                          >
                            <Ionicons
                              name="chevron-down"
                              size={20}
                              color={canMoveDown ? AppTheme.accentSoft : AppTheme.border}
                            />
                          </TouchableOpacity>
                        </View>
                        <View style={{ flex: 1 }}>
                          <TextInput
                            style={styles.settingsTitleInput}
                            value={cat.title}
                            onChangeText={(t) => updateCat(cat.id, { title: t })}
                            placeholder="分類名稱"
                            placeholderTextColor={AppTheme.textMuted}
                            onFocus={() => scrollInputIntoView()}
                          />
                          <Text style={styles.settingsGroupCount}>
                            {cat.kind === 'floor' ? '樓層控件' : '材料編號控件'} · 系統 · 顯示／隱藏請在標題列操作
                          </Text>
                        </View>
                      </View>
                    </View>
                  );
                }

                const isExpanded = expandedId === cat.id;
                return (
                  <View key={cat.id} style={styles.settingsGroupBlock}>
                    <View style={styles.settingsGroupRow}>
                      <View style={styles.settingsOrderCol}>
                        <TouchableOpacity
                          style={[
                            styles.settingsOrderBtn,
                            !canMoveUp && styles.settingsOrderBtnDisabled,
                          ]}
                          onPress={() => canMoveUp && handleMove(index, -1)}
                          disabled={!canMoveUp}
                          accessibilityLabel="分類上移"
                        >
                          <Ionicons
                            name="chevron-up"
                            size={20}
                            color={canMoveUp ? AppTheme.accentSoft : AppTheme.border}
                          />
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.settingsOrderBtn,
                            !canMoveDown && styles.settingsOrderBtnDisabled,
                          ]}
                          onPress={() => canMoveDown && handleMove(index, 1)}
                          disabled={!canMoveDown}
                          accessibilityLabel="分類下移"
                        >
                          <Ionicons
                            name="chevron-down"
                            size={20}
                            color={canMoveDown ? AppTheme.accentSoft : AppTheme.border}
                          />
                        </TouchableOpacity>
                      </View>
                      <View style={{ flex: 1 }}>
                        <TextInput
                          style={styles.settingsTitleInput}
                          value={cat.title}
                          onChangeText={(t) => updateCat(cat.id, { title: t })}
                          placeholder="分類名稱"
                          placeholderTextColor={AppTheme.textMuted}
                          onFocus={() => {
                            setExpandedId(cat.id);
                            scrollInputIntoView();
                          }}
                        />
                        <Text style={styles.settingsGroupCount}>
                          {cat.items.length} 個選項
                          {cat.system ? ' · 系統' : ' · 自訂'}
                          {cat.visible === false ? ' · 主畫面已收合' : ''}
                        </Text>
                      </View>
                      {!cat.system && (
                        <TouchableOpacity
                          onPress={() => handleDeleteCat(cat)}
                          style={styles.settingsIconBtn}
                        >
                          <Ionicons name="trash-outline" size={20} color={AppTheme.danger} />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => setExpandedId(isExpanded ? null : cat.id)}
                        style={styles.settingsIconBtn}
                      >
                        <Ionicons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color={AppTheme.textMuted}
                        />
                      </TouchableOpacity>
                    </View>

                    {isExpanded && (
                      <View style={styles.settingsGroupBody}>
                        {cat.items.map((item, idx) => {
                          const itemCanUp = idx > 0;
                          const itemCanDown = idx < cat.items.length - 1;
                          return (
                            <View key={`${cat.id}_item_${idx}`} style={styles.settingsItemRow}>
                              <View style={styles.settingsItemOrderCol}>
                                <TouchableOpacity
                                  style={[
                                    styles.settingsItemOrderBtn,
                                    !itemCanUp && styles.settingsOrderBtnDisabled,
                                  ]}
                                  onPress={() => itemCanUp && handleMoveItem(cat.id, idx, -1)}
                                  disabled={!itemCanUp}
                                  accessibilityLabel={`${item || '選項'} 上移`}
                                >
                                  <Ionicons
                                    name="chevron-up"
                                    size={16}
                                    color={itemCanUp ? AppTheme.accentSoft : AppTheme.border}
                                  />
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[
                                    styles.settingsItemOrderBtn,
                                    !itemCanDown && styles.settingsOrderBtnDisabled,
                                  ]}
                                  onPress={() => itemCanDown && handleMoveItem(cat.id, idx, 1)}
                                  disabled={!itemCanDown}
                                  accessibilityLabel={`${item || '選項'} 下移`}
                                >
                                  <Ionicons
                                    name="chevron-down"
                                    size={16}
                                    color={itemCanDown ? AppTheme.accentSoft : AppTheme.border}
                                  />
                                </TouchableOpacity>
                              </View>
                              <TextInput
                                style={styles.settingsItemInput}
                                value={item}
                                onChangeText={(t) => updateItem(cat.id, idx, t)}
                                onBlur={() => commitItemEdit(cat.id, idx)}
                                onSubmitEditing={() => {
                                  Keyboard.dismiss();
                                  commitItemEdit(cat.id, idx);
                                }}
                                placeholder={itemPlaceholderFor(cat)}
                                placeholderTextColor={AppTheme.textMuted}
                                returnKeyType="done"
                                onFocus={() => scrollInputIntoView()}
                                accessibilityLabel={`編輯選項 ${item || ''}`}
                                autoCapitalize={isEmbedTypeCat(cat) ? 'characters' : 'sentences'}
                              />
                              <TouchableOpacity
                                onPress={() => removeItem(cat.id, idx)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={styles.settingsIconBtn}
                                accessibilityLabel={`刪除 ${item || '選項'}`}
                              >
                                <Ionicons name="close-circle" size={20} color={AppTheme.danger} />
                              </TouchableOpacity>
                            </View>
                          );
                        })}
                        {cat.items.length === 0 && (
                          <Text style={styles.settingsEmptyHint}>還沒有選項，新增一個吧</Text>
                        )}
                        <View style={styles.settingsAddRow}>
                          <TextInput
                            style={[styles.settingsInput, { flex: 1, marginBottom: 0 }]}
                            value={newItems[cat.id] || ''}
                            onChangeText={(val) =>
                              setNewItems((prev) => ({ ...prev, [cat.id]: val }))
                            }
                            placeholder={
                              isEmbedTypeCat(cat)
                                ? `新增${cat.title.replace(/\s*埋件編號\s*$/, '')}代碼`
                                : `新增${cat.title}選項`
                            }
                            placeholderTextColor={AppTheme.textMuted}
                            onSubmitEditing={() => addItem(cat.id)}
                            returnKeyType="done"
                            onFocus={() => scrollInputIntoView({ toEnd: true })}
                            autoCapitalize={isEmbedTypeCat(cat) ? 'characters' : 'sentences'}
                          />
                          <TouchableOpacity
                            style={styles.settingsAddBtn}
                            onPress={() => addItem(cat.id)}
                          >
                            <Ionicons name="add" size={22} color={AppTheme.white} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    )}
                  </View>
                );
              })}

              <View style={styles.settingsAddCatBox}>
                <Text style={styles.settingsFieldLabel}>新增自訂分類</Text>
                <View style={styles.settingsAddRow}>
                  <TextInput
                    style={[styles.settingsInput, { flex: 1, marginBottom: 0 }]}
                    value={newCatTitle}
                    onChangeText={setNewCatTitle}
                    placeholder="例如：方位、施工方法"
                    placeholderTextColor={AppTheme.textMuted}
                    returnKeyType="done"
                    onSubmitEditing={handleAddCustom}
                    onFocus={() => scrollInputIntoView({ toEnd: true })}
                  />
                  <TouchableOpacity style={styles.settingsAddBtn} onPress={handleAddCustom}>
                    <Ionicons name="add" size={22} color={AppTheme.white} />
                  </TouchableOpacity>
                </View>
              </View>
              {/* 鍵盤彈出時保留可捲動空間，讓底部輸入框能捲到可見區 */}
              <View style={{ height: 120 + keyboardPad }} />
            </ScrollView>

            <View style={styles.settingsModalFooter}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={onClose}>
                <Text style={styles.modalCancelBtnText}>取消</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.modalSaveBtn} onPress={handleSave}>
                <Text style={styles.modalSaveBtnText}>完成</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  settingsKeyboardRoot: {
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(12, 8, 5, 0.78)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
    paddingTop: Platform.OS === 'ios' ? 56 : 40,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text },

  settingsModalCard: {
    backgroundColor: AppTheme.surface,
    borderRadius: 16,
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(196, 152, 104, 0.28)',
    overflow: 'hidden',
  },
  settingsModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  settingsModalBody: {
    paddingHorizontal: 18,
    paddingTop: 8,
    flexGrow: 0,
    flexShrink: 1,
  },
  settingsModalBodyContent: {
    paddingBottom: 8,
    flexGrow: 1,
  },
  settingsModalFooter: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  settingsSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    marginTop: 14,
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  settingsSectionHint: {
    fontSize: 12,
    color: AppTheme.textMuted,
    marginBottom: 10,
    lineHeight: 17,
  },
  settingsFieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textSecondary,
    marginTop: 12,
    marginBottom: 8,
  },
  settingsInput: {
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: AppTheme.border,
    marginBottom: 4,
  },
  settingsChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  settingsChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  settingsChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentStrong,
  },
  settingsChipText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  settingsChipTextActive: { color: AppTheme.white },
  settingsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: AppTheme.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  settingsToggleTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  settingsToggleSub: { color: AppTheme.textMuted, fontSize: 12, marginTop: 3 },
  settingsSwitch: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: AppTheme.border,
    padding: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  settingsSwitchOn: { backgroundColor: AppTheme.accentStrong, justifyContent: 'flex-end' },
  settingsSwitchKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: AppTheme.textSecondary,
  },
  settingsSwitchKnobOn: {
    backgroundColor: AppTheme.white,
  },
  settingsGroupBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  settingsGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
  },
  settingsGroupCount: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2 },
  settingsOrderCol: {
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  settingsOrderBtn: {
    width: 32,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(224, 178, 122, 0.12)',
  },
  settingsOrderBtnDisabled: {
    backgroundColor: 'transparent',
    opacity: 0.55,
  },
  settingsTitleInput: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  settingsIconBtn: { padding: 6 },
  settingsAddCatBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    backgroundColor: AppTheme.bg,
  },
  settingsGroupBody: { paddingBottom: 14, paddingLeft: 2 },
  settingsItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(74, 56, 44, 0.7)',
    gap: 4,
  },
  settingsItemOrderCol: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  settingsItemOrderBtn: {
    width: 28,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsItemInput: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginRight: 4,
    borderRadius: 8,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  settingsEmptyHint: { color: AppTheme.textMuted, fontSize: 13, paddingVertical: 8 },
  settingsAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 },
  settingsAddBtn: {
    backgroundColor: AppTheme.accentStrong,
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalCancelBtn: {
    flex: 1,
    backgroundColor: AppTheme.border,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelBtnText: { color: AppTheme.textSecondary, fontSize: 16, fontWeight: '700' },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: AppTheme.accentStrong,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveBtnText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
});
