import { useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, View } from 'react-native';
import { AppTheme as theme } from '@/constants/app-theme';
import { useCompassHeading } from '@/hooks/use-compass-heading';

/** 首頁右上角的小指針：跟著手機轉，點一下打開「指北針」頁 */
export function HomeCompassButton() {
  const router = useRouter();
  // 首頁不跳出定位詢問；打開指北針頁時才問
  const { heading } = useCompassHeading({ active: useIsFocused(), ask: false });
  const degrees = heading ? Math.round(heading.degrees) % 360 : null;
  return <Pressable accessibilityRole="button" accessibilityLabel="開啟指北針" onPress={() => router.push('/compass')} style={s.button}>
    <View style={s.dial}>
      <View style={{ transform: [{ rotate: (degrees === null ? 0 : -degrees) + 'deg' }] }}>
        <View style={[s.needle, { backgroundColor: degrees === null ? theme.textMuted : theme.dangerBright }]} />
        <View style={[s.needle, { backgroundColor: theme.textSecondary }]} />
      </View>
    </View>
  </Pressable>;
}

const s = StyleSheet.create({
  // 和旁邊的設定齒輪一樣：44×44、無底色
  button: { height: 44, width: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  dial: {
    width: 26, height: 26, borderRadius: 13, borderWidth: 1, borderColor: theme.accentSoft, backgroundColor: theme.bg,
    justifyContent: 'center', alignItems: 'center',
  },
  needle: { width: 3, height: 8.5, borderRadius: 2 },
});
