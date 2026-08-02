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
import {
  createCustomCategory,
  getBuildingItems,
  moveCategory,
  movePresetItem,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';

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
    const text = (newItems[id] || '').trim();
    if (!text) return;
    setLocalCats((prev) =>
      prev.map((c) => {
        if (c.id !== id || c.items.includes(text)) return c;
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
    const raw = (oldVal || '').trim();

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
                <Ionicons name="close" size={24} color="#c4b0a0" />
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
                placeholderTextColor="#9a8778"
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
                    placeholderTextColor="#9a8778"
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
                              color={canMoveUp ? '#e0b27a' : '#5a4a3c'}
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
                              color={canMoveDown ? '#e0b27a' : '#5a4a3c'}
                            />
                          </TouchableOpacity>
                        </View>
                        <View style={{ flex: 1 }}>
                          <TextInput
                            style={styles.settingsTitleInput}
                            value={cat.title}
                            onChangeText={(t) => updateCat(cat.id, { title: t })}
                            placeholder="分類名稱"
                            placeholderTextColor="#9a8778"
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
                            color={canMoveUp ? '#e0b27a' : '#5a4a3c'}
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
                            color={canMoveDown ? '#e0b27a' : '#5a4a3c'}
                          />
                        </TouchableOpacity>
                      </View>
                      <View style={{ flex: 1 }}>
                        <TextInput
                          style={styles.settingsTitleInput}
                          value={cat.title}
                          onChangeText={(t) => updateCat(cat.id, { title: t })}
                          placeholder="分類名稱"
                          placeholderTextColor="#9a8778"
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
                          <Ionicons name="trash-outline" size={20} color="#c46b5a" />
                        </TouchableOpacity>
                      )}
                      <TouchableOpacity
                        onPress={() => setExpandedId(isExpanded ? null : cat.id)}
                        style={styles.settingsIconBtn}
                      >
                        <Ionicons
                          name={isExpanded ? 'chevron-up' : 'chevron-down'}
                          size={20}
                          color="#9a8778"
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
                                    color={itemCanUp ? '#e0b27a' : '#5a4a3c'}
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
                                    color={itemCanDown ? '#e0b27a' : '#5a4a3c'}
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
                                placeholder="選項名稱"
                                placeholderTextColor="#9a8778"
                                returnKeyType="done"
                                onFocus={() => scrollInputIntoView()}
                                accessibilityLabel={`編輯選項 ${item || ''}`}
                              />
                              <TouchableOpacity
                                onPress={() => removeItem(cat.id, idx)}
                                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                style={styles.settingsIconBtn}
                                accessibilityLabel={`刪除 ${item || '選項'}`}
                              >
                                <Ionicons name="close-circle" size={20} color="#c46b5a" />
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
                            placeholder={`新增${cat.title}選項`}
                            placeholderTextColor="#9a8778"
                            onSubmitEditing={() => addItem(cat.id)}
                            returnKeyType="done"
                            onFocus={() => scrollInputIntoView({ toEnd: true })}
                          />
                          <TouchableOpacity
                            style={styles.settingsAddBtn}
                            onPress={() => addItem(cat.id)}
                          >
                            <Ionicons name="add" size={22} color="#fff" />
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
                    placeholderTextColor="#9a8778"
                    returnKeyType="done"
                    onSubmitEditing={handleAddCustom}
                    onFocus={() => scrollInputIntoView({ toEnd: true })}
                  />
                  <TouchableOpacity style={styles.settingsAddBtn} onPress={handleAddCustom}>
                    <Ionicons name="add" size={22} color="#fff" />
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
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#f7f0e8' },

  settingsModalCard: {
    backgroundColor: '#221912',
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
    borderBottomColor: '#4a382c',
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
    borderTopColor: '#4a382c',
  },
  settingsSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: '#e0b27a',
    marginTop: 14,
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  settingsSectionHint: {
    fontSize: 12,
    color: '#9a8778',
    marginBottom: 10,
    lineHeight: 17,
  },
  settingsFieldLabel: {
    fontSize: 12,
    fontWeight: '600',
    color: '#c4b0a0',
    marginTop: 12,
    marginBottom: 8,
  },
  settingsInput: {
    backgroundColor: '#17110d',
    color: '#f7f0e8',
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: '#4a382c',
    marginBottom: 4,
  },
  settingsChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  settingsChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: '#17110d',
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  settingsChipActive: {
    backgroundColor: '#a8733d',
    borderColor: '#a8733d',
  },
  settingsChipText: { color: '#c4b0a0', fontSize: 14, fontWeight: '600' },
  settingsChipTextActive: { color: '#fff' },
  settingsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#17110d',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  settingsToggleTitle: { color: '#f7f0e8', fontSize: 15, fontWeight: '600' },
  settingsToggleSub: { color: '#9a8778', fontSize: 12, marginTop: 3 },
  settingsSwitch: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#4a382c',
    padding: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  settingsSwitchOn: { backgroundColor: '#a8733d', justifyContent: 'flex-end' },
  settingsSwitchKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#c4b0a0',
  },
  settingsSwitchKnobOn: {
    backgroundColor: '#fff',
  },
  settingsGroupBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#4a382c',
  },
  settingsGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
  },
  settingsGroupCount: { color: '#9a8778', fontSize: 12, marginTop: 2 },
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
    color: '#f7f0e8',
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
    borderColor: '#4a382c',
    borderStyle: 'dashed',
    backgroundColor: '#17110d',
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
    color: '#f7f0e8',
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginRight: 4,
    borderRadius: 8,
    backgroundColor: '#17110d',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: '#4a382c',
  },
  settingsEmptyHint: { color: '#9a8778', fontSize: 13, paddingVertical: 8 },
  settingsAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 },
  settingsAddBtn: {
    backgroundColor: '#a8733d',
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalCancelBtn: {
    flex: 1,
    backgroundColor: '#4a382c',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelBtnText: { color: '#c4b0a0', fontSize: 16, fontWeight: '700' },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: '#a8733d',
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveBtnText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
