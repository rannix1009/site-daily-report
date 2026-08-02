import { Tabs } from 'expo-router';

/**
 * 使用 Tabs（隱藏 tab bar）而非 Stack：
 * - Tabs 預設 lazy=true，頁面只在「第一次造訪」時才 mount
 * - 首頁停留時，其他 6 個功能頁完全不存在於記憶體，CPU 閒置
 * - Stack 在某些 Expo Router 版本會預先評估所有子路由，造成啟動發熱
 */
export default function Layout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        // 隱藏 tab bar：保留 Tabs 懶加載特性，視覺上與 Stack 相同
        tabBarStyle: { display: 'none' },
      }}
    />
  );
}