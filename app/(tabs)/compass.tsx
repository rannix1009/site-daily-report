import AsyncStorage from '@react-native-async-storage/async-storage';
import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import { Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { PdfDockButton } from '@/components/pdf/PdfDockButton';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme, colorWithAlpha } from '@/constants/app-theme';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import { useCompassHeading } from '@/hooks/use-compass-heading';
import {
  accuracyNote, cardinalHit, directionName, headingCopyText, quadrantText, turnDelta, type Heading, type NorthReference,
} from '@/lib/compassMath';
import { showToast } from '@/lib/toast';

const REFERENCE_KEY = '@compass_north_reference';
/** 刻度：每 5° 一格，10° 中格，30° 長格 */
const TICKS = Array.from({ length: 72 }, (_, index) => index * 5);
const NUMBERS = [30, 60, 120, 150, 210, 240, 300, 330];
const CARDINALS = [{ at: 0, label: '北' }, { at: 90, label: '東' }, { at: 180, label: '南' }, { at: 270, label: '西' }];

/** 跟著方向轉的刻度盤（北方永遠指向真正的北邊） */
function CompassCard({ size }: { size: number }) {
  return <>
    {TICKS.map(at => {
      const major = at % 30 === 0;
      const medium = at % 10 === 0;
      return <View key={at} pointerEvents="none" style={[styles.spoke, { width: size, height: size, transform: [{ rotate: at + 'deg' }] }]}>
        <View style={{
          width: major ? 2 : 1, height: major ? 14 : medium ? 9 : 5, marginTop: 6,
          backgroundColor: at === 0 ? AppTheme.dangerBright : major ? AppTheme.textSecondary : AppTheme.textMuted,
        }} />
      </View>;
    })}
    {NUMBERS.map(at => <View key={'n' + at} pointerEvents="none" style={[styles.spoke, { width: size, height: size, transform: [{ rotate: at + 'deg' }] }]}>
      <Text style={styles.degreeLabel}>{at}</Text>
    </View>)}
    {CARDINALS.map(({ at, label }) => <View key={label} pointerEvents="none"
      style={[styles.spoke, { width: size, height: size, transform: [{ rotate: at + 'deg' }] }]}>
      <Text style={[styles.cardinal, at === 0 && styles.north]}>{label}</Text>
    </View>)}
  </>;
}

export default function CompassScreen() {
  const focused = useIsFocused();
  const bottom = useIosBottomInset(8);
  const { width } = useAppWindowDimensions();
  const dial = Math.max(230, Math.min(width - 56, 310));

  const [reference, setReference] = useState<NorthReference>('true');
  const [locked, setLocked] = useState<Heading | null>(null);
  const { heading, status, canAsk, retry } = useCompassHeading({ active: focused, ask: true, prefer: reference });
  const shown = locked ?? heading;

  useEffect(() => {
    AsyncStorage.getItem(REFERENCE_KEY)
      .then(saved => { if (saved === 'true' || saved === 'magnetic') setReference(saved); })
      .catch(() => {});
  }, []);
  const chooseReference = (next: NorthReference) => {
    setReference(next);
    setLocked(null);
    void AsyncStorage.setItem(REFERENCE_KEY, next).catch(() => {});
  };

  // 刻度盤往反方向轉；用累加的角度，從 359° 到 1° 只轉 2°，不會繞一大圈
  const rotation = useSharedValue(0);
  const total = useRef<number | null>(null);
  useEffect(() => {
    if (!shown) return;
    const previous = total.current;
    const next = previous === null ? shown.degrees : previous + turnDelta(previous, shown.degrees);
    total.current = next;
    rotation.value = previous === null ? -next : withTiming(-next, { duration: 160 });
  }, [rotation, shown]);
  const cardStyle = useAnimatedStyle(() => ({ transform: [{ rotate: rotation.value + 'deg' }] }));

  // 正對東西南北時輕震一下
  const lastHit = useRef<string | null>(null);
  useEffect(() => {
    if (!heading || locked) return;
    const hit = cardinalHit(heading.degrees);
    if (hit && hit !== lastHit.current && Platform.OS !== 'web') void Haptics.selectionAsync().catch(() => {});
    lastHit.current = hit;
  }, [heading, locked]);

  const copy = async () => {
    if (!shown) return;
    const ok = await Clipboard.setStringAsync(headingCopyText(shown)).then(() => true).catch(() => false);
    showToast(ok ? '已複製方向，可以貼到 LINE' : '複製失敗，請再試一次', ok ? 'success' : 'error');
  };

  const degrees = shown ? Math.round(shown.degrees) % 360 : 0;
  const note = shown && !locked ? accuracyNote(shown.accuracy) : null;
  const onlyMagnetic = reference === 'true' && shown?.reference === 'magnetic';

  return <IosScreen>
    <IosNavBar title="指北針" />
    {status === 'missing' || status === 'denied' ? <View style={styles.message}>
      <Ionicons name={status === 'denied' ? 'location-outline' : 'compass-outline'} size={44} color={AppTheme.textMuted} />
      <Text style={styles.messageTitle}>{status === 'denied' ? '需要允許「位置」才能讀方向' : '讀不到方向感應器'}</Text>
      <Text style={styles.messageText}>
        {status === 'denied'
          ? 'iPhone 規定讀方向要先允許定位。只有這一頁開著時才會讀方向，不會記錄你的位置。'
          : '指北針要用手機裡的磁力感應器，請在 iPhone 上打開這一頁。'}
      </Text>
      {status === 'denied' && <AppButton title={canAsk ? '允許讀取方向' : '開啟 iPhone 設定'}
        onPress={() => canAsk ? retry() : void Linking.openSettings().catch(() => {})} />}
    </View> : <>
      <View style={styles.body}>
        <View style={styles.readout} accessible accessibilityLiveRegion="polite"
          accessibilityLabel={shown ? `手機朝向${directionName(degrees)} ${degrees} 度，${quadrantText(degrees)}` : '讀取中'}>
          <View style={styles.readoutRow}>
            <Text style={styles.number}>{shown ? degrees + '°' : '--'}</Text>
            <Text style={styles.direction}>{shown ? directionName(degrees) : ''}</Text>
            {locked && <Text style={styles.lockedTag}>已鎖定</Text>}
          </View>
          <Text style={styles.quadrant}>{shown ? quadrantText(degrees) : '讀取方向中…'}</Text>
        </View>

        <View style={styles.dialArea}>
        {/* 手機上方的指標：固定不動，對到哪個刻度就是手機朝向 */}
        <View pointerEvents="none" style={styles.lubber} />
        <View style={[styles.dial, { width: dial, height: dial, borderRadius: dial / 2 }]}>
          <Animated.View style={[styles.card, { width: dial, height: dial }, cardStyle]}>
            <CompassCard size={dial} />
          </Animated.View>
          <View pointerEvents="none" style={[styles.crossH, { width: dial * 0.28 }]} />
          <View pointerEvents="none" style={[styles.crossV, { height: dial * 0.28 }]} />
          <View pointerEvents="none" style={styles.center} />
        </View>
        </View>

        <View style={styles.segment} accessibilityRole="tablist">
          {([['true', '真北（地圖）'], ['magnetic', '磁北（磁針）']] as const).map(([key, label]) => {
            const selected = reference === key;
            return <Pressable key={key} onPress={() => chooseReference(key)} accessibilityRole="tab"
              accessibilityState={{ selected }} style={[styles.segmentItem, selected && styles.segmentSelected]}>
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{label}</Text>
            </Pressable>;
          })}
        </View>

        {note && <View style={styles.warning}>
          <Ionicons name="warning-outline" size={18} color={AppTheme.warning} />
          <Text style={styles.warningText}>{note}：把手機拿起來在空中慢慢畫幾次「8」字，並遠離鋼筋、鐵板、車子和電箱。</Text>
        </View>}
        {onlyMagnetic && <Text style={styles.hint}>目前算不出真北（要開定位服務），先用磁北顯示。</Text>}
        <Text style={styles.hint}>
          手機平放、上方對準要量的方向。真北＝地圖上的北方，磁北＝磁針指的北方，在台灣相差約 4～5°。手機適合日常確認方位，不能取代測量儀器。
        </Text>
      </View>
      <View style={[styles.dockArea, { paddingBottom: bottom }]}>
        <View style={styles.dock}>
          <PdfDockButton icon={locked ? 'lock-open-outline' : 'lock-closed-outline'} label={locked ? '解除鎖定' : '鎖定讀數'}
            onPress={() => setLocked(current => current ? null : heading)} disabled={!heading} primary={!!locked} />
          <PdfDockButton icon="copy-outline" label="複製方向" onPress={() => void copy()} disabled={!shown} />
        </View>
      </View>
    </>}
  </IosScreen>;
}

const styles = StyleSheet.create({
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: AppTheme.layout.screenPadding, gap: 16 },
  readout: { alignItems: 'center', gap: 2 },
  readoutRow: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  number: { color: AppTheme.text, fontSize: 52, fontWeight: '800', fontVariant: ['tabular-nums'] },
  direction: { color: AppTheme.accent, fontSize: 28, fontWeight: '800' },
  lockedTag: { color: AppTheme.textOnPrimary, backgroundColor: AppTheme.primaryFill, fontSize: 12, fontWeight: '800',
    paddingHorizontal: 6, paddingVertical: 1, borderRadius: AppTheme.radius.sm, overflow: 'hidden', alignSelf: 'center' },
  quadrant: { color: AppTheme.textSecondary, fontSize: 17, fontWeight: '600', fontVariant: ['tabular-nums'] },
  dial: {
    alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: AppTheme.border,
    backgroundColor: AppTheme.surface, overflow: 'hidden',
  },
  card: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  spoke: { position: 'absolute', alignItems: 'center' },
  degreeLabel: { position: 'absolute', top: 24, color: AppTheme.textMuted, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
  cardinal: { position: 'absolute', top: 40, color: AppTheme.text, fontSize: 22, fontWeight: '800' },
  north: { color: AppTheme.dangerBright, fontSize: 28 },
  crossH: { position: 'absolute', height: StyleSheet.hairlineWidth, backgroundColor: AppTheme.textMuted },
  crossV: { position: 'absolute', width: StyleSheet.hairlineWidth, backgroundColor: AppTheme.textMuted },
  center: { position: 'absolute', width: 8, height: 8, borderRadius: 4, backgroundColor: AppTheme.accent },
  dialArea: { alignItems: 'center', gap: 4 },
  // 往下的三角形
  lubber: {
    width: 0, height: 0, borderLeftWidth: 10, borderRightWidth: 10, borderTopWidth: 14,
    borderLeftColor: 'transparent', borderRightColor: 'transparent', borderTopColor: AppTheme.accent,
  },
  segment: { flexDirection: 'row', alignSelf: 'stretch', padding: 4, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.inset, gap: 4 },
  segmentItem: { flex: 1, minHeight: 38, borderRadius: AppTheme.radius.sm, alignItems: 'center', justifyContent: 'center' },
  segmentSelected: { backgroundColor: AppTheme.selectedFill, borderWidth: 1, borderColor: AppTheme.selectedBorder },
  segmentText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600' },
  segmentTextSelected: { color: AppTheme.selectedText },
  warning: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 8, alignSelf: 'stretch', padding: 12, borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.warningSoft, borderWidth: 1, borderColor: colorWithAlpha(AppTheme.warning, 0.4),
  },
  warningText: { flex: 1, color: AppTheme.text, fontSize: 15, lineHeight: 21 },
  hint: { color: AppTheme.textDim, fontSize: 12, lineHeight: 17, textAlign: 'center' },
  message: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, paddingHorizontal: 32 },
  messageTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700', textAlign: 'center' },
  messageText: { color: AppTheme.textMuted, fontSize: 15, lineHeight: 21, textAlign: 'center' },
  dockArea: {
    paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 8, backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
  },
  dock: { flexDirection: 'row', gap: 8 },
});
