import React, { useMemo, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity, View, Platform, GestureResponderEvent, Animated } from 'react-native';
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
    if (selectedDate) return new Date(selectedDate);
    return new Date();
  });

  const generateDays = () => {
    const year = currentMonth.getFullYear();
    const month = currentMonth.getMonth();
    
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

  const daysRows = useMemo(() => generateDays(), [currentMonth.getFullYear(), currentMonth.getMonth()]);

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

  const slideAnim = React.useRef(new Animated.Value(0)).current;
  const fadeAnim = React.useRef(new Animated.Value(1)).current;

  const changeMonth = (offset: number) => {
    Animated.parallel([
      Animated.timing(slideAnim, {
        toValue: offset > 0 ? -30 : 30,
        duration: 150,
        useNativeDriver: true,
      }),
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 150,
        useNativeDriver: true,
      })
    ]).start(() => {
      setCurrentMonth(prev => {
        const next = new Date(prev);
        next.setMonth(prev.getMonth() + offset);
        return next;
      });
      
      slideAnim.setValue(offset > 0 ? 30 : -30);
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 200,
          useNativeDriver: true,
        }),
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        })
      ]).start();
    });
  };

  const handleDayPress = (day: Date) => {
    const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    if (selectedDate === dateStr) {
      onSelectDate(null); // toggle off
    } else {
      onSelectDate(dateStr);
    }
  };

  const [touchStartX, setTouchStartX] = useState(0);

  const handleTouchStart = (e: GestureResponderEvent) => {
    setTouchStartX(e.nativeEvent.pageX);
  };

  const handleTouchEnd = (e: GestureResponderEvent) => {
    const endX = e.nativeEvent.pageX;
    const diff = touchStartX - endX;
    
    // Swipe left (next month)
    if (diff > 50) {
      changeMonth(1);
    } 
    // Swipe right (prev month)
    else if (diff < -50) {
      changeMonth(-1);
    }
  };

  const getPriorityColor = (p: '高' | '中' | '低') => {
    switch (p) {
      case '高': return AppTheme.error;
      case '中': return AppTheme.warning;
      case '低': return '#4a7fb5';
      default: return AppTheme.textDim;
    }
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.monthTitle}>
          {currentMonth.getFullYear()} 年 {currentMonth.getMonth() + 1} 月
        </Text>
        <View style={styles.navRow}>
          <TouchableOpacity onPress={() => changeMonth(-1)} style={styles.navBtn}>
            <Ionicons name="chevron-back" size={20} color={AppTheme.text} />
          </TouchableOpacity>
          <TouchableOpacity onPress={() => changeMonth(1)} style={styles.navBtn}>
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

      <View 
        style={styles.swipeContainer}
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        <Animated.View style={{ transform: [{ translateX: slideAnim }], opacity: fadeAnim }}>
          {daysRows.map((row, rowIdx) => (
          <View key={`row-${rowIdx}`} style={styles.daysRow}>
            {row.map((day, dayIdx) => {
              if (!day) return <View key={`empty-${rowIdx}-${dayIdx}`} style={styles.dayCell} />;
              
              const dateStr = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
              const isSelected = selectedDate === dateStr;
              
              const today = new Date();
              const isToday = day.getFullYear() === today.getFullYear() && day.getMonth() === today.getMonth() && day.getDate() === today.getDate();
              
              const dots = logMarkers[dateStr] ? Array.from(logMarkers[dateStr]).sort() : []; // sort to have stable colors

              return (
                <TouchableOpacity 
                  key={dateStr} 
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
                    {dots.map(t => (
                      <View key={t} style={[styles.dot, { backgroundColor: tagColors[t] || AppTheme.accentSoft }]} />
                    ))}
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        ))}
        </Animated.View>
      </View>
      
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
    borderRadius: 16,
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
    fontSize: 18,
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
  swipeContainer: {
    width: '100%',
  },
  daysRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  dayCell: {
    flex: 1,
    maxWidth: '14.28%',
    aspectRatio: 1,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 8,
  },
  dayCellSelected: {
    backgroundColor: AppTheme.accentSoft,
  },
  dayCellToday: {
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft + '50',
  },
  dayText: {
    fontSize: 14,
    color: AppTheme.text,
    fontWeight: '500',
    marginBottom: 4,
  },
  dayTextSelected: {
    color: AppTheme.white,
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
    borderRadius: 16,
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
