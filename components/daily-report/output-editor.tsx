import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme as c } from '@/constants/app-theme';
import { formatOutputExample, type FormatExampleGroup } from '@/lib/daily-report/format-example';
import type { OutputSettings } from '@/lib/daily-report/model';
import { NUMBER_CHOICES } from './template-editor';
import { Choices, Heading, Hint, Panel, Toggle, styles } from './ui';

const GROUPS: { id: FormatExampleGroup; label: string }[] = [
  { id: 'date', label: '日期' },
  { id: 'sections', label: '段落' },
  { id: 'fields', label: '欄位' },
  { id: 'percent', label: '百分比' },
];
const BLANK_LINES = [0, 1, 2, 3].map(value => ({ id: String(value), label: String(value) }));
const PERCENT_DIGITS = [0, 1, 2, 3, 4].map(value => ({ id: String(value), label: String(value) }));

export function OutputEditor({ value, change }: { value: OutputSettings; change: (value: OutputSettings) => void }) {
  const [group, setGroup] = useState<FormatExampleGroup>('date');
  const set = <Key extends keyof OutputSettings>(key: Key, next: OutputSettings[Key]) => change({ ...value, [key]: next });

  return <View style={styles.scroll}>
    <View style={local.top}>
      <View style={local.tabs} accessibilityRole="tablist">
        {GROUPS.map(({ id, label }) => (
          <Pressable key={id} accessibilityRole="tab" accessibilityState={{ selected: group === id }}
            onPress={() => setGroup(id)} style={[local.tab, group === id && local.activeTab]}>
            <Text style={[local.tabLabel, group === id && local.activeTabLabel]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      <Panel>
        <Heading>即時範例</Heading>
        <ScrollView key={group} nestedScrollEnabled style={local.exampleScroll}>
          <Text accessibilityLiveRegion="polite" style={local.example}>{formatOutputExample(group, value)}</Text>
        </ScrollView>
      </Panel>
    </View>
    <ScrollView key={group} style={styles.scroll} contentContainerStyle={styles.content}>
      {group === 'date' && <Panel>
        <Choices label="曆法" active={[value.calendar]} items={[{ id: 'roc', label: '民國' }, { id: 'western', label: '西元' }] as const}
          select={item => set('calendar', item)} />
        <Choices label="日期格式" active={[value.dateFormat]} items={[
          { id: 'slash', label: '年/月/日' }, { id: 'dash', label: '年-月-日' },
          { id: 'dot', label: '年.月.日' }, { id: 'chinese', label: '年月日' },
        ] as const} select={item => set('dateFormat', item)} />
        <Toggle label="顯示星期" value={value.weekday} change={item => set('weekday', item)} />
      </Panel>}
      {group === 'sections' && <Panel>
        <Toggle label="顯示區塊標題" value={value.sectionTitles} change={item => set('sectionTitles', item)} />
        {value.sectionTitles && <Choices label="區塊編號" active={[value.sectionNumbering]} items={NUMBER_CHOICES}
          select={item => set('sectionNumbering', item)} />}
        <Choices label="工項編號" active={[value.itemNumbering]} items={NUMBER_CHOICES} select={item => set('itemNumbering', item)} />
        <Choices label="區塊間空行數" active={[String(value.blankLines)]} items={BLANK_LINES} select={item => set('blankLines', Number(item))} />
        <Toggle label="區塊間加分隔線" value={value.divider} change={item => set('divider', item)} />
        <Toggle label="略過空白區塊" value={value.hideEmptySections} change={item => set('hideEmptySections', item)} />
        <Hint>{value.sectionTitles
          ? '關閉「略過空白區塊」時，未填內容的「待辦事項」仍會顯示標題。'
          : '空白區塊只會輸出標題。開啟「顯示區塊標題」即可比較。'}</Hint>
      </Panel>}
      {group === 'fields' && <Panel>
        <Toggle label="顯示欄位名稱" value={value.fieldNames} change={item => set('fieldNames', item)} />
        <Choices label="欄位排列" active={[value.fieldLayout]}
          items={[{ id: 'lines', label: '各自換行' }, { id: 'inline', label: '同一行' }] as const} select={item => set('fieldLayout', item)} />
        <Choices label="單位位置" active={[value.unitPosition]}
          items={[{ id: 'after', label: '數值後' }, { id: 'before', label: '數值前' }] as const} select={item => set('unitPosition', item)} />
        <Toggle label="數值與單位間留空格" value={value.unitSpace} change={item => set('unitSpace', item)} />
        <Toggle label="隱藏數值為零的欄位" value={value.hideZero} change={item => set('hideZero', item)} />
        <Hint>隱藏零值後，範例中的「缺失 0 件」會省略。</Hint>
      </Panel>}
      {group === 'percent' && <Panel>
        <Choices label="小數位數" active={[String(value.percentDigits)]} items={PERCENT_DIGITS} select={item => set('percentDigits', Number(item))} />
        <Choices label="取位方式" active={[value.percentRounding]}
          items={[{ id: 'round', label: '四捨五入' }, { id: 'truncate', label: '無條件捨去' }] as const} select={item => set('percentRounding', item)} />
        <Hint>例如 135／144，以整數顯示時，四捨五入為 94%，無條件捨去為 93%。</Hint>
      </Panel>}
      <Hint>這些是日報的預設格式。區塊或欄位有個別設定時，以個別設定為準。</Hint>
    </ScrollView>
  </View>;
}

const local = StyleSheet.create({
  top: { padding: c.spacing.sm, gap: c.spacing.xs, backgroundColor: c.surface, borderBottomWidth: 1, borderColor: c.borderSoft },
  tabs: { flexDirection: 'row', gap: c.spacing.xxs },
  tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: c.radius.sm, backgroundColor: c.card,
    borderWidth: 1, borderColor: 'transparent' },
  activeTab: AppStyles.chipSelected,
  tabLabel: { ...c.typography.footnote, fontWeight: '600', color: c.text },
  activeTabLabel: AppStyles.chipSelectedText,
  exampleScroll: { flexGrow: 0, maxHeight: 124 },
  example: { ...c.typography.footnote, lineHeight: 18, color: c.text, fontVariant: ['tabular-nums'] },
});
