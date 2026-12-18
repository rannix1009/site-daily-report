import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { SensorType, useAnimatedSensor, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { PdfDockButton } from '@/components/pdf/PdfDockButton';
import { AppTheme, colorWithAlpha } from '@/constants/app-theme';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import {
  EMPTY_CALIBRATION, LEVEL_TOLERANCE, downVector, formatDegrees, formatSlope, isCalibrated, levelMode, parseCalibration,
  readLevel, zeroCalibration, type LevelCalibration, type LevelMode, type LevelReading, type Vector3,
} from '@/lib/levelMath';

const CALIBRATION_KEY = '@level_calibration';
const BUBBLE = 46;

function confirm(title: string, message: string, action: string) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n' + message));
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: action, onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

/** 只在這頁開著的時候讀感應器（離開就停止，不耗電） */
function SensorFeed({ onVector }: { onVector: (vector: Vector3 | null) => void }) {
  const { sensor } = useAnimatedSensor(SensorType.GRAVITY, { interval: 20, adjustToInterfaceOrientation: false });
  const callback = useRef(onVector);
  useEffect(() => { callback.current = onVector; }, [onVector]);
  useEffect(() => {
    const timer = setInterval(() => {
      // 網頁開發測試用：電腦沒有感應器，可以手動塞一組數值
      const test = __DEV__ && Platform.OS === 'web'
        ? (globalThis as { __levelTestVector?: Vector3 }).__levelTestVector : undefined;
      const value = test ?? sensor.value;
      const usable = value && Math.hypot(value.x, value.y, value.z) > 1;
      callback.current(usable ? downVector(value, Platform.OS) : null);
    }, 60);
    return () => clearInterval(timer);
  }, [sensor]);
  return null;
}

export default function LevelScreen() {
  const focused = useIsFocused();
  const bottom = useIosBottomInset(8);
  const { width } = useAppWindowDimensions();
  const dial = Math.max(200, Math.min(width - 48, 300));
  const travel = dial / 2 - BUBBLE / 2 - 6;

  const [reading, setReading] = useState<LevelReading | null>(null);
  const [status, setStatus] = useState<'waiting' | 'ready' | 'missing'>('waiting');
  const [locked, setLocked] = useState(false);
  const [calibration, setCalibration] = useState<LevelCalibration>(EMPTY_CALIBRATION);
  const smoothed = useRef<Vector3 | null>(null);
  const mode = useRef<LevelMode>('flat');
  const wasLevel = useRef(false);
  const lockedRef = useRef(false);
  const calibrationRef = useRef(calibration);
  useEffect(() => { lockedRef.current = locked; }, [locked]);
  useEffect(() => { calibrationRef.current = calibration; }, [calibration]);

  useEffect(() => {
    AsyncStorage.getItem(CALIBRATION_KEY)
      .then(saved => { if (saved) setCalibration(parseCalibration(JSON.parse(saved))); })
      .catch(() => {});
  }, []);

  // 進來 2.5 秒都讀不到數值，就說明這台裝置沒有感應器
  useEffect(() => {
    if (!focused || status !== 'waiting') return;
    const timer = setTimeout(() => setStatus(current => current === 'waiting' ? 'missing' : current), 2500);
    return () => clearTimeout(timer);
  }, [focused, status]);

  const onVector = useCallback((vector: Vector3 | null) => {
    if (!vector) return;
    setStatus(current => current === 'ready' ? current : 'ready');
    const previous = smoothed.current;
    const next = previous ? {
      x: previous.x + (vector.x - previous.x) * 0.25,
      y: previous.y + (vector.y - previous.y) * 0.25,
      z: previous.z + (vector.z - previous.z) * 0.25,
    } : vector;
    smoothed.current = next;
    if (lockedRef.current) return;
    mode.current = levelMode(next, mode.current);
    const value = readLevel(next, mode.current, calibrationRef.current);
    setReading(value);
    if (value.level && !wasLevel.current && Platform.OS !== 'web') {
      void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    wasLevel.current = value.level;
  }, []);

  const bubbleX = useSharedValue(0);
  const bubbleY = useSharedValue(0);
  const horizon = useSharedValue(0);
  useEffect(() => {
    if (!reading) return;
    if (reading.mode === 'flat') {
      bubbleX.value = withTiming(reading.bubble.x * travel, { duration: 90 });
      bubbleY.value = withTiming(reading.bubble.y * travel, { duration: 90 });
    } else {
      horizon.value = withTiming(reading.horizon, { duration: 90 });
    }
  }, [bubbleX, bubbleY, horizon, reading, travel]);
  const bubbleStyle = useAnimatedStyle(() => ({ transform: [{ translateX: bubbleX.value }, { translateY: bubbleY.value }] }));
  const horizonStyle = useAnimatedStyle(() => ({ transform: [{ rotate: horizon.value + 'deg' }] }));

  const zero = async () => {
    const vector = smoothed.current;
    if (!vector) return;
    const where = mode.current === 'flat' ? '平放在你確定是水平的地面或桌面上' : '側邊貼在你確定是水平（或垂直）的面上';
    if (!(await confirm('歸零校正', `請先把手機${where}，放穩後再按「歸零」。之後的讀數會以這個位置當作 0 度。`, '歸零'))) return;
    const next = zeroCalibration(smoothed.current ?? vector, mode.current, calibrationRef.current);
    setCalibration(next);
    setLocked(false);
    void AsyncStorage.setItem(CALIBRATION_KEY, JSON.stringify(next)).catch(() => {});
  };
  const clearCalibration = async () => {
    if (!(await confirm('清除校正？', '會回到手機原本的讀數。', '清除'))) return;
    setCalibration(EMPTY_CALIBRATION);
    void AsyncStorage.removeItem(CALIBRATION_KEY).catch(() => {});
  };

  const level = !!reading?.level;
  const tint = level ? AppTheme.success : AppTheme.accent;
  const main = reading ? reading.mode === 'flat' ? reading.tilt : reading.angle : 0;

  return <IosScreen>
    <IosNavBar title="水平儀" />
    {focused && <SensorFeed onVector={onVector} />}
    {status === 'missing' ? <View style={styles.missing}>
      <Ionicons name="phone-portrait-outline" size={44} color={AppTheme.textMuted} />
      <Text style={styles.missingTitle}>讀不到傾斜感應器</Text>
      <Text style={styles.missingText}>水平儀要用手機裡的感應器，請在 iPhone 或 Android 手機上打開這一頁。</Text>
    </View> : <>
      <View style={styles.body}>
        <View style={styles.modePill}>
          <Ionicons name={reading?.mode === 'standing' ? 'phone-portrait-outline' : 'tablet-landscape-outline'} size={16} color={AppTheme.accentSoft} />
          <Text style={styles.modeText}>
            {reading?.mode === 'standing' ? '立起：量牆面、樑、門框' : '平放：量地面、桌面'}
          </Text>
          {locked && <Text style={styles.lockedTag}>已鎖定</Text>}
        </View>

        <View style={[styles.dial, { width: dial, height: dial, borderRadius: dial / 2, borderColor: level ? AppTheme.success : AppTheme.border }]}
          accessible accessibilityLabel={reading ? `傾斜 ${formatDegrees(main)}${level ? '，水平' : ''}` : '讀取中'}>
          <View style={[styles.crossH, { width: dial - 24 }]} />
          <View style={[styles.crossV, { height: dial - 24 }]} />
          {reading?.mode === 'standing' ? <>
            <View style={[styles.reference, { width: dial * 0.86, transform: [{ rotate: reading.upright + 'deg' }] }]} />
            <Animated.View style={[styles.horizon, { width: dial * 0.86, backgroundColor: tint }, horizonStyle]} />
            <View style={[styles.centerValue, { transform: [{ rotate: reading.upright + 'deg' }] }]}>
              <Text style={[styles.centerNumber, { color: tint }]}>{formatDegrees(reading.angle)}</Text>
            </View>
          </> : <>
            <View style={[styles.target, { borderColor: level ? AppTheme.success : AppTheme.textDim }]} />
            <Animated.View style={[styles.bubble, { backgroundColor: colorWithAlpha(tint, 0.33), borderColor: tint }, bubbleStyle]} />
          </>}
        </View>

        <View style={styles.readout}>
          {reading?.mode === 'flat' && <Text style={[styles.number, { color: tint }]}>{formatDegrees(main)}</Text>}
          <Text style={[styles.state, { color: level ? AppTheme.success : AppTheme.textSecondary }]}>
            {!reading ? '讀取中…' : level ? '✓ 水平' : `還差 ${formatDegrees(main)}`}
          </Text>
          {reading && <Text style={styles.detail}>{formatSlope(main)}</Text>}
          {reading?.mode === 'flat' && <Text style={styles.detail}>左右 {formatDegrees(reading.x)}・前後 {formatDegrees(reading.y)}</Text>}
        </View>

        {isCalibrated(calibration) && <View style={styles.calibrated}>
          <Text style={styles.calibratedText}>已歸零校正</Text>
          <Pressable onPress={() => void clearCalibration()} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.clearText}>清除</Text>
          </Pressable>
        </View>}
        <Text style={styles.hint}>
          差 {LEVEL_TOLERANCE}° 以內算水平（會變綠色）。手機的感應器適合日常檢查，不能取代專業水平儀或雷射儀。
        </Text>
      </View>
      <View style={[styles.dockArea, { paddingBottom: bottom }]}>
        <View style={styles.dock}>
          <PdfDockButton icon="locate-outline" label="歸零校正" onPress={() => void zero()} disabled={!reading} />
          <PdfDockButton icon={locked ? 'lock-open-outline' : 'lock-closed-outline'} label={locked ? '解除鎖定' : '鎖定讀數'}
            onPress={() => setLocked(value => !value)} disabled={!reading} primary={locked} />
        </View>
      </View>
    </>}
  </IosScreen>;
}

const styles = StyleSheet.create({
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: AppTheme.layout.screenPadding, gap: 14 },
  modePill: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 32, borderRadius: 16,
    backgroundColor: AppTheme.accentMuted, borderWidth: 1, borderColor: AppTheme.accentBorder,
  },
  modeText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  lockedTag: { color: AppTheme.textOnPrimary, backgroundColor: AppTheme.primaryFill, fontSize: 12, fontWeight: '800',
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: AppTheme.radius.sm, overflow: 'hidden' },
  dial: { alignItems: 'center', justifyContent: 'center', borderWidth: 2, backgroundColor: AppTheme.surface, overflow: 'hidden' },
  crossH: { position: 'absolute', height: StyleSheet.hairlineWidth, backgroundColor: AppTheme.border },
  crossV: { position: 'absolute', width: StyleSheet.hairlineWidth, backgroundColor: AppTheme.border },
  target: { position: 'absolute', width: BUBBLE + 14, height: BUBBLE + 14, borderRadius: (BUBBLE + 14) / 2, borderWidth: 2 },
  bubble: { position: 'absolute', width: BUBBLE, height: BUBBLE, borderRadius: BUBBLE / 2, borderWidth: 2 },
  reference: { position: 'absolute', height: 0, borderTopWidth: 2, borderStyle: 'dashed', borderColor: AppTheme.textDim },
  horizon: { position: 'absolute', height: 4, borderRadius: 2 },
  centerValue: { position: 'absolute', paddingHorizontal: 12, paddingVertical: 4, borderRadius: AppTheme.radius.lg, backgroundColor: colorWithAlpha(AppTheme.bg, 0.8) },
  centerNumber: { fontSize: 34, fontWeight: '800', fontVariant: ['tabular-nums'] },
  readout: { alignItems: 'center', gap: 4 },
  number: { fontSize: 52, fontWeight: '800', fontVariant: ['tabular-nums'] },
  state: { fontSize: 17, fontWeight: '700' },
  detail: { color: AppTheme.textSecondary, fontSize: 15, fontVariant: ['tabular-nums'] },
  calibrated: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  calibratedText: { color: AppTheme.textMuted, fontSize: 13 },
  clearText: { color: AppTheme.accent, fontSize: 13, fontWeight: '700' },
  hint: { color: AppTheme.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  missing: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 32 },
  missingTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  missingText: { color: AppTheme.textMuted, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  dockArea: {
    paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 8, backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
  },
  dock: { flexDirection: 'row', gap: 8 },
});
