import { Ionicons } from '@expo/vector-icons';
import { useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { DraggablePin, type StudioUnit } from '@/components/material/MapMarkingStudio';
import { MaterialPinStylePanel } from '@/components/material/material-pin-style-panel';
import { AppButton } from '@/components/ui/app-button';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { pointOnMaterialPlan, type PlanLegendItem, type PlanPoint } from '@/lib/materialPlan';
import { exportMaterialPlan } from '@/lib/materialPlanExport';
import { MATERIAL_ISSUE_PIN_COLOR, materialPinBox, type MaterialPinStyle } from '@/lib/materialPinStyle';

/** issue：有缺失的點位（已換成紅底白字），用來顯示「紅色＝有缺失」說明與輸出圖例。 */
export type MaterialPlanPin = StudioUnit & { label: string; color: string; textColor: string; issue?: boolean };
type Props = {
  title: string;
  ratio?: number;
  blank?: boolean;
  pins: MaterialPlanPin[];
  legend: PlanLegendItem[];
  selectedId: string | null;
  pinStyle: MaterialPinStyle;
  /** 點位樣式套用的材料名稱（顯示在樣式面板） */
  materialLabel: string;
  /** 範例點位用的進度標籤顏色 */
  sampleColor: string;
  sampleTextColor: string;
  canUndo: boolean;
  loading?: boolean;
  planNotice?: string;
  renderSurface?(width: number, height: number, onLoad: () => void, onError: () => void): ReactNode;
  onPickImage(): void;
  onCreateBlank(): void;
  onSelect(id: string | null): void;
  onPlace(point: PlanPoint): void;
  onMovePin(id: string, x: number, y: number): void;
  onTapPin(id: string): void;
  onPinStyleChange(style: MaterialPinStyle): void;
  onUndo(): void;
  onClear(): void;
};

function hasPosition(pin: MaterialPlanPin) {
  return Number.isFinite(pin.x) && Number.isFinite(pin.y);
}

export function MaterialPlanEditor(props: Props) {
  const { height: windowHeight } = useWindowDimensions();
  const safeArea = useSafeAreaInsets();
  const width = 840;
  const height = width / (props.ratio && props.ratio >= 0.1 && props.ratio <= 10 ? props.ratio : (420 / 297));
  const viewport = useSharedValue({ width: 0, height: 0 });
  const scale = useSharedValue(1);
  const offset = useSharedValue<PlanPoint>({ x: 0, y: 0 });
  const start = useSharedValue({ scale: 1, offset: { x: 0, y: 0 }, focal: { x: 0, y: 0 } });
  const [draggingPin, setDraggingPin] = useState(false);
  const [loaded, setLoaded] = useState(!!props.blank);
  const [imageFailed, setImageFailed] = useState(false);
  const [exporting, setExporting] = useState<'pdf' | 'image' | null>(null);
  const [notice, setNotice] = useState('');
  const [styleOpen, setStyleOpen] = useState(false);
  const captureView = useRef<View>(null);
  const exportLock = useRef(false);
  const suppressTapUntil = useRef(0);
  const placed = props.pins.filter(hasPosition);
  const unplaced = props.pins.filter((pin) => !hasPosition(pin));
  const selected = unplaced.find((pin) => pin.id === props.selectedId);
  const pinStyle = materialPinBox(props.pinStyle);
  const issueCount = placed.filter((pin) => pin.issue).length;
  const exportLegend = props.pins.some((pin) => pin.issue)
    ? [...props.legend, { label: '缺失', color: MATERIAL_ISSUE_PIN_COLOR }]
    : props.legend;

  const reset = (frame = viewport.value) => {
    if (!frame.width || !frame.height) return;
    scale.value = Math.min(frame.width / width, frame.height / height, 1);
    offset.value = { x: 0, y: 0 };
  };

  const clampOffset = (next: PlanPoint, zoom: number) => {
    'worklet';
    const maxX = Math.max(0, (width * zoom - viewport.value.width) / 2);
    const maxY = Math.max(0, (height * zoom - viewport.value.height) / 2);
    return { x: Math.min(maxX, Math.max(-maxX, next.x)), y: Math.min(maxY, Math.max(-maxY, next.y)) };
  };

  const beginPoint = (touch: PlanPoint, frame: { width: number; height: number }, zoom: number, translation: PlanPoint) => {
    if (!loaded || exportLock.current || Date.now() < suppressTapUntil.current) return;
    const point = pointOnMaterialPlan(touch, frame, { width, height }, zoom, translation);
    if (!point) return;
    // An existing pin owns its tap target, including where two gestures end together.
    const hitsPin = placed.some((pin) => {
      const vertical = pin.direction === '北' || pin.direction === '南';
      return Math.abs(point.x - pin.x!) * width / 100 <= (vertical ? pinStyle.thickness : pinStyle.long) / 2 + 3 &&
        Math.abs(point.y - pin.y!) * height / 100 <= (vertical ? pinStyle.long : pinStyle.thickness) / 2 + 3;
    });
    if (!hitsPin) props.onPlace(point);
  };

  const pinch = Gesture.Pinch().enabled(!exporting && !draggingPin).onStart((event) => {
    const frame = viewport.value;
    start.value = { scale: scale.value, offset: offset.value, focal: { x: event.focalX - frame.width / 2, y: event.focalY - frame.height / 2 } };
  }).onUpdate((event) => {
    const frame = viewport.value;
    const initial = start.value;
    const minimum = Math.min(frame.width / width, frame.height / height, 1);
    const zoom = Math.min(5, Math.max(minimum, initial.scale * event.scale));
    const factor = zoom / initial.scale;
    scale.value = zoom;
    offset.value = clampOffset({
      x: event.focalX - frame.width / 2 - (initial.focal.x - initial.offset.x) * factor,
      y: event.focalY - frame.height / 2 - (initial.focal.y - initial.offset.y) * factor,
    }, zoom);
  });
  const pan = Gesture.Pan().maxPointers(1).minDistance(8).enabled(!exporting && !draggingPin).onChange((event) => {
    offset.value = clampOffset({ x: offset.value.x + event.changeX, y: offset.value.y + event.changeY }, scale.value);
  });
  const tap = Gesture.Tap().maxDistance(8).maxDuration(250).enabled(!exporting && !draggingPin).onEnd((event, success) => {
    if (success) runOnJS(beginPoint)({ x: event.x, y: event.y }, viewport.value, scale.value, offset.value);
  });
  const transform = useAnimatedStyle(() => ({
    transform: [{ translateX: offset.value.x }, { translateY: offset.value.y }, { scale: scale.value }],
  }));

  const output = async (format: 'pdf' | 'image') => {
    if (!captureView.current || !loaded || draggingPin || exportLock.current) return;
    exportLock.current = true;
    setExporting(format);
    setNotice('');
    try {
      setNotice(await exportMaterialPlan(captureView.current, { width, height }, props.title, exportLegend, format));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : '無法輸出圖面，請再試一次。');
    } finally {
      exportLock.current = false;
      setExporting(null);
    }
  };

  return (
    <ScrollView style={styles.scroll} contentContainerStyle={[styles.content, { paddingBottom: safeArea.bottom + 16 }]}
      scrollEnabled={!draggingPin} keyboardShouldPersistTaps="handled">
      {!!props.planNotice && <Text style={styles.hint} accessibilityLiveRegion="polite">{props.planNotice}</Text>}
      {!props.renderSurface ? (
        <View style={styles.upload}>
          <Ionicons name="image-outline" size={30} color={AppTheme.accentSoft} />
          <Text style={styles.title}>加入本樓層的圖面</Text>
          <Text style={styles.hint}>選用 PNG、JPG，或開啟空白圖手動打點。</Text>
          <View style={styles.actions}>
            <AppButton title="匯入圖面" loading={props.loading} onPress={props.onPickImage} />
            <AppButton title="使用空白圖" variant="secondary" disabled={props.loading} onPress={props.onCreateBlank} />
          </View>
        </View>
      ) : (
        <>
          <View style={styles.actions}>
            <AppButton title="更換圖面" size="compact" variant="secondary" disabled={!!exporting} loading={props.loading} onPress={props.onPickImage} />
            <AppButton title="輸出 PDF" size="compact" variant="secondary" loading={exporting === 'pdf'}
              disabled={props.loading || !loaded || draggingPin || exporting === 'image'} onPress={() => void output('pdf')} />
            <AppButton title="儲存圖片" size="compact" loading={exporting === 'image'}
              disabled={props.loading || !loaded || draggingPin || exporting === 'pdf'} onPress={() => void output('image')} />
          </View>
          {!!notice && <Text style={styles.hint} accessibilityLiveRegion="polite">{notice}</Text>}
          {imageFailed && <Text style={styles.hint}>這張底圖無法讀取。請使用【更換圖面】重新匯入。</Text>}
          <View style={styles.instructions}>
            <Text style={styles.title}>{selected ? `已選 ${selected.label}` : `已打點 ${placed.length} 個`}</Text>
            <Text style={styles.hint}>{selected ? '在圖面上點一下，放置這個編號。' : '點圖面空白處新增編號，或選擇下方的待打點編號。'}</Text>
            {issueCount > 0 && (
              <View style={styles.issueLegend} accessible accessibilityLabel={`紅色代表有缺失，目前 ${issueCount} 個`}>
                <View style={styles.issueSwatch} />
                <Text style={styles.issueLegendText}>紅色＝有缺失（{issueCount} 個）</Text>
              </View>
            )}
          </View>
          {unplaced.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.actions}>
              {unplaced.map((pin) => (
                <Pressable key={pin.id} accessibilityRole="button" accessibilityState={{ selected: pin.id === selected?.id }}
                  onPress={() => props.onSelect(pin.id === selected?.id ? null : pin.id)}
                  accessibilityLabel={pin.issue ? `${pin.label}，有缺失` : pin.label}
                  disabled={!!exporting} style={[styles.chip, pin.id === selected?.id && styles.chipSelected, pin.issue && styles.chipIssue]}>
                  <View style={styles.chipInner}>
                    {pin.issue && <View style={styles.chipIssueDot} />}
                    <Text style={styles.chipText}>{pin.label}</Text>
                  </View>
                </Pressable>
              ))}
            </ScrollView>
          )}
          <GestureHandlerRootView style={[styles.frame, { height: Math.max(260, Math.min(610, windowHeight * 0.48)) }]}>
            <GestureDetector gesture={Gesture.Race(pinch, pan, tap)} touchAction="none">
              <View collapsable={false} style={styles.viewport} onLayout={({ nativeEvent: { layout } }) => {
                const frame = { width: layout.width, height: layout.height };
                viewport.value = frame;
                reset(frame);
              }}>
                <Animated.View pointerEvents="box-none" style={[styles.canvas, { width, height }, transform]}>
                  <View ref={captureView} collapsable={false} style={[styles.plan, { width, height }]}>
                    {props.renderSurface(width, height, () => { setLoaded(true); setImageFailed(false); },
                      () => { setLoaded(false); setImageFailed(true); })}
                    {placed.map((pin) => <DraggablePin key={pin.id} unit={pin} label={pin.label} color={pin.color}
                      textColor={pin.textColor} pin={pinStyle} baseW={width} baseH={height} scale={scale}
                      onMove={(id, x, y) => { if (!exportLock.current) props.onMovePin(id, x, y); }}
                      onPress={(id) => {
                        suppressTapUntil.current = Date.now() + 300;
                        if (!exportLock.current) props.onTapPin(id);
                      }}
                      onDragActiveChange={(active) => {
                        suppressTapUntil.current = Date.now() + 300;
                        setDraggingPin(active);
                      }} />)}
                  </View>
                </Animated.View>
              </View>
            </GestureDetector>
            <Pressable style={styles.reset} onPress={() => reset()} accessibilityRole="button" accessibilityLabel="顯示整張圖面">
              <Ionicons name="scan-outline" size={21} color={AppTheme.accentDeep} />
            </Pressable>
          </GestureHandlerRootView>
          <Text style={styles.hint}>雙指縮放 · 拖曳既有點位可移動 · 點既有點位可改標籤</Text>
          <View style={styles.actions}>
            <AppButton title="復原上一步" size="compact" variant="secondary" disabled={!props.canUndo || !!exporting} onPress={props.onUndo} />
            <AppButton title={styleOpen ? '收起點位樣式' : '點位樣式'} size="compact" variant="secondary"
              accessibilityLabel={styleOpen ? '收起點位樣式' : '點位樣式：外框、寬度、高度、字體'}
              icon={<Ionicons name={styleOpen ? 'chevron-up' : 'color-palette-outline'} size={16} color={AppTheme.text} />}
              disabled={!!exporting} onPress={() => setStyleOpen((open) => !open)} />
            <AppButton title="清除打點" size="compact" variant="plain" disabled={!placed.length || !!exporting} onPress={props.onClear} />
          </View>
          {styleOpen && (
            <MaterialPinStylePanel style={props.pinStyle} materialLabel={props.materialLabel}
              sampleLabel={props.pins[0]?.label || 'A-01'} sampleColor={props.sampleColor} sampleTextColor={props.sampleTextColor}
              disabled={!!exporting} onChange={props.onPinStyleChange} />
          )}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 12, gap: 10 },
  upload: { borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.surface, borderColor: AppTheme.border, borderWidth: 1, gap: 10, padding: 16 },
  title: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  hint: { color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  instructions: { gap: 4 },
  chip: { minHeight: 36, paddingHorizontal: 10, backgroundColor: AppTheme.surface, borderWidth: 1, borderColor: AppTheme.border, borderRadius: AppTheme.radius.md, justifyContent: 'center' },
  chipSelected: AppStyles.chipSelected,
  chipText: { color: AppTheme.text, fontSize: 13, fontWeight: '600' },
  chipInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  chipIssue: { borderColor: MATERIAL_ISSUE_PIN_COLOR },
  chipIssueDot: { width: 9, height: 9, borderRadius: 5, backgroundColor: MATERIAL_ISSUE_PIN_COLOR },
  issueLegend: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  issueSwatch: { width: 22, height: 12, borderRadius: 3, backgroundColor: MATERIAL_ISSUE_PIN_COLOR, borderWidth: 1, borderColor: AppTheme.white },
  issueLegendText: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  frame: { overflow: 'hidden', borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.panelDeep },
  viewport: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  canvas: { flexShrink: 0 },
  plan: { overflow: 'hidden', backgroundColor: AppTheme.white },
  reset: { position: 'absolute', top: 8, right: 8, width: 44, height: 44, borderRadius: 22, backgroundColor: AppTheme.white, alignItems: 'center', justifyContent: 'center' },
});
