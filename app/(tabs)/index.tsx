import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Dimensions, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';

const { width: SCREEN_W } = Dimensions.get('window');

// 首頁選單：圖示色皆屬同一咖啡暖色帶，僅微調層次
const MENU_ITEMS = [
  { id: 'progress', title: '進度管理', subtitle: '帷幕工程進度追蹤', icon: 'stats-chart', route: '/progress', color: AppTheme.modules.progress },
  { id: 'explore', title: '相機回報', subtitle: '現場拍照與浮水印', icon: 'camera', route: '/explore', color: AppTheme.modules.explore },
  { id: 'fast_input', title: '快速輸入', subtitle: '一鍵產生 LINE 報表', icon: 'flash', route: '/fast_input', color: AppTheme.modules.fast_input },
  { id: 'material', title: '材料管控', subtitle: '單元進場與安裝', icon: 'cube', route: '/material', color: AppTheme.modules.material },
  { id: 'todo', title: '待辦事項', subtitle: '工地任務與派工', icon: 'checkbox', route: '/todo', color: AppTheme.modules.todo },
  { id: 'forms', title: '各項表單', subtitle: '進出場與電梯申請', icon: 'file-tray-full', route: '/forms', color: AppTheme.modules.forms },
  { id: 'history', title: '歷史紀錄', subtitle: '出工歷史與照片查詢', icon: 'time', route: '/history', color: AppTheme.modules.history },
  { id: 'flashcards', title: '技師閃卡', subtitle: '結構工程技師備考', icon: 'book', route: '/flashcards', color: '#c9955a' },
];

const getFormattedToday = () => {
  const date = new Date();
  const y = date.getFullYear();
  const m = date.getMonth() + 1;
  const d = date.getDate();
  const wd = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][date.getDay()];
  return `${y}年${m}月${d}日 ${wd}`;
};

export default function HomeScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const bottomInset = useIosBottomInset(16);
  const [todayStr] = useState(() => getFormattedToday());

  return (
    <View style={styles.container}>
      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <View style={{ flex: 1 }}>
          <Text style={styles.headerSubtitle}>{todayStr}</Text>
          <Text style={styles.headerTitle}>工地管理系統</Text>
        </View>
        <View style={styles.headerAvatar}>
          <Ionicons name="person" size={22} color={AppTheme.accentSoft} />
        </View>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: bottomInset }]}
        showsVerticalScrollIndicator={false}
        contentInsetAdjustmentBehavior="automatic"
      >
        <View style={styles.gridContainer}>
          {MENU_ITEMS.map((item) => (
            <TouchableOpacity
              key={item.id}
              style={styles.card}
              activeOpacity={0.65}
              onPress={() => router.push(item.route as any)}
            >
              <View style={[styles.iconContainer, { backgroundColor: AppTheme.accentMuted }]}>
                <Ionicons name={item.icon as any} size={26} color={item.color} />
              </View>
              <Text style={styles.cardTitle}>{item.title}</Text>
              <Text style={styles.cardSubtitle} numberOfLines={2}>
                {item.subtitle}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: AppTheme.bg,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    paddingHorizontal: 16,
    paddingBottom: 12,
    backgroundColor: AppTheme.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.hairline,
  },
  headerSubtitle: {
    fontSize: 13,
    fontWeight: '500',
    color: AppTheme.textMuted,
    marginBottom: 4,
    letterSpacing: -0.08,
  },
  headerTitle: {
    fontSize: 34,
    fontWeight: '700',
    color: AppTheme.text,
    letterSpacing: 0.37,
    lineHeight: 41,
  },
  headerAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: AppTheme.card,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    marginBottom: 4,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: 12,
  },
  card: {
    width: (SCREEN_W - 32 - 12) / 2,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    padding: 16,
    minHeight: 128,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.22,
    shadowRadius: 4,
    elevation: 2,
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 14,
  },
  cardTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: AppTheme.text,
    marginBottom: 4,
    letterSpacing: -0.41,
  },
  cardSubtitle: {
    fontSize: 13,
    color: AppTheme.textMuted,
    fontWeight: '400',
    lineHeight: 18,
  },
});
