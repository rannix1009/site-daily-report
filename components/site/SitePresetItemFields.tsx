import { Ionicons } from '@expo/vector-icons';
import { useState, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import {
  formatPresetItem, presetItemKindLabels, quantityModeLabels,
  type PresetItemKind, type PresetItemSystem, type QuantityMode,
} from '@/lib/sitePresetItem';
import type { SitePresetCategory } from '@/lib/sitePresets';
import { siteOptionBorder } from './siteOptionBorders';

export function PresetItemKindPicker({ value, onChange }: {
  value: PresetItemKind;
  onChange: (value: PresetItemKind) => void;
}) {
  return <View style={styles.choiceRow} accessibilityRole="radiogroup" accessibilityLabel="項目類型">
    {(Object.keys(presetItemKindLabels) as PresetItemKind[]).map((kind) => (
      <Choice key={kind} label={presetItemKindLabels[kind]} selected={value === kind} onPress={() => onChange(kind)} />
    ))}
  </View>;
}

function Choice({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="radio" accessibilityState={{ checked: selected }} onPress={onPress}
    style={[styles.choice, selected && styles.choiceActive]}>
    <Text style={[styles.choiceText, selected && styles.choiceTextActive]}>{label}</Text>
  </Pressable>;
}

export function SitePresetItemFields({ value, onChange, onFocus }: {
  value: PresetItemSystem;
  onChange: (value: PresetItemSystem) => void;
  onFocus?: () => void;
}) {
  if (value.kind === 'number') {
    const names = { prefix: '前綴', infix: '中綴', digits: '編號', suffix: '後綴' };
    return <View style={styles.fieldRow}>
      {(['prefix', 'infix', 'digits', 'suffix'] as const).map((key) => (
        <Field key={key} label={names[key]} value={value[key]} numeric={key === 'digits'} onFocus={onFocus}
          onChange={(text) => onChange({ ...value, [key]: text })} />
      ))}
    </View>;
  }
  return (
    <View style={styles.fields}>
      <View accessibilityRole="radiogroup" accessibilityLabel="數量格式" style={styles.choiceRow}>
        {(Object.keys(quantityModeLabels) as QuantityMode[]).map((mode) => (
          <Choice key={mode} label={quantityModeLabels[mode]} selected={value.mode === mode}
            onPress={() => onChange({ ...value, mode })} />
        ))}
      </View>
      <View style={styles.fieldRow}>
        <Field label={value.mode === 'progress' ? '已完成' : value.mode === 'range' ? '起始數量' : '數量'}
          value={value.first} numeric onFocus={onFocus} onChange={(first) => onChange({ ...value, first })} />
        {value.mode !== 'single' && <Field label={value.mode === 'progress' ? '總數' : '結束數量'}
          value={value.second} numeric onFocus={onFocus} onChange={(second) => onChange({ ...value, second })} />}
      </View>
    </View>
  );
}

function Field({ label, value, numeric, onChange, onFocus }: {
  label: string; value: string; numeric: boolean; onChange: (text: string) => void; onFocus?: () => void;
}) {
  return <View style={styles.field}>
    <Text style={styles.hint}>{label}</Text>
    <TextInput accessibilityLabel={label} value={value} keyboardType={numeric ? 'number-pad' : 'default'} onFocus={onFocus}
      autoCorrect={false} maxLength={numeric ? 9 : 24} returnKeyType="done" placeholder={numeric ? '0' : '選填'}
      placeholderTextColor={c.textMuted} onChangeText={(text) => onChange(numeric ? text.replace(/\D/g, '') : text)}
      style={styles.input} />
  </View>;
}

export function SitePresetItemChoices({ category, onAppend, onEdit, editButton }: {
  category: SitePresetCategory;
  onAppend: (text: string) => void;
  /** 有給時，長按選項會打開「修改／刪除」（快速輸入頁） */
  onEdit?: () => void;
  /** 放在選項最後面的按鈕（快速輸入頁的「修改／刪除」） */
  editButton?: ReactNode;
}) {
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState<PresetItemSystem | null>(null);
  const label = activeIndex === null ? '' : category.items[activeIndex] ?? '';
  const preview = label && draft ? formatPresetItem(label, draft) : '';
  if (!category.items.length) {
    return <Text style={styles.hint}>{onEdit ? '尚無選項，在名稱右邊輸入後按 ＋ 加入' : '尚無選項'}</Text>;
  }
  return <View style={styles.fields}>
    <View style={styles.items}>
      {category.items.map((item, index) => {
        const system = category.itemSystems?.[index];
        return <Pressable key={`${item}-${index}`} accessibilityRole="button"
          accessibilityLabel={system ? `${item}，${presetItemKindLabels[system.kind]}` : item}
          accessibilityState={system ? { expanded: activeIndex === index } : undefined}
          accessibilityHint={onEdit ? '長按可修改或刪除選項' : undefined}
          onLongPress={onEdit} delayLongPress={420}
          onPress={() => {
            if (!system) { onAppend(item); return; }
            if (activeIndex === index) { setActiveIndex(null); setDraft(null); return; }
            setActiveIndex(index);
            setDraft({ ...system });
          }} style={[styles.item, category.color && { borderColor: category.color }, activeIndex === index && styles.choiceActive]}>
          {system && <Ionicons name={system.kind === 'number' ? 'pricetag-outline' : 'calculator-outline'} size={15} color={c.accentSoft} />}
          <Text style={styles.choiceText}>{item}</Text>
        </Pressable>;
      })}
      {editButton}
    </View>
    {Boolean(label) && draft && <View style={styles.panel}>
      <Text style={styles.title}>{label}</Text>
      <SitePresetItemFields value={draft} onChange={setDraft} />
      <Text style={styles.hint}>{preview || (draft.kind === 'number' ? '輸入編號後即可寫入'
        : draft.mode === 'progress' ? '總數需大於 0，且不可小於已完成數量'
          : draft.mode === 'range' ? '結束數量需大於或等於起始數量' : '輸入數量後即可寫入')}</Text>
      <Pressable accessibilityRole="button" disabled={!preview}
        style={[styles.apply, !preview && styles.disabled]} onPress={() => {
          Keyboard.dismiss();
          onAppend(preview);
          setActiveIndex(null);
          setDraft(null);
        }}>
        <Text style={styles.applyText}>寫入</Text>
      </Pressable>
    </View>}
  </View>;
}

const styles = StyleSheet.create({
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5 },
  choice: { minHeight: 38, paddingHorizontal: 9, justifyContent: 'center', borderRadius: 8, ...AppStyles.chip },
  choiceActive: AppStyles.chipSelected,
  choiceText: { color: c.textSecondary, fontSize: 13, fontWeight: '700' },
  choiceTextActive: AppStyles.chipSelectedText,
  fields: { gap: 7 },
  fieldRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  field: { flexGrow: 1, flexBasis: '43%', gap: 3 },
  hint: { color: c.textMuted, fontSize: 12, lineHeight: 17 },
  input: { minHeight: 42, borderRadius: 8, paddingHorizontal: 9, color: c.text, backgroundColor: c.inset, fontSize: 15 },
  items: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  item: { ...siteOptionBorder, flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 34, paddingHorizontal: 10,
    paddingVertical: 5, borderRadius: 8, backgroundColor: c.card },
  panel: { gap: 7, padding: 8, borderRadius: 8, backgroundColor: c.elevated },
  title: { color: c.text, fontSize: 14, fontWeight: '700' },
  apply: { alignSelf: 'flex-end', minHeight: 40, borderRadius: 8, ...AppStyles.secondaryButton, justifyContent: 'center', paddingHorizontal: 12 },
  applyText: { ...AppStyles.secondaryButtonText, fontSize: 13, fontWeight: '700' },
  disabled: { opacity: 0.45 },
});
