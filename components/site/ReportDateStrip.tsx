import { DatePager, type DatePagerHandle } from './DatePager';
import { Ionicons } from '@expo/vector-icons';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppTheme, contrastingTextOn } from '@/constants/app-theme';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  formatSelectedDateFull,
  formatWeekRange,
  getDayOfWeekStr,
  getLocalDateString,
  getMondayOfWeek,
  getMonthGrid,
  getWeekDays,
} from '@/lib/dateUtils';

export type ReportDateStripProps = {
  selectedDate: string | null; // YYYY-MM-DD
  onSelectDate: (dateStr: string) => void;
  accentColor?: string;
  /**
   * 月曆點選後是否關閉。false 時可連續點選多個日期（快速輸入用）
   * @default true
   */
  closeCalendarOnSelect?: boolean;
  /** 底部說明；未傳則顯示完整西元日期 */
  footerText?: string;
  /**
   * 是否顯示「收起／展開」週曆按鈕（相機回報用）
   * @default false
   */
  collapsible?: boolean;
  /** collapsible 時的預設是否收起 */
  defaultCollapsed?: boolean;
  collapsedCaption?: string;
  /** 由外部控制是否收起（例如記住使用者上次的選擇）；有給時 defaultCollapsed 不作用 */
  collapsed?: boolean;
  onCollapsedChange?: (collapsed: boolean) => void;
  /** 精簡版：星期與日期數字較小、上下間距較窄（快速輸入用） */
  compact?: boolean;
};

function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 內嵌月曆：選日後關閉並回傳 */
export const DateStripCalendarModal = memo(function DateStripCalendarModal({
  visible,
  selectedDate,
  accentColor,
  onSelect,
  onClose,
  title = '選擇日期（可連點）',
  hint,
  markedDates,
  markedLabel = '有資料',
}: {
  visible: boolean;
  selectedDate: string | null;
  accentColor: string;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
  /** 上方的標題 */
  title?: string;
  /** 標題下方的小字說明 */
  hint?: string;
  /** 這些日子在數字下方加一個小圓點（例如：那天有備忘錄） */
  markedDates?: ReadonlySet<string>;
  /** 有圓點的日子，讀螢幕時多念的字 */
  markedLabel?: string;
}) {
  const anchor = selectedDate || getLocalDateString(new Date());
  const pager = useRef<DatePagerHandle>(null);
  const [month, setMonth] = useState(() => parseDateStr(anchor));
  useEffect(() => {
    if (visible) setMonth(parseDateStr(anchor));
  }, [visible, anchor]);

  const todayStr = getLocalDateString(new Date());
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>{title}</Text>
          {!!hint && <Text style={styles.modalHint}>{hint}</Text>}
          <View style={styles.monthNavRow}>
            <TouchableOpacity onPress={() => pager.current?.move(-1)} accessibilityLabel="上個月">
              <Text style={[styles.monthNavButton, { color: accentColor }]}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthTitle}>
              {month.getFullYear()} 年 {month.getMonth() + 1} 月
            </Text>
            <TouchableOpacity onPress={() => pager.current?.move(1)} accessibilityLabel="下個月">
              <Text style={[styles.monthNavButton, { color: accentColor }]}>›</Text>
            </TouchableOpacity>
          </View>
          <View style={styles.weekdayHeaderRow}>
            {weekdays.map((w) => (
              <Text key={w} style={styles.weekdayHeaderText}>
                {w}
              </Text>
            ))}
          </View>
          <DatePager ref={pager} page={month} unit="month" onPageChange={setMonth} renderPage={page => {
            const days = getMonthGrid(page.getFullYear(), page.getMonth());
            return Array.from({ length: 6 }, (_, week) => (
              <View style={styles.calendarRow} key={week}>
                {days.slice(week * 7, week * 7 + 7).map(d => {
                  const dateStr = getLocalDateString(d);
                  const isCurrentMonth = d.getMonth() === page.getMonth();
                  const isSelected = dateStr === selectedDate;
                  const isToday = dateStr === todayStr;
                  const isMarked = markedDates?.has(dateStr) ?? false;
                  return (
                    <TouchableOpacity
                      key={dateStr}
                      style={[styles.calendarDay, isSelected && { backgroundColor: accentColor }]}
                      onPress={() => onSelect(dateStr)}
                      accessibilityLabel={isMarked ? `${dateStr}，${markedLabel}` : dateStr}
                      accessibilityRole="button"
                      accessibilityState={{ selected: isSelected }}
                    >
                      <Text
                        style={[
                          styles.calendarDayText,
                          !isCurrentMonth && { color: AppTheme.textDim },
                          isToday && !isSelected && { color: accentColor, fontWeight: '700' },
                          isSelected && { color: contrastingTextOn(accentColor, AppTheme.textOnPrimary), fontWeight: '700' },
                        ]}
                      >
                        {d.getDate()}
                      </Text>
                      {isMarked && <View style={[styles.calendarMark, {
                        backgroundColor: isSelected ? contrastingTextOn(accentColor, AppTheme.textOnPrimary) : accentColor,
                      }, !isCurrentMonth && styles.calendarMarkFaded]} />}
                    </TouchableOpacity>
                  );
                })}
              </View>
            ));
          }} />
          <TouchableOpacity style={styles.modalCancelBtn} onPress={onClose}>
            <Text style={styles.modalCancelBtnText}>完成</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
});

function ReportDateStripInner({
  selectedDate,
  onSelectDate,
  accentColor = AppTheme.accentSoft,
  closeCalendarOnSelect = true,
  footerText,
  collapsible = false,
  defaultCollapsed = false,
  collapsedCaption = '回報日期',
  collapsed: collapsedProp,
  onCollapsedChange,
  compact = false,
}: ReportDateStripProps) {
  const anchor = selectedDate || getLocalDateString(new Date());
  const pager = useRef<DatePagerHandle>(null);
  const [currentMonday, setCurrentMonday] = useState(() =>
    getMondayOfWeek(parseDateStr(anchor))
  );
  const [showCalendar, setShowCalendar] = useState(false);
  const [collapsedState, setCollapsedState] = useState(defaultCollapsed);
  const collapsed = collapsedProp ?? collapsedState;

  // 外部選日變更時，對齊到該週週一
  useEffect(() => {
    setCurrentMonday(getMondayOfWeek(parseDateStr(anchor)));
  }, [anchor]);

  const todayStr = getLocalDateString(new Date());
  const selectedFull = useMemo(
    () => selectedDate ? formatSelectedDateFull(selectedDate) : '尚未選擇日期',
    [selectedDate]
  );
  const isTodaySelected = selectedDate === todayStr;

  const handleCalendarSelect = useCallback(
    (dateStr: string) => {
      setCurrentMonday(getMondayOfWeek(parseDateStr(dateStr)));
      onSelectDate(dateStr);
      if (closeCalendarOnSelect) setShowCalendar(false);
    },
    [onSelectDate, closeCalendarOnSelect]
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsedState(!collapsed);
    onCollapsedChange?.(!collapsed);
  }, [collapsed, onCollapsedChange]);

  // ── 收起：精簡列（目前日期 + 月曆 + 展開） ──
  if (collapsible && collapsed) {
    return (
      <View style={[styles.container, styles.containerCollapsed]}>
        <View style={styles.collapsedRow}>
          <TouchableOpacity
            style={styles.collapsedDateHit}
            onPress={() => setShowCalendar(true)}
            accessibilityLabel="選擇日期"
            activeOpacity={0.75}
          >
            <View style={[styles.collapsedIconWrap, { borderColor: accentColor }]}>
              <Ionicons name="calendar" size={16} color={accentColor} />
            </View>
            <View style={styles.collapsedTextCol}>
              {/* 「今天」放在上方小字，避免窄螢幕把日期後面截掉 */}
              <Text style={styles.collapsedCaption} numberOfLines={1}>
                {collapsedCaption}
                {isTodaySelected ? <Text style={{ color: accentColor }}> · 今天</Text> : null}
              </Text>
              {/* 戶外大字時日期自動縮小，不會變成「星…」 */}
              <Text style={[styles.collapsedDateText, { color: AppTheme.text }]} numberOfLines={1}
                adjustsFontSizeToFit minimumFontScale={0.75}>
                {selectedFull}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={toggleCollapsed}
            style={[styles.collapseToggleBtn, compact && styles.collapseToggleCompact, { borderColor: accentColor }]}
            accessibilityLabel="展開日期選擇"
            accessibilityState={{ expanded: false }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-down" size={18} color={accentColor} />
            <Text style={[styles.collapseToggleText, { color: accentColor }]}>展開</Text>
          </TouchableOpacity>
        </View>

        <DateStripCalendarModal
          visible={showCalendar}
          selectedDate={selectedDate}
          accentColor={accentColor}
          onSelect={handleCalendarSelect}
          onClose={() => setShowCalendar(false)}
        />
      </View>
    );
  }

  // ── 展開（或非 collapsible）：完整週曆 ──
  return (
    <View style={[styles.container, compact && styles.containerCompact]}>
      <View style={[styles.headerRow, compact && styles.headerRowCompact]}>
        <TouchableOpacity
          onPress={() => pager.current?.move(-1)}
          style={styles.weekNavBtn}
          accessibilityLabel="上一週"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={20} color={accentColor} />
        </TouchableOpacity>

        <Text style={styles.rangeLabel}>{formatWeekRange(currentMonday)}</Text>

        <TouchableOpacity
          onPress={() => pager.current?.move(1)}
          style={styles.weekNavBtn}
          accessibilityLabel="下一週"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-forward" size={20} color={accentColor} />
        </TouchableOpacity>

        <TouchableOpacity
          onPress={() => setShowCalendar(true)}
          style={styles.calendarIconBtn}
          accessibilityLabel="開啟月曆"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="calendar-outline" size={22} color={accentColor} />
        </TouchableOpacity>

        {collapsible ? (
          <TouchableOpacity
            onPress={toggleCollapsed}
            style={[styles.collapseToggleBtn, compact && styles.collapseToggleCompact, { borderColor: accentColor }]}
            accessibilityLabel="收起日期選擇"
            accessibilityState={{ expanded: true }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-up" size={18} color={accentColor} />
            <Text style={[styles.collapseToggleText, { color: accentColor }]}>收起</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <DatePager ref={pager} page={currentMonday} unit="week" onPageChange={setCurrentMonday} renderPage={page => <View style={styles.weekRow}>
        {getWeekDays(page).map((d) => {
          const dateStr = getLocalDateString(d);
          const isSelected = dateStr === selectedDate;
          const isToday = dateStr === todayStr;
          return (
            <TouchableOpacity
              key={dateStr}
              style={styles.dateItem}
              onPress={() => onSelectDate(dateStr)}
              accessibilityLabel={dateStr}
              accessibilityState={{ selected: isSelected }}
            >
              <Text style={[styles.dayOfWeekText, compact && styles.dayOfWeekTextCompact]}>{getDayOfWeekStr(d)}</Text>
              <View
                style={[
                  styles.dayCircle,
                  compact && styles.dayCircleCompact,
                  isSelected && { backgroundColor: accentColor },
                ]}
              >
                <Text
                  style={[
                    styles.dayNumberText,
                    compact && styles.dayNumberTextCompact,
                    isSelected && { color: contrastingTextOn(accentColor, AppTheme.textOnPrimary) },
                    !isSelected && isToday && { color: accentColor },
                  ]}
                >
                  {d.getDate()}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>} />

      {/* footerText 傳空字串可隱藏說明；undefined 則顯示完整日期 */}
      {footerText !== '' && (
        <Text style={styles.fullDateDisplay}>
          {footerText ?? selectedFull}
        </Text>
      )}

      <DateStripCalendarModal
        visible={showCalendar}
        selectedDate={selectedDate}
        accentColor={accentColor}
        onSelect={handleCalendarSelect}
        onClose={() => setShowCalendar(false)}
      />
    </View>
  );
}

export const ReportDateStrip = memo(ReportDateStripInner);

const styles = StyleSheet.create({
  container: {
    backgroundColor: AppTheme.bg,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.card,
  },
  containerCollapsed: {
    paddingBottom: 8,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    marginBottom: 8,
    gap: 4,
  },
  weekNavBtn: {
    padding: 4,
  },
  rangeLabel: {
    flex: 1,
    textAlign: 'center',
    fontSize: 15,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  calendarIconBtn: {
    padding: 4,
    marginLeft: 4,
  },
  collapseToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    marginLeft: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: AppTheme.radius.pill,
    borderWidth: 1,
    backgroundColor: AppTheme.card,
    minHeight: 44,
  },
  collapseToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  collapsedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingTop: 4,
    gap: 8,
  },
  collapsedDateHit: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minWidth: 0,
    paddingVertical: 4,
  },
  collapsedIconWrap: {
    width: 34,
    height: 34,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    backgroundColor: AppTheme.card,
    alignItems: 'center',
    justifyContent: 'center',
  },
  collapsedTextCol: {
    flex: 1,
    minWidth: 0,
  },
  collapsedCaption: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textMuted,
    marginBottom: 2,
  },
  collapsedDateText: {
    fontSize: 15,
    fontWeight: '700',
  },

  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  dateItem: {
    alignItems: 'center',
    flex: 1,
    minHeight: 44,
  },
  dayOfWeekText: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '600',
    marginBottom: 8,
  },
  dayCircle: {
    width: '90%',
    maxWidth: 36,
    aspectRatio: 1,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayNumberText: {
    fontSize: 16,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  // 精簡版：數字一列從約 80 縮到約 52 高，數字不再顯得又高又空
  containerCompact: { paddingBottom: 6 },
  collapseToggleCompact: { minHeight: 32, paddingVertical: 3 },
  headerRowCompact: { marginBottom: 2 },
  dayOfWeekTextCompact: { fontSize: 11, marginBottom: 2 },
  dayCircleCompact: { width: 30, maxWidth: 30, height: 30, aspectRatio: undefined, borderRadius: 15 },
  dayNumberTextCompact: { fontSize: 15, lineHeight: 18, fontVariant: ['tabular-nums'] },
  fullDateDisplay: {
    fontSize: 15,
    fontWeight: '500',
    color: AppTheme.textSecondary,
    paddingHorizontal: 16,
    marginTop: 12,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 24,
    paddingTop: 40,
  },
  modalContent: {
    backgroundColor: AppTheme.surface,
    borderRadius: AppTheme.radius.xl,
    width: '100%',
    maxWidth: 380,
    borderWidth: 1,
    borderColor: AppTheme.border,
    padding: 20,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: AppTheme.text,
    marginBottom: 12,
  },
  monthNavRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  monthTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: AppTheme.text,
  },
  monthNavButton: {
    fontSize: 28,
    paddingHorizontal: 16,
  },
  weekdayHeaderRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayHeaderText: {
    flex: 1,
    textAlign: 'center',
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
  },
  calendarRow: { flexDirection: 'row' },
  calendarDay: {
    flex: 1,
    minWidth: 0,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: AppTheme.radius.sm,
  },
  calendarDayText: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '500',
  },
  calendarMark: { position: 'absolute', bottom: '14%', width: 6, height: 6, borderRadius: 3 },
  calendarMarkFaded: { opacity: 0.45 },
  modalHint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19, marginTop: -6, marginBottom: 10 },
  modalCancelBtn: {
    backgroundColor: AppTheme.border,
    paddingVertical: 14,
    borderRadius: AppTheme.radius.lg,
    alignItems: 'center',
    marginTop: 12,
  },
  modalCancelBtnText: {
    color: AppTheme.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
});
