import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DatePager, type DatePagerHandle } from '@/components/site/DatePager';
import { Ionicons } from '@expo/vector-icons';
import { AppTheme } from '@/constants/app-theme';

interface VoiceLog {
  id: string;
  timestamp: number;
  tags?: string[];
  priority?: '高' | '中' | '低';
  dueDate?: number;
}

interface VoiceCalendarProps {
  logs: VoiceLog[];
  selectedDate: string | null;
  onSelectDate: (dateString: string | null) => void;
  onClose: () => void;
  tagColors?: Record<string, string>;
}

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

export function VoiceCalendar({ logs, selectedDate, onSelectDate, onClose, tagColors = {} }: VoiceCalendarProps) {
  const [currentMonth, setCurrentMonth] = useState(() => {
    if (selectedDate) return new Date(selectedDate + 'T12:00:00');
    return new Date();
  });

  const generateDays = (page: Date) => {
    const year = page.getFullYear();
    const month = page.getMonth();
    
    const firstDay = new Date(year, month, 1);
    const lastDay = new Date(year, month + 1, 0);
    
    const days = [];
    const firstDayIndex = firstDay.getDay();
    
    // Empty slots before 1st of month
    for (let i = 0; i < firstDayIndex; i++) {
      days.push(null);
    }
    
    // Actual days
    for (let d = 1; d <= lastDay.getDate(); d++) {
      days.push(new Date(year, month, d));
    }
    
    // Pad to multiple of 7
    const totalSlots = Math.ceil(days.length / 7) * 7;
    while (days.length < totalSlots) {
      days.push(null);
    }
    
    // Split into rows of 7
    const rows = [];
    for (let i = 0; i < days.length; i += 7) {
      rows.push(days.slice(i, i + 7));
    }
    
    return rows;
  };

  const pager = React.useRef<DatePagerHandle>(null);

  const logMarkers = useMemo(() => {
    const markers: Record<string, Set<string>> = {};
    logs.forEach(log => {
      const d = new Date(log.timestamp);
      const dateStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      if (!markers[dateStr]) markers[dateStr] = new Set();
      if (log.tags && log.tags.length > 0) {
        log.tags.forEach(t => markers[dateStr].add(t));
      } else {
        markers[dateStr].add('紀錄');
      }
    });
    return markers;
  }, [logs]);

  const handleDayPress = (day: Date) => {
    const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    if (selectedDate === dateStr) {
      onSelectDate(null); // toggle off
    } else {
      onSelectDate(dateStr);
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.monthTitle}>
          {currentMonth.getFullYear()} 年 {currentMonth.getMonth() + 1} 月
        </Text>
        <View style={styles.navRow}>
          <TouchableOpacity accessibilityLabel="上個月" onPress={() => pager.current?.move(-1)} style={styles.navBtn}>
            <Ionicons name="chevron-back" size={20} color={AppTheme.text} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel="下個月" onPress={() => pager.current?.move(1)} style={styles.navBtn}>
            <Ionicons name="chevron-forward" size={20} color={AppTheme.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={onClose} style={[styles.navBtn, { marginLeft: 16 }]}>
            <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.weekdaysRow}>
        {WEEKDAYS.map(wd => (
          <View key={wd} style={styles.weekdayCell}>
            <Text style={styles.weekdayText}>{wd}</Text>
          </View>
        ))}
      </View>

      <DatePager ref={pager} page={currentMonth} unit="month" onPageChange={setCurrentMonth} renderPage={page => <View>
          {generateDays(page).map((row, rowIdx) => (
          <View key={`row-${rowIdx}`} style={styles.daysRow}>
            {row.map((day, dayIdx) => {
              if (!day) return <View key={`empty-${rowIdx}-${dayIdx}`} style={styles.dayCell} />;
              
              const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
              
              const today = new Date();
              const isToday = day.getFullYear() === today.getFullYear() && day.getMonth() === today.getMonth() && day.getDate() === today.getDate();
              const isSelected = selectedDate ? selectedDate === dateStr : isToday;
              
              const dots = logMarkers[dateStr] ? Array.from(logMarkers[dateStr]).sort() : []; // sort to have stable colors

              return (
                <TouchableOpacity 
                  key={dateStr} accessibilityLabel={dateStr} accessibilityState={{ selected: isSelected }}
                  style={[
                    styles.dayCell, 
                    isSelected && styles.dayCellSelected,
                    isToday && !isSelected && styles.dayCellToday
                  ]}
                  onPress={() => handleDayPress(day)}
                >
                  <Text style={[
                    styles.dayText,
                    isSelected && styles.dayTextSelected,
                    isToday && !isSelected && styles.dayTextToday
                  ]}>
                    {day.getDate()}
                  </Text>
                  
                  {/* Dots */}
                  <View style={styles.dotsRow}>
                    {dots.slice(0, 4).map(t => (
                      <View key={t} style={[styles.dot, { backgroundColor: tagColors[t] || AppTheme.accentSoft }]} />
                    ))}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
      </View>} />
      
      {selectedDate && (
        <View style={styles.footer}>
          <TouchableOpacity onPress={() => onSelectDate(null)} style={styles.clearBtn}>
            <Text style={styles.clearBtnText}>顯示所有日期</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.xl,
    padding: 16,
    marginHorizontal: 16,
    marginVertical: 8,
    borderWidth: 1,
    borderColor: AppTheme.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 5,
  },
  header: {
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
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  navBtn: {
    padding: 8,
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  weekdayCell: {
    flex: 1,
    alignItems: 'center',
  },
  weekdayText: {
    fontSize: 12,
    fontWeight: '600',
    color: AppTheme.textDim,
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  dayCell: {
    flex: 1,
    minWidth: 0,
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: AppTheme.radius.sm,
  },
  dayCellSelected: {
    backgroundColor: AppTheme.primaryFill,
  },
  dayCellToday: {
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft + '50',
  },
  dayText: {
    fontSize: 15,
    color: AppTheme.text,
    fontWeight: '500',
    marginBottom: 4,
  },
  dayTextSelected: {
    color: AppTheme.textOnPrimary,
    fontWeight: '700',
  },
  dayTextToday: {
    color: AppTheme.accentSoft,
    fontWeight: '700',
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 2,
    height: 4, // Reserve space so text doesn't jump
    maxWidth: '100%',
    overflow: 'hidden',
  },
  dot: {
    width: 4,
    height: 4,
    borderRadius: 2,
  },
  footer: {
    marginTop: 12,
    borderTopWidth: 1,
    borderTopColor: AppTheme.borderSoft,
    paddingTop: 12,
    alignItems: 'center',
  },
  clearBtn: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    borderRadius: AppTheme.radius.xl,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  clearBtnText: {
    fontSize: 13,
    fontWeight: '600',
    color: AppTheme.textSecondary,
  },
});
