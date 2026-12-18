/**
 * 全螢幕圖面打點工作室
 * - 雙指縮放／單指平移
 * - 點擊打點、拖曳移動已打點、可調點位大小
 * - 由父層提供單元資料與回呼
 */
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Dimensions,
  Image,
  Modal,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  type SharedValue,
  useAnimatedStyle,
  useSharedValue,
} from 'react-native-reanimated';
import * as MediaLibrary from 'expo-media-library';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { captureRef } from 'react-native-view-shot';

import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex, colorWithAlpha } from '@/constants/app-theme';
const { width: SW, height: SH } = Dimensions.get('window');

export type StudioUnit = {
  id: string;
  num: string;
  direction: string;
  status: string;
  x?: number;
  y?: number;
};

/**
 * 點位「厚度」px（拉桿）：控制膠囊短邊
 * 長邊依完整編號自動加長，北／南再旋轉 90°
 * 下限更小，方便 100+ 單元單環緊排
 */
export type PinSizePx = number;
/** 內部畫布點位厚度；畫布 2× 螢幕，fit 後螢幕上約一半，較清楚 */
export const PIN_SIZE_MIN = 2;
export const PIN_SIZE_MAX = 28;
export const PIN_SIZE_DEFAULT = 8;

/** 依厚度推算完整編號膠囊（在高解析畫布上繪製） */
export function pinMetrics(thickness: number) {
  const t = Math.max(PIN_SIZE_MIN, Math.min(PIN_SIZE_MAX, thickness));
  const long = Math.max(t + 4, Math.round(t * (t <= 6 ? 6.8 : t <= 10 ? 5.8 : 5.2)));
  return {
    thickness: Math.max(2, t),
    long,
    font: Math.max(2, Math.round(t * 0.72)),
    pad: t <= 6 ? 0 : t <= 10 ? 1 : 2,
    radius: Math.max(1, Math.round(t * 0.3)),
    border: t <= 6 ? StyleSheet.hairlineWidth : 1,
  };
}

function isVerticalDir(direction: string) {
  return direction === '北' || direction === '南';
}

const STATUS_COLOR: Record<string, { bg: string; fg: string }> = {
  pending: { bg: AppTheme.status.pending, fg: AppThemeHex.textSecondary },
  delivered: { bg: AppTheme.status.delivered, fg: AppTheme.white },
  on_floor: { bg: AppTheme.status.on_floor, fg: AppTheme.white },
  installed: { bg: AppTheme.status.installed, fg: AppTheme.white }, // 已安裝 · 藍
};

const DIR_LETTER: Record<string, string> = { 東: 'E', 南: 'S', 西: 'W', 北: 'N' };
const shortLabel = (u: StudioUnit) => `${DIR_LETTER[u.direction] || '?'}${u.num}`;

/** 圖例文字（與 material.tsx STATUS_CONFIG 對齊） */
const STATUS_LABELS: Record<string, string> = {
  pending: '未到料',
  delivered: '已到料',
  on_floor: '已上樓',
  installed: '已安裝',
};

const BLANK_A3 = '__blank_a3_landscape__';
const BLANK_A4 = '__blank_a4_landscape__';

type Props = {
  visible: boolean;
  floorTitle: string;
  imageUri: string;
  imageRatio: number;
  units: StudioUnit[];
  bindingUnitId: string | null;
  /** 點位厚度 px（PIN_SIZE_MIN ~ PIN_SIZE_MAX） */
  pinSize: PinSizePx;
  canUndo: boolean;
  onClose: () => void;
  onBindSelect: (unitId: string | null) => void;
  onPlacePin: (unitId: string, xPct: number, yPct: number) => void;
  /** 拖曳移動已打點（不自動跳下一個） */
  onMovePin: (unitId: string, xPct: number, yPct: number) => void;
  onPressExistingPin: (unitId: string) => void;
  onClearAllPins: () => void;
  onUndo: () => void;
  onPinSizeChange: (s: PinSizePx) => void;
  /** 大畫布寬（px）；建議 A3 級，未傳則用螢幕寬 */
  planBaseWidth?: number;
  /** 自訂底圖（空白 A3／上傳圖 contain）；優先於預設 Image */
  renderBlankPlan?: (w: number, h: number) => React.ReactNode;
};

/** 可拖曳移動的已打點單元 */
export function DraggablePin({
  unit,
  pin,
  baseW,
  baseH,
  scale,
  label,
  color,
  textColor,
  onMove,
  onPress,
  onDragActiveChange,
}: {
  unit: StudioUnit;
  /** pinMetrics() 的結果；材料管控自訂樣式時另外帶外框顏色與字體粗細 */
  pin: ReturnType<typeof pinMetrics> & { borderColor?: string; fontWeight?: '400' | '700' };
  baseW: number;
  baseH: number;
  scale: SharedValue<number>;
  label?: string;
  color?: string;
  textColor?: string;
  onMove: (unitId: string, xPct: number, yPct: number) => void;
  onPress: (unitId: string) => void;
  onDragActiveChange: (active: boolean) => void;
}) {
  const sc = color
    ? { bg: color, fg: textColor || AppTheme.white }
    : STATUS_COLOR[unit.status] || STATUS_COLOR.pending;
  const vertical = isVerticalDir(unit.direction);
  const w = pin.long;
  const h = pin.thickness;

  const baseLeft = useSharedValue(((unit.x ?? 0) / 100) * baseW);
  const baseTop = useSharedValue(((unit.y ?? 0) / 100) * baseH);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const dragging = useSharedValue(false);

  useEffect(() => {
    baseLeft.value = ((unit.x ?? 0) / 100) * baseW;
    baseTop.value = ((unit.y ?? 0) / 100) * baseH;
    dragX.value = 0;
    dragY.value = 0;
  }, [unit.x, unit.y, unit.id, baseW, baseH, baseLeft, baseTop, dragX, dragY]);

  const commitMove = (xPct: number, yPct: number) => {
    const ox = unit.x ?? 0;
    const oy = unit.y ?? 0;
    // 幾乎沒動就不寫入，避免洗復原堆疊
    if (Math.abs(xPct - ox) < 0.08 && Math.abs(yPct - oy) < 0.08) return;
    onMove(unit.id, xPct, yPct);
  };

  const pan = Gesture.Pan()
    .minDistance(5)
    .maxPointers(1)
    .hitSlop(14)
    .onStart(() => {
      dragging.value = true;
      runOnJS(onDragActiveChange)(true);
    })
    .onUpdate((e) => {
      // 父層有 scale，手指位移需除以倍率才對齊畫布座標
      const s = Math.max(0.05, scale.value);
      dragX.value = e.translationX / s;
      dragY.value = e.translationY / s;
    })
    .onEnd(() => {
      const newLeft = baseLeft.value + dragX.value;
      const newTop = baseTop.value + dragY.value;
      const xPct = Math.min(100, Math.max(0, (newLeft / baseW) * 100));
      const yPct = Math.min(100, Math.max(0, (newTop / baseH) * 100));
      baseLeft.value = (xPct / 100) * baseW;
      baseTop.value = (yPct / 100) * baseH;
      dragX.value = 0;
      dragY.value = 0;
      dragging.value = false;
      runOnJS(onDragActiveChange)(false);
      runOnJS(commitMove)(xPct, yPct);
    })
    .onFinalize(() => {
      if (dragging.value) {
        dragging.value = false;
        dragX.value = 0;
        dragY.value = 0;
        runOnJS(onDragActiveChange)(false);
      }
    });

  const tap = Gesture.Tap()
    .maxDuration(220)
    .hitSlop(14)
    .onEnd(() => {
      runOnJS(onPress)(unit.id);
    });

  // 拖曳優先；未達 minDistance 則視為輕點
  const composed = Gesture.Exclusive(pan, tap);

  const animStyle = useAnimatedStyle(() => {
    const s = dragging.value ? 1.12 : 1;
    return {
      left: baseLeft.value + dragX.value - w / 2,
      top: baseTop.value + dragY.value - h / 2,
      opacity: dragging.value ? 0.92 : 1,
      transform: vertical
        ? [{ rotate: '90deg' }, { scale: s }]
        : [{ scale: s }],
      zIndex: dragging.value ? 50 : 2,
    };
  });

  return (
    <GestureDetector gesture={composed}>
      <Animated.View
        style={[
          styles.pin,
          {
            width: w,
            height: h,
            borderRadius: pin.radius,
            borderWidth: pin.border,
            ...(pin.borderColor ? { borderColor: pin.borderColor } : null),
            backgroundColor: sc.bg,
            paddingHorizontal: pin.pad,
          },
          animStyle,
        ]}
      >
        <Text
          style={[styles.pinText, { color: sc.fg, fontSize: pin.font }, pin.fontWeight ? { fontWeight: pin.fontWeight } : null]}
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.25}
          allowFontScaling={false}
        >
          {label || unit.id}
        </Text>
      </Animated.View>
    </GestureDetector>
  );
}

export function MapMarkingStudio({
  visible,
  floorTitle,
  imageUri,
  imageRatio,
  units,
  bindingUnitId,
  pinSize,
  canUndo,
  onClose,
  onBindSelect,
  onPlacePin,
  onMovePin,
  onPressExistingPin,
  onClearAllPins,
  onUndo,
  onPinSizeChange,
  planBaseWidth,
  renderBlankPlan,
}: Props) {
  const isBlank = imageUri === BLANK_A3 || imageUri === BLANK_A4;
  const insets = useSafeAreaInsets();
  const unbound = useMemo(() => units.filter((u) => u.x === undefined), [units]);
  const mapped = useMemo(() => units.filter((u) => u.x !== undefined), [units]);

  // 拖曳圖釘時關閉圖面平移，避免搶手勢
  const [pinDragging, setPinDragging] = useState(false);
  /** 操作圖釘後短暫忽略圖面輕點，避免同時觸發「打點」 */
  const suppressMapTapUntilRef = useRef(0);
  const markPinInteraction = () => {
    suppressMapTapUntilRef.current = Date.now() + 350;
  };
  const handlePinDragActive = (active: boolean) => {
    if (active) markPinInteraction();
    setPinDragging(active);
  };
  const handlePinPress = (unitId: string) => {
    markPinInteraction();
    onPressExistingPin(unitId);
  };

  // 高解析畫布（約 2× 螢幕），進場用 fitScale 縮到整圖可見 → 小字較清楚
  const baseW =
    planBaseWidth && planBaseWidth > 0 ? planBaseWidth : Math.round(SW * 2);
  const baseH = baseW / (imageRatio || 420 / 297);

  // 可用高度：螢幕扣掉頂欄／工具列／底欄
  const approxChrome = 220 + 80;
  const maxH = Math.max(200, SH - approxChrome);
  const fitScale0 = Math.min(1, maxH / baseH, SW / baseW);

  const scale = useSharedValue(fitScale0);
  const savedScale = useSharedValue(fitScale0);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const savedTx = useSharedValue(0);
  const savedTy = useSharedValue(0);

  const clampPan = (s: number, x: number, y: number) => {
    'worklet';
    const maxX = (baseW * (s - 1)) / 2 + baseW * 0.15;
    const maxY = (baseH * (s - 1)) / 2 + baseH * 0.15;
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const placeFromTap = (localX: number, localY: number, s: number, ox: number, oy: number) => {
    if (Date.now() < suppressMapTapUntilRef.current) return;
    // 內容中心為原點的 transform 還原到 0~100%
    const cx = baseW / 2;
    const cy = baseH / 2;
    const imgX = (localX - cx - ox) / s + cx;
    const imgY = (localY - cy - oy) / s + cy;
    const xPct = Math.min(100, Math.max(0, (imgX / baseW) * 100));
    const yPct = Math.min(100, Math.max(0, (imgY / baseH) * 100));
    if (bindingUnitId) {
      onPlacePin(bindingUnitId, xPct, yPct);
    }
  };

  const pinch = Gesture.Pinch()
    .onUpdate((e) => {
      // 下限為 fitScale0（整圖可見），上限 5 倍
      const next = Math.min(5, Math.max(fitScale0, savedScale.value * e.scale));
      scale.value = next;
      const p = clampPan(next, tx.value, ty.value);
      tx.value = p.x;
      ty.value = p.y;
    })
    .onEnd(() => {
      savedScale.value = scale.value;
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const pan = Gesture.Pan()
    .minPointers(1)
    .maxPointers(1)
    .enabled(!pinDragging)
    .onUpdate((e) => {
      const p = clampPan(scale.value, savedTx.value + e.translationX, savedTy.value + e.translationY);
      tx.value = p.x;
      ty.value = p.y;
    })
    .onEnd(() => {
      savedTx.value = tx.value;
      savedTy.value = ty.value;
    });

  const tap = Gesture.Tap()
    .maxDuration(250)
    .enabled(!pinDragging)
    .onEnd((e) => {
      runOnJS(placeFromTap)(e.x, e.y, scale.value, tx.value, ty.value);
    });

  // 雙指優先縮放；單指平移；輕點打點
  const composed = Gesture.Simultaneous(pinch, Gesture.Exclusive(pan, tap));

  const animStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: tx.value },
      { translateY: ty.value },
      { scale: scale.value },
    ],
  }));

  const pin = pinMetrics(pinSize);
  const binding = units.find((u) => u.id === bindingUnitId);

  // 匯出相關
  const studioShotRef = useRef<any>(null);
  const [isExporting, setIsExporting] = useState(false);

  const handleStudioExport = async () => {
    if (!studioShotRef.current) return;
    setIsExporting(true);
    // 等圖例層渲染
    await new Promise((r) => setTimeout(r, 180));
    try {
      const uri = await captureRef(studioShotRef, {
        format: 'png',
        quality: 1,
        // iOS 用 renderInContext 截取自身座標空間，不受父層 Animated scale 影響
        ...(Platform.OS === 'ios' ? { useRenderInContext: true } : {}),
      });
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert('匯出成功', '打點工作室平面圖已儲存至相簿');
    } catch (e) {
      console.error('[Studio export]', e);
      Alert.alert('匯出失敗', '請稍後再試');
    } finally {
      setIsExporting(false);
    }
  };

  const resetView = () => {
    // 回到「整圖可見」倍率
    scale.value = fitScale0;
    savedScale.value = fitScale0;
    tx.value = 0;
    ty.value = 0;
    savedTx.value = 0;
    savedTy.value = 0;
  };

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onClose}>
      <GestureHandlerRootView style={styles.root}>
        <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
          <TouchableOpacity style={styles.topBtn} onPress={onClose} hitSlop={8}>
            <Ionicons name="close" size={22} color={AppTheme.text} />
            <Text style={styles.topBtnText}>完成</Text>
          </TouchableOpacity>
          <View style={{ flex: 1, alignItems: 'center' }}>
            <Text style={styles.topTitle}>{floorTitle} · 打點工作室</Text>
            <Text style={styles.topSub}>
              {pinDragging
                ? '拖曳中… 鬆手即固定位置'
                : binding
                  ? `打點中：${shortLabel(binding)}`
                  : '點選下方單元打點 · 或拖曳已打點移動'}
            </Text>
          </View>
          <TouchableOpacity style={styles.topBtn} onPress={resetView} hitSlop={8}>
            <Ionicons name="scan-outline" size={20} color={AppTheme.accentSoft} />
            <Text style={[styles.topBtnText, { color: AppTheme.accentSoft }]}>重置視角</Text>
          </TouchableOpacity>
        </View>

        {/* 工具列：復原／清除／輸出 */}
        <View style={styles.toolbar}>
          <TouchableOpacity
            style={[styles.toolBtn, !canUndo && styles.toolBtnDisabled]}
            onPress={onUndo}
            disabled={!canUndo}
          >
            <Ionicons name="arrow-undo" size={18} color={canUndo ? AppTheme.accentSoft : AppTheme.textDim} />
            <Text style={[styles.toolBtnText, !canUndo && { color: AppTheme.textDim }]}>復原</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.toolBtn, styles.toolBtnDanger]} onPress={onClearAllPins}>
            <Ionicons name="trash-outline" size={16} color={AppTheme.danger} />
            <Text style={[styles.toolBtnText, { color: AppTheme.danger }]}>清除打點</Text>
          </TouchableOpacity>
          {/* 分隔符 */}
          <View style={{ flex: 1 }} />
          {/* 輸出按鈕 */}
          <TouchableOpacity
            style={[styles.toolBtn, { borderColor: AppTheme.accent }]}
            onPress={handleStudioExport}
            disabled={isExporting}
          >
            <Ionicons name="share-outline" size={16} color={AppTheme.accent} />
            <Text style={[styles.toolBtnText, { color: AppTheme.accent }]}>
              {isExporting ? '處理中…' : '輸出'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* 點位大小拉桿：連續調整 + 即時預覽 */}
        <View style={styles.sizeSliderRow}>
          <Text style={styles.sizeLabel}>點位</Text>
          <Text style={styles.sizeValue}>{Math.round(pinSize)}</Text>
          <Slider
            style={styles.sizeSlider}
            minimumValue={PIN_SIZE_MIN}
            maximumValue={PIN_SIZE_MAX}
            step={1}
            value={pinSize}
            onValueChange={(v) => onPinSizeChange(Math.round(v))}
            minimumTrackTintColor={AppTheme.accentSoft}
            maximumTrackTintColor={AppThemeHex.border}
            thumbTintColor={AppTheme.accentSoft}
          />
          <View
            style={[
              styles.sizePreview,
              {
                width: Math.min(72, pin.long * 0.55),
                height: pin.thickness,
                borderRadius: pin.radius,
                borderWidth: pin.border,
              },
            ]}
          >
            <Text
              style={[styles.sizePreviewText, { fontSize: pin.font }]}
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.35}
              allowFontScaling={false}
            >
              TC1-N14-15
            </Text>
          </View>
        </View>

        {/* 畫布 */}
        <View style={styles.canvas}>
          <GestureDetector gesture={composed}>
            <Animated.View style={[{ width: baseW, height: baseH }, animStyle]}>
              <ViewShot
                ref={studioShotRef}
                options={{ format: 'png', quality: 1 }}
                style={[styles.mapBoard, { width: baseW, height: baseH }]}
              >
                {renderBlankPlan ? (
                  renderBlankPlan(baseW, baseH)
                ) : isBlank ? (
                  <View style={{ width: baseW, height: baseH, backgroundColor: AppTheme.text }} />
                ) : (
                  <Image
                    source={{ uri: imageUri }}
                    style={{ width: baseW, height: baseH }}
                    resizeMode="contain"
                  />
                )}
                {mapped.map((u) => (
                  <DraggablePin
                    key={u.id}
                    unit={u}
                    pin={pin}
                    baseW={baseW}
                    baseH={baseH}
                    scale={scale}
                    onMove={(id, x, y) => {
                      markPinInteraction();
                      onMovePin(id, x, y);
                    }}
                    onPress={handlePinPress}
                    onDragActiveChange={handlePinDragActive}
                  />
                ))}

                {/* 輸出時展示圖例（不干擾日常作業） */}
                {isExporting && (() => {
                  const legFs = Math.max(12, Math.round(baseW * 0.018));
                  const pillW = Math.max(60, Math.round(baseW * 0.09));
                  const pillH = Math.max(20, Math.round(baseH * 0.032));
                  const gap = Math.max(6, Math.round(baseW * 0.008));
                  return (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        right: Math.round(baseW * 0.015),
                        bottom: Math.round(baseH * 0.02),
                        backgroundColor: 'rgba(255,255,255,0.93)',
                        borderRadius: AppTheme.radius.md,
                        borderWidth: 1,
                        borderColor: 'rgba(0,0,0,0.1)',
                        padding: Math.round(baseW * 0.014),
                        minWidth: pillW + legFs * 4 + gap * 2,
                      }}
                    >
                      <Text
                        style={{
                          fontSize: legFs * 0.8,
                          fontWeight: '700',
                          color: AppTheme.textMuted,
                          textAlign: 'center',
                          marginBottom: gap * 0.5,
                          letterSpacing: 0.5,
                        }}
                        allowFontScaling={false}
                      >
                        圖例 LEGEND
                      </Text>
                      {Object.entries(STATUS_COLOR).map(([key, { bg, fg }]) => (
                        <View
                          key={key}
                          style={{ flexDirection: 'row', alignItems: 'center', marginBottom: gap * 0.5 }}
                        >
                          <View
                            style={{
                              width: pillW,
                              height: pillH,
                              borderRadius: Math.round(pillH * 0.35),
                              backgroundColor: bg,
                              justifyContent: 'center',
                              alignItems: 'center',
                              marginRight: gap,
                            }}
                          >
                            <Text
                              style={{ color: fg, fontSize: legFs * 0.68, fontWeight: '700' }}
                              allowFontScaling={false}
                            >
                              {STATUS_LABELS[key]?.slice(1) ?? key}
                            </Text>
                          </View>
                          <Text
                            style={{ fontSize: legFs, color: AppTheme.textDim, fontWeight: '500' }}
                            allowFontScaling={false}
                          >
                            {STATUS_LABELS[key] ?? key}
                          </Text>
                        </View>
                      ))}
                    </View>
                  );
                })()}
              </ViewShot>
            </Animated.View>
          </GestureDetector>
          <Text style={styles.gestureHint}>
            雙指縮放 · 空白處平移 · 輕點打點 · 拖曳已打點可移動
          </Text>
        </View>

        {/* 待打點單元 */}
        <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, 10) }]}>
          <Text style={styles.bottomTitle}>
            待打點 {unbound.length} · 已打點 {mapped.length}/{units.length}
          </Text>
          <View style={styles.chipScroll}>
            {unbound.length === 0 ? (
              <Text style={styles.doneText}>本樓層已全部打點 ✓</Text>
            ) : (
              unbound.map((u) => {
                const active = bindingUnitId === u.id;
                return (
                  <TouchableOpacity
                    key={u.id}
                    style={[styles.chip, active && styles.chipActive]}
                    onPress={() => onBindSelect(active ? null : u.id)}
                  >
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>
                      {shortLabel(u)}
                    </Text>
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AppTheme.panelDeep },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
  },
  topBtn: { alignItems: 'center', minWidth: 56, padding: 4 },
  topBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700', marginTop: 2 },
  topTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  topSub: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '600', marginTop: 2 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: AppTheme.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  toolBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  toolBtnDisabled: { opacity: 0.5 },
  toolBtnDanger: { borderColor: colorWithAlpha(AppTheme.danger, 0.45) },
  toolBtnText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  sizeSliderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    backgroundColor: AppTheme.inset,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  sizeLabel: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },
  sizeValue: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '700',
    minWidth: 20,
    textAlign: 'center',
  },
  sizeSlider: { flex: 1, height: 32 },
  sizePreview: {
    backgroundColor: AppTheme.status.installed,
    borderColor: AppTheme.textOnAccent,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  sizePreviewText: {
    color: AppTheme.white,
    fontWeight: '700',
    includeFontPadding: false,
    textAlign: 'center',
  },
  canvas: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    backgroundColor: AppTheme.panelDeep,
  },
  mapBoard: {
    backgroundColor: AppTheme.white,
  },
  pin: {
    position: 'absolute',
    borderWidth: 1.5,
    borderColor: AppTheme.textOnAccent,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 3,
    ...Platform.select({
      ios: {
        shadowColor: AppTheme.black,
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.4,
        shadowRadius: 1.5,
      },
      default: {},
    }),
  },
  pinText: { fontWeight: '700' },
  gestureHint: {
    position: 'absolute',
    bottom: 8,
    alignSelf: 'center',
    color: colorWithAlpha(AppTheme.textSecondary, 0.75),
    fontSize: 12,
    fontWeight: '600',
  },
  bottomBar: {
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
    paddingTop: 8,
    paddingHorizontal: 12,
    maxHeight: SH * 0.22,
  },
  bottomTitle: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  chipScroll: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingBottom: 4 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  chipActive: AppStyles.chipSelected,
  chipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  chipTextActive: AppStyles.chipSelectedText,
  doneText: { color: AppTheme.success, fontSize: 13, fontWeight: '700', paddingVertical: 8 },
});
