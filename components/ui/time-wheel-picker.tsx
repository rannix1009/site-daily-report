/**
 * 時間滾輪選擇（材料/機具進出場申請單、施工電梯申請單、快速輸入、相機回報共用）
 * - TimeWheelPickerModal：「時 : 分」兩個滾輪，下面取消／確定
 * - TimeSelectField：顯示目前時間的方框，點了打開滾輪
 */
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { AppTheme } from '@/constants/app-theme';

const ITEM_HEIGHT = 44;
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

/**
 * 一個滾輪：打開時直接停在目前的值，上下滑或直接點數字都可以選。
 * iPhone 上程式捲動滾輪也會送出「滑動結束」，所以只有滾輪停的位置真的換了才改值，
 * 避免程式捲動回頭把值蓋掉。
 */
export function WheelPicker({ data, value, onChange, label }: {
  data: string[];
  value: string;
  onChange: (value: string) => void;
  /** 讀螢幕用的名稱，例如「時」 */
  label?: string;
}) {
  const listRef = React.useRef<FlatList<string>>(null);
  const paddedData = React.useMemo(() => ['', '', ...data, '', ''], [data]);
  const [initialIndex] = React.useState(() => Math.max(0, data.indexOf(value)));
  /** 滾輪現在停在第幾個 */
  const shownIndex = React.useRef(initialIndex);
  const valueIndex = data.indexOf(value);

  // 值從外面改變（點數字、讀螢幕調整）才把滾輪捲過去
  React.useEffect(() => {
    if (valueIndex < 0 || valueIndex === shownIndex.current) return;
    shownIndex.current = valueIndex;
    listRef.current?.scrollToOffset({ offset: valueIndex * ITEM_HEIGHT, animated: true });
  }, [valueIndex]);

  const handleScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const index = Math.min(data.length - 1, Math.max(0, Math.round(e.nativeEvent.contentOffset.y / ITEM_HEIGHT)));
    if (index === shownIndex.current) return;
    shownIndex.current = index;
    onChange(data[index]);
  };

  const step = (delta: number) => {
    const next = data[Math.min(data.length - 1, Math.max(0, valueIndex + delta))];
    if (next !== undefined && next !== value) onChange(next);
  };

  return (
    <View style={styles.wheel} accessible accessibilityRole="adjustable" accessibilityLabel={label}
      accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => step(event.nativeEvent.actionName === 'increment' ? 1 : -1)}>
      <View style={styles.wheelBand} pointerEvents="none" />
      <FlatList
        ref={listRef}
        data={paddedData}
        keyExtractor={(_, index) => String(index)}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        initialScrollIndex={initialIndex}
        initialNumToRender={paddedData.length}
        onMomentumScrollEnd={handleScroll}
        onScrollEndDrag={handleScroll}
        getItemLayout={(_, index) => ({ length: ITEM_HEIGHT, offset: ITEM_HEIGHT * index, index })}
        renderItem={({ item }) => (
          <Pressable style={styles.wheelItem} disabled={!item} onPress={() => item && item !== value && onChange(item)}
            importantForAccessibility="no">
            <Text style={[styles.wheelText, item === value && styles.wheelTextActive]}>{item}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

/**
 * 選時間的滾輪視窗。要顯示時才放進畫面（每次打開都重新建立），一打開就停在 initialTime。
 */
export function TimeWheelPickerModal({ title = '選擇時間', initialTime = '09:00', onClose, onSelect }: {
  title?: string;
  /** HH:MM */
  initialTime?: string;
  onClose: () => void;
  onSelect: (time: string) => void;
}) {
  const [initialHour = '09', initialMinute = '00'] = initialTime.split(':');
  const [hour, setHour] = React.useState(initialHour.padStart(2, '0'));
  const [minute, setMinute] = React.useState(initialMinute.padStart(2, '0'));

  return (
    <Modal visible animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={styles.content}>
          <Text style={styles.title} accessibilityRole="header">{title}</Text>
          <View style={styles.wheels}>
            <WheelPicker data={HOURS} value={hour} onChange={setHour} label="時" />
            <Text style={styles.colon}>:</Text>
            <WheelPicker data={MINUTES} value={minute} onChange={setMinute} label="分" />
          </View>
          <View style={styles.actions}>
            <TouchableOpacity onPress={onClose} style={[styles.button, styles.cancel]} accessibilityRole="button">
              <Text style={styles.cancelText}>取消</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { onSelect(`${hour}:${minute}`); onClose(); }}
              style={[styles.button, styles.confirm]} accessibilityRole="button" accessibilityLabel={`確定 ${hour}:${minute}`}>
              <Text style={styles.confirmText}>確定</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** 顯示目前時間的方框，點了打開滾輪 */
export function TimeSelectField({ value, onPress, label = '時間', style }: {
  /** HH:MM */
  value: string;
  onPress: () => void;
  label?: string;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <TouchableOpacity style={[styles.field, style]} onPress={onPress} accessibilityRole="button"
      accessibilityLabel={`${label} ${value}`} accessibilityHint="打開滾輪選擇時間">
      <Ionicons name="time-outline" size={20} color={AppTheme.accentSoft} />
      <Text style={styles.fieldValue}>{value}</Text>
      <Text style={styles.fieldHint}>點這裡選時間</Text>
      <Ionicons name="chevron-down" size={18} color={AppTheme.textMuted} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  wheel: { height: ITEM_HEIGHT * 5, width: 80, overflow: 'hidden' },
  wheelBand: {
    position: 'absolute', top: ITEM_HEIGHT * 2, left: 0, right: 0, height: ITEM_HEIGHT,
    borderTopWidth: 1, borderBottomWidth: 1, borderColor: AppTheme.accent,
  },
  wheelItem: { height: ITEM_HEIGHT, justifyContent: 'center', alignItems: 'center' },
  wheelText: { fontSize: 22, color: AppTheme.textDim, fontVariant: ['tabular-nums'] },
  wheelTextActive: { color: AppTheme.text, fontWeight: 'bold' },
  overlay: { flex: 1, backgroundColor: AppTheme.overlay, justifyContent: 'center', alignItems: 'center', padding: 20 },
  content: { backgroundColor: AppTheme.card, borderRadius: AppTheme.radius.sheet, padding: 20, width: '100%', maxWidth: 400 },
  title: { fontSize: 17, fontWeight: '700', color: AppTheme.text, marginBottom: 16, textAlign: 'center' },
  wheels: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', marginVertical: 20 },
  colon: { fontSize: 22, color: AppTheme.white, marginHorizontal: 10, fontWeight: '700' },
  actions: { flexDirection: 'row', gap: 16, marginTop: 10 },
  button: { flex: 1, padding: 12, alignItems: 'center', borderRadius: AppTheme.radius.sm },
  cancel: { backgroundColor: AppTheme.elevated },
  cancelText: { color: AppTheme.white, fontSize: 16 },
  confirm: { backgroundColor: AppTheme.accentStrong },
  confirmText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
  field: {
    flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 52, paddingHorizontal: 12, marginBottom: 5,
    borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset,
  },
  fieldValue: { color: AppTheme.text, fontSize: 22, fontWeight: '700', fontVariant: ['tabular-nums'] },
  fieldHint: { flex: 1, color: AppTheme.textMuted, fontSize: 13, textAlign: 'right' },
});
