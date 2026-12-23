import { useKeyboardDockStyle } from '@/hooks/use-keyboard-dock-style';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
/**
 * 相機回報全螢幕照片編輯器
 * - 筆刷 / 圖形 / 箭頭 / 文字 / 時間浮水印
 * - 手形工具：選取並拖曳移動物件（文字、時間、圖形）
 * - 裁剪：全圖框 + 四邊四角拉柄調整範圍
 * - 雙指縮放／平移檢視
 */
import { Ionicons } from '@expo/vector-icons';
import Slider from '@react-native-community/slider';
import * as ImageManipulator from 'expo-image-manipulator';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Keyboard,
  Pressable,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { captureRef } from 'react-native-view-shot';
import { captureWebReportPhoto } from '@/lib/reportPhotoCapture';
import { BorderRow, ColorRow, ObjectControls, photoColors as COLORS } from './ObjectControls';

import { PhotoStamp } from '@/components/photo/PhotoStamp';
import { openPhotoHistory, recordPhotoEdit, stepPhotoHistory } from '@/lib/photoEditHistory';
import { defaultStampAppearance, deleteStampPreset, loadStampPreferences, normalizeStampOpacity, sameStampAppearance,
  saveStampPreset, stampAlpha, stampColors, type PhotoBorder, stampDisplayText, stampSizeBounds, stampStyles, type StampAppearance, type StampKind, type StampPosition,
  type StampPreset } from '@/lib/photoStampPrefs';
import { AppTheme, colorWithAlpha, contrastingTextOn } from '@/constants/app-theme';
import {
  DIMENSION_UNITS, dimensionLabel, dimensionPixels, estimateDimension, parseDimensionValue, uprightAngle, type DimensionUnit,
} from '@/lib/photoDimension';

export type PhotoEditorResult = {
  uri: string;
  baseUri: string;
  width: number;
  height: number;
  annotations: PhotoEditorAnnotation[];
  /** 有裁剪時：留下的範圍，以打開編輯器時那張圖為準（0～1） */
  crop?: PhotoCropRegion;
};
export type PhotoCropRegion = { x: number; y: number; w: number; h: number };

type Tool =
  | 'select'
  | 'brush'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'line'
  | 'dim'
  | 'text'
  | 'crop'
  | 'watermark'
  | 'time';

type Pt = { x: number; y: number };

type BrushAnno = {
  id: string;
  kind: 'brush';
  marker?: boolean;
  points: Pt[];
  color: string;
  width: number;
};

type ShapeAnno = {
  id: string;
  kind: 'rect' | 'circle' | 'arrow' | 'line';
  border?: PhotoBorder;
  a: Pt;
  b: Pt;
  color: string;
  width: number;
};

/** 尺寸標註：兩端箭頭＋中間寫長度 */
type DimensionAnno = {
  id: string;
  kind: 'dim';
  border?: PhotoBorder;
  a: Pt;
  b: Pt;
  color: string;
  width: number;
  /** 使用者輸入的數字（保留原本寫法） */
  value?: string;
  unit: DimensionUnit;
  /** 比例基準：之後畫的尺寸線依這條估算長度 */
  reference?: boolean;
  fontSize: number;
};

type TextAnno = {
  id: string;
  kind: 'text';
  border?: PhotoBorder;
  bold?: boolean;
  shadow?: boolean;
  at: Pt;
  text: string;
  color: string;
  fontSize: number;
};

type WatermarkAnno = {
  id: string;
  kind: 'watermark';
  at: Pt;
  text: string;
  color: string;
  fontSize: number;
  stampKind?: StampKind;
  appearance?: StampAppearance['style'];
  opacity?: number;
  border?: PhotoBorder;
  ink?: string;
  backdrop?: boolean;
  anchor?: StampPosition;
};

export type PhotoEditorAnnotation = BrushAnno | ShapeAnno | DimensionAnno | TextAnno | WatermarkAnno;
type Anno = PhotoEditorAnnotation;

type CropBox = { a: Pt; b: Pt }; // 兩角，不保證順序
type CropHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | 'move';

const BRUSH_SIZES = [0.004, 0.008, 0.014, 0.022];
const HIT_R = 0.045; // 選取命中半徑（相對影像）
const MIN_HIT_SIZE_PX = 44;
const DRAG_THRESHOLD_PX = 3;
const fullCropBox: CropBox = { a: { x: 0, y: 0 }, b: { x: 1, y: 1 } };
const stampIcons: Record<StampAppearance['style'], keyof typeof Ionicons.glyphMap> = {
  light: 'sunny-outline', dark: 'moon-outline', plain: 'text-outline', retro: 'camera-outline',
};
const stampStyleList = Object.keys(stampStyles) as StampAppearance['style'][];

function EditorIconButton({ icon, label, onPress, selected, disabled, color, style }: {
  icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; selected?: boolean;
  disabled?: boolean; color?: string; style?: StyleProp<ViewStyle>;
}) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled, selected }}
    disabled={disabled} onPress={onPress} style={[styles.actionBtn, selected && styles.toolBtnActive, style]}>
    <Ionicons name={icon} size={20} color={disabled ? AppTheme.textDim : color ?? AppTheme.accentSoft} />
  </TouchableOpacity>;
}

function StampPresetStrip({ kind, appearance, defaultAppearance, presets, apply, remove }: {
  kind: StampKind; appearance: StampAppearance; defaultAppearance: StampAppearance; presets: StampPreset[];
  apply: (value: StampAppearance) => void; remove: (id: string) => void;
}) {
  const choices = [
    { id: 'default', appearance: defaultAppearance, icon: 'star' as const, label: '目前預設' },
    ...stampStyleList.filter(style => kind === 'time' || style !== 'retro').map(style => ({
      id: style, appearance: { ...defaultStampAppearance[kind], style }, icon: stampIcons[style], label: stampStyles[style],
    })),
    ...presets.map((preset, index) => ({
      ...preset, icon: 'bookmark' as const, label: `自訂預設 ${index + 1}，${stampStyles[preset.appearance.style]}`, saved: true,
    })),
  ];
  return <ScrollView horizontal contentContainerStyle={styles.stampControls} keyboardShouldPersistTaps="handled"
    accessibilityLabel="浮水印預設樣式">
    {choices.map(choice => {
      const selected = sameStampAppearance(appearance, choice.appearance);
      return <View key={choice.id} style={styles.presetTile}>
        <TouchableOpacity accessibilityRole="button" accessibilityState={{ selected }} accessibilityLabel={'套用' + choice.label}
          style={[styles.presetButton, selected && styles.toolBtnActive]} onPress={() => apply({ border: undefined, ink: undefined, backdrop: undefined, ...choice.appearance })}>
          <Ionicons name={choice.icon} size={16} color={selected ? AppTheme.accentSoft : AppTheme.textSecondary} />
          <View style={styles.presetSample} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
            <PhotoStamp width={109} height={36} anchor="bottom-left" text={kind === 'time' ? '115.6.8 08:30' : '工地回報'}
              appearance={{ ...choice.appearance, size: Math.min(0.38, Math.max(0.17, choice.appearance.size * 6)) }} />
          </View>
        </TouchableOpacity>
        {'saved' in choice && <EditorIconButton icon="trash-outline" label={'移除' + choice.label} color={AppTheme.danger}
          onPress={() => remove(choice.id)} />}
      </View>;
    })}
  </ScrollView>;
}

function uid(prefix: string) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function formatSiteTimestamp(d = new Date()) {
  const roc = d.getFullYear() - 1911;
  const m = d.getMonth() + 1;
  const day = d.getDate();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${roc}.${m}.${day} ${hh}:${mm}`;
}

function clamp01(n: number) {
  return Math.max(0, Math.min(1, n));
}

function dist(a: Pt, b: Pt) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}

function containRect(imgW: number, imgH: number, boxW: number, boxH: number) {
  if (imgW <= 0 || imgH <= 0 || boxW <= 0 || boxH <= 0) {
    return { x: 0, y: 0, w: boxW, h: boxH };
  }
  const scale = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return { x: (boxW - w) / 2, y: (boxH - h) / 2, w, h };
}

function normCrop(c: CropBox) {
  return {
    left: Math.min(c.a.x, c.b.x),
    top: Math.min(c.a.y, c.b.y),
    right: Math.max(c.a.x, c.b.x),
    bottom: Math.max(c.a.y, c.b.y),
  };
}

function cropFromEdges(left: number, top: number, right: number, bottom: number): CropBox {
  const l = clamp01(Math.min(left, right));
  const r = clamp01(Math.max(left, right));
  const t = clamp01(Math.min(top, bottom));
  const b = clamp01(Math.max(top, bottom));
  // 最小尺寸
  const minS = 0.06;
  let L = l;
  let R = r;
  let T = t;
  let B = b;
  if (R - L < minS) {
    const mid = (L + R) / 2;
    L = clamp01(mid - minS / 2);
    R = clamp01(mid + minS / 2);
  }
  if (B - T < minS) {
    const mid = (T + B) / 2;
    T = clamp01(mid - minS / 2);
    B = clamp01(mid + minS / 2);
  }
  return { a: { x: L, y: T }, b: { x: R, y: B } };
}

function stampKind(annotation: WatermarkAnno): StampKind {
  return annotation.stampKind ?? (annotation.id.startsWith('report_') ? 'report' : 'time');
}

function stampFields(appearance: StampAppearance) {
  return { appearance: appearance.style, fontSize: appearance.size, opacity: normalizeStampOpacity(appearance.opacity),
    border: appearance.border, ink: appearance.ink, backdrop: appearance.backdrop };
}

function appearanceOf(a: WatermarkAnno): StampAppearance {
  return { style: a.appearance ?? 'dark', size: a.fontSize, opacity: normalizeStampOpacity(a.opacity),
    border: a.border, ink: a.ink, backdrop: a.backdrop };
}

function translateAnno(anno: Anno, dx: number, dy: number): Anno {
  // Move as a unit. Clamping each point separately distorts arrows and pen strokes.
  if ('points' in anno || 'a' in anno) {
    const points = 'points' in anno ? anno.points : [anno.a, anno.b];
    let left = 1, right = 0, top = 1, bottom = 0;
    for (const point of points) {
      left = Math.min(left, point.x); right = Math.max(right, point.x);
      top = Math.min(top, point.y); bottom = Math.max(bottom, point.y);
    }
    const x = Math.min(Math.max(0, 1 - right), Math.max(Math.min(0, -left), dx));
    const y = Math.min(Math.max(0, 1 - bottom), Math.max(Math.min(0, -top), dy));
    const shift = (p: Pt) => ({ x: p.x + x, y: p.y + y });
    return 'points' in anno ? { ...anno, points: points.map(shift) } : { ...anno, a: shift(anno.a), b: shift(anno.b) };
  }
  const x = anno.at.x + dx, y = anno.at.y + dy;
  return { ...anno, at: anno.kind === 'watermark' && anno.anchor ? { x, y } : { x: clamp01(x), y: clamp01(y) } };
}

/** 直線接近水平或垂直（差 5 度以內）時自動拉直；角度用畫面上的實際比例計算 */
function snapLineEnd(a: Pt, b: Pt, boxW: number, boxH: number): Pt {
  const dx = (b.x - a.x) * boxW, dy = (b.y - a.y) * boxH;
  if (!boxW || !boxH || Math.hypot(dx, dy) < 1) return b;
  const angle = Math.atan2(dy, dx);
  const quarter = Math.round(angle / (Math.PI / 2));
  if (Math.abs(angle - quarter * (Math.PI / 2)) > (5 * Math.PI) / 180) return b;
  return quarter % 2 === 0 ? { x: b.x, y: a.y } : { x: a.x, y: b.y };
}

function pointToSegmentDistance(p: Pt, a: Pt, b: Pt) {
  const abX = b.x - a.x;
  const abY = b.y - a.y;
  const lengthSquared = abX * abX + abY * abY;
  if (lengthSquared <= 0.000001) return dist(p, a);
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * abX + (p.y - a.y) * abY) / lengthSquared)
  );
  return dist(p, { x: a.x + abX * t, y: a.y + abY * t });
}

function textHitBounds(a: TextAnno | WatermarkAnno, boxW: number, boxH: number) {
  const fontSize = a.kind === 'watermark' ? Math.min(boxW * 0.24, a.fontSize * boxH) : Math.max(1, a.fontSize * boxH);
  const lines = stampDisplayText(a.text, a.kind === 'watermark' ? a.appearance ?? 'dark' : 'plain').split('\n');
  const maxTextWidth = boxW * 0.88;
  const lineWidths = lines.map((line) => Math.max(
    fontSize,
    Array.from(line).reduce(
      (width, character) => width + fontSize * (/[^\u0000-\u00ff]/.test(character) ? 1 : 0.62),
      0
    )
  ));
  const estimatedWidth = Math.min(
    maxTextWidth,
    Math.max(MIN_HIT_SIZE_PX, ...lineWidths) +
      (a.kind === 'watermark' ? 20 : 4)
  );
  const visualLineCount = lineWidths.reduce(
    (total, lineWidth) => total + Math.max(1, Math.ceil(lineWidth / maxTextWidth)),
    0
  );
  const estimatedHeight = Math.max(
    MIN_HIT_SIZE_PX,
    visualLineCount * fontSize * 1.3 + (a.kind === 'watermark' ? 12 : 4)
  );
  let x = a.at.x * boxW;
  let y = a.at.y * boxH;
  if (a.kind === 'watermark' && a.anchor) {
    const w = Math.min(boxW * 0.94, Math.max(...lineWidths) + fontSize * 1.1);
    const h = visualLineCount * fontSize * 1.32 + fontSize * 0.7;
    x += a.anchor.endsWith('left') ? boxW * 0.03 : a.anchor.endsWith('right') ? boxW * 0.97 - w : (boxW - w) / 2;
    y += a.anchor.startsWith('top') ? boxH * 0.03 : boxH * 0.97 - h;
  }
  return { left: x, top: y, right: x + estimatedWidth, bottom: y + estimatedHeight };
}

/** 從最上層往下命中；所有物件至少提供約 44pt 的可點擊範圍。 */
function hitTest(annos: Anno[], p: Pt, boxW: number, boxH: number): Anno | null {
  const px = { x: p.x * boxW, y: p.y * boxH };
  const hitX = Math.max(HIT_R, MIN_HIT_SIZE_PX / Math.max(1, boxW));
  const hitY = Math.max(HIT_R, MIN_HIT_SIZE_PX / Math.max(1, boxH));
  for (let i = annos.length - 1; i >= 0; i--) {
    const a = annos[i];
    if (a.kind === 'text' || a.kind === 'watermark') {
      const bounds = textHitBounds(a, boxW, boxH);
      const inset = MIN_HIT_SIZE_PX * 0.18;
      if (
        px.x >= bounds.left - inset &&
        px.x <= bounds.right + inset &&
        px.y >= bounds.top - inset &&
        px.y <= bounds.bottom + inset
      ) return a;
    } else if (a.kind === 'line' || a.kind === 'dim') {
      const tolerance = Math.max(a.width * 1.5, Math.min(hitX, hitY) * 0.45);
      if (pointToSegmentDistance(p, a.a, a.b) <= tolerance) return a;
    } else if (a.kind === 'rect' || a.kind === 'circle' || a.kind === 'arrow') {
      const left = Math.min(a.a.x, a.b.x) - hitX * 0.5;
      const right = Math.max(a.a.x, a.b.x) + hitX * 0.5;
      const top = Math.min(a.a.y, a.b.y) - hitY * 0.5;
      const bottom = Math.max(a.a.y, a.b.y) + hitY * 0.5;
      if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) return a;
    } else if (a.kind === 'brush') {
      const tolerance = Math.max(a.width * 1.5, Math.min(hitX, hitY) * 0.45);
      if (a.points.length === 1 && dist(a.points[0], p) <= tolerance) return a;
      for (let j = 1; j < a.points.length; j++) {
        if (pointToSegmentDistance(p, a.points[j - 1], a.points[j]) <= tolerance) return a;
      }
    }
  }
  return null;
}

function LineSeg({
  x1,
  y1,
  x2,
  y2,
  color,
  stroke,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  stroke: number;
}) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len < 0.05) return null;
  const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
  const drawLen = len + stroke * 0.55;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: (x1 + x2) / 2 - drawLen / 2,
        top: (y1 + y2) / 2 - stroke / 2,
        width: drawLen,
        height: stroke,
        backgroundColor: color,
        borderRadius: stroke / 2,
        transform: [{ rotate: `${angle}deg` }],
      }}
    />
  );
}

function ArrowShaft({ a, b, stroke, color, style }: { a: Pt; b: Pt; stroke: number; color: string; style?: PhotoBorder }) {
  if (!style || style === 'solid' || style === 'none') {
    return <LineSeg x1={a.x} y1={a.y} x2={b.x} y2={b.y} color={color} stroke={stroke} />;
  }
  const count = Math.min(140, Math.max(1, Math.floor(dist(a, b) / (stroke * (style === 'dashed' ? 6 : 2.6)))));
  return <>{Array.from({ length: count }, (_, i) => {
    const x = a.x + (b.x - a.x) * i / count, y = a.y + (b.y - a.y) * i / count;
    return style === 'dotted' ? <View key={i} style={{ position: 'absolute', left: x - stroke/2, top: y - stroke/2,
      width: stroke, height: stroke, backgroundColor: color, borderRadius: stroke/2 }} /> :
      <LineSeg key={i} x1={x} y1={y} x2={x + (b.x - a.x) * .62 / count} y2={y + (b.y - a.y) * .62 / count}
        color={color} stroke={stroke} />;
  })}</>;
}

function ArrowHead({
  x1,
  y1,
  x2,
  y2,
  color,
  stroke,
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  stroke: number;
}) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(12, stroke * 4);
  const a1 = angle + Math.PI * 0.82;
  const a2 = angle - Math.PI * 0.82;
  const p1 = { x: x2 + Math.cos(a1) * headLen, y: y2 + Math.sin(a1) * headLen };
  const p2 = { x: x2 + Math.cos(a2) * headLen, y: y2 + Math.sin(a2) * headLen };
  return (
    <>
      <LineSeg x1={x2} y1={y2} x2={p1.x} y2={p1.y} color={color} stroke={stroke} />
      <LineSeg x1={x2} y1={y2} x2={p2.x} y2={p2.y} color={color} stroke={stroke} />
    </>
  );
}

const BrushStroke = React.memo(function BrushStroke({
  points,
  color,
  strokeNorm,
  boxW,
  boxH,
}: {
  points: Pt[];
  color: string;
  strokeNorm: number;
  boxW: number;
  boxH: number;
}) {
  if (!points.length) return null;
  const sw = Math.max(1, strokeNorm * boxW);
  const r = sw / 2;
  const pts = points.map((p) => ({ x: p.x * boxW, y: p.y * boxH }));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {pts.map((pt, i) => (
        <View
          key={`dot_${i}`}
          style={{
            position: 'absolute',
            left: pt.x - r,
            top: pt.y - r,
            width: sw,
            height: sw,
            borderRadius: r,
            backgroundColor: color,
          }}
        />
      ))}
      {pts.slice(1).map((pt, i) => (
        <LineSeg
          key={`seg_${i}`}
          x1={pts[i].x}
          y1={pts[i].y}
          x2={pt.x}
          y2={pt.y}
          color={color}
          stroke={sw}
        />
      ))}
    </View>
  );
});

function densifyPoints(points: Pt[], maxStep = 0.012): Pt[] {
  if (points.length < 2) return points;
  const out: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    const d = dist(a, b);
    if (d > maxStep) {
      const n = Math.ceil(d / maxStep);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      }
    }
    out.push(b);
  }
  return out;
}

type Props = {
  visible: boolean;
  uri: string;
  width: number;
  height: number;
  initialAnnotations?: PhotoEditorAnnotation[];
  initialReportText?: string;
  initialReportStamp?: { text: string; position: StampPosition; appearance: StampAppearance };
  onStampDefaultChanged?: (kind: StampKind, appearance: StampAppearance) => void;
  onCancel: () => void;
  onSave: (result: PhotoEditorResult) => void | Promise<void>;
  saveAsCopy?: boolean;
  /** document：PDF 頁面標註用，不顯示浮水印（照片回報文字） */
  mode?: 'photo' | 'document';
};

const documentHiddenTools: Tool[] = ['watermark'];

export default function PhotoEditorModal({
  visible,
  uri,
  width: imgW0,
  height: imgH0,
  initialAnnotations,
  initialReportText,
  initialReportStamp,
  onStampDefaultChanged,
  onCancel,
  onSave,
  saveAsCopy,
  mode = 'photo',
}: Props) {
  const insets = useSafeAreaInsets();
  const toolbarPadding = Math.max(10, insets.bottom);
  const sheetSpace = useKeyboardDockStyle(toolbarPadding);
  const { width: screenWidth, height: screenHeight } = useAppWindowDimensions();
  const exportRef = useRef<View>(null);
  const imgLayerSize = useRef({ w: 1, h: 1 });

  const [history, setHistory] = useState(() => openPhotoHistory<Anno>({
    uri, width: Math.max(1, imgW0 || 1600), height: Math.max(1, imgH0 || 1200), annotations: [],
  }));
  const { current: photo, past: undoStack, future: redoStack } = history;
  const { uri: baseUri, width: imgW, height: imgH, annotations: annos } = photo;

  const [tool, setTool] = useState<Tool>('select');
  const [color, setColor] = useState(COLORS[2]);
  const [brushIdx, setBrushIdx] = useState(1);

  const [draft, setDraft] = useState<Anno | null>(null);
  const [textDraft, setTextDraft] = useState<{ at: Pt; text: string; id?: string; stamp?: boolean } | null>(null);
  // 正在輸入長度的尺寸線（新畫的還沒加進去，按「完成」才加）
  const [dimDraft, setDimDraft] = useState<{
    anno: DimensionAnno; isNew: boolean; value: string; unit: DimensionUnit; reference: boolean; estimate: string | null;
  } | null>(null);
  const dimensionUnitRef = useRef<DimensionUnit>('cm');
  const [objectPreview, setObjectPreview] = useState<Anno | null>(null);
  const textInput = useRef<TextInput>(null);
  /** 裁剪框（常駐在 crop 工具下，預設整張） */
  const [cropBox, setCropBox] = useState<CropBox>(fullCropBox);
  /** 裁剪即時真相：拖曳只改 ref，套用時以此為準（勿每 render 用 state 覆寫） */
  const cropRef = useRef<CropBox>(cropBox);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const operation = useRef<symbol | null>(null);
  const [viewZoom, setViewZoom] = useState(1);
  const [stampDefaults, setStampDefaults] = useState(defaultStampAppearance);
  const [stampPresets, setStampPresets] = useState<Record<StampKind, StampPreset[]>>({ report: [], time: [] });
  const [showPresets, setShowPresets] = useState(false);
  const [savingStampDefault, setSavingStampDefault] = useState(false);
  const [stampDefaultSaved, setStampDefaultSaved] = useState(false);
  const [stampAdjustment, setStampAdjustment] = useState<{ id: string; field: 'size' | 'opacity'; value: number } | null>(null);
  const stampSliding = useRef(false);
  useEffect(() => {
    if (!visible) return;
    let active = true;
    setStampDefaultSaved(false);
    setStampAdjustment(null);
    setShowPresets(false);
    Promise.all([loadStampPreferences('report'), loadStampPreferences('time')]).then(([report, time]) => {
      if (active) {
        setStampDefaults({ report: report.appearance, time: time.appearance });
        setStampPresets({ report: report.presets, time: time.presets });
      }
    }).catch(error => console.warn('讀取照片標記樣式失敗', error));
    return () => { active = false; };
  }, [visible]);

  const vScale = useSharedValue(1);
  const vTx = useSharedValue(0);
  const vTy = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);

  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number } | null>(null);
  const canvasBox = useMemo(() => {
    if (canvasSize) return canvasSize;
    const topBar = 52 + insets.top;
    const bottomBar = 200 + insets.bottom;
    return { w: screenWidth, h: Math.max(220, screenHeight - topBar - bottomBar) };
  }, [canvasSize, insets.top, insets.bottom, screenHeight, screenWidth]);

  const layout = useMemo(
    () => containRect(imgW, imgH, canvasBox.w, canvasBox.h),
    [imgW, imgH, canvasBox.w, canvasBox.h]
  );

  useEffect(() => {
    if (!visible) return;
    const w = Math.max(1, imgW0 || 1600);
    const h = Math.max(1, imgH0 || 1200);
    const stampText = initialReportStamp?.text || initialReportText?.trim();
    const appearance = initialReportStamp?.appearance ?? defaultStampAppearance.report;
    const seededAnnotations: Anno[] = initialAnnotations !== undefined
      ? JSON.parse(JSON.stringify(initialAnnotations)) as Anno[]
      : stampText
        ? [{
            id: uid('report'),
            kind: 'watermark',
            at: { x: 0, y: 0 },
            stampKind: 'report',
            anchor: initialReportStamp?.position ?? 'bottom-left',
            text: stampText, color: '#ffffff', ...stampFields(appearance),
          }]
        : [];
    setHistory(openPhotoHistory({ uri, width: w, height: h, annotations: seededAnnotations }));
    let active = true;
    Image.getSize(uri, (width, height) => {
      if (!active || width <= 0 || height <= 0) return;
      setHistory(previous => {
        const resize = (snapshot: typeof previous.current) => snapshot.uri === uri
          ? { ...snapshot, width, height } : snapshot;
        return { current: resize(previous.current), past: previous.past.map(resize), future: previous.future.map(resize) };
      });
    }, () => {});
    setDraft(null);
    setTextDraft(null);
    setDimDraft(null);
    cropRef.current = fullCropBox;
    setCropBox(fullCropBox);
    setSelectedId(null);
    moveRef.current = null;
    viewPanRef.current = null;
    setTool('select');
    setExporting(false);
    vScale.value = 1;
    vTx.value = 0;
    vTy.value = 0;
    startScale.value = 1;
    startTx.value = 0;
    startTy.value = 0;
    setViewZoom(1);
    return () => { active = false; operation.current = null; };
  }, [visible, uri, imgW0, imgH0, initialAnnotations, initialReportText, initialReportStamp, startScale, startTx, startTy, vScale, vTx, vTy]);

  const resetView = () => {
    vScale.value = 1;
    vTx.value = 0;
    vTy.value = 0;
    startScale.value = 1;
    startTx.value = 0;
    startTy.value = 0;
    setViewZoom(1);
  };

  const commitAnnos = useCallback((updater: (prev: Anno[]) => Anno[]) => {
    setHistory(previous => recordPhotoEdit(previous, { ...previous.current, annotations: updater(previous.current.annotations) }));
  }, []);

  /** 移動物件時：先 push 原始快照一次 */
  const replaceAnno = useCallback((id: string, next: Anno, recordUndo: boolean) => {
    setHistory(previous => recordPhotoEdit(previous, {
      ...previous.current, annotations: previous.current.annotations.map(a => a.id === id ? next : a),
    }, recordUndo));
  }, []);

  const stepEdit = (direction: 'undo' | 'redo') => {
    const target = direction === 'undo' ? undoStack.at(-1) : redoStack[0];
    if (!target || operation.current) return;
    setHistory(previous => stepPhotoHistory(previous, direction));
    draftRef.current = null;
    setDraft(null);
    setTextDraft(null);
    setDimDraft(null);
    setSelectedId(null);
    if (target.uri !== baseUri) {
      cropRef.current = fullCropBox;
      setCropBox(fullCropBox);
      setTool('select');
      resetView();
    }
  };

  const toPx = useCallback((p: Pt, w: number, h: number) => ({ x: p.x * w, y: p.y * h }), []);
  const strokeW = BRUSH_SIZES[brushIdx] ?? BRUSH_SIZES[1];

  const drawing = useRef(false);
  const toolRef = useRef(tool);
  const colorRef = useRef(color);
  const strokeRef = useRef(strokeW);
  const annosRef = useRef(annos);
  const draftRef = useRef<Anno | null>(null);
  const rafFlushRef = useRef<number | null>(null);

  // 手形移動 session
  const moveRef = useRef<{
    id: string;
    startP: Pt;
    origin: Anno;
    recorded: boolean;
    hasMoved: boolean;
  } | null>(null);

  const viewPanRef = useRef<{
    startScreen: Pt;
    startTx: number;
    startTy: number;
  } | null>(null);

  // 裁剪拉柄 session
  const cropDragRef = useRef<{
    handle: CropHandle;
    startP: Pt;
    origin: { left: number; top: number; right: number; bottom: number };
  } | null>(null);

  toolRef.current = tool;
  colorRef.current = color;
  strokeRef.current = strokeW;
  annosRef.current = annos;
  // 注意：cropRef 是裁剪框的即時真相來源，拖曳時只寫 cropRef，
  // 不可在每次 render 用 state 覆寫，否則套用裁剪會永遠用到舊範圍。

  const flushDraftFrame = useCallback(() => {
    rafFlushRef.current = null;
    setDraft(draftRef.current ? { ...draftRef.current } as Anno : null);
    // 複製物件，確保 React 一定重繪裁剪框
    const c = cropRef.current;
    setCropBox({ a: { ...c.a }, b: { ...c.b } });
  }, []);

  const scheduleDraftFlush = useCallback(() => {
    if (rafFlushRef.current != null) return;
    rafFlushRef.current = requestAnimationFrame(flushDraftFrame);
  }, [flushDraftFrame]);

  const cancelDraftFlush = useCallback(() => {
    if (rafFlushRef.current != null) {
      cancelAnimationFrame(rafFlushRef.current);
      rafFlushRef.current = null;
    }
  }, []);

  const touchOrigin = useRef<{ image: Pt; page: Pt } | null>(null);
  const reportZoom = (zoom: number) => setViewZoom(Math.round(zoom * 10) / 10);
  const settleView = () => {
    'worklet';
    const imageWidth = layout.w * vScale.value;
    const imageHeight = layout.h * vScale.value;
    const outside = Math.abs(vTx.value) >= (imageWidth + canvasBox.w) / 2
      || Math.abs(vTy.value) >= (imageHeight + canvasBox.h) / 2;
    if (outside) {
      vScale.value = withTiming(1, { duration: 185 });
      vTx.value = withTiming(0, { duration: 185 });
      vTy.value = withTiming(0, { duration: 185 });
      runOnJS(reportZoom)(1);
      return;
    }
    const maxX = Math.max(0, (imageWidth - canvasBox.w) / 2);
    const maxY = Math.max(0, (imageHeight - canvasBox.h) / 2);
    vTx.value = withTiming(Math.max(-maxX, Math.min(maxX, vTx.value)), { duration: 185 });
    vTy.value = withTiming(Math.max(-maxY, Math.min(maxY, vTy.value)), { duration: 185 });
  };

  const pointFromImageTouch = (e: any): Pt => {
    const { locationX, locationY } = e.nativeEvent;
    const w = Math.max(1, imgLayerSize.current.w);
    const h = Math.max(1, imgLayerSize.current.h);
    return {
      x: clamp01(locationX / w),
      y: clamp01(locationY / h),
    };
  };

  /** 判斷點擊落在裁剪框哪個拉柄（影像 0~1，命中範圍用像素換算） */
  const hitCropHandle = (p: Pt): CropHandle | null => {
    if (toolRef.current !== 'crop') return null;
    const e = normCrop(cropRef.current);
    const w = Math.max(1, imgLayerSize.current.w);
    const h = Math.max(1, imgLayerSize.current.h);
    // 約 32px 觸控熱區，四角優先
    const hx = Math.max(HIT_R, 32 / w);
    const hy = Math.max(HIT_R, 32 / h);
    const near = (x: number, y: number) => Math.abs(p.x - x) <= hx && Math.abs(p.y - y) <= hy;
    if (near(e.left, e.top)) return 'nw';
    if (near(e.right, e.top)) return 'ne';
    if (near(e.left, e.bottom)) return 'sw';
    if (near(e.right, e.bottom)) return 'se';
    // edges（整條邊熱區）
    if (Math.abs(p.y - e.top) <= hy && p.x >= e.left - hx && p.x <= e.right + hx) return 'n';
    if (Math.abs(p.y - e.bottom) <= hy && p.x >= e.left - hx && p.x <= e.right + hx) return 's';
    if (Math.abs(p.x - e.left) <= hx && p.y >= e.top - hy && p.y <= e.bottom + hy) return 'w';
    if (Math.abs(p.x - e.right) <= hx && p.y >= e.top - hy && p.y <= e.bottom + hy) return 'e';
    // inside = move whole box
    if (p.x > e.left && p.x < e.right && p.y > e.top && p.y < e.bottom) return 'move';
    return null;
  };

  const startAt = (p: Pt, screenPoint: Pt) => {
    if (operation.current) return;
    const t = toolRef.current;

    // —— 裁剪工具：拉柄優先 ——
    if (t === 'crop') {
      const handle = hitCropHandle(p);
      if (handle) {
        drawing.current = true;
        const o = normCrop(cropRef.current);
        cropDragRef.current = { handle, startP: p, origin: o };
        return;
      }
      drawing.current = false;
      return;
    }

    // —— 手形：選取／拖曳 ——
    if (t === 'select') {
      const hit = hitTest(
        annosRef.current,
        p,
        imgLayerSize.current.w,
        imgLayerSize.current.h
      );
      if (hit) {
        drawing.current = true;
        moveRef.current = {
          id: hit.id,
          startP: p,
          origin: JSON.parse(JSON.stringify(hit)) as Anno,
          recorded: false,
          hasMoved: false,
        };
        viewPanRef.current = null;
      } else {
        moveRef.current = null;
        drawing.current = true;
        viewPanRef.current = {
          startScreen: screenPoint,
          startTx: vTx.value,
          startTy: vTy.value,
        };
      }
      return;
    }

    if (t === 'text') {
      setTextDraft({ at: p, text: '' });
      setSelectedId(null);
      drawing.current = false;
      return;
    }

    if (t === 'watermark' || t === 'time') {
      const kind = t === 'time' ? 'time' : 'report';
      const existing = annosRef.current.find(a => a.kind === 'watermark' && stampKind(a) === kind);
      if (existing) setSelectedId(existing.id);
      else {
        const text = kind === 'time' ? formatSiteTimestamp() : initialReportStamp?.text || initialReportText?.trim();
        if (text) {
          const value = stampDefaults[kind];
          const annotation: WatermarkAnno = {
            id: uid(kind), kind: 'watermark', stampKind: kind, at: p, text,
            color: '#ffffff', ...stampFields(value),
          };
          commitAnnos(previous => [...previous, annotation]);
          setSelectedId(annotation.id);
        } else setTextDraft({ at: p, text: '', stamp: true });
      }
      setTool('select');
      drawing.current = false;
      return;
    }

    // 若點到已存在的文字／時間，即使非手形也可快捷選取移動
    if (t !== 'brush' && t !== 'rect' && t !== 'circle' && t !== 'arrow' && t !== 'line' && t !== 'dim') {
      const hit = hitTest(annosRef.current, p, imgLayerSize.current.w, imgLayerSize.current.h);
      if (hit && (hit.kind === 'text' || hit.kind === 'watermark')) {
        setTool('select');
        setSelectedId(hit.id);
        drawing.current = true;
        moveRef.current = {
          id: hit.id,
          startP: p,
          origin: JSON.parse(JSON.stringify(hit)) as Anno,
          recorded: false,
          hasMoved: false,
        };
        return;
      }
    }

    drawing.current = true;
    cancelDraftFlush();
    setSelectedId(null);
    moveRef.current = null;

    if (t === 'brush') {
      const d: BrushAnno = {
        id: uid('brush'),
        kind: 'brush',
        points: [p],
        color: colorRef.current,
        width: strokeRef.current,
      };
      draftRef.current = d;
      setDraft(d);
    } else if (t === 'rect' || t === 'circle' || t === 'arrow' || t === 'line') {
      const d: ShapeAnno = {
        id: uid(t),
        kind: t,
        a: p,
        b: p,
        color: colorRef.current,
        width: strokeRef.current,
      };
      draftRef.current = d;
      setDraft(d);
    } else if (t === 'dim') {
      const d: DimensionAnno = {
        id: uid('dim'), kind: 'dim', a: p, b: p, color: colorRef.current, width: strokeRef.current,
        unit: dimensionUnitRef.current, fontSize: 0.035,
      };
      draftRef.current = d;
      setDraft(d);
    }
  };

  const moveAt = (p: Pt, screenPoint: Pt) => {
    if (!drawing.current) return;
    const t = toolRef.current;

    // 裁剪拉柄
    if (t === 'crop' && cropDragRef.current) {
      const { handle, startP, origin } = cropDragRef.current;
      const ddx = p.x - startP.x;
      const ddy = p.y - startP.y;
      let L = origin.left;
      let T = origin.top;
      let R = origin.right;
      let B = origin.bottom;
      if (handle === 'move') {
        const w = R - L;
        const h = B - T;
        L = origin.left + ddx;
        T = origin.top + ddy;
        R = L + w;
        B = T + h;
        if (L < 0) {
          L = 0;
          R = w;
        }
        if (T < 0) {
          T = 0;
          B = h;
        }
        if (R > 1) {
          R = 1;
          L = 1 - w;
        }
        if (B > 1) {
          B = 1;
          T = 1 - h;
        }
      } else {
        if (handle.includes('w')) L = origin.left + ddx;
        if (handle.includes('e')) R = origin.right + ddx;
        if (handle.includes('n')) T = origin.top + ddy;
        if (handle.includes('s')) B = origin.bottom + ddy;
      }
      const next = cropFromEdges(L, T, R, B);
      cropRef.current = next;
      scheduleDraftFlush();
      return;
    }

    // 手形移動
    if (t === 'select' && moveRef.current) {
      const sess = moveRef.current;
      const dx = p.x - sess.startP.x;
      const dy = p.y - sess.startP.y;
      const movedPx = Math.hypot(
        dx * imgLayerSize.current.w,
        dy * imgLayerSize.current.h
      );
      if (!sess.hasMoved && movedPx < DRAG_THRESHOLD_PX) return;
      sess.hasMoved = true;
      const moved = translateAnno(sess.origin, dx, dy);
      // 第一次移動才記 undo
      replaceAnno(sess.id, moved, !sess.recorded);
      sess.recorded = true;
      return;
    }

    if (t === 'select' && viewPanRef.current) {
      const session = viewPanRef.current;
      vTx.value = session.startTx + screenPoint.x - session.startScreen.x;
      vTy.value = session.startTy + screenPoint.y - session.startScreen.y;
      return;
    }

    if (t === 'brush') {
      const d = draftRef.current;
      if (!d || d.kind !== 'brush') return;
      const last = d.points[d.points.length - 1];
      if (last && dist(last, p) < 0.0012) return;
      let nextPoints = d.points;
      if (last && dist(last, p) > 0.01) {
        const gap = densifyPoints([last, p], 0.01);
        nextPoints = [...d.points, ...gap.slice(1)];
      } else {
        nextPoints = [...d.points, p];
      }
      draftRef.current = { ...d, points: nextPoints };
      scheduleDraftFlush();
    } else if (t === 'rect' || t === 'circle' || t === 'arrow' || t === 'line' || t === 'dim') {
      const d = draftRef.current;
      if (!d || (d.kind !== 'rect' && d.kind !== 'circle' && d.kind !== 'arrow' && d.kind !== 'line' && d.kind !== 'dim')) return;
      draftRef.current = { ...d, b: d.kind === 'line' || d.kind === 'dim'
        ? snapLineEnd(d.a, p, imgLayerSize.current.w, imgLayerSize.current.h) : p };
      scheduleDraftFlush();
    }
  };

  const endAt = () => {
    if (!drawing.current) return;
    drawing.current = false;
    cancelDraftFlush();

    if (toolRef.current === 'crop') {
      cropDragRef.current = null;
      setCropBox(cropRef.current);
      return;
    }

    if (toolRef.current === 'select') {
      // Show the properties only after the drag ends so the canvas cannot resize under the finger.
      setSelectedId(moveRef.current?.id ?? null);
      moveRef.current = null;
      if (viewPanRef.current) {
        startTx.value = vTx.value;
        startTy.value = vTy.value;
        viewPanRef.current = null;
        settleView();
      }
      return;
    }

    const d = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (!d) return;

    if (d.kind === 'brush') {
      const pts = densifyPoints(d.points, 0.01);
      if (pts.length < 1) return;
      commitAnnos((prev) => [...prev, { ...d, points: pts }]);
      return;
    }
    if (d.kind === 'dim') {
      if (dist(d.a, d.b) >= 0.008) openDimension(d, true);
      return;
    }
    if (
      (d.kind === 'rect' || d.kind === 'circle' || d.kind === 'arrow' || d.kind === 'line') &&
      dist(d.a, d.b) < 0.008
    ) {
      return;
    }
    commitAnnos((prev) => [...prev, d]);
    if (d.kind === 'rect' || d.kind === 'circle' || d.kind === 'arrow' || d.kind === 'line') {
      setSelectedId(d.id);
    }
  };

  const onImgTouchStart = (e: any) => {
    if (e.nativeEvent.touches && e.nativeEvent.touches.length > 1) return;
    const { pageX = 0, pageY = 0 } = e.nativeEvent;
    const image = pointFromImageTouch(e);
    const page = { x: pageX, y: pageY };
    touchOrigin.current = { image, page };
    startAt(image, page);
  };
  const onImgTouchMove = (e: any) => {
    if (e.nativeEvent.touches?.length > 1) {
      drawing.current = false;
      moveRef.current = null;
      viewPanRef.current = null;
      touchOrigin.current = null;
      return;
    }
    const origin = touchOrigin.current;
    if (!origin) return;
    const { pageX = 0, pageY = 0 } = e.nativeEvent;
    moveAt({
      x: clamp01(origin.image.x + (pageX - origin.page.x) / (imgLayerSize.current.w * vScale.value)),
      y: clamp01(origin.image.y + (pageY - origin.page.y) / (imgLayerSize.current.h * vScale.value)),
    }, { x: pageX, y: pageY });
  };
  const onImgTouchEnd = () => { touchOrigin.current = null; endAt(); };

  const cancelText = () => {
    Keyboard.dismiss();
    setTextDraft(null);
  };
  const commitText = () => {
    if (!textDraft) return;
    const text = textDraft.text.trim();
    if (!text) return;
    if (textDraft.id) {
      const original = annos.find(a => a.id === textDraft.id);
      if (original && 'text' in original && original.text !== text) replaceAnno(original.id, { ...original, text }, true);
    } else {
      const anno: TextAnno | WatermarkAnno = textDraft.stamp
        ? { id: uid('report'), kind: 'watermark', at: textDraft.at, text, stampKind: 'report',
            color: '#ffffff', ...stampFields(stampDefaults.report) }
        : { id: uid('text'), kind: 'text', at: textDraft.at, text, color: colorRef.current, fontSize: 0.04 };
      commitAnnos(prev => [...prev, anno]);
      setSelectedId(anno.id);
    }
    setTool('select');
    cancelText();
  };

  /** 比例基準線（不含自己） */
  const estimateFor = (anno: DimensionAnno, unit: DimensionUnit) => {
    const reference = annosRef.current.find((item): item is DimensionAnno =>
      item.kind === 'dim' && !!item.reference && item.id !== anno.id && parseDimensionValue(item.value) !== null);
    if (!reference) return null;
    return estimateDimension({ value: reference.value, unit: reference.unit, pixels: dimensionPixels(reference.a, reference.b, imgW, imgH) },
      dimensionPixels(anno.a, anno.b, imgW, imgH), unit);
  };
  function openDimension(anno: DimensionAnno, isNew: boolean) {
    const unit = isNew ? dimensionUnitRef.current : anno.unit;
    const estimate = estimateFor(anno, unit);
    const hasReference = annosRef.current.some(item => item.kind === 'dim' && item.reference && item.id !== anno.id);
    setSelectedId(null);
    setDimDraft({
      anno, isNew, unit, estimate,
      value: isNew ? estimate ?? '' : anno.value ?? '',
      // 第一條尺寸線預設當比例基準，之後畫的就能自動估算
      reference: isNew ? !hasReference : !!anno.reference,
    });
  }
  const changeDimensionUnit = (unit: DimensionUnit) => {
    setDimDraft(previous => {
      if (!previous) return previous;
      const estimate = estimateFor(previous.anno, unit);
      const automatic = !previous.value.trim() || previous.value === previous.estimate;
      return { ...previous, unit, estimate, value: automatic && estimate ? estimate : previous.value };
    });
  };
  const cancelDimension = () => {
    Keyboard.dismiss();
    setDimDraft(null);
  };
  const dimensionReady = !!dimDraft && parseDimensionValue(dimDraft.value) !== null;
  const commitDimension = () => {
    if (!dimDraft || parseDimensionValue(dimDraft.value) === null) return;
    const next: DimensionAnno = { ...dimDraft.anno, value: dimDraft.value.trim(), unit: dimDraft.unit,
      reference: dimDraft.reference || undefined };
    dimensionUnitRef.current = dimDraft.unit;
    commitAnnos(previous => {
      // 比例基準只會有一條
      const others = next.reference
        ? previous.map(item => item.kind === 'dim' && item.reference && item.id !== next.id ? { ...item, reference: undefined } : item)
        : previous;
      return dimDraft.isNew ? [...others, next] : others.map(item => item.id === next.id ? next : item);
    });
    setSelectedId(next.id);
    cancelDimension();
  };

  const renderOneAnno = (a: Anno, boxW: number, boxH: number, selected: boolean) => {
    if (a.kind === 'dim') {
      const p1 = toPx(a.a, boxW, boxH);
      const p2 = toPx(a.b, boxW, boxH);
      const sw = Math.max(1, a.width * boxW);
      const length = Math.max(1, dist(p1, p2));
      const tick = Math.max(7, sw * 2.6);
      const nx = (-(p2.y - p1.y) / length) * tick;
      const ny = ((p2.x - p1.x) / length) * tick;
      const label = dimensionLabel(a.value, a.unit);
      const fontSize = Math.max(11, a.fontSize * boxH);
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      return (
        <View key={a.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
          <ArrowShaft a={p1} b={p2} color={a.color} stroke={sw} style={a.border} />
          <ArrowHead x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} color={a.color} stroke={sw} />
          <ArrowHead x1={p2.x} y1={p2.y} x2={p1.x} y2={p1.y} color={a.color} stroke={sw} />
          <LineSeg x1={p1.x - nx} y1={p1.y - ny} x2={p1.x + nx} y2={p1.y + ny} color={a.color} stroke={sw} />
          <LineSeg x1={p2.x - nx} y1={p2.y - ny} x2={p2.x + nx} y2={p2.y + ny} color={a.color} stroke={sw} />
          {!!label && (
            <View style={{
              position: 'absolute', left: mid.x - 200, top: mid.y - fontSize * 1.5, width: 400, height: fontSize * 3,
              alignItems: 'center', justifyContent: 'center', transform: [{ rotate: uprightAngle(a.a, a.b, boxW, boxH) + 'deg' }],
            }}>
              <View style={{ backgroundColor: a.color, borderRadius: fontSize * 0.35, paddingHorizontal: fontSize * 0.4, paddingVertical: fontSize * 0.08 }}>
                <Text allowFontScaling={false} style={{ color: contrastingTextOn(a.color), fontSize, lineHeight: fontSize * 1.25, fontWeight: '800' }}>
                  {label}
                </Text>
              </View>
            </View>
          )}
          {selected && (
            <View
              style={{
                position: 'absolute',
                left: Math.min(p1.x, p2.x) - tick,
                top: Math.min(p1.y, p2.y) - tick,
                width: Math.abs(p2.x - p1.x) + tick * 2,
                height: Math.abs(p2.y - p1.y) + tick * 2,
                borderWidth: 1,
                borderColor: AppTheme.accentSoft,
                borderStyle: 'dashed',
              }}
            />
          )}
        </View>
      );
    }
    if (a.kind === 'brush') {
      const points = a.points.map((point) => toPx(point, boxW, boxH));
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const selectionPadding = 8;
      return (
        <View key={a.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
          <View style={[StyleSheet.absoluteFill, a.marker && { opacity: 0.4 }]} needsOffscreenAlphaCompositing={!!a.marker}>
          <BrushStroke
            points={a.points}
            color={a.color}
            strokeNorm={a.width}
            boxW={boxW}
            boxH={boxH}
          />
          </View>
          {selected && points.length > 0 && (
            <View
              style={{
                position: 'absolute',
                left: Math.min(...xs) - selectionPadding,
                top: Math.min(...ys) - selectionPadding,
                width: Math.max(MIN_HIT_SIZE_PX, Math.max(...xs) - Math.min(...xs) + selectionPadding * 2),
                height: Math.max(MIN_HIT_SIZE_PX, Math.max(...ys) - Math.min(...ys) + selectionPadding * 2),
                borderWidth: 1,
                borderColor: AppTheme.accentSoft,
                borderStyle: 'dashed',
                borderRadius: AppTheme.radius.sm,
              }}
            />
          )}
        </View>
      );
    }
    if (a.kind === 'rect' || a.kind === 'circle' || a.kind === 'arrow' || a.kind === 'line') {
      const p1 = toPx(a.a, boxW, boxH);
      const p2 = toPx(a.b, boxW, boxH);
      const sw = Math.max(1, a.width * boxW);
      if (a.kind === 'arrow' || a.kind === 'line') {
        return (
          <View key={a.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <ArrowShaft a={p1} b={p2} color={a.color} stroke={sw} style={a.border} />
            {a.kind === 'arrow' && <ArrowHead x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} color={a.color} stroke={sw} />}
            {selected && (
              <View
                style={{
                  position: 'absolute',
                  left: Math.min(p1.x, p2.x) - 4,
                  top: Math.min(p1.y, p2.y) - 4,
                  width: Math.abs(p2.x - p1.x) + 8,
                  height: Math.abs(p2.y - p1.y) + 8,
                  borderWidth: 1,
                  borderColor: AppTheme.accentSoft,
                  borderStyle: 'dashed',
                }}
              />
            )}
          </View>
        );
      }
      const left = Math.min(p1.x, p2.x);
      const top = Math.min(p1.y, p2.y);
      const width = Math.abs(p2.x - p1.x);
      const height = Math.abs(p2.y - p1.y);
      return (
        <View
          key={a.id}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left,
            top,
            width: Math.max(1, width),
            height: Math.max(1, height),
            borderWidth: a.border === 'none' ? 0 : sw,
            borderStyle: a.border === 'none' ? 'solid' : a.border ?? 'solid',
            borderColor: a.color,
            borderRadius: a.kind === 'circle' ? 9999 : 2,
            backgroundColor: a.border === 'none' ? colorWithAlpha(a.color, .32) : 'transparent',
            ...(selected
              ? {
                  shadowColor: AppTheme.accentSoft,
                  shadowOpacity: 0.9,
                  shadowRadius: 4,
                  shadowOffset: { width: 0, height: 0 },
                }
              : null),
          }}
        />
      );
    }
    if (a.kind === 'text') {
      const p = toPx(a.at, boxW, boxH);
      const fs = Math.max(1, a.fontSize * boxH);
      const frame = a.border ?? 'none';
      return (
        <View
          key={a.id}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: p.x,
            top: p.y,
            maxWidth: boxW * 0.85,
            padding: frame === 'none' ? 0 : fs * .18,
            borderWidth: frame === 'none' ? 0 : Math.max(1, fs * .07),
            borderColor: a.color,
            borderStyle: frame === 'none' ? 'solid' : frame,
            borderRadius: AppTheme.radius.sm,
          }}
        >
          <Text
            style={{
              color: a.color,
              fontSize: fs,
              fontWeight: a.bold === false ? '400' : '700',
              textShadowColor: a.shadow === false ? 'transparent' : 'rgba(0,0,0,0.65)',
              textShadowOffset: { width: 0, height: 1 },
              textShadowRadius: 3,
            }}
          >
            {a.text}
          </Text>
          {selected && <View style={styles.selectionFrame} />}
        </View>
      );
    }
    if (a.kind === 'watermark') {
      return <PhotoStamp key={a.id} text={a.text} anchor={a.anchor} point={a.at} color={a.color}
        appearance={appearanceOf(a)} width={boxW} height={boxH} selected={selected} />;
    }
    return null;
  };

  const exportMax = 1600;
  const exportScale = Math.min(1, exportMax / Math.max(imgW, imgH));
  const exportW = Math.max(1, Math.round(imgW * exportScale));
  const exportH = Math.max(1, Math.round(imgH * exportScale));

  const committedLayer = useMemo(
    () => annos.filter(a => a.id !== dimDraft?.anno.id).map((a) => {
      const adjusting = stampAdjustment && a.id === stampAdjustment.id && a.kind === 'watermark';
      const preview = adjusting ? { ...a, ...(stampAdjustment.field === 'size'
        ? { fontSize: stampAdjustment.value } : { opacity: stampAdjustment.value, backdrop: true }) } : a;
      return renderOneAnno(objectPreview?.id === a.id ? objectPreview : preview, layout.w, layout.h, a.id === selectedId);
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [annos, layout.w, layout.h, selectedId, stampAdjustment, objectPreview, dimDraft?.anno.id]
  );

  const draftLayer = useMemo(
    () => {
      const pending = draft ?? (dimDraft ? { ...dimDraft.anno, value: dimDraft.value, unit: dimDraft.unit } : null);
      return pending ? renderOneAnno(pending, layout.w, layout.h, false) : null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, dimDraft, layout.w, layout.h]
  );

  const exportAnnosLayer = useMemo(
    () => annos.map((a) => renderOneAnno(a, exportW, exportH, false)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [annos, exportW, exportH]
  );


  const pinchGesture = Gesture.Pinch()
    .onBegin(() => {
      startScale.value = vScale.value;
    })
    .onUpdate((e) => {
      vScale.value = Math.min(5, Math.max(1, startScale.value * e.scale));
    })
    .onEnd(() => {
      startScale.value = vScale.value;
      runOnJS(reportZoom)(vScale.value);
    })
    .onFinalize(() => {
      startScale.value = vScale.value;
      runOnJS(reportZoom)(vScale.value);
      settleView();
    });

  const panGesture = Gesture.Pan()
    .minPointers(2)
    .maxPointers(2)
    .onBegin(() => {
      startTx.value = vTx.value;
      startTy.value = vTy.value;
    })
    .onUpdate((e) => {
      vTx.value = startTx.value + e.translationX;
      vTy.value = startTy.value + e.translationY;
    })
    .onFinalize(settleView);

  const composed = Gesture.Simultaneous(pinchGesture, panGesture);
  const animatedStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: vTx.value },
      { translateY: vTy.value },
      { scale: vScale.value },
    ],
  }));

  const flattenToUri = async () => {
    const maxDim = 1600;
    const s = Math.min(1, maxDim / Math.max(imgW, imgH));
    const outW = Math.max(1, Math.round(imgW * s));
    const outH = Math.max(1, Math.round(imgH * s));
    if (!exportRef.current) throw new Error('export ref missing');
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    await new Promise((r) => setTimeout(r, 160));
    const captured = Platform.OS === 'web' ? await captureWebReportPhoto(exportRef.current) : await captureRef(exportRef, {
      format: 'jpg',
      quality: 0.92,
      result: 'tmpfile',
      width: outW,
      height: outH,
    });
    if (!captured) throw new Error('capture failed');
    return { uri: captured, width: outW, height: outH };
  };

  const applyCrop = async () => {
    if (operation.current) return;
    // 先沖掉 rAF，確保用到最新拖曳結果
    cancelDraftFlush();
    cropDragRef.current = null;
    const latest = cropRef.current;
    const e = normCrop(latest);
    setCropBox({ a: { ...latest.a }, b: { ...latest.b } });

    if (e.right - e.left < 0.05 || e.bottom - e.top < 0.05) {
      Alert.alert('範圍太小', '請拉大裁剪範圍');
      return;
    }
    const job = Symbol();
    operation.current = job;
    try {
      setExporting(true);
      const originX = Math.max(0, Math.min(imgW - 1, Math.round(e.left * imgW)));
      const originY = Math.max(0, Math.min(imgH - 1, Math.round(e.top * imgH)));
      const cropWidth = Math.max(1, Math.round(e.right * imgW) - originX);
      const cropHeight = Math.max(1, Math.round(e.bottom * imgH) - originY);
      if (originX === 0 && originY === 0 && cropWidth === imgW && cropHeight === imgH) {
        setTool('select');
        return;
      }
      const result = await ImageManipulator.manipulateAsync(baseUri, [{ crop: {
        originX, originY, width: cropWidth, height: cropHeight,
      } }], { compress: 0.96, format: ImageManipulator.SaveFormat.JPEG });
      if (operation.current !== job) return;
      const remap = (point: Pt): Pt => ({
        x: (point.x * imgW - originX) / cropWidth,
        y: (point.y * imgH - originY) / cropHeight,
      });
      const annotations = annos.map(annotation => {
        if (annotation.kind === 'brush') return { ...annotation, points: annotation.points.map(remap), width: annotation.width * imgW / cropWidth };
        if (annotation.kind === 'dim') return { ...annotation, a: remap(annotation.a), b: remap(annotation.b),
          width: annotation.width * imgW / cropWidth, fontSize: annotation.fontSize * imgH / cropHeight };
        if ('a' in annotation) return { ...annotation, a: remap(annotation.a), b: remap(annotation.b), width: annotation.width * imgW / cropWidth };
        if (annotation.kind === 'watermark' && annotation.anchor) return annotation;
        return { ...annotation, at: remap(annotation.at), fontSize: annotation.fontSize * imgH / cropHeight };
      });
      const region = photo.region ?? { x: 0, y: 0, w: 1, h: 1 };
      setHistory(previous => recordPhotoEdit(previous, {
        uri: result.uri, width: result.width, height: result.height, annotations,
        region: {
          x: region.x + originX / imgW * region.w, y: region.y + originY / imgH * region.h,
          w: cropWidth / imgW * region.w, h: cropHeight / imgH * region.h,
        },
      }));
      setSelectedId(null);
      cropRef.current = fullCropBox;
      setCropBox(fullCropBox);
      setTool('select');
      resetView();
    } catch (err) {
      if (operation.current === job) {
        console.log('crop failed', err);
        Alert.alert('裁剪失敗', '請再試一次');
      }
    } finally {
      if (operation.current === job) {
        operation.current = null;
        setExporting(false);
      }
    }
  };

  const handleSave = async () => {
    if (operation.current) return;
    const job = Symbol();
    operation.current = job;
    try {
      setExporting(true);
      setDraft(null);
      await new Promise((r) => setTimeout(r, 40));
      const flat = await flattenToUri();
      if (operation.current !== job) return;
      await onSave({
        uri: flat.uri,
        baseUri,
        width: flat.width,
        height: flat.height,
        annotations: JSON.parse(JSON.stringify(annos)) as PhotoEditorAnnotation[],
        ...(photo.region ? { crop: { ...photo.region } } : {}),
      });
    } catch (e) {
      if (operation.current === job) {
        console.log('save editor failed', e);
        Alert.alert('儲存失敗', '無法輸出編輯結果，請再試一次');
      }
    } finally {
      if (operation.current === job) {
        operation.current = null;
        setExporting(false);
      }
    }
  };

  const allTools: { id: Tool; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
    { id: 'select', icon: 'hand-left-outline', label: '移動' },
    { id: 'brush', icon: 'brush', label: '筆刷' },
    { id: 'line', icon: 'remove-outline', label: '直線' },
    { id: 'rect', icon: 'square-outline', label: '矩形' },
    { id: 'circle', icon: 'ellipse-outline', label: '圓形' },
    { id: 'arrow', icon: 'arrow-forward', label: '箭頭' },
    { id: 'dim', icon: 'swap-horizontal-outline', label: '尺寸' },
    { id: 'text', icon: 'text', label: '文字' },
    { id: 'watermark', icon: 'pricetag-outline', label: '浮水印' },
    { id: 'time', icon: 'time-outline', label: '時間' },
    { id: 'crop', icon: 'crop', label: '裁剪' },
  ];
  const tools = mode === 'document' ? allTools.filter(item => !documentHiddenTools.includes(item.id)) : allTools;

  const selected = tool === 'select' ? annos.find(a => a.id === selectedId) : undefined;
  const editingStamp = selected?.kind === 'watermark' ? selected : null;
  const editingKind = editingStamp ? stampKind(editingStamp) : null;
  const editingAppearance = editingStamp ? appearanceOf(editingStamp) : null;
  useEffect(() => {
    stampSliding.current = false;
    setObjectPreview(null);
    setStampDefaultSaved(false);
    setStampAdjustment(null);
    setShowPresets(false);
  }, [selectedId, tool]);
  const changeStamp = (appearance: Partial<StampAppearance>) => {
    if (!editingStamp || !editingAppearance) return;
    const next = { ...editingAppearance, ...appearance };
    if ('opacity' in appearance && !('style' in appearance)) next.backdrop = true;
    if (sameStampAppearance(editingAppearance, next)) return;
    setStampDefaultSaved(false);
    replaceAnno(editingStamp.id, {
      ...editingStamp, ...stampFields(next),
    }, true);
  };
  const persistStamp = async () => {
    if (!editingKind || !editingAppearance || savingStampDefault || stampAdjustment) return;
    setSavingStampDefault(true);
    try {
      const { appearance, presets } = await saveStampPreset(editingKind, editingAppearance);
      setStampDefaults(previous => ({ ...previous, [editingKind]: appearance }));
      setStampPresets(previous => ({ ...previous, [editingKind]: presets }));
      onStampDefaultChanged?.(editingKind, appearance);
      setStampDefaultSaved(true);
      setShowPresets(true);
    } catch {
      Alert.alert('儲存樣式失敗', '請再試一次');
    } finally { setSavingStampDefault(false); }
  };
  const removePreset = async (kind: StampKind, id: string) => {
    try {
      const { presets } = await deleteStampPreset(kind, id);
      setStampPresets(previous => ({ ...previous, [kind]: presets }));
    } catch {
      Alert.alert('移除預設失敗', '請再試一次');
    }
  };
  const stampSliderValue = (field: 'size' | 'opacity') =>
    stampAdjustment?.field === field && stampAdjustment?.id === editingStamp?.id ? stampAdjustment.value
      : field === 'size' ? editingStamp?.fontSize ?? defaultStampAppearance.report.size : editingAppearance ? stampAlpha(editingAppearance) : 1;
  const updateStampSlider = (field: 'size' | 'opacity', value: number) => {
    if (!editingStamp) return;
    if (stampSliding.current) {
      setStampAdjustment({ id: editingStamp.id, field, value });
      return;
    }
    const previous = field === 'size' ? editingStamp.fontSize : stampAlpha(appearanceOf(editingStamp));
    if (Math.abs(previous - value) > 0.00001) changeStamp({ [field]: value });
  };
  const finishStampSlider = (field: 'size' | 'opacity', value: number) => {
    stampSliding.current = false;
    setStampAdjustment(null);
    updateStampSlider(field, value);
  };

  // Crop overlay geometry
  const cropEdges = normCrop(cropBox);
  const cLeft = cropEdges.left * layout.w;
  const cTop = cropEdges.top * layout.h;
  const cW = (cropEdges.right - cropEdges.left) * layout.w;
  const cH = (cropEdges.bottom - cropEdges.top) * layout.h;
  const handleSize = 18;

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={() => {
      if (exporting) return;
      if (textDraft) cancelText();
      else if (dimDraft) cancelDimension();
      else onCancel();
    }}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: AppTheme.bg }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          enabled={!!textDraft || !!dimDraft} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={textDraft ? '取消文字' : dimDraft ? '取消尺寸' : '取消編輯'} disabled={exporting} onPress={textDraft ? cancelText : dimDraft ? cancelDimension : onCancel} style={styles.topBtn}>
              <Ionicons name="close" size={24} color={AppTheme.text} />
            </TouchableOpacity>
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.topTitle}>{textDraft ? '編輯文字' : dimDraft ? '輸入尺寸' : mode === 'document' ? '標註頁面' : '編輯照片'}</Text>
              <Text style={styles.zoomHint}>{viewZoom.toFixed(1)}×{saveAsCopy ? ' · 另存副本' : ''}</Text>
            </View>
            <TouchableOpacity
              accessibilityRole="button" accessibilityLabel={textDraft ? '套用文字' : dimDraft ? '套用尺寸' : tool === 'crop' ? '套用裁剪' : saveAsCopy ? '另存副本' : '完成編輯'}
              onPress={textDraft ? commitText : dimDraft ? commitDimension : tool === 'crop' ? applyCrop : handleSave}
              style={[styles.topBtn, styles.saveBtn]}
              disabled={exporting || !!stampAdjustment || !!objectPreview || !!(textDraft && !textDraft.text.trim()) || !!(dimDraft && !dimensionReady)}
            >
              {exporting ? (
                <ActivityIndicator color={AppTheme.textOnPrimary} />
              ) : (
                <Ionicons name="checkmark" size={22} color={AppTheme.textOnPrimary} />
              )}
            </TouchableOpacity>
          </View>

          <View style={styles.canvasWrap} collapsable={false} onLayout={event => {
            const { width, height } = event.nativeEvent.layout;
            if (width > 0 && height > 0) setCanvasSize({ w: width, h: height });
          }}>
            <GestureDetector gesture={composed}>
              <Animated.View
                style={[
                  {
                    width: canvasBox.w,
                    height: canvasBox.h,
                    alignItems: 'center',
                    justifyContent: 'center',
                  },
                  animatedStyle,
                ]}
              >
                <View
                  style={{
                    width: layout.w,
                    height: layout.h,
                    backgroundColor: '#000',
                    overflow: 'hidden',
                  }}
                  onLayout={(e) => {
                    const { width, height } = e.nativeEvent.layout;
                    imgLayerSize.current = { w: Math.max(1, width), h: Math.max(1, height) };
                  }}
                  accessibilityLabel="編輯中的照片"
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={onImgTouchStart}
                  onResponderMove={onImgTouchMove}
                  onResponderRelease={onImgTouchEnd}
                  onResponderTerminate={onImgTouchEnd}
                >
                  <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                    <Image accessibilityLabel="編輯中的照片" source={{ uri: baseUri }} style={{ width: '100%', height: '100%' }} resizeMode="stretch" />
                  </View>
                  {committedLayer}
                  {draftLayer}

                  {/* 裁剪：遮罩 + 邊框 + 四邊四角拉柄（視覺）；實際拖曳由 hitCropHandle 判斷 */}
                  {tool === 'crop' && (
                    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                      {/* dim outside */}
                      <View
                        style={{
                          position: 'absolute',
                          left: 0,
                          top: 0,
                          width: layout.w,
                          height: cTop,
                          backgroundColor: 'rgba(0,0,0,0.5)',
                        }}
                      />
                      <View
                        style={{
                          position: 'absolute',
                          left: 0,
                          top: cTop + cH,
                          width: layout.w,
                          height: Math.max(0, layout.h - cTop - cH),
                          backgroundColor: 'rgba(0,0,0,0.5)',
                        }}
                      />
                      <View
                        style={{
                          position: 'absolute',
                          left: 0,
                          top: cTop,
                          width: cLeft,
                          height: cH,
                          backgroundColor: 'rgba(0,0,0,0.5)',
                        }}
                      />
                      <View
                        style={{
                          position: 'absolute',
                          left: cLeft + cW,
                          top: cTop,
                          width: Math.max(0, layout.w - cLeft - cW),
                          height: cH,
                          backgroundColor: 'rgba(0,0,0,0.5)',
                        }}
                      />
                      {/* frame */}
                      <View
                        style={{
                          position: 'absolute',
                          left: cLeft,
                          top: cTop,
                          width: cW,
                          height: cH,
                          borderWidth: 2,
                          borderColor: AppTheme.accentSoft,
                        }}
                      />
                      {/* grid */}
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: cLeft + cW / 3,
                          top: cTop,
                          width: 1,
                          height: cH,
                          backgroundColor: colorWithAlpha(AppTheme.accentSoft, 0.45),
                        }}
                      />
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: cLeft + (2 * cW) / 3,
                          top: cTop,
                          width: 1,
                          height: cH,
                          backgroundColor: colorWithAlpha(AppTheme.accentSoft, 0.45),
                        }}
                      />
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: cLeft,
                          top: cTop + cH / 3,
                          width: cW,
                          height: 1,
                          backgroundColor: colorWithAlpha(AppTheme.accentSoft, 0.45),
                        }}
                      />
                      <View
                        pointerEvents="none"
                        style={{
                          position: 'absolute',
                          left: cLeft,
                          top: cTop + (2 * cH) / 3,
                          width: cW,
                          height: 1,
                          backgroundColor: colorWithAlpha(AppTheme.accentSoft, 0.45),
                        }}
                      />
                      {/* corner handles */}
                      {(
                        [
                          [cLeft, cTop],
                          [cLeft + cW, cTop],
                          [cLeft, cTop + cH],
                          [cLeft + cW, cTop + cH],
                        ] as const
                      ).map(([hx, hy], i) => (
                        <View
                          key={`c${i}`}
                          style={{
                            position: 'absolute',
                            left: hx - handleSize / 2,
                            top: hy - handleSize / 2,
                            width: handleSize,
                            height: handleSize,
                            borderRadius: AppTheme.radius.sm,
                            backgroundColor: AppTheme.accentSoft,
                            borderWidth: 2,
                            borderColor: '#fff',
                          }}
                        />
                      ))}
                      {/* edge mid handles */}
                      {(
                        [
                          [cLeft + cW / 2, cTop],
                          [cLeft + cW / 2, cTop + cH],
                          [cLeft, cTop + cH / 2],
                          [cLeft + cW, cTop + cH / 2],
                        ] as const
                      ).map(([hx, hy], i) => (
                        <View
                          key={`e${i}`}
                          style={{
                            position: 'absolute',
                            left: hx - handleSize / 2,
                            top: hy - handleSize / 2,
                            width: handleSize,
                            height: handleSize,
                            borderRadius: handleSize / 2,
                            backgroundColor: AppTheme.white,
                            borderWidth: 2,
                            borderColor: AppTheme.accentStrong,
                          }}
                        />
                      ))}
                    </View>
                  )}

                  {textDraft && (
                    <View
                      pointerEvents="none"
                      style={{
                        position: 'absolute',
                        left: textDraft.at.x * layout.w - 6,
                        top: textDraft.at.y * layout.h - 6,
                        width: 12,
                        height: 12,
                        borderRadius: 6,
                        backgroundColor: AppTheme.accentSoft,
                        borderWidth: 2,
                        borderColor: '#fff',
                      }}
                    />
                  )}
                </View>
              </Animated.View>
            </GestureDetector>
            {(textDraft || dimDraft) && <Pressable accessibilityRole="button" accessibilityLabel="收起鍵盤" style={StyleSheet.absoluteFill} onPress={Keyboard.dismiss} />}
          </View>

          <View style={styles.exportHost} pointerEvents="none" collapsable={false}>
            <View collapsable={false}
              ref={exportRef}
              style={{ width: exportW, height: exportH, backgroundColor: '#000', overflow: 'hidden' }}
            >
              <Image
                source={{ uri: baseUri }}
                style={{ width: exportW, height: exportH }}
                resizeMode="stretch"
              />
              {exportAnnosLayer}
            </View>
          </View>

          {textDraft ? (
            <Animated.View style={[styles.textSheet, sheetSpace]}>
              <TextInput ref={textInput} autoFocus multiline accessibilityLabel="照片文字"
                value={textDraft.text}
                onChangeText={text => setTextDraft(previous => previous && { ...previous, text })}
                placeholder="輸入文字…" placeholderTextColor={AppTheme.textMuted}
                style={styles.textInput} />
              <View style={styles.actionRow}>
                <EditorIconButton icon="close" label="取消文字" onPress={cancelText} />
                <TouchableOpacity accessibilityRole="button" style={styles.keyboardBtn} onPress={() => {
                  textInput.current?.blur();
                  Keyboard.dismiss();
                }}>
                  <Ionicons name="chevron-down" color={AppTheme.textSecondary} size={18} />
                  <Text style={styles.keyboardText}>收起鍵盤</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" disabled={!textDraft.text.trim()} onPress={commitText}
                  style={[styles.doneBtn, !textDraft.text.trim() && { opacity: .5 }]}>
                  <Text style={styles.doneText}>完成</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          ) : dimDraft ? (
            <Animated.View style={[styles.textSheet, sheetSpace]}>
              <Text style={styles.dimTitle}>這條線有多長？</Text>
              <View style={styles.dimRow}>
                <TextInput autoFocus accessibilityLabel="尺寸數字" value={dimDraft.value} keyboardType="decimal-pad"
                  onChangeText={value => setDimDraft(previous => previous && { ...previous, value })}
                  placeholder="例如 120" placeholderTextColor={AppTheme.textMuted} returnKeyType="done"
                  onSubmitEditing={commitDimension} style={[styles.textInput, styles.dimInput]} />
                {DIMENSION_UNITS.map(unit => (
                  <TouchableOpacity key={unit} accessibilityRole="button" accessibilityLabel={'單位 ' + unit}
                    accessibilityState={{ selected: dimDraft.unit === unit }} onPress={() => changeDimensionUnit(unit)}
                    style={[styles.unitBtn, dimDraft.unit === unit && styles.unitBtnActive]}>
                    <Text style={[styles.unitText, dimDraft.unit === unit && styles.unitTextActive]}>{unit}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {!!dimDraft.estimate && !dimDraft.reference && (
                <Text style={styles.dimNote}>
                  依比例基準線估算約 {dimDraft.estimate} {dimDraft.unit}（只有和基準線在同一個平面上才準，可以直接改）
                </Text>
              )}
              <TouchableOpacity accessibilityRole="checkbox" accessibilityState={{ checked: dimDraft.reference }}
                onPress={() => setDimDraft(previous => previous && { ...previous, reference: !previous.reference })}
                style={styles.dimCheck}>
                <Ionicons name={dimDraft.reference ? 'checkbox' : 'square-outline'} size={22}
                  color={dimDraft.reference ? AppTheme.accent : AppTheme.textSecondary} />
                <Text style={styles.dimCheckText}>當作比例基準（之後畫的尺寸線會自動估算長度）</Text>
              </TouchableOpacity>
              <View style={styles.actionRow}>
                <EditorIconButton icon="close" label="取消尺寸" onPress={cancelDimension} />
                <TouchableOpacity accessibilityRole="button" style={styles.keyboardBtn} onPress={Keyboard.dismiss}>
                  <Ionicons name="chevron-down" color={AppTheme.textSecondary} size={18} />
                  <Text style={styles.keyboardText}>收起鍵盤</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="完成尺寸" disabled={!dimensionReady}
                  onPress={commitDimension} style={[styles.doneBtn, !dimensionReady && { opacity: .5 }]}>
                  <Text style={styles.doneText}>完成</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          ) : (
          <View style={[styles.toolbar, { paddingBottom: toolbarPadding, maxHeight: Math.max(165, screenHeight * .47) }]}>
            <ScrollView horizontal style={{ flexShrink: 0, height: 44 }} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolRow}>
              {tools.map((t) => {
                const active = editingKind ? t.id === (editingKind === 'time' ? 'time' : 'watermark') : tool === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    accessibilityRole="button" accessibilityLabel={t.label} accessibilityState={{ selected: active }}
                    style={[styles.toolBtn, active && styles.toolBtnActive]}
                    onPress={() => {
                      setStampDefaultSaved(false);
                      if (t.id === 'watermark' || t.id === 'time') {
                        const kind = t.id === 'time' ? 'time' : 'report';
                        const existing = annos.find(a => a.kind === 'watermark' && stampKind(a) === kind);
                        if (existing) {
                          setSelectedId(existing.id);
                          setTool('select');
                          return;
                        }
                      }
                      if (t.id !== 'select') setSelectedId(null);
                      setTool(t.id);
                      setDraft(null);
                      draftRef.current = null;
                      if (t.id === 'crop') {
                        resetView();
                        // 每次從完整相片開始。
                        cropRef.current = fullCropBox;
                        setCropBox(fullCropBox);
                      }
                      if (t.id !== 'text') setTextDraft(null);
                    }}
                  >
                    <Ionicons
                      name={t.icon}
                      size={20}
                      color={active ? AppTheme.accentSoft : AppTheme.textSecondary}
                    />
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.actionRow}>
              <EditorIconButton icon="arrow-undo" label="上一動" onPress={() => stepEdit('undo')} disabled={exporting || !undoStack.length} />
              <EditorIconButton icon="arrow-redo" label="下一動" onPress={() => stepEdit('redo')} disabled={exporting || !redoStack.length} />
              <EditorIconButton icon="expand-outline" label="重置檢視" onPress={resetView} />
              {selectedId && tool === 'select' && (
                <EditorIconButton icon="trash-outline" label="刪除選取項目" color={AppTheme.danger}
                  onPress={() => {
                    commitAnnos((prev) => prev.filter((a) => a.id !== selectedId));
                    setSelectedId(null);
                  }} />
              )}
            </View>

            {selected && <ScrollView key={selected.id} style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled">
              {selected.kind !== 'watermark' && <View style={styles.stampSettings}>
                <ObjectControls item={selected} preview={setObjectPreview}
                  commit={next => replaceAnno(next.id, next, true)}
                  editText={() => { if (selected.kind === 'text') setTextDraft(selected); }}
                  editDimension={() => { if (selected.kind === 'dim') openDimension(selected, false); }} />
              </View>}
            {editingStamp && editingKind && editingAppearance && <View style={styles.stampSettings}>
              <ScrollView horizontal showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.stampControls} keyboardShouldPersistTaps="handled">
                {stampStyleList.filter(style => editingKind === 'time' || style !== 'retro').map(style =>
                  <EditorIconButton key={style} icon={stampIcons[style]} label={stampStyles[style]}
                    selected={editingAppearance.style === style} onPress={() => {
                      if (editingAppearance.style !== style) changeStamp({ style, ink: undefined, backdrop: undefined,
                        opacity: style === 'light' ? .92 : style === 'dark' ? .62 : 0 });
                    }} />)}
                <EditorIconButton icon="create-outline" label="修改標記文字" onPress={() => setTextDraft(editingStamp)} />
                <EditorIconButton icon="albums-outline" label="套用預設" selected={showPresets}
                  onPress={() => setShowPresets(open => !open)} />
                <EditorIconButton icon={stampDefaultSaved ? 'checkmark-circle-outline' : 'save-outline'}
                  label={stampDefaultSaved ? '已儲存預設' : '儲存為預設'} disabled={savingStampDefault || stampDefaultSaved || !!stampAdjustment}
                  onPress={() => void persistStamp()} />
              </ScrollView>
              {showPresets && <StampPresetStrip kind={editingKind} appearance={editingAppearance}
                defaultAppearance={stampDefaults[editingKind]} presets={stampPresets[editingKind]} apply={changeStamp}
                remove={id => Alert.alert('移除這組預設？', undefined, [
                  { text: '取消', style: 'cancel' }, { text: '移除', style: 'destructive', onPress: () => void removePreset(editingKind, id) },
                ])} />}
              <View style={styles.stampSliderRow}>
                <Text style={styles.sliderLabel}>大小</Text>
                <Slider style={styles.stampSlider} accessibilityLabel="浮水印大小"
                  minimumValue={stampSizeBounds.min} maximumValue={stampSizeBounds.max} step={0.001}
                  value={Math.min(stampSizeBounds.max, Math.max(stampSizeBounds.min, editingStamp.fontSize))}
                  minimumTrackTintColor={AppTheme.accentSoft} maximumTrackTintColor={AppTheme.border}
                  thumbTintColor={AppTheme.accentSoft}
                  onSlidingStart={() => { stampSliding.current = true; }}
                  onValueChange={(value) => updateStampSlider('size', value)}
                  onSlidingComplete={(value) => finishStampSlider('size', value)} />
                <Text style={styles.stampSliderReadout}>{Math.round(stampSliderValue('size') / defaultStampAppearance[editingKind].size * 100)}%</Text>
              </View>
              <View style={styles.stampSliderRow}>
                <Text style={styles.sliderLabel}>背景透明度</Text>
                <Slider style={styles.stampSlider} accessibilityLabel="背景透明度"
                  accessibilityHint="只調整背景，文字和邊框維持清晰"
                  minimumValue={0} maximumValue={100} step={1}
                  value={Math.round((1 - stampAlpha(editingAppearance)) * 100)}
                  minimumTrackTintColor={AppTheme.accentSoft} maximumTrackTintColor={AppTheme.border}
                  thumbTintColor={AppTheme.accentSoft}
                  onSlidingStart={() => { stampSliding.current = true; }}
                  onValueChange={(value) => updateStampSlider('opacity', 1 - value / 100)}
                  onSlidingComplete={(value) => finishStampSlider('opacity', 1 - value / 100)} />
                <Text style={styles.stampSliderReadout}>{Math.round((1 - stampSliderValue('opacity')) * 100)}%</Text>
              </View>
              <BorderRow value={editingAppearance.border ?? 'none'} change={border => changeStamp({ border })} />
              <ColorRow value={stampColors(editingAppearance).ink} change={ink => changeStamp({ ink })} />
            </View>}
            </ScrollView>}

            {tool !== 'select' && tool !== 'crop' && tool !== 'watermark' && tool !== 'time' && (
              <View style={styles.colorRow}>
                <View style={{ width: '100%' }}><ColorRow value={color} change={setColor} /></View>
                {tool !== 'text' && <View style={styles.sizeGroup}>
                  {BRUSH_SIZES.map((s, i) => (
                    <TouchableOpacity
                      key={s}
                      accessibilityRole="button" accessibilityLabel={`筆畫粗細 ${i + 1}`}
                      accessibilityState={{ selected: brushIdx === i }}
                      onPress={() => setBrushIdx(i)}
                      style={[styles.sizeDotWrap, brushIdx === i && styles.sizeDotWrapActive]}
                    >
                      <View
                        style={{
                          width: 6 + i * 4,
                          height: 6 + i * 4,
                          borderRadius: AppTheme.radius.pill,
                          backgroundColor: color === AppTheme.white ? AppTheme.textSecondary : color,
                        }}
                      />
                    </TouchableOpacity>
                  ))}
                </View>}
              </View>
            )}

            {!selected && <Text style={styles.hint}>
              {tool === 'select' && '點選物件修改樣式 · 按住拖移位置'}
              {tool === 'brush' && '單指繪製 · 雙指縮放／平移'}
              {tool === 'rect' && '拖曳矩形 · 完成後可用「移動」調整'}
              {tool === 'circle' && '拖曳圓形 · 完成後可用「移動」調整'}
              {tool === 'arrow' && '拖出箭頭 · 完成後可用「移動」調整'}
              {tool === 'line' && '拖出直線 · 接近水平或垂直時會自動拉直'}
              {tool === 'dim' && '拖出尺寸線，放開後輸入長度'}
              {tool === 'text' && '點位置輸入文字 · 放置後用手形拖曳調整'}
              {tool === 'watermark' && '點照片放入浮水印'}
              {tool === 'time' && (mode === 'document' ? '點頁面放入時間' : '點照片放入時間')}
              {tool === 'crop' && '拖動邊框調整範圍，再點右上角勾號。'}
            </Text>}
          </View>)}

          {exporting && (
            <View style={styles.blocking}>
              <ActivityIndicator size="large" color={AppTheme.accentSoft} />
              <Text style={styles.blockingText}>處理中…</Text>
            </View>
          )}
        </KeyboardAvoidingView>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingBottom: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.hairline,
    backgroundColor: AppTheme.bg,
  },
  topTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  zoomHint: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2 },
  topBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveBtn: {
    backgroundColor: AppTheme.primaryFill,
    borderRadius: AppTheme.radius.md,
    justifyContent: 'center',
    minHeight: 44,
  },
  canvasWrap: { flex: 1, minHeight: 0, backgroundColor: AppTheme.panelDeep, overflow: 'hidden' },
  exportHost: { position: 'absolute', left: -5000, top: 0, opacity: 1 },
  toolbar: {
    backgroundColor: AppTheme.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.hairline,
    paddingTop: 8,
    paddingHorizontal: 8,
    gap: 8,
  },
  toolRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  toolBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  toolBtnActive: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.accentMuted,
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  sliderLabel: { color: AppTheme.textSecondary, fontWeight: '600', fontSize: 15 },
  selectionFrame: { position: 'absolute', top: -4, left: -4, right: -4, bottom: -4,
    borderWidth: 1, borderColor: AppTheme.accentSoft, borderStyle: 'dashed', borderRadius: AppTheme.radius.sm },
  stampControls: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  presetTile: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  presetButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: 7,
    borderWidth: 1, borderColor: AppTheme.borderSoft, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card },
  presetSample: { width: 109, height: 36, backgroundColor: AppTheme.panelDeep, borderRadius: AppTheme.radius.sm, overflow: 'hidden' },
  stampSettings: { gap: 3, borderWidth: 1, borderColor: AppTheme.border, borderRadius: AppTheme.radius.md, padding: 7, backgroundColor: AppTheme.inset },
  stampSliderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36 },
  stampSlider: { flex: 1, height: 36, minWidth: 40 },
  stampSliderReadout: { ...AppTheme.typography.footnote, minWidth: 43, color: AppTheme.accentSoft, textAlign: 'right', fontVariant: ['tabular-nums'] },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  sizeGroup: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 4 },
  sizeDotWrap: {
    width: 28,
    height: 28,
    borderRadius: AppTheme.radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
  },
  sizeDotWrapActive: { borderWidth: 1, borderColor: AppTheme.accentSoft },
  hint: {
    color: AppTheme.textMuted,
    fontSize: 12,
    textAlign: 'center',
    marginBottom: 2,
  },
  dimTitle: { color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  dimRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dimInput: { flex: 1, flexBasis: 0, minWidth: 0, minHeight: 46, fontSize: 20, fontWeight: '700' },
  unitBtn: { minWidth: 48, minHeight: 44, borderRadius: AppTheme.radius.md, alignItems: 'center', justifyContent: 'center',
    backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border },
  unitBtnActive: { borderColor: AppTheme.accent, backgroundColor: AppTheme.accentMuted },
  unitText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },
  unitTextActive: { color: AppTheme.accentSoft },
  dimNote: { color: AppTheme.accentSoft, fontSize: 13, lineHeight: 18 },
  dimCheck: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40 },
  dimCheckText: { flex: 1, color: AppTheme.textSecondary, fontSize: 15 },
  textSheet: { backgroundColor: AppTheme.modal, padding: 10, gap: 8, borderTopWidth: 1, borderColor: AppTheme.border },
  keyboardBtn: { minHeight: 44, borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card, flex: 1, flexDirection: 'row',
    gap: 5, alignItems: 'center', justifyContent: 'center' },
  keyboardText: { fontSize: 15, color: AppTheme.textSecondary },
  doneBtn: { minHeight: 44, minWidth: 78, alignItems: 'center', justifyContent: 'center',
    borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.primaryFill },
  doneText: { color: AppTheme.textOnPrimary, fontWeight: '700', fontSize: 15 },
  textInput: {
    minHeight: 46, maxHeight: 98, textAlignVertical: 'top',
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    borderRadius: AppTheme.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  blocking: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.55),
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  blockingText: { color: AppTheme.accentSoft, fontWeight: '600' },
});
