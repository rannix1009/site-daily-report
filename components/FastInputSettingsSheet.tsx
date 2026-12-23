import { ClockFormatSettings, SettingGroup, type useClockFormat } from '@/components/site/TimeOptions';
import { formatSample, type TimeFormat } from '@/lib/timeFormat';
/**
 * 快速輸入的「預設值設定」（右上角齒輪，名稱和相機回報的一樣）：
 * - 選項之間加空格（開：C棟 3F 灌漿／關：C棟3F灌漿）
 * - 日期的連接符號（115.12.17／115/12/17／115-12-17／115 12 17）
 * - 材料編號：材料改名、新增、刪除、編號格式（和相機回報共用）
 * - 排列順序：把項目「固定」後，每次輸入都會排在最前面（第 1、第 2、第 3…），長按 ≡ 可拖曳調整；
 *   沒固定的項目照點選的順序接在後面。上方的預覽會照設定排出範例。
 * 每個項目一張卡片，顏色和它的選項相同。
 */
import { MaterialCodeSettingsSection } from '@/components/material/MaterialCodeSettingsSection';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { SpacingSwitchRow } from '@/components/site/SpacingSwitchRow';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import {
  DATE_SEPARATORS,
  DATE_SOURCE,
  formatFastInputDate,
  type FastInputSettings,
} from '@/lib/fastInputLayout';
import { getLocalDateString } from '@/lib/dateUtils';
import { isEmbedTypeCategory, sortCategories, type SitePresetCategory } from '@/lib/sitePresets';
import type { DragRowPosition } from '@/lib/sitePresetOrder';
import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Modal, Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedRef, useAnimatedScrollHandler, useSharedValue } from 'react-native-reanimated';

type LayoutItem = { id: string; title: string; color: string; sample: string };

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 預覽用的範例文字 */
function sampleOf(category: SitePresetCategory, format?: TimeFormat): string {
  if (category.kind === 'floor') return '12F';
  if (category.kind === 'materialCode') return 'M001';
  if (category.kind === 'progress') return '3/10完成30%';
  if (category.kind === 'percent') return '50%';
  if (category.kind === 'time') {
    if (format) return formatSample(format);
    const now = new Date();
    return `${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
  }
  return category.items[0] ?? category.title;
}

/** 排列設定裡的項目：日期 + 會寫進文字的分類（專案名稱點了也會寫入，可以固定位置；MJ／PMJ 在快速輸入不顯示） */
export function fastInputLayoutItems(categories: SitePresetCategory[], separator: string, format?: TimeFormat): LayoutItem[] {
  return [
    { id: DATE_SOURCE, title: '日期', color: AppTheme.accentSoft, sample: formatFastInputDate(getLocalDateString(new Date()), separator) },
    ...sortCategories(categories)
      .filter((c) => !isEmbedTypeCategory(c))
      .map((c) => ({ id: c.id, title: c.title, color: c.color || AppTheme.accentSoft, sample: sampleOf(c, format) })),
  ];
}

/** 六碼色加上透明度（卡片底色用淡淡的同色） */
const tint = (color: string, alpha: string) => /^#[0-9a-f]{6}$/i.test(color) ? color + alpha : AppTheme.card;

export function FastInputSettingsSheet({ visible, onClose, categories, settings, onChange, spacing, clockPrefs }: {
  clockPrefs: ReturnType<typeof useClockFormat>;
  visible: boolean;
  onClose: () => void;
  categories: SitePresetCategory[];
  settings: FastInputSettings;
  onChange: (next: FastInputSettings) => void;
  /** 選項之間加空格（改了馬上生效） */
  spacing: { value: boolean; onChange: (spaced: boolean) => void };
}) {
  const items = useMemo(() => fastInputLayoutItems(categories, settings.dateSeparator, clockPrefs.format),
    [categories, settings.dateSeparator, clockPrefs.format]);
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  /** 已刪除的項目不顯示 */
  const pinned = settings.pinned.map((id) => byId.get(id)).filter((item): item is LayoutItem => Boolean(item));
  const others = items.filter((item) => !settings.pinned.includes(item.id));

  const scrollRef = useAnimatedRef<Animated.ScrollView>();
  const scrollOffset = useSharedValue(0);
  const contentHeight = useSharedValue(0);
  const positions = useSharedValue<DragRowPosition[]>([]);
  const dropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onScroll = useAnimatedScrollHandler({ onScroll: (event) => { scrollOffset.value = event.contentOffset.y; } });

  const setPinned = (ids: string[]) => {
    positions.value = [];
    onChange({ ...settings, pinned: ids });
  };
  const pin = (id: string) => setPinned([...pinned.map((item) => item.id), id]);
  const unpin = (id: string) => setPinned(pinned.map((item) => item.id).filter((other) => other !== id));
  const move = (from: number, to: number) => {
    const ids = pinned.map((item) => item.id);
    const [moved] = ids.splice(from, 1);
    ids.splice(to, 0, moved);
    onChange({ ...settings, pinned: ids });
  };

  const card = (item: LayoutItem, number?: number) => (
    <>
      {number !== undefined && (
        <View style={[styles.number, { backgroundColor: item.color }]}>
          <Text style={styles.numberText}>{number}</Text>
        </View>
      )}
      <View style={styles.cardText}>
        <Text style={styles.cardTitle} numberOfLines={1}>{item.title}</Text>
        <Text style={styles.cardSample} numberOfLines={1}>例：{item.sample}</Text>
      </View>
      <TouchableOpacity style={[styles.pinButton, number !== undefined && styles.unpinButton]}
        onPress={() => number !== undefined ? unpin(item.id) : pin(item.id)} accessibilityRole="button"
        accessibilityLabel={number !== undefined ? `取消固定 ${item.title}` : `固定 ${item.title}，排在第 ${pinned.length + 1} 個`}>
        <Ionicons name={number !== undefined ? 'close' : 'pin-outline'} size={15}
          color={number !== undefined ? AppTheme.textSecondary : AppTheme.accent} />
        <Text style={[styles.pinText, number !== undefined && styles.unpinText]}>
          {number !== undefined ? '取消' : `固定為第 ${pinned.length + 1}`}
        </Text>
      </TouchableOpacity>
    </>
  );

  const example = formatFastInputDate(getLocalDateString(new Date()), settings.dateSeparator);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
      <GestureHandlerRootView key={String(visible)} style={styles.root}>
        <View style={styles.overlay}>
          <View style={styles.sheet}>
            <View style={styles.grabber} />
            <View style={styles.header}>
              <Text style={styles.title}>預設值設定</Text>
              <TouchableOpacity onPress={onClose} style={AppStyles.sheetCloseButton} hitSlop={8} accessibilityLabel="關閉">
                <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>
            <Animated.ScrollView ref={scrollRef} style={styles.body} contentContainerStyle={styles.bodyContent}
              showsVerticalScrollIndicator={false} scrollEnabled={!dragging} onScroll={onScroll} scrollEventThrottle={16}
              onContentSizeChange={(_, height) => { contentHeight.value = height; }}>
              <SettingGroup title="選項之間的空格" icon="resize-outline" summary={spacing.value ? '加空格' : '不加空格'}>
                <SpacingSwitchRow value={spacing.value} onChange={spacing.onChange} style={styles.spacingRow} />
              </SettingGroup>
              <SettingGroup title="日期的連接符號" icon="calendar-outline" summary={example}>
                <View style={styles.segmented} accessibilityRole="radiogroup">
                  {DATE_SEPARATORS.map((option) => {
                    const active = settings.dateSeparator === option.value;
                    return (
                      <TouchableOpacity key={option.label} style={[styles.segment, active && styles.segmentActive]}
                        onPress={() => onChange({ ...settings, dateSeparator: option.value })}
                        accessibilityRole="radio" accessibilityState={{ selected: active }}>
                        <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{option.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <Text style={styles.hint}>點上方的日期會寫入「{example}」，連續點同一年的日期只寫月日。</Text>
              </SettingGroup>
              <SettingGroup title="時間格式" icon="time-outline" summary={formatSample(clockPrefs.format)}>
                <ClockFormatSettings value={clockPrefs.format} change={clockPrefs.save} />
                {!!clockPrefs.error && <Text style={styles.hint}>{clockPrefs.error}</Text>}
              </SettingGroup>
              <SettingGroup title="材料編號" icon="cube-outline"><MaterialCodeSettingsSection /></SettingGroup>

              <SettingGroup title="排列順序" icon="reorder-three-outline" summary={'固定 ' + pinned.length + ' 項'}>
                <Text style={styles.hint}>
                  固定的項目，不管什麼時候點，都會排在文字的最前面，依照第 1、第 2、第 3… 的順序。沒固定的項目照點選的順序接在後面。
                </Text>
                <View style={styles.preview} accessibilityLabel="排列預覽">
                  <Text style={styles.previewLabel}>預覽</Text>
                  <View style={styles.previewRow}>
                    {pinned.map((item, index) => (
                      <View key={item.id} style={[styles.previewChip, { borderColor: item.color, backgroundColor: tint(item.color, '1F') }]}>
                        <Text style={[styles.previewNumber, { color: item.color }]}>{index + 1}</Text>
                        <Text style={styles.previewText} numberOfLines={1}>{item.sample}</Text>
                      </View>
                    ))}
                    <View style={[styles.previewChip, styles.previewRest]}>
                      <Text style={styles.previewRestText}>{pinned.length ? '其他內容照點選順序…' : '全部照點選順序…'}</Text>
                    </View>
                  </View>
                </View>

                <Text style={styles.section}>固定在最前面</Text>
                {pinned.length > 1 && <Text style={styles.hint}>長按左邊 ≡ 上下拖曳，調整第幾個。</Text>}
                {pinned.length === 0 ? (
                  <View style={styles.empty}>
                    <Text style={styles.emptyText}>還沒有固定的項目。在下面的卡片按「固定」，就會排到這裡。</Text>
                  </View>
                ) : (
                  <View>
                    {pinned.map((item, index) => (
                      <DraggableSettingsRow key={item.id} index={index} count={pinned.length} estimatedRowHeight={62}
                        positions={positions} dropIndicator={dropIndicator} scrollRef={scrollRef} scrollOffset={scrollOffset}
                        scrollContentHeight={contentHeight} onMove={move} onDragActiveChange={setDragging}
                        moveLabel={`第 ${index + 1} 個 ${item.title}`} accessibleMove
                        containerStyle={[styles.card, { borderColor: item.color, backgroundColor: tint(item.color, '14') }]}
                        rowStyle={styles.cardRow} handleStyle={styles.handle}>
                        {card(item, index + 1)}
                      </DraggableSettingsRow>
                    ))}
                  </View>
                )}

                <Text style={styles.section}>其他項目（照點選順序）</Text>
                {others.map((item) => (
                  <View key={item.id} style={[styles.card, styles.cardRow, styles.cardLoose, { borderColor: item.color }]}>
                    <View style={[styles.dot, { backgroundColor: item.color }]} />
                    {card(item)}
                  </View>
                ))}
                <Text style={styles.footnote}>
                  按「發送」時只會送出輸入框裡的文字。項目的新增、刪除和上下順序，請在快速輸入頁直接調整。
                </Text>
              </SettingGroup>
            </Animated.ScrollView>
            <TouchableOpacity style={[AppStyles.primaryButton, styles.done]} onPress={onClose} accessibilityRole="button">
              <Text style={AppStyles.primaryButtonText}>完成</Text>
            </TouchableOpacity>
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  overlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
    paddingTop: Platform.OS === 'ios' ? 56 : 40,
  },
  sheet: {
    backgroundColor: AppTheme.surface,
    borderRadius: AppTheme.radius.sheet,
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
    boxShadow: AppTheme.shadow.floating,
  },
  grabber: { width: 36, height: 5, borderRadius: 3, backgroundColor: AppTheme.borderMuted, alignSelf: 'center', marginTop: 8 },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 14,
    paddingBottom: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  title: { fontSize: 17, fontWeight: '700', color: AppTheme.text },
  body: { paddingHorizontal: 16, flexGrow: 0, flexShrink: 1 },
  bodyContent: { paddingTop: 4, paddingBottom: 12 },
  section: { ...AppStyles.sectionTitle, marginTop: 14, marginBottom: 6 },
  hint: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18, marginBottom: 8 },
  spacingRow: { backgroundColor: AppTheme.card, borderColor: AppTheme.border, borderRadius: AppTheme.radius.lg, marginBottom: 0 },
  segmented: { flexDirection: 'row', gap: 6, marginBottom: 6 },
  segment: {
    flex: 1,
    minHeight: 38,
    borderRadius: AppTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  segmentActive: AppStyles.chipSelected,
  segmentText: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  segmentTextActive: { color: AppTheme.accentSoft },
  preview: {
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    padding: 10,
  },
  previewLabel: { color: AppTheme.textMuted, fontSize: 11, fontWeight: '700', marginBottom: 6 },
  previewRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  previewChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: AppTheme.radius.sm,
    paddingHorizontal: 8,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  previewNumber: { fontSize: 11, fontWeight: '800' },
  previewText: { color: AppTheme.text, fontSize: 13, fontWeight: '700', flexShrink: 1 },
  previewRest: { borderStyle: 'dashed', borderColor: AppTheme.borderMuted },
  previewRestText: { color: AppTheme.textMuted, fontSize: 12 },
  empty: {
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: AppTheme.borderMuted,
    padding: 12,
  },
  emptyText: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 18 },
  card: {
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderLeftWidth: 4,
    backgroundColor: AppTheme.card,
    marginBottom: 6,
  },
  cardRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 8, paddingVertical: 4 },
  cardLoose: { paddingLeft: 12 },
  handle: { width: 32, minHeight: 40, marginRight: 0, borderRadius: AppTheme.radius.sm },
  number: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  numberText: { color: AppTheme.textOnPrimary, fontSize: 13, fontWeight: '800' },
  dot: { width: 10, height: 10, borderRadius: 5 },
  cardText: { flex: 1, minWidth: 0 },
  cardTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  cardSample: { color: AppTheme.textMuted, fontSize: 12, marginTop: 1 },
  pinButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    minHeight: 34,
    paddingHorizontal: 10,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  unpinButton: { paddingHorizontal: 8 },
  pinText: { color: AppTheme.accent, fontSize: 12, fontWeight: '700' },
  unpinText: { color: AppTheme.textSecondary },
  footnote: { color: AppTheme.textDim, fontSize: 11, lineHeight: 16, marginTop: 8 },
  done: {
    marginHorizontal: 16, marginTop: 6, marginBottom: 14, minHeight: 46, borderRadius: AppTheme.radius.lg,
    alignItems: 'center', justifyContent: 'center',
  },
});
