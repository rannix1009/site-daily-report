/**
 * 工地詞庫項目卡片的共用外框（快速輸入、相機回報共用，兩頁長得一樣）：
 * - 左邊 ≡ 長按拖曳排序、卡片左邊的色條
 * - 名稱右邊：新增選項框、＋、筆（修改／刪除選項）
 * - 右邊：各頁自己的寫入按鈕、眼睛（收合）、垃圾桶（刪除項目）
 * - 最下面「新增一個項目」
 * 卡片裡面的內容（選項、樓層、材料編號…）由各頁自己決定。
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useRef, useState, type ReactNode } from 'react';
import { Alert, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { siteOptionBorder, siteOptionGroup } from '@/components/site/siteOptionBorders';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  createCustomCategory, isRequiredCategory, normalizePercentItem, sortCategories, sortPercentItems, type SitePresetCategory,
} from '@/lib/sitePresets';
import type { DragRowPosition } from '@/lib/sitePresetOrder';

/** 百分比只能打數字：iPhone 用有「完成」鍵的數字鍵盤 */
const NUMBER_KEYBOARD = Platform.OS === 'ios' ? 'numbers-and-punctuation' : 'decimal-pad';

/** 刪除前確認（網頁版 Alert 沒有按鈕，改用瀏覽器的確認視窗） */
export function confirmAction(title: string, message: string, action: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onConfirm();
    return;
  }
  Alert.alert(title, message, [
    { text: '取消', style: 'cancel' },
    { text: action, style: 'destructive', onPress: onConfirm },
  ], { cancelable: true });
}

export function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}

export const SITE_PRESET_LIST_HINT = '長按左邊 ≡ 拖曳排序 · 名稱右邊可加入選項 · ＋ 右邊的筆可修改／刪除選項';

type RemovedItem = {
  catId: string;
  item: string;
  index: number;
  system: NonNullable<SitePresetCategory['itemSystems']>[number];
};

export function useSitePresetEditing({
  siteCategories,
  shownCategories,
  editable,
  onUpdateCategories,
  onToggleCategory,
  projectName,
  onSelectProject,
}: {
  siteCategories: SitePresetCategory[];
  /** 畫面上看得到的項目（照順序）；拖曳時用這個順序 */
  shownCategories: SitePresetCategory[];
  /** 可以在畫面上排序、加入／修改／刪除（不可編輯時只是普通卡片） */
  editable: boolean;
  onUpdateCategories?: (next: SitePresetCategory[]) => void;
  onToggleCategory?: (catId: string) => void;
  projectName: string;
  onSelectProject: (name: string) => void;
}) {
  /** 各項目名稱右邊「新增選項」輸入框的內容 */
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  /** 正在「修改／刪除」選項的項目（一次一個） */
  const [editingId, setEditingId] = useState<string | null>(null);
  /** 修改中的選項文字（第幾個 → 文字）；用 ref 讓「完成」和離開輸入框不會重複存 */
  const itemDraftsRef = useRef<Record<number, string>>({});
  const [, setDraftTick] = useState(0);
  /** 剛刪除的選項，可按「復原」放回去 */
  const [removed, setRemoved] = useState<RemovedItem | null>(null);
  const [newCategory, setNewCategory] = useState('');

  // ── 拖曳排序 ──
  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const rowPositions = useSharedValue<DragRowPosition[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onScroll = useAnimatedScrollHandler({ onScroll: (event) => { scrollOffset.value = event.contentOffset.y; } });

  const update = useCallback((next: SitePresetCategory[]) => onUpdateCategories?.(next), [onUpdateCategories]);

  /** 在畫面上的順序移動；沒顯示的項目留在原本的相對位置 */
  const moveCategory = useCallback((from: number, to: number) => {
    const all = sortCategories(siteCategories);
    const source = shownCategories[from];
    const target = shownCategories[to];
    if (!source || !target) return;
    const next = all.filter((c) => c.id !== source.id);
    const at = next.findIndex((c) => c.id === target.id);
    next.splice(from < to ? at + 1 : at, 0, source);
    update(next.map((c, order) => ({ ...c, order })));
  }, [shownCategories, siteCategories, update]);

  const addItem = (cat: SitePresetCategory) => {
    const raw = (drafts[cat.id] || '').trim();
    if (!raw) return;
    const percent = cat.kind === 'percent';
    const text = percent ? normalizePercentItem(raw) : raw;
    if (text === null) {
      notify('請輸入 0～100 的數字', '例如 30 或 12.5，不用打 %。');
      return;
    }
    if (cat.items.includes(text)) {
      notify('已經有這個選項', `「${cat.title}」裡已經有「${percent ? text + '%' : text}」了。`);
      return;
    }
    update(siteCategories.map((c) => c.id !== cat.id ? c : percent ? { ...c, items: sortPercentItems([...c.items, text]) } : {
      ...c, items: [...c.items, text],
      itemSystems: c.itemSystems ? [...c.items.map((_, i) => c.itemSystems?.[i] ?? null), null] : undefined,
    }));
    setDrafts((prev) => ({ ...prev, [cat.id]: '' }));
  };

  const setItemDraft = (index: number, text: string) => {
    itemDraftsRef.current = { ...itemDraftsRef.current, [index]: text };
    setDraftTick((tick) => tick + 1);
  };

  /**
   * 把修改中的文字存起來，需要時再刪掉第 removeIndex 個選項（一次寫回，不會互相蓋掉）。
   * 空白或和其他選項重複的修改不會存，並跳出說明。
   */
  const saveItems = (cat: SitePresetCategory, removeIndex?: number) => {
    const pending = itemDraftsRef.current;
    itemDraftsRef.current = {};
    setDraftTick((tick) => tick + 1);
    const items = [...cat.items];
    let problem = '';
    let renamedProject: string | null = null;
    const percent = cat.kind === 'percent';
    for (const [key, text] of Object.entries(pending)) {
      const index = Number(key);
      const original = cat.items[index];
      if (!text.trim()) { problem = '選項不能是空白的，已改回原本的文字。要刪除選項，請按右邊的垃圾桶。'; continue; }
      const value = percent ? normalizePercentItem(text) : text.trim();
      if (value === null) { problem = '請輸入 0～100 的數字（例如 30），已改回原本的 %數。'; continue; }
      if (original === undefined || value === original) continue;
      if (items.some((other, i) => i !== index && other === value)) {
        problem = `「${cat.title}」裡已經有「${value}」了，已改回原本的文字。`;
        continue;
      }
      items[index] = value;
      if (cat.role === 'project' && projectName === original) renamedProject = value;
    }
    const systems = cat.itemSystems ? cat.items.map((_, i) => cat.itemSystems?.[i] ?? null) : undefined;
    const changed = removeIndex !== undefined || items.some((item, i) => item !== cat.items[i]);
    if (changed) {
      const keep = (_: unknown, i: number) => i !== removeIndex;
      const kept = items.filter(keep);
      update(siteCategories.map((c) => c.id !== cat.id ? c : {
        // 百分比改完數字後依大小重新排好
        ...c, items: percent ? sortPercentItems(kept) : kept, itemSystems: systems?.filter(keep),
      }));
    }
    if (renamedProject) onSelectProject(renamedProject);
    if (problem) notify('沒有存這個修改', problem);
    return items;
  };

  const startEditing = (cat: SitePresetCategory) => {
    const current = editingId ? siteCategories.find((c) => c.id === editingId) : undefined;
    if (current && current.id !== cat.id) saveItems(current);
    itemDraftsRef.current = {};
    setRemoved(null);
    setEditingId(cat.id);
  };

  const finishEditing = (cat: SitePresetCategory) => {
    saveItems(cat);
    setRemoved(null);
    setEditingId(null);
  };

  /** 直接刪除，下面會出現「復原」可以放回去 */
  const removeItem = (cat: SitePresetCategory, index: number) => {
    const items = saveItems(cat, index);
    setRemoved({ catId: cat.id, item: items[index], index, system: cat.itemSystems?.[index] ?? null });
  };

  const undoRemove = (cat: SitePresetCategory) => {
    if (!removed || removed.catId !== cat.id) return;
    if (cat.items.includes(removed.item)) {
      notify('不用復原', `「${cat.title}」裡已經有「${removed.item}」了。`);
      setRemoved(null);
      return;
    }
    const at = Math.min(removed.index, cat.items.length);
    const items = [...cat.items];
    items.splice(at, 0, removed.item);
    const systems = cat.itemSystems || removed.system
      ? cat.items.map((_, i) => cat.itemSystems?.[i] ?? null) : undefined;
    systems?.splice(at, 0, removed.system ?? null);
    update(siteCategories.map((c) => c.id !== cat.id ? c : { ...c, items, itemSystems: systems }));
    setRemoved(null);
  };

  const removeCategory = (cat: SitePresetCategory) => {
    const count = cat.items.length;
    confirmAction(`刪除「${cat.title}」`,
      (count ? `裡面的 ${count} 個選項會一起刪除。` : '') + '這是全站共用的項目，快速輸入、相機回報、待辦等頁面也會一起移除。',
      '刪除', () => update(siteCategories.filter((c) => c.id !== cat.id)));
  };

  const addCategory = () => {
    const title = newCategory.trim();
    if (!title) return;
    if (siteCategories.some((c) => c.title === title)) {
      notify('已經有這個項目', `已經有「${title}」了，請換一個名稱。`);
      return;
    }
    const order = siteCategories.reduce((max, c) => Math.max(max, c.order), -1) + 1;
    update([...siteCategories, { ...createCustomCategory(title), order }]);
    setNewCategory('');
  };

  /** 這個項目現在是不是在「修改／刪除選項」畫面 */
  const isEditingItems = (cat: SitePresetCategory) =>
    editable && editingId === cat.id && (cat.kind === 'preset' || cat.kind === 'percent');

  /** 長按選項時打開修改畫面（不可編輯時沒有） */
  const editorOpener = (cat: SitePresetCategory) => (editable ? () => startEditing(cat) : undefined);

  /** ＋ 右邊的筆圖示：打開「修改／刪除」；打開中再按一次就完成 */
  const editIconBtn = (cat: SitePresetCategory, shown: boolean) => {
    const editing = editingId === cat.id;
    const empty = cat.items.length === 0 && !editing;
    return (
      <TouchableOpacity style={[styles.addBtn, editing && styles.editIconActive, empty && styles.disabled]}
        disabled={empty} onPress={() => {
          if (editing) { finishEditing(cat); return; }
          startEditing(cat);
          // 項目被收合時，順便打開才看得到修改畫面
          if (!shown && onToggleCategory) onToggleCategory(cat.id);
        }} accessibilityRole="button"
        accessibilityLabel={editing ? `完成修改${cat.title}的選項` : `修改或刪除${cat.title}的選項`}
        accessibilityState={{ disabled: empty, selected: editing }}>
        <Ionicons name={editing ? 'checkmark' : 'create-outline'} size={18}
          color={editing ? AppTheme.textOnPrimary : AppTheme.textSecondary} />
      </TouchableOpacity>
    );
  };

  /** 修改／刪除選項：每個選項一行，直接改文字，右邊垃圾桶刪除 */
  const itemEditor = (cat: SitePresetCategory) => (
    <View style={[styles.editBox, cat.color ? { borderColor: cat.color } : null]}>
      <View style={styles.editHead}>
        <Text style={styles.editTitle}>修改選項</Text>
        <Text style={styles.editHint}>點文字直接修改，按垃圾桶刪除</Text>
      </View>
      {cat.items.length === 0 && <Text style={styles.hint}>目前沒有選項，在上面的「新增選項」輸入後按 ＋ 加入</Text>}
      {cat.items.map((item, index) => (
        <View key={`${index}-${item}`} style={styles.editRow}>
          <Text style={styles.editNumber}>{index + 1}</Text>
          <TextInput style={[styles.addInput, styles.editInput]} value={itemDraftsRef.current[index] ?? item}
            onChangeText={(text) => setItemDraft(index, text)} onBlur={() => saveItems(cat)}
            onSubmitEditing={() => saveItems(cat)} returnKeyType="done" maxLength={40} selectTextOnFocus={false}
            keyboardType={cat.kind === 'percent' ? NUMBER_KEYBOARD : 'default'}
            accessibilityLabel={`修改選項 ${item}`} />
          {cat.kind === 'percent' && <Text style={styles.percentSign}>%</Text>}
          <TouchableOpacity style={styles.iconBtn} onPress={() => removeItem(cat, index)} accessibilityRole="button"
            accessibilityLabel={`刪除選項 ${item}`}>
            <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
          </TouchableOpacity>
        </View>
      ))}
      {removed?.catId === cat.id && (
        <View style={styles.undoRow}>
          <Text style={styles.undoText} numberOfLines={1}>已刪除「{removed.item}」</Text>
          <TouchableOpacity style={styles.undoBtn} onPress={() => undoRemove(cat)} accessibilityRole="button"
            accessibilityLabel={`復原 ${removed.item}`}>
            <Ionicons name="arrow-undo" size={14} color={AppTheme.accent} />
            <Text style={styles.textBtnText}>復原</Text>
          </TouchableOpacity>
        </View>
      )}
      <TouchableOpacity style={styles.editDone} onPress={() => finishEditing(cat)} accessibilityRole="button"
        accessibilityLabel={`完成修改${cat.title}的選項`}>
        <Text style={styles.editDoneText}>完成</Text>
      </TouchableOpacity>
    </View>
  );

  /**
   * 標題列：名稱、新增選項框（＋、筆）、actions（各頁的寫入按鈕）、眼睛、垃圾桶。
   * addable：要不要有新增選項框（預設：一般選項的項目才有）；removable：要不要有垃圾桶（預設：非必要項目）。
   */
  const header = (cat: SitePresetCategory, shown: boolean, actions?: ReactNode,
    options?: { addable?: boolean; removable?: boolean }) => {
    const addable = editable && (options?.addable ?? (cat.kind === 'preset' || cat.kind === 'percent'));
    const removable = editable && (options?.removable ?? !isRequiredCategory(cat));
    const draft = drafts[cat.id] || '';
    const percent = cat.kind === 'percent';
    return (
      <>
        <Text style={[styles.title, addable ? styles.titleFit : styles.titleGrow]} numberOfLines={1}>
          {cat.title}
        </Text>
        {addable && (
          <View style={styles.addBox}>
            <TextInput style={styles.addInput} value={draft} placeholder={percent ? '加入 %數' : '新增選項'}
              placeholderTextColor={AppTheme.textDim}
              onChangeText={(text) => setDrafts((prev) => ({ ...prev, [cat.id]: text }))}
              onSubmitEditing={() => addItem(cat)} submitBehavior="submit" returnKeyType="done" maxLength={percent ? 6 : 40}
              keyboardType={percent ? NUMBER_KEYBOARD : 'default'}
              accessibilityLabel={percent ? `在${cat.title}加入常用 %數` : `在${cat.title}新增選項`} />
            <TouchableOpacity style={[styles.addBtn, !draft.trim() && styles.disabled]} disabled={!draft.trim()}
              onPress={() => addItem(cat)} accessibilityRole="button" accessibilityLabel={`加入到${cat.title}`}>
              <Ionicons name="add" size={18} color={AppTheme.accent} />
            </TouchableOpacity>
            {editIconBtn(cat, shown)}
          </View>
        )}
        <View style={styles.rightActions}>
          {actions}
          {onToggleCategory && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => onToggleCategory(cat.id)}
              accessibilityRole="button" accessibilityLabel={shown ? `收合${cat.title}` : `展開${cat.title}`}>
              <Ionicons name={shown ? 'eye-outline' : 'eye-off-outline'} size={18}
                color={shown ? AppTheme.accentSoft : AppTheme.textDim} />
            </TouchableOpacity>
          )}
          {removable && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => removeCategory(cat)}
              accessibilityRole="button" accessibilityLabel={`刪除項目 ${cat.title}`}>
              <Ionicons name="trash-outline" size={17} color={AppTheme.danger} />
            </TouchableOpacity>
          )}
        </View>
      </>
    );
  };

  /** 一張項目卡片：可編輯時左邊有 ≡ 可拖曳 */
  const card = (cat: SitePresetCategory, index: number, headerContent: ReactNode, content: ReactNode) => {
    const accent = cat.color ? { borderLeftColor: cat.color } : null;
    const below = content ? <View style={styles.body}>{content}</View> : null;
    if (editable) return (
      <DraggableSettingsRow key={cat.id} index={index} count={shownCategories.length} estimatedRowHeight={110}
        positions={rowPositions} dropIndicator={dropIndicator} scrollRef={scrollRef} scrollOffset={scrollOffset}
        scrollContentHeight={contentHeight} onMove={moveCategory} onDragActiveChange={setDragging}
        moveLabel={`項目 ${cat.title}`} accessibleMove containerStyle={[styles.card, accent]}
        rowStyle={styles.headerRow} handleStyle={styles.dragHandle} below={below}>
        {headerContent}
      </DraggableSettingsRow>
    );
    return (
      <View key={cat.id} style={[styles.card, accent]}>
        <View style={styles.headerRow}>{headerContent}</View>
        {below}
      </View>
    );
  };

  /** 清單最上面的說明（可編輯時才有） */
  const listHint = editable ? <Text style={styles.listHint}>{SITE_PRESET_LIST_HINT}</Text> : null;

  /** 清單最下面的「新增一個項目」（可編輯時才有） */
  const newCategoryRow = editable ? (
    <View style={styles.newCategoryRow}>
      <TextInput style={[styles.addInput, styles.newCategoryInput]} value={newCategory} onChangeText={setNewCategory}
        placeholder="新增一個項目，例如：施工方法" placeholderTextColor={AppTheme.textDim} maxLength={20}
        onSubmitEditing={addCategory} returnKeyType="done" accessibilityLabel="新項目名稱" />
      <TouchableOpacity style={[styles.textBtn, !newCategory.trim() && styles.disabled]}
        disabled={!newCategory.trim()} onPress={addCategory} accessibilityRole="button" accessibilityLabel="新增項目">
        <Text style={styles.textBtnText}>＋ 新增項目</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  /** 放在外層 Animated.ScrollView 上，拖曳時才能自動捲動 */
  const scrollProps = {
    ref: scrollRef,
    onScroll,
    scrollEventThrottle: 16,
    scrollEnabled: !dragging,
    onContentSizeChange: (_: number, height: number) => { contentHeight.value = height; },
  };

  return { header, card, itemEditor, isEditingItems, editorOpener, listHint, newCategoryRow, scrollProps };
}

const styles = StyleSheet.create({
  /** 每個項目一張卡片，左邊的色條和它的選項同色 */
  card: { ...siteOptionGroup, borderLeftWidth: 3 },
  body: { marginTop: 2 },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, marginBottom: 2 },
  dragHandle: { width: 30, minHeight: 34, marginRight: 0, borderRadius: AppTheme.radius.sm },
  title: { fontSize: 15, fontWeight: '700', color: AppTheme.text },
  titleGrow: { flex: 1 },
  /** 有新增框時，名稱只佔自己的寬度（最多約 6 個字），讓輸入框拿剩下的空間 */
  titleFit: { flexShrink: 0, maxWidth: 96 },
  rightActions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconBtn: {
    width: 34, height: 34, borderRadius: AppTheme.radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, ...siteOptionBorder,
  },
  addBox: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 4 },
  addInput: {
    flex: 1, minWidth: 0, height: 34, borderRadius: AppTheme.radius.sm, paddingHorizontal: 8, paddingVertical: 0, fontSize: 13,
    color: AppTheme.text, backgroundColor: AppTheme.inset, ...siteOptionBorder,
  },
  addBtn: {
    width: 34, height: 34, borderRadius: AppTheme.radius.sm, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, ...siteOptionBorder,
  },
  /** 筆圖示在「修改／刪除」打開時：黃底打勾，按一下就完成 */
  editIconActive: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  disabled: { opacity: 0.45 },
  hint: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2, marginBottom: 2 },
  listHint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginBottom: 6 },
  editBox: {
    borderWidth: 1, borderColor: AppTheme.border, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.inset, padding: 8, gap: 6,
  },
  editHead: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap' },
  editTitle: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  editHint: { color: AppTheme.textMuted, fontSize: 12 },
  editRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  editNumber: { width: 18, textAlign: 'right', color: AppTheme.textDim, fontSize: 12, fontVariant: ['tabular-nums'] },
  editInput: { height: 38, fontSize: 15, backgroundColor: AppTheme.card },
  percentSign: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },
  undoRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8, paddingVertical: 4, borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
  },
  undoText: { flex: 1, color: AppTheme.textSecondary, fontSize: 12 },
  undoBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 30, paddingHorizontal: 8 },
  editDone: { ...AppStyles.primaryButton, minHeight: 40, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center' },
  editDoneText: { ...AppStyles.primaryButtonText, fontSize: 15 },
  newCategoryRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 4 },
  newCategoryInput: { height: 38 },
  /** 次要按鈕（深灰底＋灰框＋黃字），和標題列的「寫入」一樣 */
  textBtn: {
    backgroundColor: AppTheme.card, paddingHorizontal: 10, minHeight: 34, justifyContent: 'center', borderRadius: AppTheme.radius.sm,
    ...siteOptionBorder,
  },
  textBtnText: { color: AppTheme.accent, fontSize: 12, fontWeight: '700' },
});
