import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import { useFocusEffect } from '@react-navigation/native';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Dimensions,
  FlatList,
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
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import {
  loadSitePresets,
  saveSitePresets,
  sortCategories,
  type SitePresetCategory,
} from '@/lib/sitePresets';

const SCREEN_W = Dimensions.get('window').width;

const TODO_STORAGE_KEY = 'constructionTodos';
const DEFAULT_SETTINGS_KEY = 'todoDefaultSettings';
const FLOOR_PRESETS_KEY = 'todoFloorPresets';
const CUSTOM_GROUPS_KEY = 'todoCustomPresetGroups';

type Priority = 'high' | 'medium' | 'low';
type CategoryKey = 'progress' | 'safety' | 'material' | 'manpower' | 'other';

type Todo = {
  id: string;
  text: string;
  priority: Priority;
  category: CategoryKey;
  dueDate: string | null; // YYYY-MM-DD
  floor: string;
  customValues: { [groupId: string]: string }; // 自訂類別 → 選中的選項
  completed: boolean;
  createdAt: number;
};

type DefaultSettings = {
  priority: Priority;
  category: CategoryKey;
};

// 自訂類別：使用者可以自己建立像「區域」「常用材料」這樣的類別，每個類別有自己的一組選項
type CustomPresetGroup = {
  id: string;
  title: string;
  color: string;
  options: string[];
};

// 新增自訂類別時依序輪流套用的顏色
const CUSTOM_GROUP_COLOR_PALETTE = ['#a8733d', '#8a6a4a', '#6b5744', '#c9955a', '#9a8778', '#7d9b6a', '#b8895c', '#c46b5a'];

// 預先建立「區域」「常用材料」「常用工項類型」三個類別，跟相機回報目前的預設值一致
const DEFAULT_CUSTOM_GROUPS: CustomPresetGroup[] = [
  { id: 'area', title: '區域', color: '#a8733d', options: ['裙樓A區', '裙樓B區', '塔樓T1', '塔樓T2', '回補區'] },
  { id: 'material', title: '常用材料', color: '#8a6a4a', options: ['預埋件', '二次件', '樑下件', '單元'] },
  { id: 'worktype', title: '常用工項類型', color: '#7d9b6a', options: ['放樣', '安裝', '滿銲', '運輸', '到料', '查驗', '打膠', '試水', '一級', '二級'] },
];

/** 全站 preset → 待辦自訂類別 */
function siteCatsToTodoGroups(cats: SitePresetCategory[]): CustomPresetGroup[] {
  return sortCategories(cats)
    .filter(
      (c) =>
        c.kind === 'preset' &&
        c.visible &&
        (c.role === 'area' || c.role === 'material' || c.role === 'workType' || !c.system)
    )
    .map((c, i) => ({
      id: c.role === 'workType' ? 'worktype' : c.id,
      title: c.title,
      color: c.color || CUSTOM_GROUP_COLOR_PALETTE[i % CUSTOM_GROUP_COLOR_PALETTE.length],
      options: [...c.items],
    }));
}

/** 待辦自訂類別寫回全站 preset */
async function syncTodoGroupsToSite(groups: CustomPresetGroup[]) {
  const cats = await loadSitePresets();
  let next = [...cats];

  for (const g of groups) {
    const role =
      g.id === 'worktype' || g.id === 'workType'
        ? 'workType'
        : g.id === 'area'
          ? 'area'
          : g.id === 'material'
            ? 'material'
            : null;

    if (role) {
      next = next.map((c) =>
        c.role === role
          ? { ...c, title: g.title, items: [...g.options], color: g.color, visible: true }
          : c
      );
    } else {
      const idx = next.findIndex((c) => c.id === g.id);
      if (idx >= 0) {
        next[idx] = {
          ...next[idx],
          title: g.title,
          items: [...g.options],
          color: g.color,
          visible: true,
          system: false,
          kind: 'preset',
          role: null,
        };
      } else {
        next.push({
          id: g.id,
          title: g.title,
          items: [...g.options],
          order: next.length,
          visible: true,
          system: false,
          kind: 'preset',
          role: null,
          color: g.color,
        });
      }
    }
  }

  // 移除待辦已刪掉的自訂分類（保留系統類）
  const keepIds = new Set(
    groups.map((g) => (g.id === 'worktype' ? 'workType' : g.id))
  );
  next = next.filter((c) => {
    if (c.system) return true;
    if (c.role === 'area' || c.role === 'material' || c.role === 'workType') return true;
    return keepIds.has(c.id);
  });

  await saveSitePresets(next);
}

// --- 日期與時間工具函數 ---
const getLocalDateString = (d: Date) => {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const getMondayOfWeek = (d: Date): Date => {
  const date = new Date(d);
  const day = date.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  date.setDate(date.getDate() + diff);
  return date;
};

const getWeekDays = (monday: Date): Date[] => {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(monday);
    d.setDate(monday.getDate() + i);
    return d;
  });
};

const getMonthGrid = (year: number, month: number): Date[] => {
  const firstDay = new Date(year, month, 1);
  const firstDayOfWeek = firstDay.getDay();
  const startOffset = firstDayOfWeek === 0 ? -6 : 1 - firstDayOfWeek;
  const start = new Date(year, month, 1 + startOffset);
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
};

const addDays = (d: Date, n: number): Date => {
  const result = new Date(d);
  result.setDate(result.getDate() + n);
  return result;
};

const formatWeekRange = (monday: Date): string => {
  const sunday = addDays(monday, 6);
  return `${monday.getMonth() + 1}/${monday.getDate()} ~ ${sunday.getMonth() + 1}/${sunday.getDate()}`;
};

const formatShortDate = (dateStr: string) => {
  const [, m, d] = dateStr.split('-');
  return `${Number(m)}/${Number(d)}`;
};

const getDayOfWeekStr = (date: Date) => {
  const days = ['日', '一', '二', '三', '四', '五', '六'];
  return days[date.getDay()];
};

// --- 配置常數 ---
const PRIORITY_CONFIG: Record<Priority, { label: string; color: string }> = {
  high: { label: '高', color: '#c46b5a' },
  medium: { label: '中', color: '#d4a25a' },
  low: { label: '低', color: '#9a8778' },
};

const CATEGORY_CONFIG: Record<CategoryKey, { label: string; icon: any; color: string }> = {
  progress: { label: '進度', icon: 'trending-up', color: '#c9955a' },
  safety: { label: '安全', icon: 'shield-checkmark', color: '#c46b5a' },
  material: { label: '材料', icon: 'cube', color: '#b8895c' },
  manpower: { label: '人力', icon: 'people', color: '#a8733d' },
  other: { label: '其他', icon: 'ellipsis-horizontal', color: '#9a8778' },
};

const PRIORITY_RANK: Record<Priority, number> = { high: 0, medium: 1, low: 2 };
const FLOOR_PRESETS = ['B3', 'B2', 'B1', '1F', '2F', '3F', '4F', '5F', '6F', '7F', '8F', '9F', '10F', 'RF'];

const getDueBadge = (dueDate: string | null, completed: boolean) => {
  if (!dueDate) return null;
  const todayStr = getLocalDateString(new Date());
  if (completed) return { label: formatShortDate(dueDate), color: '#9a8778' };
  if (dueDate < todayStr) return { label: '已逾期', color: '#c46b5a' };
  if (dueDate === todayStr) return { label: '今天到期', color: '#d4a25a' };
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  if (dueDate === getLocalDateString(tomorrow)) return { label: '明天到期', color: '#a8733d' };
  return { label: formatShortDate(dueDate), color: '#9a8778' };
};

// --- 元件：TodoCard ---
const TodoCard = ({
  todo,
  customGroups,
  onToggle,
  onDelete,
}: {
  todo: Todo;
  customGroups: CustomPresetGroup[];
  onToggle: (id: string) => void;
  onDelete: (id: string) => void;
}) => {
  const priorityCfg = PRIORITY_CONFIG[todo.priority] || PRIORITY_CONFIG['low'];
  const categoryCfg = CATEGORY_CONFIG[todo.category] || CATEGORY_CONFIG['other'];
  const dueBadge = getDueBadge(todo.dueDate, todo.completed);

  return (
    <View style={[styles.todoCard, todo.completed && styles.todoCardCompleted]}>
      <TouchableOpacity style={styles.checkbox} onPress={() => onToggle(todo.id)}>
        {todo.completed ? (
          <View style={styles.checkboxFilled}>
            <Ionicons name="checkmark" size={16} color="#fff" />
          </View>
        ) : (
          <View style={[styles.checkboxEmpty, { borderColor: priorityCfg.color }]} />
        )}
      </TouchableOpacity>

      <View style={{ flex: 1 }}>
        <Text style={[styles.todoText, todo.completed && styles.todoTextCompleted]}>{todo.text}</Text>
        <View style={styles.todoTagRow}>
          <View style={[styles.tagPill, { backgroundColor: `${categoryCfg.color}26` }]}>
            <Ionicons name={categoryCfg.icon} size={11} color={categoryCfg.color} />
            <Text style={[styles.tagPillText, { color: categoryCfg.color }]}>{categoryCfg.label}</Text>
          </View>
          {!todo.completed && (
            <View style={[styles.tagPill, { backgroundColor: `${priorityCfg.color}26` }]}>
              <View style={[styles.tagDot, { backgroundColor: priorityCfg.color }]} />
              <Text style={[styles.tagPillText, { color: priorityCfg.color }]}>{priorityCfg.label}</Text>
            </View>
          )}
          {dueBadge && (
            <View style={[styles.tagPill, { backgroundColor: `${dueBadge.color}26` }]}>
              <Ionicons name="calendar-outline" size={11} color={dueBadge.color} />
              <Text style={[styles.tagPillText, { color: dueBadge.color }]}>{dueBadge.label}</Text>
            </View>
          )}
          {todo.floor && (
            <View style={[styles.tagPill, { backgroundColor: 'rgba(201, 149, 90, 0.18)' }]}>
              <Ionicons name="layers-outline" size={11} color="#c9955a" />
              <Text style={[styles.tagPillText, { color: '#c9955a' }]}>{todo.floor}</Text>
            </View>
          )}
          {customGroups.map((group) => {
            const value = todo.customValues?.[group.id];
            if (!value) return null;
            return (
              <View key={group.id} style={[styles.tagPill, { backgroundColor: `${group.color}26` }]}>
                <View style={[styles.tagDot, { backgroundColor: group.color }]} />
                <Text style={[styles.tagPillText, { color: group.color }]}>{value}</Text>
              </View>
            );
          })}
        </View>
      </View>

      <TouchableOpacity style={styles.deleteIconButton} onPress={() => onDelete(todo.id)}>
        <Ionicons name="trash-outline" size={18} color="#c46b5a" />
      </TouchableOpacity>
    </View>
  );
};

// --- 元件：全月曆 Modal ---
const CalendarModal = ({ visible, year, month, selectedDate, onSelect, onClose, onChangeMonth }: any) => {
  const today = new Date();
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  const grid = getMonthGrid(year, month);

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { maxWidth: 380 }]}>
          <Text style={styles.modalTitle}>選擇日期</Text>

          <View style={styles.monthNavRow}>
            <TouchableOpacity onPress={() => onChangeMonth(-1)}>
              <Text style={styles.monthNavButton}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthTitle}>{year} 年 {month + 1} 月</Text>
            <TouchableOpacity onPress={() => onChangeMonth(1)}>
              <Text style={styles.monthNavButton}>›</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.weekdayHeaderRow}>
            {weekdays.map((w) => (
              <Text key={w} style={styles.weekdayHeaderText}>{w}</Text>
            ))}
          </View>

          <View style={styles.calendarGrid}>
            {grid.map((d, i) => {
              const dateStr = getLocalDateString(d);
              const isCurrentMonth = d.getMonth() === month;
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === getLocalDateString(today);
              return (
                <TouchableOpacity
                  key={i}
                  style={[styles.calendarDay, isSelected && styles.calendarDaySelected]}
                  onPress={() => onSelect(dateStr)}
                >
                  <Text style={[
                    styles.calendarDayText,
                    !isCurrentMonth && { color: '#6b5744' },
                    isToday && !isSelected && { color: '#a8733d', fontWeight: '700' },
                    isSelected && { color: '#fffaf5', fontWeight: '700' },
                  ]}>
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <TouchableOpacity style={styles.modalCloseButton} onPress={onClose}>
            <Text style={styles.modalCloseButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// --- 元件：預設值管理 Modal ---
// --- 元件：單一自訂類別的選項管理 Modal ---
const PresetManagerModal = ({
  visible,
  title,
  presets,
  placeholder,
  onAdd,
  onRemove,
  onClose,
}: {
  visible: boolean;
  title: string;
  presets: string[];
  placeholder: string;
  onAdd: (value: string) => void;
  onRemove: (index: number) => void;
  onClose: () => void;
}) => {
  const [inputText, setInputText] = useState('');

  return (
    <Modal visible={visible} animationType="slide" transparent={true} onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { padding: 20 }]}>
          <Text style={styles.modalTitle}>{title}</Text>

          <ScrollView style={{ maxHeight: 260, marginTop: 12 }}>
            {presets.map((p, idx) => (
              <View key={idx} style={styles.presetListRow}>
                <Text style={styles.presetListText}>{p}</Text>
                <TouchableOpacity onPress={() => onRemove(idx)}>
                  <Ionicons name="close-circle" size={20} color="#c46b5a" />
                </TouchableOpacity>
              </View>
            ))}
            {presets.length === 0 && (
              <Text style={styles.presetEmptyText}>目前沒有項目，新增一個吧</Text>
            )}
          </ScrollView>

          <View style={styles.presetAddRow}>
            <TextInput
              style={[styles.presetModalInput, { flex: 1 }]}
              value={inputText}
              onChangeText={setInputText}
              placeholder={placeholder}
              placeholderTextColor="#9a8778"
            />
            <TouchableOpacity
              style={styles.presetAddButton}
              onPress={() => {
                if (inputText.trim()) {
                  onAdd(inputText.trim());
                  setInputText('');
                }
              }}
            >
              <Ionicons name="add" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.presetModalDoneButton} onPress={onClose}>
            <Text style={styles.presetModalDoneButtonText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

// --- 元件：建立全新的自訂類別（標題＋選項） ---
const CreateCustomGroupModal = ({
  visible,
  onCreate,
  onClose,
}: {
  visible: boolean;
  onCreate: (title: string, options: string[]) => void;
  onClose: () => void;
}) => {
  const [title, setTitle] = useState('');
  const [optionInput, setOptionInput] = useState('');
  const [options, setOptions] = useState<string[]>([]);

  const reset = () => {
    setTitle('');
    setOptionInput('');
    setOptions([]);
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent={true}
      onRequestClose={() => {
        reset();
        onClose();
      }}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { padding: 20 }]}>
          <Text style={styles.modalTitle}>新增自訂類別</Text>

          <Text style={styles.modalSectionLabel}>類別標題</Text>
          <TextInput
            style={styles.presetModalInput}
            value={title}
            onChangeText={setTitle}
            placeholder="例如：施工方法"
            placeholderTextColor="#9a8778"
          />

          <Text style={[styles.modalSectionLabel, { marginTop: 16 }]}>選項</Text>
          <ScrollView style={{ maxHeight: 180 }}>
            {options.map((opt, idx) => (
              <View key={idx} style={styles.presetListRow}>
                <Text style={styles.presetListText}>{opt}</Text>
                <TouchableOpacity onPress={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}>
                  <Ionicons name="close-circle" size={20} color="#c46b5a" />
                </TouchableOpacity>
              </View>
            ))}
            {options.length === 0 && (
              <Text style={styles.presetEmptyText}>至少新增一個選項</Text>
            )}
          </ScrollView>

          <View style={styles.presetAddRow}>
            <TextInput
              style={[styles.presetModalInput, { flex: 1 }]}
              value={optionInput}
              onChangeText={setOptionInput}
              placeholder="新增選項，例如：現場澆置"
              placeholderTextColor="#9a8778"
            />
            <TouchableOpacity
              style={styles.presetAddButton}
              onPress={() => {
                if (optionInput.trim()) {
                  setOptions((prev) => [...prev, optionInput.trim()]);
                  setOptionInput('');
                }
              }}
            >
              <Ionicons name="add" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
            <TouchableOpacity
              style={[styles.presetModalDoneButton, { flex: 1, backgroundColor: '#4a382c' }]}
              onPress={() => {
                reset();
                onClose();
              }}
            >
              <Text style={styles.presetModalDoneButtonText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.presetModalDoneButton, { flex: 1 }]}
              onPress={() => {
                if (!title.trim()) {
                  Alert.alert('請輸入類別標題', '例如：施工方法');
                  return;
                }
                if (options.length === 0) {
                  Alert.alert('請至少新增一個選項', '沒有選項的類別無法選擇任何東西');
                  return;
                }
                onCreate(title.trim(), options);
                reset();
              }}
            >
              <Text style={styles.presetModalDoneButtonText}>建立</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

const DefaultSettingsModal = ({
  visible,
  onClose,
  settings,
  floorPresets,
  customGroups,
  onSave,
  onSaveFloorPresets,
  onDeleteGroup,
  onOpenCreateGroup,
  onAddGroupOption,
  onRemoveGroupOption,
}: {
  visible: boolean;
  onClose: () => void;
  settings: DefaultSettings;
  floorPresets: string[];
  customGroups: CustomPresetGroup[];
  onSave: (settings: DefaultSettings) => void;
  onSaveFloorPresets: (presets: string[]) => void;
  onDeleteGroup: (id: string) => void;
  onOpenCreateGroup: () => void;
  onAddGroupOption: (groupId: string, value: string) => void;
  onRemoveGroupOption: (groupId: string, index: number) => void;
}) => {
  const [tempSettings, setTempSettings] = useState<DefaultSettings>(settings);
  const [tempFloorPresets, setTempFloorPresets] = useState<string[]>(floorPresets);
  const [newFloorPreset, setNewFloorPreset] = useState('');
  const [expandedGroupId, setExpandedGroupId] = useState<string | null>(null);
  const [newOptionText, setNewOptionText] = useState('');

  const toggleExpandGroup = (groupId: string) => {
    setExpandedGroupId((prev) => (prev === groupId ? null : groupId));
    setNewOptionText('');
  };

  useEffect(() => {
    setTempSettings(settings);
    setTempFloorPresets(floorPresets || []);
  }, [settings, floorPresets]);

  const handleSave = () => {
    onSave(tempSettings);
    if (onSaveFloorPresets) onSaveFloorPresets(tempFloorPresets);
    onClose();
  };

  const addFloorPreset = () => {
    const trimmed = newFloorPreset.trim().toUpperCase();
    if (trimmed && !tempFloorPresets.includes(trimmed)) {
      setTempFloorPresets([...tempFloorPresets, trimmed]);
      setNewFloorPreset('');
    }
  };

  const removeFloorPreset = (index: number) => {
    setTempFloorPresets(tempFloorPresets.filter((_, i) => i !== index));
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>預設值設定</Text>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseButton}>
              <Ionicons name="close" size={24} color="#c4b0a0" />
            </TouchableOpacity>
          </View>

          <ScrollView style={styles.modalBody}>
            <Text style={styles.modalSectionLabel}>預設優先度</Text>
            <View style={styles.chipRow}>
              {(Object.keys(PRIORITY_CONFIG) as Priority[]).map((p) => {
                const active = tempSettings.priority === p;
                const cfg = PRIORITY_CONFIG[p];
                return (
                  <TouchableOpacity
                    key={p}
                    onPress={() => setTempSettings({ ...tempSettings, priority: p })}
                    style={[
                      styles.priorityChip,
                      { borderColor: cfg.color },
                      active && { backgroundColor: cfg.color },
                    ]}
                  >
                    <View style={[styles.priorityDot, { backgroundColor: active ? '#fff' : cfg.color }]} />
                    <Text style={[styles.priorityChipText, active && { color: '#fff' }]}>{cfg.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.modalSectionLabel}>預設類別</Text>
            <View style={styles.chipRow}>
              {(Object.keys(CATEGORY_CONFIG) as CategoryKey[]).map((key) => {
                const cfg = CATEGORY_CONFIG[key];
                const active = tempSettings.category === key;
                return (
                  <TouchableOpacity
                    key={key}
                    onPress={() => setTempSettings({ ...tempSettings, category: key })}
                    style={[
                      styles.categoryChip,
                      active && { backgroundColor: cfg.color, borderColor: cfg.color },
                    ]}
                  >
                    <Ionicons name={cfg.icon} size={14} color={active ? '#fff' : cfg.color} />
                    <Text style={[styles.categoryChipText, active && { color: '#fff' }]}>{cfg.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.modalSectionLabel}>樓層預設選項</Text>
            <View style={styles.chipRow}>
              {tempFloorPresets.map((floor, index) => (
                <View key={index} style={styles.floorPresetChip}>
                  <Text style={styles.floorPresetChipText}>{floor}</Text>
                  <TouchableOpacity onPress={() => removeFloorPreset(index)}>
                    <Text style={{ color: '#c46b5a', fontSize: 16, marginLeft: 6 }}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))}
            </View>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}>
              <TextInput
                style={[styles.floorPresetInput, { flex: 1 }]}
                placeholder="新增樓層預設 (例: 3F, B1)"
                placeholderTextColor="#9a8778"
                value={newFloorPreset}
                onChangeText={setNewFloorPreset}
                autoCapitalize="characters"
              />
              <TouchableOpacity style={styles.floorPresetAddButton} onPress={addFloorPreset}>
                <Text style={styles.floorPresetAddButtonText}>新增</Text>
              </TouchableOpacity>
            </View>

            <Text style={[styles.modalSectionLabel, { marginTop: 20 }]}>自訂類別</Text>
            {customGroups.map((group) => {
              const isExpanded = expandedGroupId === group.id;
              return (
                <View key={group.id} style={styles.customGroupBlock}>
                  <TouchableOpacity style={styles.presetListRow} onPress={() => toggleExpandGroup(group.id)}>
                    <View style={[styles.tagDot, { backgroundColor: group.color, marginRight: 8 }]} />
                    <Text style={styles.presetListText}>{group.title}（{group.options.length} 個選項）</Text>
                    <TouchableOpacity onPress={() => onDeleteGroup(group.id)} style={{ marginRight: 12 }}>
                      <Ionicons name="trash-outline" size={18} color="#c46b5a" />
                    </TouchableOpacity>
                    <Ionicons name={isExpanded ? 'chevron-up' : 'chevron-down'} size={18} color="#9a8778" />
                  </TouchableOpacity>

                  {isExpanded && (
                    <View style={styles.customGroupExpanded}>
                      {group.options.map((opt, idx) => (
                        <View key={idx} style={styles.presetListRowNested}>
                          <Text style={styles.presetListText}>{opt}</Text>
                          <TouchableOpacity onPress={() => onRemoveGroupOption(group.id, idx)}>
                            <Ionicons name="close-circle" size={18} color="#c46b5a" />
                          </TouchableOpacity>
                        </View>
                      ))}
                      {group.options.length === 0 && (
                        <Text style={styles.presetEmptyText}>還沒有選項</Text>
                      )}
                      <View style={styles.presetAddRow}>
                        <TextInput
                          style={[styles.presetModalInput, { flex: 1 }]}
                          value={newOptionText}
                          onChangeText={setNewOptionText}
                          placeholder={`新增${group.title}選項`}
                          placeholderTextColor="#9a8778"
                        />
                        <TouchableOpacity
                          style={styles.presetAddButton}
                          onPress={() => {
                            if (newOptionText.trim()) {
                              onAddGroupOption(group.id, newOptionText.trim());
                              setNewOptionText('');
                            }
                          }}
                        >
                          <Ionicons name="add" size={20} color="#fff" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  )}
                </View>
              );
            })}
            {customGroups.length === 0 && (
              <Text style={styles.presetEmptyText}>還沒有任何自訂類別</Text>
            )}
            <TouchableOpacity style={styles.createGroupButton} onPress={onOpenCreateGroup}>
              <Ionicons name="add-circle-outline" size={18} color="#e0b27a" />
              <Text style={styles.createGroupButtonText}>新增自訂類別</Text>
            </TouchableOpacity>
          </ScrollView>

          <View style={styles.modalFooter}>
            <TouchableOpacity style={styles.modalCancelButton} onPress={onClose}>
              <Text style={styles.modalCancelButtonText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.modalSaveButton} onPress={handleSave}>
              <Text style={styles.modalSaveButtonText}>儲存</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
};

// --- 主畫面 ---
export default function TodoScreen() {
  const bottomInset = useIosBottomInset(20);
  const [todos, setTodos] = useState<Todo[]>([]);
  const [loaded, setLoaded] = useState(false);

  const [newText, setNewText] = useState('');
  const [newPriority, setNewPriority] = useState<Priority>('medium');
  const [newCategory, setNewCategory] = useState<CategoryKey>('other');
  const [newFloor, setNewFloor] = useState('');
  const [showCompleted, setShowCompleted] = useState(false);

  // 頂部週曆：直接設定「接下來新增的待辦事項」要用的期限，不再用來篩選清單
  const baseMonday = useMemo(() => getMondayOfWeek(new Date()), []);
  const [currentMonday, setCurrentMonday] = useState<Date>(baseMonday);
  const [newDueDate, setNewDueDate] = useState<string | null>(null);
  const weekPages = [-3, -2, -1, 0, 1, 2, 3];
  const initialPageIndex = 3;

  const [showDueDateCalendar, setShowDueDateCalendar] = useState(false);
  const [calendarYear, setCalendarYear] = useState(new Date().getFullYear());
  const [calendarMonth, setCalendarMonth] = useState(new Date().getMonth());

  const [showDefaultSettings, setShowDefaultSettings] = useState(false);
  const [defaultSettings, setDefaultSettings] = useState<DefaultSettings>({
    priority: 'medium',
    category: 'other',
  });
  const [floorPresets, setFloorPresets] = useState<string[]>(FLOOR_PRESETS);

  // 自訂類別（例如：區域／常用材料／常用工項類型，或任何使用者自己建立的類別）
  const [customGroups, setCustomGroups] = useState<CustomPresetGroup[]>(DEFAULT_CUSTOM_GROUPS);
  const [newCustomValues, setNewCustomValues] = useState<{ [groupId: string]: string }>({});
  const [showCreateGroupModal, setShowCreateGroupModal] = useState(false);
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);

  useEffect(() => {
    const load = async () => {
      try {
        const [savedTodos, savedSettings, savedFloorPresets, siteCats] = await Promise.all([
          AsyncStorage.getItem(TODO_STORAGE_KEY),
          AsyncStorage.getItem(DEFAULT_SETTINGS_KEY),
          AsyncStorage.getItem(FLOOR_PRESETS_KEY),
          loadSitePresets(),
        ]);
        if (savedTodos) setTodos(JSON.parse(savedTodos));
        if (savedSettings) {
          const settings = JSON.parse(savedSettings);
          setDefaultSettings(settings);
          setNewPriority(settings.priority);
          setNewCategory(settings.category);
        }
        if (savedFloorPresets) {
          setFloorPresets(JSON.parse(savedFloorPresets));
        }
        const groups = siteCatsToTodoGroups(siteCats);
        setCustomGroups(groups.length > 0 ? groups : DEFAULT_CUSTOM_GROUPS);
      } catch (e) {
        console.log('載入資料失敗', e);
      } finally {
        setLoaded(true);
      }
    };
    load();
  }, []);

  // 從其他頁（相機／快速輸入）改完詞庫回來時同步
  useFocusEffect(
    useCallback(() => {
      if (!loaded) return;
      loadSitePresets()
        .then((cats) => {
          const groups = siteCatsToTodoGroups(cats);
          if (groups.length > 0) setCustomGroups(groups);
        })
        .catch((e) => console.log('同步全站 preset 失敗', e));
    }, [loaded])
  );

  useEffect(() => {
    if (!loaded) return;
    AsyncStorage.setItem(TODO_STORAGE_KEY, JSON.stringify(todos)).catch((e) =>
      console.log('儲存待辦事項失敗', e)
    );
  }, [todos, loaded]);

  useEffect(() => {
    if (!loaded) return;
    syncTodoGroupsToSite(customGroups).catch((e) => console.log('同步詞庫到全站失敗', e));
  }, [customGroups, loaded]);

  const handleAdd = () => {
    const text = newText.trim();
    if (!text) return;

    const newTodo: Todo = {
      id: `${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      text,
      priority: newPriority,
      category: newCategory,
      dueDate: newDueDate,
      floor: newFloor.trim(),
      customValues: newCustomValues,
      completed: false,
      createdAt: Date.now(),
    };
    setTodos((prev) => [newTodo, ...prev]);
    setNewText('');
    setNewFloor('');
    setNewCustomValues({});
    setNewPriority(defaultSettings.priority);
    setNewCategory(defaultSettings.category);
    // 注意：newDueDate 故意不重設，方便你連續新增好幾筆同一天期限的待辦
  };

  const handleToggle = (id: string) => {
    setTodos((prev) => prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t)));
  };

  const handleDelete = (id: string) => {
    Alert.alert('刪除確認', '確定要刪除這筆待辦事項嗎？此動作無法復原。', [
      { text: '取消', style: 'cancel' },
      { text: '刪除', style: 'destructive', onPress: () => setTodos((prev) => prev.filter((t) => t.id !== id)) },
    ]);
  };

  // 建立新的自訂類別，顏色依序輪流從調色盤裡選
  const handleCreateCustomGroup = (title: string, options: string[]) => {
    const color = CUSTOM_GROUP_COLOR_PALETTE[customGroups.length % CUSTOM_GROUP_COLOR_PALETTE.length];
    const group: CustomPresetGroup = {
      id: `${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      title,
      color,
      options,
    };
    setCustomGroups((prev) => [...prev, group]);
    setShowCreateGroupModal(false);
  };

  const handleDeleteCustomGroup = (id: string) => {
    Alert.alert('刪除類別確認', '確定要刪除這個自訂類別嗎？已經標記在待辦事項上的標籤也會一併消失。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setCustomGroups((prev) => prev.filter((g) => g.id !== id));
          setNewCustomValues((prev) => {
            const next = { ...prev };
            delete next[id];
            return next;
          });
        },
      },
    ]);
  };

  const handleAddGroupOption = (groupId: string, value: string) => {
    setCustomGroups((prev) => prev.map((g) => (g.id === groupId ? { ...g, options: [...g.options, value] } : g)));
  };

  const handleRemoveGroupOption = (groupId: string, index: number) => {
    setCustomGroups((prev) =>
      prev.map((g) => {
        if (g.id !== groupId) return g;
        const removed = g.options[index];
        if (newCustomValues[groupId] === removed) {
          setNewCustomValues((v) => ({ ...v, [groupId]: '' }));
        }
        return { ...g, options: g.options.filter((_, i) => i !== index) };
      })
    );
  };

  const handleSaveDefaultSettings = async (settings: DefaultSettings) => {
    setDefaultSettings(settings);
    setNewPriority(settings.priority);
    setNewCategory(settings.category);
    await AsyncStorage.setItem(DEFAULT_SETTINGS_KEY, JSON.stringify(settings));
  };

  const handleSaveFloorPresets = async (newPresets: string[]) => {
    setFloorPresets(newPresets);
    await AsyncStorage.setItem(FLOOR_PRESETS_KEY, JSON.stringify(newPresets));
  };

  const changeMonth = (delta: number) => {
    let newMonth = calendarMonth + delta;
    let newYear = calendarYear;
    if (newMonth < 0) {
      newMonth = 11;
      newYear -= 1;
    } else if (newMonth > 11) {
      newMonth = 0;
      newYear += 1;
    }
    setCalendarMonth(newMonth);
    setCalendarYear(newYear);
  };

  const onWeekScrollEnd = (e: any) => {
    const positionIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_W);
    const weekOffset = weekPages[positionIndex] ?? (positionIndex - initialPageIndex);
    const newMonday = addDays(baseMonday, weekOffset * 7);
    setCurrentMonday(newMonday);
  };

  const todayStr = getLocalDateString(new Date());

  const pendingTodos = todos.filter((t) => !t.completed).sort((a, b) => {
    const aOverdue = !!a.dueDate && a.dueDate < todayStr;
    const bOverdue = !!b.dueDate && b.dueDate < todayStr;
    if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;

    const aToday = a.dueDate === todayStr;
    const bToday = b.dueDate === todayStr;
    if (aToday !== bToday) return aToday ? -1 : 1;

    const rankA = PRIORITY_RANK[a.priority] ?? 2;
    const rankB = PRIORITY_RANK[b.priority] ?? 2;
    if (rankA !== rankB) return rankA - rankB;
    return b.createdAt - a.createdAt;
  });

  const completedTodos = todos.filter((t) => t.completed).sort((a, b) => b.createdAt - a.createdAt);

  const totalCount = todos.length;
  const completedCount = completedTodos.length;
  const percent = totalCount === 0 ? 0 : Math.round((completedCount / totalCount) * 100);

  return (
    <IosScreen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      
      <View style={styles.dateSelectorContainer}>
        <IosNavBar
          title="工地待辦事項"
          subtitle={newDueDate ? `新待辦期限：${formatShortDate(newDueDate)}` : '新待辦尚未設定期限'}
          showBorder={false}
          right={
            <IosNavIconButton
              accessibilityLabel="預設設定"
              onPress={() => setShowDefaultSettings(true)}
            >
              <Ionicons name="settings-outline" size={22} color="#c4b0a0" />
            </IosNavIconButton>
          }
        />

        <View style={styles.dateHeaderRow}>
          <Text style={styles.dateRangeLabel}>{formatWeekRange(currentMonday)}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            {newDueDate && (
              <TouchableOpacity onPress={() => setNewDueDate(null)}>
                <Text style={styles.clearDateLabel}>清除期限</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              onPress={() => {
                const t = new Date();
                setCalendarYear(t.getFullYear());
                setCalendarMonth(t.getMonth());
                setShowDueDateCalendar(true);
              }}
            >
              <Text style={styles.calendarButtonText}>📅</Text>
            </TouchableOpacity>
          </View>
        </View>

        <FlatList
          data={weekPages}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={initialPageIndex}
          getItemLayout={(_, i) => ({ length: SCREEN_W, offset: SCREEN_W * i, index: i })}
          onMomentumScrollEnd={onWeekScrollEnd}
          keyExtractor={(item) => String(item)}
          renderItem={({ item }) => {
            const weekStart = addDays(baseMonday, item * 7);
            const days = getWeekDays(weekStart);
            return (
              <View style={[styles.weekPage, { width: SCREEN_W }]}>
                {days.map((d) => {
                  const dateStr = getLocalDateString(d);
                  const isSelected = dateStr === newDueDate;
                  const isToday = dateStr === todayStr;
                  return (
                    <TouchableOpacity
                      key={dateStr}
                      style={styles.dateItem}
                      onPress={() => setNewDueDate((prev) => (prev === dateStr ? null : dateStr))}
                    >
                      <Text style={styles.dayOfWeekText}>{getDayOfWeekStr(d)}</Text>
                      <View style={[styles.dayCircle, isSelected && styles.dayCircleSelected]}>
                        <Text
                          style={[
                            styles.dayNumberText,
                            isSelected && styles.dayNumberTextSelected,
                            (!isSelected && isToday) && { color: '#a8733d' },
                          ]}
                        >
                          {d.getDate()}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            );
          }}
        />
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: bottomInset }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        {/* 完成度總覽 */}
        <View style={styles.summaryCard}>
          <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
            <Text style={styles.summaryPercent}>{percent}%</Text>
            <Text style={styles.summarySubtext}>已完成</Text>
          </View>
          <View style={styles.progressTrack}>
            <View style={[styles.progressFill, { width: `${percent}%` }]} />
          </View>
          <Text style={styles.summaryDetail}>
            {todos.filter((t) => !t.completed).length} 項待辦 · {completedCount} 項已完成
          </Text>
        </View>

        {/* 新增待辦 */}
        <View style={styles.addCard}>
          <TextInput
            style={styles.addInput}
            placeholder="新增待辦事項，例如：訂購鋼筋..."
            placeholderTextColor="#9a8778"
            value={newText}
            onChangeText={setNewText}
            onSubmitEditing={handleAdd}
            returnKeyType="done"
          />

          {/* 樓層輸入 (包含 Slider 與增減按鈕) */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>樓層</Text>
            <TouchableOpacity onPress={() => setShowDefaultSettings(true)}>
              <Text style={styles.manageLabel}>管理預設</Text>
            </TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <TextInput
              style={[styles.input, { flex: 1, textAlign: 'center', marginBottom: 0 }]}
              placeholder="樓層數字或名稱"
              placeholderTextColor="#9a8778"
              value={newFloor}
              onChangeText={setNewFloor}
            />
            <TouchableOpacity
              style={styles.floorAdjustButton}
              onPress={() => {
                const num = parseInt(newFloor) || 0;
                if (num > 1) setNewFloor(String(num - 1));
              }}
            >
              <Text style={styles.floorAdjustButtonText}>-1</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.floorAdjustButton}
              onPress={() => {
                const num = parseInt(newFloor) || 0;
                if (num < 100) setNewFloor(String(num + 1));
              }}
            >
              <Text style={styles.floorAdjustButtonText}>+1</Text>
            </TouchableOpacity>
          </View>
          <Slider
            style={{ width: '100%', height: 40 }}
            minimumValue={1}
            maximumValue={50}
            step={1}
            value={parseInt(newFloor) || 1}
            onValueChange={(value) => setNewFloor(String(Math.round(value)))}
            minimumTrackTintColor="#8b4513"
            maximumTrackTintColor="#4a382c"
            thumbTintColor="#8b4513"
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: 8 }}>
            {floorPresets.map((floor) => (
              <TouchableOpacity
                key={floor}
                style={styles.floorPresetButton}
                onPress={() => setNewFloor(floor)}
              >
                <Text style={styles.floorPresetText}>{floor}</Text>
              </TouchableOpacity>
            ))}
          </ScrollView>

          {/* 優先度 */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>優先度</Text>
            <TouchableOpacity onPress={() => setShowDefaultSettings(true)}>
              <Text style={styles.manageLabel}>管理預設</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.chipRow}>
            {(Object.keys(PRIORITY_CONFIG) as Priority[]).map((p) => {
              const active = newPriority === p;
              const cfg = PRIORITY_CONFIG[p];
              return (
                <TouchableOpacity
                  key={p}
                  onPress={() => setNewPriority(p)}
                  style={[styles.priorityChip, { borderColor: cfg.color }, active && { backgroundColor: cfg.color }]}
                >
                  <View style={[styles.priorityDot, { backgroundColor: active ? '#fff' : cfg.color }]} />
                  <Text style={[styles.priorityChipText, active && { color: '#fff' }]}>{cfg.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 類別 */}
          <View style={styles.sectionHeaderRow}>
            <Text style={styles.addSectionLabel}>類別</Text>
            <TouchableOpacity onPress={() => setShowDefaultSettings(true)}>
              <Text style={styles.manageLabel}>管理預設</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.chipRow}>
            {(Object.keys(CATEGORY_CONFIG) as CategoryKey[]).map((key) => {
              const cfg = CATEGORY_CONFIG[key];
              const active = newCategory === key;
              return (
                <TouchableOpacity
                  key={key}
                  onPress={() => setNewCategory(key)}
                  style={[styles.categoryChip, active && { backgroundColor: cfg.color, borderColor: cfg.color }]}
                >
                  <Ionicons name={cfg.icon} size={14} color={active ? '#fff' : cfg.color} />
                  <Text style={[styles.categoryChipText, active && { color: '#fff' }]}>{cfg.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* 自訂類別（區域／常用材料／常用工項類型／或任何你自己建立的類別）*/}
          {customGroups.map((group) => (
            <View key={group.id}>
              <View style={styles.sectionHeaderRow}>
                <Text style={styles.addSectionLabel}>{group.title}</Text>
                <TouchableOpacity onPress={() => setEditingGroupId(group.id)}>
                  <Text style={styles.manageLabel}>管理預設</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.chipRow}>
                {group.options.map((opt) => {
                  const active = newCustomValues[group.id] === opt;
                  return (
                    <TouchableOpacity
                      key={opt}
                      onPress={() =>
                        setNewCustomValues((prev) => ({ ...prev, [group.id]: active ? '' : opt }))
                      }
                      style={[
                        styles.dueChip,
                        active && { backgroundColor: group.color, borderColor: group.color },
                      ]}
                    >
                      <Text style={[styles.dueChipText, active && styles.dueChipTextActive]}>{opt}</Text>
                    </TouchableOpacity>
                  );
                })}
                {group.options.length === 0 && (
                  <Text style={styles.presetEmptyText}>還沒有項目，點「管理預設」新增</Text>
                )}
              </View>
            </View>
          ))}

          <TouchableOpacity
            style={[styles.addButton, !newText.trim() && styles.addButtonDisabled]}
            disabled={!newText.trim()}
            onPress={handleAdd}
          >
            <Ionicons name="add" size={20} color="#fff" />
            <Text style={styles.addButtonText}>新增待辦</Text>
          </TouchableOpacity>
        </View>

        {/* 待辦清單 */}
        <View style={styles.listSection}>
          <Text style={styles.sectionTitle}>待辦事項（{pendingTodos.length}）</Text>
          {pendingTodos.length === 0 ? (
            <View style={styles.emptyState}>
              <Ionicons name="checkmark-done-circle-outline" size={40} color="#4a382c" />
              <Text style={styles.emptyStateText}>目前沒有待辦事項{'\n'}在上面新增一筆吧</Text>
            </View>
          ) : (
            pendingTodos.map((todo) => (
              <TodoCard key={todo.id} todo={todo} customGroups={customGroups} onToggle={handleToggle} onDelete={handleDelete} />
            ))
          )}
        </View>

        {/* 已完成 */}
        {completedTodos.length > 0 && (
          <View style={styles.listSection}>
            <TouchableOpacity style={styles.collapseHeader} onPress={() => setShowCompleted((v) => !v)}>
              <Text style={styles.sectionTitle}>已完成（{completedTodos.length}）</Text>
              <Ionicons name={showCompleted ? 'chevron-up' : 'chevron-down'} size={18} color="#9a8778" />
            </TouchableOpacity>
            {showCompleted &&
              completedTodos.map((todo) => (
                <TodoCard key={todo.id} todo={todo} customGroups={customGroups} onToggle={handleToggle} onDelete={handleDelete} />
              ))}
          </View>
        )}
      </ScrollView>

      <CalendarModal
        visible={showDueDateCalendar}
        year={calendarYear}
        month={calendarMonth}
        selectedDate={newDueDate || todayStr}
        onSelect={(dateStr: string) => {
          setNewDueDate(dateStr);
          setShowDueDateCalendar(false);
          const [y, m, d] = dateStr.split('-').map(Number);
          setCurrentMonday(getMondayOfWeek(new Date(y, m - 1, d)));
        }}
        onClose={() => setShowDueDateCalendar(false)}
        onChangeMonth={changeMonth}
      />

      <DefaultSettingsModal
        visible={showDefaultSettings}
        onClose={() => setShowDefaultSettings(false)}
        settings={defaultSettings}
        floorPresets={floorPresets}
        customGroups={customGroups}
        onSave={handleSaveDefaultSettings}
        onSaveFloorPresets={handleSaveFloorPresets}
        onDeleteGroup={handleDeleteCustomGroup}
        onAddGroupOption={handleAddGroupOption}
        onRemoveGroupOption={handleRemoveGroupOption}
        onOpenCreateGroup={() => {
          setShowDefaultSettings(false);
          setShowCreateGroupModal(true);
        }}
      />

      <CreateCustomGroupModal
        visible={showCreateGroupModal}
        onCreate={handleCreateCustomGroup}
        onClose={() => setShowCreateGroupModal(false)}
      />

      {customGroups.map((group) => (
        <PresetManagerModal
          key={group.id}
          visible={editingGroupId === group.id}
          title={`管理${group.title}`}
          presets={group.options}
          placeholder={`新增${group.title}選項`}
          onAdd={(value) => handleAddGroupOption(group.id, value)}
          onRemove={(index) => handleRemoveGroupOption(group.id, index)}
          onClose={() => setEditingGroupId(null)}
        />
      ))}
    </KeyboardAvoidingView>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  dateSelectorContainer: {
    backgroundColor: '#17110d',
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#2a1f18',
  },
  dateHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 8 },
  dateRangeLabel: { fontSize: 14, fontWeight: '600', color: '#c4b0a0' },
  clearDateLabel: { fontSize: 12, color: '#c46b5a', fontWeight: '600' },
  calendarButtonText: { fontSize: 22, padding: 4 },
  weekPage: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 12 },
  dateItem: { alignItems: 'center', width: 45 },
  dayOfWeekText: { fontSize: 12, color: '#9a8778', fontWeight: '600', marginBottom: 6 },
  dayCircle: { width: 34, height: 34, borderRadius: 17, justifyContent: 'center', alignItems: 'center' },
  dayCircleSelected: { backgroundColor: '#a8733d' },
  dayNumberText: { fontSize: 15, fontWeight: '600', color: '#c4b0a0' },
  dayNumberTextSelected: { color: '#fffaf5' },

  summaryCard: { backgroundColor: '#2a1f18', marginHorizontal: 20, marginTop: 16, padding: 20, borderRadius: 16 },
  summaryPercent: { fontSize: 36, fontWeight: '800', color: '#a8733d' },
  summarySubtext: { fontSize: 14, color: '#c4b0a0' },
  progressTrack: { height: 8, backgroundColor: '#4a382c', borderRadius: 4, marginTop: 12, overflow: 'hidden' },
  progressFill: { height: 8, backgroundColor: '#a8733d', borderRadius: 4 },
  summaryDetail: { fontSize: 13, color: '#9a8778', marginTop: 10 },

  addCard: { backgroundColor: '#2a1f18', marginHorizontal: 20, marginTop: 16, padding: 16, borderRadius: 16 },
  addInput: { backgroundColor: '#17110d', borderRadius: 10, paddingHorizontal: 14, paddingVertical: 12, color: '#f7f0e8', fontSize: 15, borderWidth: 1, borderColor: '#4a382c' },
  input: { backgroundColor: '#17110d', borderRadius: 10, padding: 14, fontSize: 16, color: '#f7f0e8', borderWidth: 1, borderColor: '#4a382c' },
  
  sectionHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 16, marginBottom: 6 },
  addSectionLabel: { fontSize: 13, color: '#c4b0a0', fontWeight: '600' },
  manageLabel: { color: '#e0b27a', fontSize: 13, fontWeight: '600' },
  
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  floorPresetButton: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: '#17110d', borderRadius: 8, borderWidth: 1, borderColor: '#4a382c' },
  floorPresetText: { color: '#c4b0a0', fontSize: 13, fontWeight: '600' },
  floorAdjustButton: { backgroundColor: '#8b4513', width: 48, height: 48, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  floorAdjustButtonText: { color: '#fffaf5', fontSize: 20, fontWeight: 'bold' },

  priorityChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5 },
  priorityDot: { width: 8, height: 8, borderRadius: 4 },
  priorityChipText: { fontSize: 13, fontWeight: '600', color: '#f7f0e8' },
  categoryChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, borderWidth: 1.5, borderColor: '#4a382c' },
  categoryChipText: { fontSize: 13, fontWeight: '600', color: '#f7f0e8' },
  dueChip: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 20, backgroundColor: '#17110d', borderWidth: 1.5, borderColor: '#4a382c' },
  dueChipActive: { backgroundColor: '#a8733d', borderColor: '#a8733d' },
  dueChipText: { fontSize: 13, color: '#c4b0a0', fontWeight: '600' },
  dueChipTextActive: { color: '#fff' },

  addButton: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 6, backgroundColor: '#7d4f26', paddingVertical: 13, borderRadius: 12, marginTop: 16 },
  addButtonDisabled: { backgroundColor: '#4a382c' },
  addButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  listSection: { marginTop: 24, paddingHorizontal: 20 },
  sectionTitle: { fontSize: 15, fontWeight: '700', color: '#d9c7b8' },
  collapseHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 4 },
  emptyState: { alignItems: 'center', paddingVertical: 36, gap: 10 },
  emptyStateText: { color: '#4a382c', fontSize: 14, textAlign: 'center', lineHeight: 20 },

  todoCard: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, backgroundColor: '#2a1f18', borderRadius: 14, padding: 14, marginTop: 10 },
  todoCardCompleted: { opacity: 0.55 },
  checkbox: { paddingTop: 2 },
  checkboxEmpty: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  checkboxFilled: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#5f7355', justifyContent: 'center', alignItems: 'center' },
  todoText: { fontSize: 15, color: '#f7f0e8', fontWeight: '600', lineHeight: 21 },
  todoTextCompleted: { textDecorationLine: 'line-through', color: '#9a8778' },
  todoTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 8 },
  tagPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 },
  tagPillText: { fontSize: 11, fontWeight: '700' },
  tagDot: { width: 6, height: 6, borderRadius: 3 },
  deleteIconButton: { padding: 4 },

  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'center', alignItems: 'center' },
  modalContent: { backgroundColor: '#2a1f18', borderRadius: 16, width: '85%', maxHeight: '80%', paddingBottom: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: '#4a382c' },
  modalTitle: { fontSize: 18, fontWeight: '700', color: '#f7f0e8', textAlign: 'center' },
  modalCloseButton: { padding: 4 },
  modalBody: { padding: 20 },
  modalSectionLabel: { fontSize: 12, color: '#9a8778', marginTop: 14, marginBottom: 8, fontWeight: '600' },
  modalFooter: { flexDirection: 'row', gap: 12, paddingHorizontal: 20, paddingTop: 16, borderTopWidth: 1, borderTopColor: '#4a382c' },
  modalCancelButton: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#4a382c', alignItems: 'center' },
  modalCancelButtonText: { color: '#c4b0a0', fontSize: 15, fontWeight: '600' },
  modalSaveButton: { flex: 1, paddingVertical: 12, borderRadius: 10, backgroundColor: '#7d4f26', alignItems: 'center' },
  modalSaveButtonText: { color: '#fff', fontSize: 15, fontWeight: '700' },

  floorPresetInput: { backgroundColor: '#17110d', borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, color: '#f7f0e8', fontSize: 14, borderWidth: 1, borderColor: '#4a382c' },
  floorPresetAddButton: { backgroundColor: '#a8733d', justifyContent: 'center', paddingHorizontal: 16, borderRadius: 10 },
  floorPresetAddButtonText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  floorPresetChip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#4a382c', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20 },
  floorPresetChipText: { color: '#f7f0e8', fontSize: 14, fontWeight: '600' },

  monthNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 20, marginBottom: 16, paddingHorizontal: 16 },
  monthTitle: { fontSize: 18, fontWeight: '700', color: '#f7f0e8' },
  monthNavButton: { fontSize: 28, color: '#e0b27a', paddingHorizontal: 16 },
  weekdayHeaderRow: { flexDirection: 'row', marginBottom: 8, paddingHorizontal: 16 },
  weekdayHeaderText: { flex: 1, textAlign: 'center', color: '#9a8778', fontSize: 12, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 16 },
  calendarDay: { width: '14.28%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  calendarDaySelected: { backgroundColor: '#a8733d' },
  calendarDayText: { color: '#f7f0e8', fontSize: 15, fontWeight: '500' },
  modalCloseButtonText: { color: '#fffaf5', fontSize: 16, fontWeight: '700' },

  // 自訂類別選項管理 Modal 共用樣式
  presetListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#4a382c',
  },
  presetListText: { flex: 1, color: '#f7f0e8', fontSize: 14, fontWeight: '600' },
  customGroupBlock: { borderBottomWidth: 1, borderBottomColor: '#4a382c' },
  customGroupExpanded: { paddingBottom: 14, paddingLeft: 4 },
  presetListRowNested: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingLeft: 18,
  },
  presetEmptyText: { color: '#9a8778', fontSize: 13, paddingVertical: 8 },
  presetAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 14 },
  presetModalInput: {
    backgroundColor: '#17110d',
    color: '#f7f0e8',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: '#4a382c',
  },
  presetAddButton: {
    backgroundColor: '#7d4f26',
    width: 42,
    height: 42,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginLeft: 8,
  },
  presetModalDoneButton: { backgroundColor: '#7d4f26', paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 16 },
  presetModalDoneButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  createGroupButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1.5,
    borderColor: '#4a382c',
    borderStyle: 'dashed',
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 12,
  },
  createGroupButtonText: { color: '#e0b27a', fontSize: 14, fontWeight: '700' },
});