/**
 * 相機回報全螢幕照片編輯器
 * - 筆刷 / 圖形 / 箭頭 / 文字 / 時間浮水印
 * - 手形工具：選取並拖曳移動物件（文字、時間、圖形）
 * - 裁剪：全圖框 + 四邊四角拉柄調整範圍
 * - 雙指縮放／平移檢視
 */
import { Ionicons } from '@expo/vector-icons';
import * as ImageManipulator from 'expo-image-manipulator';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { captureRef } from 'react-native-view-shot';

import { AppTheme } from '@/constants/app-theme';

const { width: SW, height: SH } = Dimensions.get('window');

export type PhotoEditorResult = {
  uri: string;
  width: number;
  height: number;
};

type Tool =
  | 'select'
  | 'brush'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'text'
  | 'crop'
  | 'watermark';

type Pt = { x: number; y: number };

type BrushAnno = {
  id: string;
  kind: 'brush';
  points: Pt[];
  color: string;
  width: number;
};

type ShapeAnno = {
  id: string;
  kind: 'rect' | 'circle' | 'arrow';
  a: Pt;
  b: Pt;
  color: string;
  width: number;
};

type TextAnno = {
  id: string;
  kind: 'text';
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
};

type Anno = BrushAnno | ShapeAnno | TextAnno | WatermarkAnno;

type CropBox = { a: Pt; b: Pt }; // 兩角，不保證順序
type CropHandle = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se' | 'move';

const COLORS = ['#ffffff', '#f7f0e8', '#e0b27a', '#c9955a', '#ef4444', '#22c55e', '#3b82f6', '#000000'];
const BRUSH_SIZES = [0.004, 0.008, 0.014, 0.022];
const HIT_R = 0.045; // 選取命中半徑（相對影像）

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

function translateAnno(anno: Anno, dx: number, dy: number): Anno {
  const shift = (p: Pt): Pt => ({
    x: clamp01(p.x + dx),
    y: clamp01(p.y + dy),
  });
  if (anno.kind === 'brush') {
    return { ...anno, points: anno.points.map(shift) };
  }
  if (anno.kind === 'rect' || anno.kind === 'circle' || anno.kind === 'arrow') {
    return { ...anno, a: shift(anno.a), b: shift(anno.b) };
  }
  if (anno.kind === 'text' || anno.kind === 'watermark') {
    return { ...anno, at: shift(anno.at) };
  }
  return anno;
}

/** 從後往前命中可移動物件 */
function hitTest(annos: Anno[], p: Pt): Anno | null {
  for (let i = annos.length - 1; i >= 0; i--) {
    const a = annos[i];
    if (a.kind === 'text' || a.kind === 'watermark') {
      if (dist(a.at, p) <= HIT_R * 1.4) return a;
    } else if (a.kind === 'rect' || a.kind === 'circle' || a.kind === 'arrow') {
      const left = Math.min(a.a.x, a.b.x) - HIT_R * 0.5;
      const right = Math.max(a.a.x, a.b.x) + HIT_R * 0.5;
      const top = Math.min(a.a.y, a.b.y) - HIT_R * 0.5;
      const bottom = Math.max(a.a.y, a.b.y) + HIT_R * 0.5;
      if (p.x >= left && p.x <= right && p.y >= top && p.y <= bottom) return a;
    }
    // brush 不提供點選移動（路徑複雜）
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
  const sw = Math.max(2.5, strokeNorm * boxW);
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
  onCancel: () => void;
  onSave: (result: PhotoEditorResult) => void;
};

export default function PhotoEditorModal({
  visible,
  uri,
  width: imgW0,
  height: imgH0,
  onCancel,
  onSave,
}: Props) {
  const insets = useSafeAreaInsets();
  const exportRef = useRef<ViewShot>(null);
  const imgLayerSize = useRef({ w: 1, h: 1 });

  const [baseUri, setBaseUri] = useState(uri);
  const [imgW, setImgW] = useState(Math.max(1, imgW0 || 1600));
  const [imgH, setImgH] = useState(Math.max(1, imgH0 || 1200));

  const [tool, setTool] = useState<Tool>('brush');
  const [color, setColor] = useState(COLORS[2]);
  const [brushIdx, setBrushIdx] = useState(1);

  const [annos, setAnnos] = useState<Anno[]>([]);
  const [undoStack, setUndoStack] = useState<Anno[][]>([]);
  const [redoStack, setRedoStack] = useState<Anno[][]>([]);

  const [draft, setDraft] = useState<Anno | null>(null);
  const [textDraft, setTextDraft] = useState<{ at: Pt; text: string } | null>(null);
  /** 裁剪框（常駐在 crop 工具下，預設整張） */
  const [cropBox, setCropBox] = useState<CropBox>({ a: { x: 0, y: 0 }, b: { x: 1, y: 1 } });
  /** 裁剪即時真相：拖曳只改 ref，套用時以此為準（勿每 render 用 state 覆寫） */
  const cropRef = useRef<CropBox>(cropBox);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [viewZoom, setViewZoom] = useState(1);

  const vScale = useSharedValue(1);
  const vTx = useSharedValue(0);
  const vTy = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startTx = useSharedValue(0);
  const startTy = useSharedValue(0);

  const canvasBox = useMemo(() => {
    const topBar = 52 + insets.top;
    const bottomBar = 200 + insets.bottom;
    return { w: SW, h: Math.max(220, SH - topBar - bottomBar) };
  }, [insets.top, insets.bottom]);

  const layout = useMemo(
    () => containRect(imgW, imgH, canvasBox.w, canvasBox.h),
    [imgW, imgH, canvasBox.w, canvasBox.h]
  );

  useEffect(() => {
    if (!visible) return;
    setBaseUri(uri);
    const w = Math.max(1, imgW0 || 1600);
    const h = Math.max(1, imgH0 || 1200);
    setImgW(w);
    setImgH(h);
    Image.getSize(
      uri,
      (rw, rh) => {
        if (rw > 0 && rh > 0) {
          setImgW(rw);
          setImgH(rh);
        }
      },
      () => {}
    );
    setAnnos([]);
    setUndoStack([]);
    setRedoStack([]);
    setDraft(null);
    setTextDraft(null);
    {
      const resetCrop: CropBox = { a: { x: 0.02, y: 0.02 }, b: { x: 0.98, y: 0.98 } };
      cropRef.current = resetCrop;
      setCropBox(resetCrop);
    }
    setSelectedId(null);
    setTool('brush');
    setExporting(false);
    vScale.value = 1;
    vTx.value = 0;
    vTy.value = 0;
    startScale.value = 1;
    startTx.value = 0;
    startTy.value = 0;
    setViewZoom(1);
  }, [visible, uri, imgW0, imgH0]);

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
    setAnnos((prev) => {
      const next = updater(prev);
      setUndoStack((u) => [...u.slice(-40), prev]);
      setRedoStack([]);
      return next;
    });
  }, []);

  /** 移動物件時：先 push 原始快照一次 */
  const replaceAnno = useCallback((id: string, next: Anno, recordUndo: boolean) => {
    setAnnos((prev) => {
      if (recordUndo) {
        setUndoStack((u) => [...u.slice(-40), prev]);
        setRedoStack([]);
      }
      return prev.map((a) => (a.id === id ? next : a));
    });
  }, []);

  const undo = () => {
    setUndoStack((u) => {
      if (!u.length) return u;
      const prev = u[u.length - 1];
      setAnnos((cur) => {
        setRedoStack((r) => [...r, cur]);
        return prev;
      });
      return u.slice(0, -1);
    });
    setDraft(null);
    setSelectedId(null);
  };

  const redo = () => {
    setRedoStack((r) => {
      if (!r.length) return r;
      const next = r[r.length - 1];
      setAnnos((cur) => {
        setUndoStack((u) => [...u, cur]);
        return next;
      });
      return r.slice(0, -1);
    });
    setDraft(null);
    setSelectedId(null);
  };

  const toPx = useCallback((p: Pt, w: number, h: number) => ({ x: p.x * w, y: p.y * h }), []);
  const strokeW = BRUSH_SIZES[brushIdx] ?? BRUSH_SIZES[1];

  const drawing = useRef(false);
  const toolRef = useRef(tool);
  const colorRef = useRef(color);
  const strokeRef = useRef(strokeW);
  const annosRef = useRef(annos);
  const selectedIdRef = useRef(selectedId);
  const draftRef = useRef<Anno | null>(null);
  const rafFlushRef = useRef<number | null>(null);

  // 手形移動 session
  const moveRef = useRef<{
    id: string;
    startP: Pt;
    origin: Anno;
    recorded: boolean;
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
  selectedIdRef.current = selectedId;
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

  const startAt = (p: Pt) => {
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
      const hit = hitTest(annosRef.current, p);
      if (hit) {
        setSelectedId(hit.id);
        drawing.current = true;
        moveRef.current = {
          id: hit.id,
          startP: p,
          origin: JSON.parse(JSON.stringify(hit)) as Anno,
          recorded: false,
        };
      } else {
        setSelectedId(null);
        moveRef.current = null;
        drawing.current = false;
      }
      return;
    }

    if (t === 'text') {
      setTextDraft({ at: p, text: '' });
      setSelectedId(null);
      drawing.current = false;
      return;
    }

    if (t === 'watermark') {
      const wm: WatermarkAnno = {
        id: uid('wm'),
        kind: 'watermark',
        at: p,
        text: formatSiteTimestamp(),
        color: colorRef.current === '#000000' ? '#ffffff' : colorRef.current,
        fontSize: 0.035,
      };
      commitAnnos((prev) => [...prev, wm]);
      setSelectedId(wm.id);
      // 放完自動切手形，方便立刻拖位置
      setTool('select');
      drawing.current = false;
      return;
    }

    // 若點到已存在的文字／時間，即使非手形也可快捷選取移動
    if (t !== 'brush' && t !== 'rect' && t !== 'circle' && t !== 'arrow') {
      const hit = hitTest(annosRef.current, p);
      if (hit && (hit.kind === 'text' || hit.kind === 'watermark')) {
        setTool('select');
        setSelectedId(hit.id);
        drawing.current = true;
        moveRef.current = {
          id: hit.id,
          startP: p,
          origin: JSON.parse(JSON.stringify(hit)) as Anno,
          recorded: false,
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
    } else if (t === 'rect' || t === 'circle' || t === 'arrow') {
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
    }
  };

  const moveAt = (p: Pt) => {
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
      const moved = translateAnno(sess.origin, dx, dy);
      // 第一次移動才記 undo
      replaceAnno(sess.id, moved, !sess.recorded);
      sess.recorded = true;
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
    } else if (t === 'rect' || t === 'circle' || t === 'arrow') {
      const d = draftRef.current;
      if (!d || (d.kind !== 'rect' && d.kind !== 'circle' && d.kind !== 'arrow')) return;
      draftRef.current = { ...d, b: p };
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
      moveRef.current = null;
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
    if (
      (d.kind === 'rect' || d.kind === 'circle' || d.kind === 'arrow') &&
      dist(d.a, d.b) < 0.008
    ) {
      return;
    }
    commitAnnos((prev) => [...prev, d]);
    if (d.kind === 'rect' || d.kind === 'circle' || d.kind === 'arrow') {
      setSelectedId(d.id);
    }
  };

  const onImgTouchStart = (e: any) => {
    if (e.nativeEvent.touches && e.nativeEvent.touches.length > 1) return;
    startAt(pointFromImageTouch(e));
  };
  const onImgTouchMove = (e: any) => {
    if (e.nativeEvent.touches && e.nativeEvent.touches.length > 1) return;
    moveAt(pointFromImageTouch(e));
  };
  const onImgTouchEnd = () => endAt();

  const commitText = () => {
    if (!textDraft) return;
    const t = textDraft.text.trim();
    if (!t) {
      setTextDraft(null);
      return;
    }
    const anno: TextAnno = {
      id: uid('text'),
      kind: 'text',
      at: textDraft.at,
      text: t,
      color: colorRef.current,
      fontSize: 0.04,
    };
    commitAnnos((prev) => [...prev, anno]);
    setSelectedId(anno.id);
    setTool('select');
    setTextDraft(null);
  };

  const renderOneAnno = (a: Anno, boxW: number, boxH: number, selected: boolean) => {
    const selStyle = selected
      ? {
          borderWidth: 1,
          borderColor: AppTheme.accentSoft,
        }
      : null;

    if (a.kind === 'brush') {
      return (
        <BrushStroke
          key={a.id}
          points={a.points}
          color={a.color}
          strokeNorm={a.width}
          boxW={boxW}
          boxH={boxH}
        />
      );
    }
    if (a.kind === 'rect' || a.kind === 'circle' || a.kind === 'arrow') {
      const p1 = toPx(a.a, boxW, boxH);
      const p2 = toPx(a.b, boxW, boxH);
      const sw = Math.max(2, a.width * boxW);
      if (a.kind === 'arrow') {
        return (
          <View key={a.id} pointerEvents="none" style={StyleSheet.absoluteFill}>
            <LineSeg x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} color={a.color} stroke={sw} />
            <ArrowHead x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} color={a.color} stroke={sw} />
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
            borderWidth: sw,
            borderColor: a.color,
            borderRadius: a.kind === 'circle' ? 9999 : 2,
            backgroundColor: 'transparent',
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
      const fs = Math.max(12, a.fontSize * boxH);
      return (
        <View
          key={a.id}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: p.x,
            top: p.y,
            maxWidth: boxW * 0.85,
            padding: selected ? 2 : 0,
            borderWidth: selected ? 1 : 0,
            borderColor: AppTheme.accentSoft,
            borderStyle: 'dashed',
            borderRadius: 4,
          }}
        >
          <Text
            style={{
              color: a.color,
              fontSize: fs,
              fontWeight: '700',
              textShadowColor: 'rgba(0,0,0,0.65)',
              textShadowOffset: { width: 0, height: 1 },
              textShadowRadius: 3,
            }}
          >
            {a.text}
          </Text>
        </View>
      );
    }
    if (a.kind === 'watermark') {
      const p = toPx(a.at, boxW, boxH);
      const fs = Math.max(14, a.fontSize * boxH);
      return (
        <View
          key={a.id}
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: Math.max(4, p.x - 4),
            top: Math.max(4, p.y - fs * 0.3),
            backgroundColor: 'rgba(0,0,0,0.5)',
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: 8,
            borderWidth: selected ? 2 : StyleSheet.hairlineWidth,
            borderColor: selected ? AppTheme.accentSoft : 'rgba(255,255,255,0.28)',
          }}
        >
          <Text style={{ color: a.color, fontSize: fs, fontWeight: '800', letterSpacing: 0.3 }}>
            {a.text}
          </Text>
        </View>
      );
    }
    return null;
  };

  const exportMax = 1600;
  const exportScale = Math.min(1, exportMax / Math.max(imgW, imgH));
  const exportW = Math.max(1, Math.round(imgW * exportScale));
  const exportH = Math.max(1, Math.round(imgH * exportScale));

  const committedLayer = useMemo(
    () => annos.map((a) => renderOneAnno(a, layout.w, layout.h, a.id === selectedId)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [annos, layout.w, layout.h, selectedId]
  );

  const draftLayer = useMemo(
    () => (draft ? renderOneAnno(draft, layout.w, layout.h, false) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, layout.w, layout.h]
  );

  const exportAnnosLayer = useMemo(
    () => annos.map((a) => renderOneAnno(a, exportW, exportH, false)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [annos, exportW, exportH]
  );

  const reportZoom = (z: number) => setViewZoom(Math.round(z * 10) / 10);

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
    .onEnd(() => {
      startTx.value = vTx.value;
      startTy.value = vTy.value;
    });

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
    const captured = await captureRef(exportRef, {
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
    // 幾乎整張（誤觸未調整）也允許，但提示使用者
    try {
      setExporting(true);
      const flat = await flattenToUri();
      // 依「目前裁剪框」映射到匯出像素（與畫面 0~1 一致）
      let originX = Math.round(e.left * flat.width);
      let originY = Math.round(e.top * flat.height);
      let cropW = Math.round((e.right - e.left) * flat.width);
      let cropH = Math.round((e.bottom - e.top) * flat.height);
      originX = Math.max(0, Math.min(originX, flat.width - 1));
      originY = Math.max(0, Math.min(originY, flat.height - 1));
      cropW = Math.max(1, Math.min(cropW, flat.width - originX));
      cropH = Math.max(1, Math.min(cropH, flat.height - originY));

      const result = await ImageManipulator.manipulateAsync(
        flat.uri,
        [
          {
            crop: {
              originX,
              originY,
              width: cropW,
              height: cropH,
            },
          },
        ],
        { compress: 0.92, format: ImageManipulator.SaveFormat.JPEG }
      );
      setBaseUri(result.uri);
      setImgW(result.width);
      setImgH(result.height);
      setAnnos([]);
      setUndoStack([]);
      setRedoStack([]);
      setSelectedId(null);
      const resetCrop: CropBox = { a: { x: 0.02, y: 0.02 }, b: { x: 0.98, y: 0.98 } };
      cropRef.current = resetCrop;
      setCropBox(resetCrop);
      setTool('brush');
      resetView();
    } catch (err) {
      console.log('crop failed', err);
      Alert.alert('裁剪失敗', '請再試一次');
    } finally {
      setExporting(false);
    }
  };

  const handleSave = async () => {
    try {
      setExporting(true);
      setDraft(null);
      await new Promise((r) => setTimeout(r, 40));
      const flat = await flattenToUri();
      onSave({ uri: flat.uri, width: flat.width, height: flat.height });
    } catch (e) {
      console.log('save editor failed', e);
      Alert.alert('儲存失敗', '無法輸出編輯結果，請再試一次');
    } finally {
      setExporting(false);
    }
  };

  const tools: { id: Tool; icon: keyof typeof Ionicons.glyphMap; label: string }[] = [
    { id: 'select', icon: 'hand-left-outline', label: '移動' },
    { id: 'brush', icon: 'brush', label: '筆刷' },
    { id: 'rect', icon: 'square-outline', label: '矩形' },
    { id: 'circle', icon: 'ellipse-outline', label: '圓形' },
    { id: 'arrow', icon: 'arrow-forward', label: '箭頭' },
    { id: 'text', icon: 'text', label: '文字' },
    { id: 'watermark', icon: 'time-outline', label: '時間' },
    { id: 'crop', icon: 'crop', label: '裁剪' },
  ];

  // Crop overlay geometry
  const cropEdges = normCrop(cropBox);
  const cLeft = cropEdges.left * layout.w;
  const cTop = cropEdges.top * layout.h;
  const cW = (cropEdges.right - cropEdges.left) * layout.w;
  const cH = (cropEdges.bottom - cropEdges.top) * layout.h;
  const handleSize = 18;

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="fullScreen" onRequestClose={onCancel}>
      <GestureHandlerRootView style={{ flex: 1, backgroundColor: AppTheme.bg }}>
        <KeyboardAvoidingView
          style={{ flex: 1 }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <View style={[styles.topBar, { paddingTop: insets.top + 6 }]}>
            <TouchableOpacity onPress={onCancel} style={styles.topBtn} hitSlop={8}>
              <Ionicons name="close" size={24} color={AppTheme.text} />
              <Text style={styles.topBtnText}>取消</Text>
            </TouchableOpacity>
            <View style={{ alignItems: 'center' }}>
              <Text style={styles.topTitle}>編輯照片</Text>
              <Text style={styles.zoomHint}>
                檢視 {viewZoom.toFixed(1)}x · 雙指縮放 · 手形可移動物件
              </Text>
            </View>
            <TouchableOpacity
              onPress={handleSave}
              style={[styles.topBtn, styles.saveBtn]}
              disabled={exporting}
              hitSlop={8}
            >
              {exporting ? (
                <ActivityIndicator color={AppTheme.white} />
              ) : (
                <>
                  <Ionicons name="checkmark" size={22} color={AppTheme.white} />
                  <Text style={[styles.topBtnText, { color: AppTheme.white }]}>完成</Text>
                </>
              )}
            </TouchableOpacity>
          </View>

          <View style={[styles.canvasWrap, { height: canvasBox.h }]} collapsable={false}>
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
                  onStartShouldSetResponder={() => true}
                  onMoveShouldSetResponder={() => true}
                  onResponderTerminationRequest={() => false}
                  onResponderGrant={onImgTouchStart}
                  onResponderMove={onImgTouchMove}
                  onResponderRelease={onImgTouchEnd}
                  onResponderTerminate={onImgTouchEnd}
                >
                  <Image
                    source={{ uri: baseUri }}
                    style={{ width: '100%', height: '100%' }}
                    resizeMode="stretch"
                  />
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
                          backgroundColor: 'rgba(224,178,122,0.45)',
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
                          backgroundColor: 'rgba(224,178,122,0.45)',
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
                          backgroundColor: 'rgba(224,178,122,0.45)',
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
                          backgroundColor: 'rgba(224,178,122,0.45)',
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
                            borderRadius: 4,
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
          </View>

          <View style={styles.exportHost} pointerEvents="none" collapsable={false}>
            <ViewShot
              ref={exportRef}
              style={{ width: exportW, height: exportH, backgroundColor: '#000' }}
              options={{ format: 'jpg', quality: 0.92, result: 'tmpfile' }}
            >
              <Image
                source={{ uri: baseUri }}
                style={{ width: exportW, height: exportH }}
                resizeMode="stretch"
              />
              {exportAnnosLayer}
            </ViewShot>
          </View>

          {textDraft && (
            <View style={styles.textSheet}>
              <Text style={styles.textSheetLabel}>文字位置已選 · 放置後可用「移動」拖曳調整</Text>
              <TextInput
                autoFocus
                value={textDraft.text}
                onChangeText={(t) => setTextDraft({ ...textDraft, text: t })}
                placeholder="輸入文字…"
                placeholderTextColor={AppTheme.textMuted}
                style={styles.textInput}
                onSubmitEditing={commitText}
              />
              <View style={{ flexDirection: 'row', gap: 10 }}>
                <TouchableOpacity
                  style={[styles.sheetBtn, { backgroundColor: AppTheme.card }]}
                  onPress={() => setTextDraft(null)}
                >
                  <Text style={styles.sheetBtnText}>取消</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.sheetBtn, { backgroundColor: AppTheme.accentStrong, flex: 1 }]}
                  onPress={commitText}
                >
                  <Text style={[styles.sheetBtnText, { color: AppTheme.white }]}>放置文字</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          <View style={[styles.toolbar, { paddingBottom: Math.max(10, insets.bottom) }]}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.toolRow}>
              {tools.map((t) => {
                const active = tool === t.id;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[styles.toolBtn, active && styles.toolBtnActive]}
                    onPress={() => {
                      setTool(t.id);
                      setDraft(null);
                      draftRef.current = null;
                      if (t.id === 'crop') {
                        // 進入裁剪：預設幾乎全圖，可拉邊調整
                        const full: CropBox = { a: { x: 0.02, y: 0.02 }, b: { x: 0.98, y: 0.98 } };
                        cropRef.current = full;
                        setCropBox(full);
                      }
                      if (t.id !== 'text') setTextDraft(null);
                      if (t.id !== 'select') {
                        // keep selection for visual when switching back
                      }
                    }}
                  >
                    <Ionicons
                      name={t.icon}
                      size={18}
                      color={active ? AppTheme.accentSoft : AppTheme.textSecondary}
                    />
                    <Text style={[styles.toolLabel, active && { color: AppTheme.accentSoft }]}>
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            <View style={styles.actionRow}>
              <TouchableOpacity style={styles.actionBtn} onPress={undo} disabled={!undoStack.length}>
                <Ionicons
                  name="arrow-undo"
                  size={20}
                  color={undoStack.length ? AppTheme.accentSoft : AppTheme.textDim}
                />
                <Text style={[styles.actionText, !undoStack.length && { color: AppTheme.textDim }]}>
                  上一動
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={redo} disabled={!redoStack.length}>
                <Ionicons
                  name="arrow-redo"
                  size={20}
                  color={redoStack.length ? AppTheme.accentSoft : AppTheme.textDim}
                />
                <Text style={[styles.actionText, !redoStack.length && { color: AppTheme.textDim }]}>
                  下一動
                </Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.actionBtn} onPress={resetView}>
                <Ionicons name="expand-outline" size={20} color={AppTheme.accentSoft} />
                <Text style={styles.actionText}>重置檢視</Text>
              </TouchableOpacity>
              {tool === 'crop' && (
                <TouchableOpacity
                  style={[styles.actionBtn, styles.cropApply]}
                  onPress={applyCrop}
                  disabled={exporting}
                >
                  <Ionicons name="checkmark-circle" size={20} color={AppTheme.white} />
                  <Text style={[styles.actionText, { color: AppTheme.white }]}>套用裁剪</Text>
                </TouchableOpacity>
              )}
              {selectedId && tool === 'select' && (
                <TouchableOpacity
                  style={[styles.actionBtn, { borderColor: AppTheme.danger }]}
                  onPress={() => {
                    commitAnnos((prev) => prev.filter((a) => a.id !== selectedId));
                    setSelectedId(null);
                  }}
                >
                  <Ionicons name="trash-outline" size={18} color={AppTheme.danger} />
                  <Text style={[styles.actionText, { color: AppTheme.danger }]}>刪除</Text>
                </TouchableOpacity>
              )}
            </View>

            {tool !== 'select' && tool !== 'crop' && (
              <View style={styles.colorRow}>
                {COLORS.map((c) => (
                  <TouchableOpacity
                    key={c}
                    onPress={() => setColor(c)}
                    style={[
                      styles.swatch,
                      { backgroundColor: c },
                      color === c && styles.swatchActive,
                      c === '#000000' && { borderColor: '#666' },
                    ]}
                  />
                ))}
                <View style={styles.sizeGroup}>
                  {BRUSH_SIZES.map((s, i) => (
                    <TouchableOpacity
                      key={s}
                      onPress={() => setBrushIdx(i)}
                      style={[styles.sizeDotWrap, brushIdx === i && styles.sizeDotWrapActive]}
                    >
                      <View
                        style={{
                          width: 6 + i * 4,
                          height: 6 + i * 4,
                          borderRadius: 99,
                          backgroundColor: color === '#ffffff' ? AppTheme.textSecondary : color,
                        }}
                      />
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            <Text style={styles.hint}>
              {tool === 'select' && '點選文字／時間／圖形後拖曳移動 · 可刪除選取物件'}
              {tool === 'brush' && '單指繪製 · 雙指縮放／平移'}
              {tool === 'rect' && '拖曳矩形 · 完成後可用「移動」調整'}
              {tool === 'circle' && '拖曳圓形 · 完成後可用「移動」調整'}
              {tool === 'arrow' && '拖出箭頭 · 完成後可用「移動」調整'}
              {tool === 'text' && '點位置輸入文字 · 放置後用手形拖曳調整'}
              {tool === 'watermark' && '點位置放入時間 · 自動切手形，可再拖曳'}
              {tool === 'crop' && '拖四邊／四角調整範圍 · 框內拖曳可平移 · 再按套用裁剪'}
            </Text>
          </View>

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
  zoomHint: { color: AppTheme.textMuted, fontSize: 11, marginTop: 2 },
  topBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minWidth: 72,
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  saveBtn: {
    backgroundColor: AppTheme.accentStrong,
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 36,
  },
  topBtnText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600' },
  canvasWrap: { width: SW, backgroundColor: '#0a0806', overflow: 'hidden' },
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
    width: 58,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  toolBtnActive: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.accentMuted,
  },
  toolLabel: {
    marginTop: 2,
    fontSize: 10,
    color: AppTheme.textMuted,
    fontWeight: '600',
  },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: AppTheme.card,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  cropApply: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accent,
  },
  actionText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  swatch: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  swatchActive: { borderColor: AppTheme.accentSoft },
  sizeGroup: { flexDirection: 'row', alignItems: 'center', gap: 4, marginLeft: 4 },
  sizeDotWrap: {
    width: 28,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
  },
  sizeDotWrapActive: { borderWidth: 1, borderColor: AppTheme.accentSoft },
  hint: {
    color: AppTheme.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginBottom: 2,
  },
  textSheet: {
    position: 'absolute',
    left: 12,
    right: 12,
    bottom: 230,
    backgroundColor: AppTheme.modal,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: AppTheme.border,
    gap: 10,
    zIndex: 20,
  },
  textSheetLabel: { color: AppTheme.accentSoft, fontWeight: '700', fontSize: 13 },
  textInput: {
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  sheetBtn: {
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 10,
    alignItems: 'center',
  },
  sheetBtnText: { color: AppTheme.textSecondary, fontWeight: '700', fontSize: 15 },
  blocking: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: 'rgba(12,8,5,0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
  },
  blockingText: { color: AppTheme.accentSoft, fontWeight: '600' },
});
