/**
 * 輕量週日期條（無 FlatList，減少橫滑造成的發熱）
 * 相機回報／快速輸入共用
 */
import { Ionicons } from '@expo/vector-icons';
import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { AppTheme } from '@/constants/app-theme';
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  PanResponder,
} from 'react-native';
import {
  addDays,
  formatSelectedDateFull,
  formatWeekRange,
  getDayOfWeekStr,
  getLocalDateString,
  getMondayOfWeek,
  getMonthGrid,
  getWeekDays,
} from '@/lib/dateUtils';

export type ReportDateStripProps = {
  selectedDate: string; // YYYY-MM-DD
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
};

function parseDateStr(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

/** 內嵌月曆：選日後關閉並回傳 */
const DateStripCalendarModal = memo(function DateStripCalendarModal({
  visible,
  selectedDate,
  accentColor,
  onSelect,
  onClose,
}: {
  visible: boolean;
  selectedDate: string;
  accentColor: string;
  onSelect: (dateStr: string) => void;
  onClose: () => void;
}) {
  const selected = parseDateStr(selectedDate);
  const [year, setYear] = useState(selected.getFullYear());
  const [month, setMonth] = useState(selected.getMonth());

  useEffect(() => {
    if (!visible) return;
    const d = parseDateStr(selectedDate);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
  }, [visible, selectedDate]);

  const changeMonth = useCallback((delta: number) => {
    setMonth((prev) => {
      let next = prev + delta;
      let y = year;
      if (next < 0) {
        next = 11;
        y -= 1;
      } else if (next > 11) {
        next = 0;
        y += 1;
      }
      setYear(y);
      return next;
    });
  }, [year]);

  const todayStr = getLocalDateString(new Date());
  const weekdays = ['一', '二', '三', '四', '五', '六', '日'];
  const grid = useMemo(() => getMonthGrid(year, month), [year, month]);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          <Text style={styles.modalTitle}>選擇日期（可連點）</Text>
          <View style={styles.monthNavRow}>
            <TouchableOpacity onPress={() => changeMonth(-1)} accessibilityLabel="上個月">
              <Text style={[styles.monthNavButton, { color: accentColor }]}>‹</Text>
            </TouchableOpacity>
            <Text style={styles.monthTitle}>
              {year} 年 {month + 1} 月
            </Text>
            <TouchableOpacity onPress={() => changeMonth(1)} accessibilityLabel="下個月">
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
          <View style={styles.calendarGrid}>
            {grid.map((d, i) => {
              const dateStr = getLocalDateString(d);
              const isCurrentMonth = d.getMonth() === month;
              const isSelected = dateStr === selectedDate;
              const isToday = dateStr === todayStr;
              return (
                <TouchableOpacity
                  key={`${dateStr}_${i}`}
                  style={[styles.calendarDay, isSelected && { backgroundColor: accentColor }]}
                  onPress={() => onSelect(dateStr)}
                  accessibilityLabel={dateStr}
                >
                  <Text
                    style={[
                      styles.calendarDayText,
                      !isCurrentMonth && { color: AppTheme.textDim },
                      isToday && !isSelected && { color: accentColor, fontWeight: '700' },
                      isSelected && { color: AppTheme.white, fontWeight: '700' },
                    ]}
                  >
                    {d.getDate()}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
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
}: ReportDateStripProps) {
  const [currentMonday, setCurrentMonday] = useState(() =>
    getMondayOfWeek(parseDateStr(selectedDate))
  );
  const [showCalendar, setShowCalendar] = useState(false);
  const [collapsed, setCollapsed] = useState(defaultCollapsed);

  // 外部選日變更時，對齊到該週週一
  useEffect(() => {
    setCurrentMonday(getMondayOfWeek(parseDateStr(selectedDate)));
  }, [selectedDate]);

  const weekDays = useMemo(() => getWeekDays(currentMonday), [currentMonday]);
  const todayStr = useMemo(() => getLocalDateString(new Date()), []);
  const selectedFull = useMemo(
    () => formatSelectedDateFull(selectedDate),
    [selectedDate]
  );
  const isTodaySelected = selectedDate === todayStr;

  const shiftWeek = useCallback((dir: -1 | 1) => {
    setCurrentMonday((prev) => addDays(prev, dir * 7));
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (evt, gestureState) => {
          return Math.abs(gestureState.dx) > 20;
        },
        onPanResponderRelease: (evt, gestureState) => {
          if (gestureState.dx > 50) {
            shiftWeek(-1);
          } else if (gestureState.dx < -50) {
            shiftWeek(1);
          }
        },
      }),
    [shiftWeek]
  );

  const handleCalendarSelect = useCallback(
    (dateStr: string) => {
      onSelectDate(dateStr);
      if (closeCalendarOnSelect) setShowCalendar(false);
    },
    [onSelectDate, closeCalendarOnSelect]
  );

  const toggleCollapsed = useCallback(() => {
    setCollapsed((v) => !v);
  }, []);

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
              <Text style={styles.collapsedCaption}>回報日期</Text>
              <Text style={[styles.collapsedDateText, { color: AppTheme.text }]} numberOfLines={1}>
                {selectedFull}
                {isTodaySelected ? ' · 今天' : ''}
              </Text>
            </View>
          </TouchableOpacity>

          <TouchableOpacity
            onPress={() => setShowCalendar(true)}
            style={styles.collapsedSideBtn}
            accessibilityLabel="開啟月曆"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="calendar-outline" size={20} color={accentColor} />
          </TouchableOpacity>

          <TouchableOpacity
            onPress={toggleCollapsed}
            style={[styles.collapseToggleBtn, { borderColor: accentColor }]}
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
    <View style={styles.container}>
      <View style={styles.headerRow}>
        <TouchableOpacity
          onPress={() => shiftWeek(-1)}
          style={styles.weekNavBtn}
          accessibilityLabel="上一週"
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="chevron-back" size={20} color={accentColor} />
        </TouchableOpacity>

        <Text style={styles.rangeLabel}>{formatWeekRange(currentMonday)}</Text>

        <TouchableOpacity
          onPress={() => shiftWeek(1)}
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
            style={[styles.collapseToggleBtn, { borderColor: accentColor }]}
            accessibilityLabel="收起日期選擇"
            accessibilityState={{ expanded: true }}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          >
            <Ionicons name="chevron-up" size={18} color={accentColor} />
            <Text style={[styles.collapseToggleText, { color: accentColor }]}>收起</Text>
          </TouchableOpacity>
        ) : null}
      </View>

      <View style={styles.weekRow} {...panResponder.panHandlers}>
        {weekDays.map((d) => {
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
              <Text style={styles.dayOfWeekText}>{getDayOfWeekStr(d)}</Text>
              <View
                style={[
                  styles.dayCircle,
                  isSelected && { backgroundColor: accentColor },
                ]}
              >
                <Text
                  style={[
                    styles.dayNumberText,
                    isSelected && styles.dayNumberTextSelected,
                    !isSelected && isToday && { color: accentColor },
                  ]}
                >
                  {d.getDate()}
                </Text>
              </View>
            </TouchableOpacity>
          );
        })}
      </View>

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
    fontSize: 14,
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
    borderRadius: 999,
    borderWidth: 1,
    backgroundColor: AppTheme.card,
    minHeight: 32,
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
    borderRadius: 10,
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
    fontSize: 11,
    fontWeight: '600',
    color: AppTheme.textMuted,
    marginBottom: 2,
  },
  collapsedDateText: {
    fontSize: 15,
    fontWeight: '700',
  },
  collapsedSideBtn: {
    padding: 6,
  },

  weekRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  dateItem: {
    alignItems: 'center',
    width: 50,
  },
  dayOfWeekText: {
    fontSize: 12,
    color: AppTheme.textMuted,
    fontWeight: '600',
    marginBottom: 8,
  },
  dayCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
  },
  dayNumberText: {
    fontSize: 16,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
  dayNumberTextSelected: {
    color: AppTheme.white,
  },
  fullDateDisplay: {
    fontSize: 15,
    fontWeight: '500',
    color: AppTheme.textSecondary,
    paddingHorizontal: 16,
    marginTop: 12,
  },

  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(12, 8, 5, 0.78)',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: 24,
    paddingTop: 40,
  },
  modalContent: {
    backgroundColor: AppTheme.surface,
    borderRadius: 16,
    width: '100%',
    maxWidth: 380,
    borderWidth: 1,
    borderColor: AppTheme.border,
    padding: 20,
  },
  modalTitle: {
    fontSize: 18,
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
    fontSize: 18,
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
  calendarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  calendarDay: {
    width: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  calendarDayText: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '500',
  },
  modalCancelBtn: {
    backgroundColor: AppTheme.border,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  modalCancelBtnText: {
    color: AppTheme.textSecondary,
    fontSize: 16,
    fontWeight: '700',
  },
});
