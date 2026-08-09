/**
 * 材料管控
 * - 子分頁：帷幕單元｜預埋件｜二次件｜樑下件
 * - 帷幕單元：全樓層清單 → 進入樓層詳情（網格／可縮放圖面打點）
 */
import { IosNavBar, IosNavIconButton, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import {
  DraggablePin,
  PIN_SIZE_DEFAULT,
  pinMetrics,
  type PinSizePx
} from '@/components/material/MapMarkingStudio';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import * as Clipboard from 'expo-clipboard';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as MediaLibrary from 'expo-media-library';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useGlobalContext } from '@/app/context/GlobalContext';
import {
  Alert,
  Dimensions,
  Image,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type GestureResponderEvent,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { runOnJS, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import ViewShot, { captureRef } from 'react-native-view-shot';

import { AppTheme } from '@/constants/app-theme';
// ==========================================
// AI 參數設定區
// ⚠️ 請填入你的真實 OpenAI API Key
// ==========================================
const API_KEY = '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';
// ==========================================

const SCREEN_W = Dimensions.get('window').width;
const SCREEN_H = Dimensions.get('window').height;
const MATERIAL_STORAGE_KEY = 'curtainWallMaterials';
const FLOOR_IMAGES_KEY = 'curtainWallFloorImages';

type MaterialTab = 'curtain' | 'embed' | 'secondary' | 'beam';
type UnitStatus = 'pending' | 'delivered' | 'on_floor' | 'installed';
type Direction = '東' | '南' | '西' | '北';

/** 問題類型標籤（可多選） */
const ISSUE_TAG_OPTIONS = ['玻璃破損', '鋁擠形變形', '漏水', '表面刮傷', '尺寸不符', '其他'] as const;

type Unit = {
  id: string;
  num: string;
  direction: Direction;
  status: UnitStatus;
  x?: number;
  y?: number;
  /** 異常標記：不覆蓋 status，可與到料／上樓／安裝並存 */
  hasIssue?: boolean;
  issueNote?: string;
  issuePhotos?: string[];
  issueTags?: string[];
  issueUpdatedAt?: number;
};

type FloorData = { [floorName: string]: Unit[] };
type FloorImageData = { [floorName: string]: { uri: string; ratio: number } };

/**
 * A3 橫向空白平面圖
 * - 紙面比例 420mm × 297mm（與 A4 橫向相同比例，但我們用更大像素畫布渲染）
 * - 舊版 A4 標記仍相容
 */
export const BLANK_A3_URI = '__blank_a3_landscape__';
/** @deprecated 相容舊資料 */
export const BLANK_A4_URI = '__blank_a4_landscape__';
const A3_LANDSCAPE_RATIO = 420 / 297;
/**
 * 內部繪圖寬：2× 螢幕，文字／點位先以高解析度畫出，再縮放顯示整圖
 * （小字若直接用 2px 會糊；用 2 倍畫布再 fit 較清楚）
 */
const A3_PLAN_BASE_W = Math.round(Math.max(SCREEN_W - 24, 1) * 2);
/** 預覽區可見寬（螢幕可用寬） */
const A3_VIEW_W = Math.max(1, SCREEN_W - 32);
/** 預設倍率：整張 A3 入鏡 */
const A3_FIT_ZOOM = A3_VIEW_W / A3_PLAN_BASE_W;
/**
 * 上傳圖儲存解析度（較高）
 */
const A3_EXPORT_W = 1680;
const A3_EXPORT_H = Math.round(A3_EXPORT_W / A3_LANDSCAPE_RATIO);

// ==========================================
// AI 萃取邏輯
// ==========================================
const extractUnitsByAI = async (base64ImageData: string, selectedModel: string) => {
  try {
    const prompt = `你是一個專業的帷幕牆識圖系統。請解析這張單元平面圖，萃取圖面上所有的帷幕單元編號。

【資料萃取規則】
1. 圖面上的文字格式為：DYT-XXXX(TC1-方位與樓層-序號)。例如：DYT-0381(TC1-N14-42)。
2. 請忽略括號外的 DYT-XXXX。
3. 我只需要括號內的完整字串，將其設為 \`id\`。例如：TC1-N14-42。
4. 請從 \`id\` 中判斷方位，並將其設為 \`direction\`：
   - 包含 N 轉換為「北」
   - 包含 S 轉換為「南」
   - 包含 E 轉換為「東」
   - 包含 W 轉換為「西」
5. 擷取 \`id\` 最後的兩位數字，將其設為 \`num\`。例如：42。
6. 每個單元預設加入一個 \`status\` 欄位，值固定為 "pending"。

【輸出格式要求】
請務必只回傳純 JSON 格式的陣列，絕對不要包含任何 Markdown 標記，格式必須嚴格如下：
{
  "units": [
    { "id": "TC1-N14-42", "num": "42", "direction": "北", "status": "pending" }
  ]
}`;
    const reqBody: any = {
        model: selectedModel,
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: prompt },
              {
                type: 'image_url',
                image_url: {
                  url: `data:image/jpeg;base64,${base64ImageData}`,
                },
              },
            ],
          }
        ],
      };
      if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
        (reqBody as any).temperature = 0.1;
        (reqBody as any).response_format = { type: 'json_object' };
      }

      const response = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${API_KEY}`
        },
        body: JSON.stringify(reqBody)
      });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
    }

    const jsonText = data.choices?.[0]?.message?.content || '{}';
    const cleanedText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedText);
    return parsed.units || [];
  } catch (error) {
    console.error("AI 讀圖失敗:", error);
    throw error;
  }
};

const fineTuneUnitsByAI = async (prompt: string, currentUnits: Unit[], selectedModel: string) => {
  try {
    const systemPrompt = `你是一個帷幕營造廠的 AI 助理。目前系統中有一組帷幕單元的資料陣列。
請根據使用者的指令，直接對這組資料進行修改（例如：新增單元、刪除單元、修改方位等）。

【資料格式參考】
{ "id": "TC1-N14-42", "num": "42", "direction": "北", "status": "pending" }
(確保 status 預設皆為 pending，direction 為 北/南/東/西，num 為兩位數字串)

【輸出格式要求】
請務必只回傳純 JSON 格式，包含修改後的完整單元陣列，絕對不要包含 Markdown 標記。格式如下：
{
  "units": [
    ...修改後的所有單元...
  ]
}

目前的單元資料為：
${JSON.stringify(currentUnits, null, 2)}`;

    const reqBody: any = {
      model: selectedModel,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: prompt }
      ]
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      reqBody.temperature = 0.2;
      reqBody.response_format = { type: 'json_object' };
    }

    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${API_KEY}`
      },
      body: JSON.stringify(reqBody)
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error?.message || `OpenAI API Error: ${response.status}`);
    }

    const jsonText = data.choices?.[0]?.message?.content || '{}';
    const cleanedText = jsonText.replace(/```json/gi, '').replace(/```/g, '').trim();
    const parsed = JSON.parse(cleanedText);
    return parsed.units || currentUnits;
  } catch (error) {
    console.error("AI 微調失敗:", error);
    throw error;
  }
};

/**
 * 逆時針橢圓佈點：E 右、N 上、W 左、S 下
 * - 單環；約 144 樘滿配時四向弧段接成完整橢圓
 * - 同向序號相鄰、單元貼單元
 * - 東／西若不足滿配：不整弧拉開，改以滿配間距靠南收合（單元貼單元）
 * - 東向：小號偏南；西向：大號偏南
 * - 北／南：仍均勻排滿該向弧段
 */
function autoLayoutUnitsOnEllipse(units: Unit[]): Unit[] {
  const dirOrder: Direction[] = ['東', '北', '西', '南'];
  /** 各向弧段 [起角, 迄角]（數學角：0=東、π/2=北、π=西、3π/2=南） */
  const sectors: Record<Direction, [number, number]> = {
    // 東：南端 → 北端（a0 靠南）
    東: [-Math.PI / 4 + 0.08, Math.PI / 4 - 0.08],
    // 北：東端 → 西端
    北: [Math.PI / 4 + 0.08, (3 * Math.PI) / 4 - 0.08],
    // 西：北端 → 南端（a1 靠南）
    西: [(3 * Math.PI) / 4 + 0.08, (5 * Math.PI) / 4 - 0.08],
    // 南：西端 → 東端
    南: [(5 * Math.PI) / 4 + 0.08, (7 * Math.PI) / 4 - 0.08],
  };

  /** 整圈滿配片數（原為 144，調小以些微加大每個單元編號的間距） */
  const ELLIPSE_FULL_COUNT = 85;

  const byDir: Record<Direction, Unit[]> = { 東: [], 南: [], 西: [], 北: [] };
  const others: Unit[] = [];
  units.forEach((u) => {
    if (byDir[u.direction]) byDir[u.direction].push(u);
    else others.push(u);
  });
  dirOrder.forEach((d) => {
    byDir[d].sort(
      (a, b) => parseInt(a.num, 10) - parseInt(b.num, 10) || a.num.localeCompare(b.num)
    );
  });

  const pos = new Map<string, { x: number; y: number }>();
  // 單環、在 A3 內盡量放大橢圓（不超出圖面）
  const rx = 36;
  const ry = 16;
  const cx = 50;
  const cy = 50;

  const placeAt = (id: string, θ: number) => {
    const x = cx + rx * Math.cos(θ);
    const y = cy - ry * Math.sin(θ);
    pos.set(id, {
      x: Math.round(Math.min(98, Math.max(2, x)) * 10) / 10,
      y: Math.round(Math.min(98, Math.max(2, y)) * 10) / 10,
    });
  };

  dirOrder.forEach((d) => {
    const list = byDir[d];
    const n = list.length;
    if (n === 0) return;
    const [a0, a1] = sectors[d];
    const span = a1 - a0;
    // 該向滿配容量 ∝ 弧長占比；至少 1
    const sideCap = Math.max(1, Math.round(ELLIPSE_FULL_COUNT * (span / (2 * Math.PI))));
    // 少於滿配時仍用「滿配間距」緊貼，不整弧拉開
    const step = span / Math.max(n, sideCap);

    const hasNorth = byDir['北'].length > 0;
    const unusedSpan = Math.max(0, span - n * step);

    if (d === '東') {
      // 若有北向則置中，否則靠南（a0 為南端）
      const offset = hasNorth ? unusedSpan / 2 : 0;
      list.forEach((u, i) => {
        placeAt(u.id, a0 + offset + step * (i + 0.5));
      });
      return;
    }

    if (d === '西') {
      // 若有北向則置中，否則靠南（a1 為南端）
      const offset = hasNorth ? unusedSpan / 2 : unusedSpan;
      // i=0 小號偏北，往北序號遞減
      list.forEach((u, i) => {
        placeAt(u.id, a0 + offset + step * (i + 0.5));
      });
      return;
    }

    // 北／南：均勻排滿該向弧段
    list.forEach((u, i) => {
      const t = n === 1 ? 0.5 : (i + 0.5) / n;
      placeAt(u.id, a0 + span * t);
    });
  });

  others.forEach((u, i) => {
    const θ = (2 * Math.PI * i) / Math.max(1, others.length);
    placeAt(u.id, θ);
  });

  return units.map((u) => {
    const p = pos.get(u.id);
    return p ? { ...u, x: p.x, y: p.y } : { ...u };
  });
}

/** 北／南標籤旋轉 90°，減少左右相撞；東／西維持水平 */
function isVerticalPinLabel(direction: Direction | string) {
  return direction === '北' || direction === '南';
}

/** 空白 A3 底圖元件（預覽與工作室共用；大像素畫布） */
function BlankA3Plan({ width, height, floorTitle }: { width: number; height: number; floorTitle?: string }) {
  return (
    <View style={{ width, height, backgroundColor: AppTheme.text, overflow: 'hidden' }}>
      {/* 淡格線 */}
      <View style={StyleSheet.absoluteFillObject} pointerEvents="none">
        {[0.25, 0.5, 0.75].map((p) => (
          <View
            key={`v${p}`}
            style={{
              position: 'absolute',
              left: width * p,
              top: 0,
              bottom: 0,
              width: StyleSheet.hairlineWidth,
              backgroundColor: 'rgba(74,56,44,0.12)',
            }}
          />
        ))}
        {[0.25, 0.5, 0.75].map((p) => (
          <View
            key={`h${p}`}
            style={{
              position: 'absolute',
              top: height * p,
              left: 0,
              right: 0,
              height: StyleSheet.hairlineWidth,
              backgroundColor: 'rgba(74,56,44,0.12)',
            }}
          />
        ))}
      </View>
      {/* 橢圓參考框（與自動佈點對齊，貼近 A3 可用區） */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: width * 0.10,
          top: height * 0.29,
          width: width * 0.80,
          height: height * 0.44,
          borderRadius: width * 0.40,
          borderWidth: 1.5,
          borderColor: 'rgba(168,115,61,0.35)',
          borderStyle: 'dashed',
        }}
      />
      {floorTitle ? (
        <Text
          style={{
            position: 'absolute',
            top: height * 0.04,
            alignSelf: 'center',
            left: 0,
            right: 0,
            textAlign: 'center',
            color: AppTheme.textDim,
            fontSize: Math.max(11, width * 0.035),
            fontWeight: '800',
          }}
        >
          {floorTitle} 帷幕單元平面圖
        </Text>
      ) : null}
      {/* 方位標註 */}
      {(
        [
          { t: 'N 北', top: height * 0.08, left: 0, right: 0 },
          { t: 'S 南', top: height * 0.9, left: 0, right: 0 },
        ] as const
      ).map((l) => (
        <Text
          key={l.t}
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: l.top,
            left: l.left,
            right: l.right,
            textAlign: 'center',
            color: AppTheme.accentStrong,
            fontSize: Math.max(10, width * 0.028),
            fontWeight: '800',
          }}
        >
          {l.t}
        </Text>
      ))}
      <Text
        pointerEvents="none"
        style={{
          position: 'absolute',
          right: width * 0.03,
          top: height * 0.48,
          color: AppTheme.accentStrong,
          fontSize: Math.max(10, width * 0.028),
          fontWeight: '800',
        }}
      >
        E{'\n'}東
      </Text>
      <Text
        pointerEvents="none"
        style={{
          position: 'absolute',
          left: width * 0.03,
          top: height * 0.48,
          color: AppTheme.accentStrong,
          fontSize: Math.max(10, width * 0.028),
          fontWeight: '800',
        }}
      >
        W{'\n'}西
      </Text>
    </View>
  );
}

function isBlankPlanUri(uri?: string) {
  return uri === BLANK_A3_URI || uri === BLANK_A4_URI;
}

/**
 * 狀態色：
 * - 已到料 = 綠
 * - 已上樓 = 紫
 * - 已安裝 = 藍
 * 層級：已安裝 ⊃ 已上樓 ⊃ 已到料
 */
const STATUS_CONFIG: Record<
  UnitStatus,
  { label: string; color: string; textColor: string; icon: any }
> = {
  pending: { label: '未到料', color: '#3d3229', textColor: AppTheme.textSecondary, icon: 'ellipse-outline' },
  delivered: { label: '已到料', color: '#5a9e6f', textColor: AppTheme.white, icon: 'cube-outline' },
  on_floor: { label: '已上樓', color: '#8b6bb8', textColor: AppTheme.white, icon: 'arrow-up-outline' },
  installed: { label: '已安裝', color: AppTheme.status.installed, textColor: AppTheme.white, icon: 'checkmark-circle-outline' },
};

/** 統計用：較高狀態自動涵蓋較低狀態 */
function statusAtLeast(status: UnitStatus, min: UnitStatus): boolean {
  const rank: Record<UnitStatus, number> = {
    pending: 0,
    delivered: 1,
    on_floor: 2,
    installed: 3,
  };
  return rank[status] >= rank[min];
}

const DIRECTIONS: Direction[] = ['東', '南', '西', '北'];
const DIR_LETTER: Record<Direction, string> = { 東: 'E', 南: 'S', 西: 'W', 北: 'N' };
const unitShortLabel = (u: { num: string; direction: Direction }) =>
  `${DIR_LETTER[u.direction]}${u.num}`;

const FLOOR_MIN = 6;
const FLOOR_MAX = 53;

/** 區間單元快速生成：編號範圍 */
const GEN_NUM_MIN = 1;
const GEN_NUM_MAX = 50;
const clampGenNum = (n: number) =>
  Math.min(GEN_NUM_MAX, Math.max(GEN_NUM_MIN, Math.round(n)));
const parseGenNumInput = (s: string, fallback = GEN_NUM_MIN) => {
  const n = parseInt(s, 10);
  return clampGenNum(Number.isFinite(n) ? n : fallback);
};

/**
 * 起底單元：插在 insertBeforeFloor 該樓層「上方」
 * - 5F起底 → 顯示在 6F 上方
 * - 13F起底 → 顯示在 13F 上方
 * 編號後綴固定為 U（例：TC1-S5-08U）
 * 舊 key 讀取時會遷移
 */
const BASE_UNIT_INSERT_BEFORE: Record<number, string> = {
  6: '5F起底單元',
  13: '13F起底單元',
};
const LEGACY_BASE_KEYS: Record<string, string> = {
  '6F起始單元': '5F起底單元',
  '6F起底單元': '5F起底單元',
  '13F起始單元': '13F起底單元',
};

const isBaseUnitFloor = (floorKey: string) => floorKey.includes('起底');

/** 起底單元 ID：確保後綴 U，並用樓層 key 內樓層數字校正（6→5 等） */
function normalizeBaseUnitId(floorKey: string, id: string): string {
  if (!isBaseUnitFloor(floorKey)) return id;
  const floorNum = floorKey.replace(/\D/g, '');
  const m = id.match(/^(TC1-[ENSW])(\d+)(-)(\d+)(U)?$/i);
  if (m && floorNum) {
    return `${m[1].toUpperCase()}${floorNum}${m[3]}${m[4]}U`;
  }
  return id.endsWith('U') ? id : `${id}U`;
}

type FloorListGroup = { title: string; from: number; to: number; keys: string[] };

/** 每 10 層一組（6~10、11~20…），起底單元含在對應組內且在插入樓層上方 */
function buildFloorListGroups(): FloorListGroup[] {
  const ranges: [number, number][] = [
    [6, 10],
    [11, 20],
    [21, 30],
    [31, 40],
    [41, 50],
    [51, 53],
  ];
  return ranges.map(([from, to]) => {
    const keys: string[] = [];
    for (let f = from; f <= to; f++) {
      if (BASE_UNIT_INSERT_BEFORE[f]) keys.push(BASE_UNIT_INSERT_BEFORE[f]);
      keys.push(`${f}F`);
    }
    return { title: `${from}F~${to}F`, from, to, keys };
  });
}
const FLOOR_LIST_GROUPS = buildFloorListGroups();

const MATERIAL_TABS: { id: MaterialTab; label: string; icon: any }[] = [
  { id: 'curtain', label: '帷幕單元', icon: 'grid-outline' },
  { id: 'embed', label: '預埋件', icon: 'hardware-chip-outline' },
  { id: 'secondary', label: '二次件', icon: 'construct-outline' },
  { id: 'beam', label: '樑下件', icon: 'git-commit-outline' },
];

/** 所有平面圖統一用高解析 A3 畫布 */
const planBaseWidth = (_uri?: string) => A3_PLAN_BASE_W;
/** 預設 fit（整圖）→ 再放大；數值為相對內部畫布的倍率 */
const ZOOM_LEVELS = (() => {
  const fit = Math.round(A3_FIT_ZOOM * 1000) / 1000;
  const raw = [fit, fit * 1.5, fit * 2, fit * 2.5, 1, 1.5, 2, 3];
  const uniq = Array.from(new Set(raw.map((z) => Math.round(z * 1000) / 1000)))
    .filter((z) => z >= fit - 0.001)
    .sort((a, b) => a - b);
  return uniq as number[];
})();

/**
 * 將上傳圖縮放並置入 A3 橫向比例（等比 contain，不變形）
 * 回傳可顯示的 uri；顯示時外框固定 A3 比例 + contain
 */
async function normalizeImageToA3(uri: string): Promise<{ uri: string; ratio: number }> {
  try {
    // 先讀尺寸：用一次 manip 取得
    const probe = await ImageManipulator.manipulateAsync(uri, [], {
      compress: 1,
      format: ImageManipulator.SaveFormat.JPEG,
    });
    const srcW = probe.width || A3_EXPORT_W;
    const srcH = probe.height || A3_EXPORT_H;
    // 等比縮放，最長邊不超過 A3 框
    const scale = Math.min(A3_EXPORT_W / srcW, A3_EXPORT_H / srcH, 1);
    const newW = Math.max(1, Math.round(srcW * scale));
    const newH = Math.max(1, Math.round(srcH * scale));

    const resized =
      newW === srcW && newH === srcH
        ? probe
        : await ImageManipulator.manipulateAsync(
            probe.uri,
            [{ resize: { width: newW, height: newH } }],
            { compress: 0.88, format: ImageManipulator.SaveFormat.JPEG }
          );

    // 顯示比例固定為 A3（圖在畫布內 contain，不拉伸）
    return { uri: resized.uri, ratio: A3_LANDSCAPE_RATIO };
  } catch (e) {
    console.log('normalizeImageToA3 failed', e);
    return { uri, ratio: A3_LANDSCAPE_RATIO };
  }
}

/** 平面圖底：空白 A3 或上傳圖（contain 置中於 A3 框） */
function PlanSurface({
  uri,
  width,
  height,
  floorTitle,
}: {
  uri: string;
  width: number;
  height: number;
  floorTitle?: string;
}) {
  if (isBlankPlanUri(uri)) {
    return <BlankA3Plan width={width} height={height} floorTitle={floorTitle} />;
  }
  return (
    <View style={{ width, height, backgroundColor: AppTheme.text, overflow: 'hidden' }}>
      <Image
        source={{ uri }}
        style={{ width, height }}
        resizeMode="contain"
      />
      {floorTitle ? (
        <Text
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 6,
            left: 0,
            right: 0,
            textAlign: 'center',
            color: 'rgba(107,87,68,0.75)',
            fontSize: Math.max(10, width * 0.014),
            fontWeight: '700',
          }}
        >
          {floorTitle} 帷幕單元平面圖
        </Text>
      ) : null}
    </View>
  );
}

export default function MaterialScreen() {
  const { selectedModel } = useGlobalContext();
  const bottomInset = useIosBottomInset(16);
  const safeInsets = useSafeAreaInsets();
  const [materialTab, setMaterialTab] = useState<MaterialTab>('curtain');
  /** null = 樓層清單；有值 = 該樓詳情 */
  const [detailFloor, setDetailFloor] = useState<string | null>(null);

  const [floorData, setFloorData] = useState<FloorData>({});
  const [floorImages, setFloorImages] = useState<FloorImageData>({});

  const [activeDirection, setActiveDirection] = useState<Direction | '全部'>('全部');
  /** 狀態印章 或 異常印章（issue 不覆蓋 status） */
  const [activeAction, setActiveAction] = useState<UnitStatus | 'issue' | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'map'>('grid');
  /** 網格印章滑動中：鎖住外層 ScrollView，避免跟手勢搶 */
  const [gridPainting, setGridPainting] = useState(false);
  const floorDataRef = useRef(floorData);
  /** 網格格位座標（相對 gridContainer，供滑動命中） */
  const cellLayoutsRef = useRef<Map<string, { x: number; y: number; w: number; h: number }>>(
    new Map()
  );
  const displayUnitIdsRef = useRef<Set<string>>(new Set());
  const paintVisitedRef = useRef<Set<string>>(new Set());
  const gridPaintingRef = useRef(false);
  const gridViewRef = useRef<View>(null);
  /** 印章手勢：長按才進入刷子，避免擋住畫面捲動 */
  const gridTouchRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    startPageX: number;
    startPageY: number;
    moved: boolean;
    armed: boolean;
  }>({ timer: null, startPageX: 0, startPageY: 0, moved: false, armed: false });
  const [bindingUnitId, setBindingUnitId] = useState<string | null>(null);
  const mapShotRef = useRef<any>(null);

  // ── 手勢畫布（內嵌縮放／打點，取代 Studio Modal） ──────────────────────
  /** 畫布縮放下限：整張圖入鏡 */
  const MAP_CHROME_H = 340; // NavBar + TabBar + ActionRow + Slider + Chips + PinToolRow
  const MAP_CANVAS_H = Math.max(200, SCREEN_H - MAP_CHROME_H);

  // 以 A3 橫向比例估算初始 fitScale（樓層切換時由 useEffect 重置）
  const _initFit = Math.min(SCREEN_W / A3_PLAN_BASE_W, MAP_CANVAS_H / (A3_PLAN_BASE_W / A3_LANDSCAPE_RATIO), 1);
  const mapScale = useSharedValue(_initFit);
  const mapScaleSaved = useSharedValue(_initFit);
  const mapTx = useSharedValue(0);
  const mapTy = useSharedValue(0);
  const mapTxSaved = useSharedValue(0);
  const mapTySaved = useSharedValue(0);
  const [mapPinDragging, setMapPinDragging] = useState(false);
  const suppressMapTapRef = useRef(0);

  /** 樓層分組收合：key = group.title，true = 展開 */
  const [groupExpanded, setGroupExpanded] = useState<Record<string, boolean>>(() => {
    const init: Record<string, boolean> = {};
    FLOOR_LIST_GROUPS.forEach((g) => {
      init[g.title] = true;
    });
    return init;
  });
  const [issueSectionOpen, setIssueSectionOpen] = useState(true);

  /** 異常回報編輯 */
  const [issueModal, setIssueModal] = useState<{
    floorKey: string;
    unitId: string;
  } | null>(null);
  const [issueDraftNote, setIssueDraftNote] = useState('');
  const [issueDraftTags, setIssueDraftTags] = useState<string[]>([]);
  const [issueDraftPhotos, setIssueDraftPhotos] = useState<string[]>([]);
  /** 異常照片全螢幕預覽 uri */
  const [issuePhotoPreviewUri, setIssuePhotoPreviewUri] = useState<string | null>(null);
  const [issuePhotoSaving, setIssuePhotoSaving] = useState(false);

  const [genDirection, setGenDirection] = useState<Direction>('西');
  const [genPrefix, setGenPrefix] = useState<string>('');
  const [genStart, setGenStart] = useState<string>('1');
  const [genEnd, setGenEnd] = useState<string>('17');

  const genStartNum = parseGenNumInput(genStart);
  const genEndNum = parseGenNumInput(genEnd);

  const [aiPrompt, setAiPrompt] = useState('');
  const [isAILoading, setIsAILoading] = useState(false);

  const handleAIFineTune = async () => {
    if (!detailFloor || !aiPrompt.trim()) return;
    setIsAILoading(true);
    try {
      const currentUnits = floorData[detailFloor] || [];
      const updatedUnits = await fineTuneUnitsByAI(aiPrompt, currentUnits, selectedModel);
      setFloorData(prev => ({ ...prev, [detailFloor]: updatedUnits }));
      setAiPrompt('');
      Alert.alert('成功', 'AI 已經為您更新單元配置。');
    } catch (e) {
      Alert.alert('錯誤', 'AI 微調失敗，請稍後再試。');
    } finally {
      setIsAILoading(false);
    }
  };

  /** 設定起始編號（1~50），必要時同步拉高結束 */
  const setGenStartNum = useCallback((raw: number) => {
    const v = clampGenNum(raw);
    setGenStart(String(v));
    setGenEnd((prev) => {
      const end = parseGenNumInput(prev);
      return v > end ? String(v) : String(end);
    });
  }, []);

  /** 設定結束編號（1~50），必要時同步拉低起始 */
  const setGenEndNum = useCallback((raw: number) => {
    const v = clampGenNum(raw);
    setGenEnd(String(v));
    setGenStart((prev) => {
      const start = parseGenNumInput(prev);
      return v < start ? String(v) : String(start);
    });
  }, []);

  const [pinSize, setPinSize] = useState<PinSizePx>(PIN_SIZE_DEFAULT);
  const [canPinUndo, setCanPinUndo] = useState(false);
  const pinUndoStackRef = useRef<Unit[][]>([]);

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    if (!detailFloor) return;
    const floorNum = detailFloor.replace(/\D/g, '') || '0';
    const dirChar = DIR_LETTER[genDirection];
    setGenPrefix(`TC1-${dirChar}${floorNum}-`);
  }, [detailFloor, genDirection]);

  const loadData = async () => {
    try {
      const savedData = await AsyncStorage.getItem(MATERIAL_STORAGE_KEY);
      const savedImages = await AsyncStorage.getItem(FLOOR_IMAGES_KEY);
      let data: FloorData = savedData ? JSON.parse(savedData) : {};
      let images: FloorImageData = savedImages ? JSON.parse(savedImages) : {};

      // 舊「起始／6F起底」→「5F起底」等
      let migrated = false;
      Object.entries(LEGACY_BASE_KEYS).forEach(([oldKey, newKey]) => {
        if (data[oldKey] && !data[newKey]) {
          data = { ...data, [newKey]: data[oldKey] };
          delete data[oldKey];
          migrated = true;
        } else if (data[oldKey] && data[newKey]) {
          delete data[oldKey];
          migrated = true;
        }
        if (images[oldKey] && !images[newKey]) {
          images = { ...images, [newKey]: images[oldKey] };
          delete images[oldKey];
          migrated = true;
        } else if (images[oldKey]) {
          delete images[oldKey];
          migrated = true;
        }
      });

      // 起底單元編號補上 U 後綴，並校正樓層數字（例 TC1-S6-08 → TC1-S5-08U）
      Object.keys(data).forEach((floorKey) => {
        if (!isBaseUnitFloor(floorKey)) return;
        const units = data[floorKey] || [];
        let changed = false;
        const next = units.map((u) => {
          const nid = normalizeBaseUnitId(floorKey, u.id);
          if (nid !== u.id) {
            changed = true;
            return { ...u, id: nid };
          }
          return u;
        });
        if (changed) {
          data = { ...data, [floorKey]: next };
          migrated = true;
        }
      });

      setFloorData(data);
      setFloorImages(images);
      if (migrated) {
        AsyncStorage.setItem(MATERIAL_STORAGE_KEY, JSON.stringify(data)).catch(() => {});
        AsyncStorage.setItem(FLOOR_IMAGES_KEY, JSON.stringify(images)).catch(() => {});
      }
    } catch (e) {
      console.log('讀取資料失敗', e);
    }
  };

  const saveData = async (newData: FloorData) => {
    floorDataRef.current = newData;
    setFloorData(newData);
    await AsyncStorage.setItem(MATERIAL_STORAGE_KEY, JSON.stringify(newData));
  };

  useEffect(() => {
    floorDataRef.current = floorData;
  }, [floorData]);

  const saveImages = async (newImages: FloorImageData) => {
    setFloorImages(newImages);
    await AsyncStorage.setItem(FLOOR_IMAGES_KEY, JSON.stringify(newImages));
  };

  const openFloorDetail = (floorKey: string) => {
    setDetailFloor(floorKey);
    setActiveDirection('全部');
    setBindingUnitId(null);
    setActiveAction(null);
    setViewMode('grid');
    pinUndoStackRef.current = [];
    setCanPinUndo(false);
  };

  const backToFloorList = () => {
    setDetailFloor(null);
    setBindingUnitId(null);
    setActiveAction(null);
    pinUndoStackRef.current = [];
    setCanPinUndo(false);
  };

  /** 打點操作前快照（供復原） */
  const pushPinUndo = useCallback(() => {
    if (!detailFloor) return;
    const units = floorData[detailFloor] || [];
    pinUndoStackRef.current = [
      ...pinUndoStackRef.current.slice(-29),
      units.map((u) => ({ ...u })),
    ];
    setCanPinUndo(true);
  }, [detailFloor, floorData]);

  const handlePinUndo = useCallback(() => {
    if (!detailFloor) return;
    const stack = pinUndoStackRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    pinUndoStackRef.current = stack.slice(0, -1);
    setCanPinUndo(pinUndoStackRef.current.length > 0);
    saveData({ ...floorData, [detailFloor]: prev });
  }, [detailFloor, floorData]);

  const clearAllPins = useCallback(() => {
    if (!detailFloor) return;
    const units = floorData[detailFloor] || [];
    const hasPins = units.some((u) => u.x !== undefined);
    if (!hasPins) {
      Alert.alert('提示', '目前沒有任何打點');
      return;
    }
    Alert.alert('清除全部打點', `將清除「${detailFloor}」所有圖釘位置。\n單元編號與進料狀態會保留。`, [
      { text: '取消', style: 'cancel' },
      {
        text: '清除打點',
        style: 'destructive',
        onPress: () => {
          pushPinUndo();
          const cleared = units.map((u) => {
            const { x: _x, y: _y, ...rest } = u;
            return { ...rest } as Unit;
          });
          saveData({ ...floorData, [detailFloor]: cleared });
          setBindingUnitId(null);
        },
      },
    ]);
  }, [detailFloor, floorData, pushPinUndo]);

  const placePinAt = useCallback(
    (unitId: string, xPct: number, yPct: number) => {
      if (!detailFloor) return;
      pushPinUndo();
      const floorUnits = [...(floorData[detailFloor] || [])];
      const idx = floorUnits.findIndex((u) => u.id === unitId);
      if (idx === -1) return;
      floorUnits[idx] = { ...floorUnits[idx], x: xPct, y: yPct };
      saveData({ ...floorData, [detailFloor]: floorUnits });

      // 自動下一個未打點
      let nextUnitId: string | null = null;
      for (let i = idx + 1; i < floorUnits.length; i++) {
        if (floorUnits[i].x === undefined) {
          nextUnitId = floorUnits[i].id;
          break;
        }
      }
      if (!nextUnitId) {
        for (let i = 0; i < idx; i++) {
          if (floorUnits[i].x === undefined) {
            nextUnitId = floorUnits[i].id;
            break;
          }
        }
      }
      setBindingUnitId(nextUnitId);
    },
    [detailFloor, floorData, pushPinUndo]
  );

  /** 拖曳移動已打點：只改座標，不自動跳下一個待打點 */
  const movePinAt = useCallback(
    (unitId: string, xPct: number, yPct: number) => {
      if (!detailFloor) return;
      pushPinUndo();
      const floorUnits = [...(floorData[detailFloor] || [])];
      const idx = floorUnits.findIndex((u) => u.id === unitId);
      if (idx === -1) return;
      floorUnits[idx] = { ...floorUnits[idx], x: xPct, y: yPct };
      saveData({ ...floorData, [detailFloor]: floorUnits });
    },
    [detailFloor, floorData, pushPinUndo]
  );

  /**
   * 自動佈點：A3 橫向大畫布 + 逆時針橢圓（E右 N上 W左 S下）
   * A3 用更大像素寬，同樣 % 座標實際距離更大 → 點較不重疊
   */
  const applyEllipseLayout = (units: Unit[], forceBlankA3: boolean) => {
    if (!detailFloor) return;
    pushPinUndo();
    if (forceBlankA3 || !floorImages[detailFloor] || isBlankPlanUri(floorImages[detailFloor]?.uri)) {
      saveImages({
        ...floorImages,
        [detailFloor]: { uri: BLANK_A3_URI, ratio: A3_LANDSCAPE_RATIO },
      });
    }
    const laid = autoLayoutUnitsOnEllipse(units);
    saveData({ ...floorData, [detailFloor]: laid });
    setBindingUnitId(null);
    setViewMode('map');
    // 整圖入鏡（高解析畫布 × fit 倍率）
    // 高解析畫布下用稍大內部字級，螢幕上看起來仍小但較清楚
    if (laid.length >= 80) setPinSize(5);
    else if (laid.length >= 40) setPinSize(6);
    else if (laid.length >= 20) setPinSize(7);
    else setPinSize(8);
  };

  const handleAutoLayoutEllipse = () => {
    if (!detailFloor) return;
    const units = floorData[detailFloor] || [];
    if (units.length === 0) {
      Alert.alert('尚無單元', '請先生成單元再自動佈點');
      return;
    }

    if (floorImages[detailFloor] && !isBlankPlanUri(floorImages[detailFloor].uri)) {
      Alert.alert(
        '自動佈點',
        '目前已有上傳的平面圖。\n\n• 僅重排座標：保留照片底圖\n• 改用 A3 空白示意圖：換成大圖白紙橢圓佈點（較不重疊）',
        [
          { text: '取消', style: 'cancel' },
          {
            text: '僅重排座標',
            onPress: () => applyEllipseLayout(units, false),
          },
          {
            text: '改用 A3 空白',
            onPress: () => applyEllipseLayout(units, true),
          },
        ]
      );
      return;
    }

    Alert.alert(
      '自動佈點（A3 橢圓）',
      `將建立 A3 橫向大圖（可捲動），並為 ${units.length} 個單元自動排點。\n北／南標籤旋轉 90° 顯示完整編號。`,
      [
        { text: '取消', style: 'cancel' },
        { text: '開始', onPress: () => applyEllipseLayout(units, true) },
      ]
    );
  };

  const ensureBlankA3 = () => {
    if (!detailFloor) return;
    Alert.alert('使用 A3 空白平面圖', '將以 A3 橫向大圖白紙作為底圖（可再自動佈點）。', [
      { text: '取消', style: 'cancel' },
      {
        text: '使用 A3 空白圖',
        onPress: () => {
          saveImages({
            ...floorImages,
            [detailFloor]: { uri: BLANK_A3_URI, ratio: A3_LANDSCAPE_RATIO },
          });
        },
      },
    ]);
  };

// ==========================================
  // AI 讀圖與自動建檔功能
  // ==========================================
  const handleAIUploadAndExtract = async () => {
    if (!detailFloor) return;
    const { status } = await MediaLibrary.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('需要相簿權限', '請開啟權限以上傳底圖');
      return;
    }

    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.8,
        // 🌟 關鍵修改：直接請相簿回傳 Base64 密碼，繞過 FileSystem 的地雷
        base64: true, 
      });
      if (result.canceled || !result.assets?.length) return;

      const asset = result.assets[0];

      // 防呆：確保真的有拿到 Base64
      if (!asset.base64) {
        Alert.alert('發生錯誤', '無法取得圖片編碼，請換一張圖試試。');
        return;
      }

      Alert.alert("處理中", "AI 正在判讀施工圖紙，可能需要幾十秒，請稍候...");

      // 1. 呼叫 Gemini AI 萃取單元 (直接傳入 base64)
      const newUnits = await extractUnitsByAI(asset.base64, selectedModel);

      // 2. 將圖片轉換為適合 A3 的比例格式
      const normalized = await normalizeImageToA3(asset.uri);

      // 3. 將圖片儲存為本樓層底圖
      saveImages({
        ...floorImages,
        [detailFloor]: {
          uri: normalized.uri,
          ratio: A3_LANDSCAPE_RATIO,
        },
      });

      // 4. 與現有的單元資料合併（防呆避免重複寫入）
      const existingUnits = floorData[detailFloor] || [];
      const mergedUnits = [...existingUnits];
      let addedCount = 0;

      newUnits.forEach((newUnit: any) => {
        if (!mergedUnits.some((u) => u.id === newUnit.id)) {
          mergedUnits.push(newUnit);
          addedCount++;
        }
      });

      saveData({ ...floorData, [detailFloor]: mergedUnits });

      Alert.alert(
        'AI 建檔成功',
        `成功從圖紙中萃取並載入 ${addedCount} 片單元！\n請點擊上方的「自動佈點」按鈕來排列這些單元。`
      );

    } catch (e) {
      console.log('AI 上傳萃取失敗', e);
      Alert.alert('發生錯誤', 'AI 判讀失敗，請檢查網路、API Key 或是圖檔清晰度。');
    }
  };
  
  const handleGenerateUnits = () => {
    if (!detailFloor) return;
    const start = parseGenNumInput(genStart);
    const end = parseGenNumInput(genEnd);
    // 同步字串狀態到合法範圍
    setGenStart(String(start));
    setGenEnd(String(end));
    if (start > end) {
      Alert.alert('輸入錯誤', `起始不可大於結束（${GEN_NUM_MIN}~${GEN_NUM_MAX}）`);
      return;
    }
    if (!genPrefix.trim()) {
      Alert.alert('輸入錯誤', '前綴不可為空');
      return;
    }

    // 起底單元 ID 後綴 U，例：TC1-S5-08U、TC1-N13-26U
    const baseSuffix = isBaseUnitFloor(detailFloor) ? 'U' : '';
    const newUnits: Unit[] = [];
    for (let i = start; i <= end; i++) {
      const numStr = String(i).padStart(2, '0');
      newUnits.push({
        id: `${genPrefix.trim()}${numStr}${baseSuffix}`,
        num: numStr,
        direction: genDirection,
        status: 'pending',
      });
    }

    const existingUnits = floorData[detailFloor] || [];
    const mergedUnits = [...existingUnits];
    let addedCount = 0;
    newUnits.forEach((newUnit) => {
      if (!mergedUnits.some((u) => u.id === newUnit.id)) {
        mergedUnits.push(newUnit);
        addedCount++;
      }
    });

    mergedUnits.sort((a, b) =>
      a.id.localeCompare(b.id, undefined, { numeric: true, sensitivity: 'base' })
    );
    saveData({ ...floorData, [detailFloor]: mergedUnits });
    Alert.alert('生成成功', `新增 ${addedCount} 片單元`);
  };

  const updateUnitStatus = (index: number, newStatus: UnitStatus) => {
    if (!detailFloor) return;
    const floorUnits = [...(floorData[detailFloor] || [])];
    floorUnits[index].status = newStatus;
    saveData({ ...floorData, [detailFloor]: floorUnits });
  };

  const toggleUnitIssue = (floorKey: string, unitId: string, openEditor = true) => {
    const floorUnits = [...(floorData[floorKey] || [])];
    const idx = floorUnits.findIndex((u) => u.id === unitId);
    if (idx < 0) return;
    const u = floorUnits[idx];
    if (u.hasIssue) {
      // 已標記：再開編輯；長按／清單可清除
      if (openEditor) openIssueEditor(floorKey, unitId);
      return;
    }
    floorUnits[idx] = {
      ...u,
      hasIssue: true,
      issueTags: u.issueTags || [],
      issueNote: u.issueNote || '',
      issuePhotos: u.issuePhotos || [],
      issueUpdatedAt: Date.now(),
    };
    saveData({ ...floorData, [floorKey]: floorUnits });
    if (openEditor) openIssueEditor(floorKey, unitId);
  };

  const openIssueEditor = (floorKey: string, unitId: string) => {
    const u = (floorData[floorKey] || []).find((x) => x.id === unitId);
    if (!u) return;
    setIssueModal({ floorKey, unitId });
    setIssueDraftNote(u.issueNote || '');
    setIssueDraftTags([...(u.issueTags || [])]);
    setIssueDraftPhotos([...(u.issuePhotos || [])]);
  };

  const saveIssueEditor = () => {
    if (!issueModal) return;
    const { floorKey, unitId } = issueModal;
    const floorUnits = [...(floorData[floorKey] || [])];
    const idx = floorUnits.findIndex((u) => u.id === unitId);
    if (idx < 0) return;
    floorUnits[idx] = {
      ...floorUnits[idx],
      hasIssue: true,
      issueNote: issueDraftNote.trim(),
      issueTags: [...issueDraftTags],
      issuePhotos: [...issueDraftPhotos],
      issueUpdatedAt: Date.now(),
    };
    saveData({ ...floorData, [floorKey]: floorUnits });
    setIssuePhotoPreviewUri(null);
    setIssueModal(null);
  };

  const clearIssueFlag = () => {
    if (!issueModal) return;
    const { floorKey, unitId } = issueModal;
    Alert.alert('解除異常', '確定移除此單元的異常標記與備註／照片？', [
      { text: '取消', style: 'cancel' },
      {
        text: '解除',
        style: 'destructive',
        onPress: () => {
          const floorUnits = [...(floorData[floorKey] || [])];
          const idx = floorUnits.findIndex((u) => u.id === unitId);
          if (idx < 0) return;
          const { hasIssue: _h, issueNote: _n, issuePhotos: _p, issueTags: _t, issueUpdatedAt: _u, ...rest } =
            floorUnits[idx];
          floorUnits[idx] = rest as Unit;
          saveData({ ...floorData, [floorKey]: floorUnits });
          setIssuePhotoPreviewUri(null);
          setIssueModal(null);
        },
      },
    ]);
  };

  const addIssuePhoto = async () => {
    const { status } = await MediaLibrary.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('需要相簿權限', '請允許讀取相簿以附加問題照片');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.75,
      allowsMultipleSelection: true,
      selectionLimit: 6,
    });
    if (result.canceled || !result.assets?.length) return;
    setIssueDraftPhotos((prev) => {
      const next = [...prev];
      result.assets.forEach((a) => {
        if (a.uri && !next.includes(a.uri)) next.push(a.uri);
      });
      return next.slice(0, 12);
    });
  };

  /** 複製異常回報文字資訊（樓層／單元／類型／備註） */
  const copyIssueTextInfo = async () => {
    if (!issueModal) return;
    const tags =
      issueDraftTags.length > 0 ? issueDraftTags.join('、') : '（未選）';
    const note = issueDraftNote.trim() || '（無）';
    const text = [
      `樓層：${issueModal.floorKey}`,
      `單元編號：${issueModal.unitId}`,
      `問題類型：${tags}`,
      `備註說明：${note}`,
    ].join('\n');
    try {
      await Clipboard.setStringAsync(text);
      Alert.alert('已複製', '異常回報文字資訊已複製到剪貼簿');
    } catch {
      Alert.alert('複製失敗', '無法寫入剪貼簿，請再試一次');
    }
  };

  /** 將異常照片存入裝置相簿 */
  const downloadIssuePhoto = async (uri: string) => {
    if (!uri || issuePhotoSaving) return;
    setIssuePhotoSaving(true);
    try {
      const { status } = await MediaLibrary.requestPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('需要相簿權限', '請允許存取相簿以下載照片');
        return;
      }
      await MediaLibrary.saveToLibraryAsync(uri);
      Alert.alert('已下載', '照片已儲存到相簿');
    } catch (e) {
      console.log('下載異常照片失敗', e);
      Alert.alert('下載失敗', '無法儲存照片，請確認權限後再試');
    } finally {
      setIssuePhotoSaving(false);
    }
  };

  /** 刪除異常照片（需確認，防誤觸） */
  const removeIssuePhoto = (uri: string) => {
    Alert.alert('刪除照片', '確定移除此張異常照片？此操作儲存後才會永久生效。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setIssueDraftPhotos((prev) => prev.filter((p) => p !== uri));
          setIssuePhotoPreviewUri((cur) => (cur === uri ? null : cur));
        },
      },
    ]);
  };

  const openIssuePhotoPreview = (uri: string) => {
    Keyboard.dismiss();
    // 下一幀再開，避免與鍵盤／ScrollView 手勢衝突
    requestAnimationFrame(() => {
      setIssuePhotoPreviewUri(uri);
    });
  };

  const handleRemoveDot = (unitId: string) => {
    if (!detailFloor) return;
    const floorUnits = [...(floorData[detailFloor] || [])];
    const idx = floorUnits.findIndex((u) => u.id === unitId);
    if (idx !== -1) {
      floorUnits[idx].x = undefined;
      floorUnits[idx].y = undefined;
      saveData({ ...floorData, [detailFloor]: floorUnits });
    }
  };

  const handleUnitPress = (unitIndex: number, currentUnit: Unit) => {
    if (!detailFloor) return;

    // 異常印章：只切換 hasIssue，不改 status
    if (activeAction === 'issue') {
      if (currentUnit.hasIssue) {
        openIssueEditor(detailFloor, currentUnit.id);
      } else {
        toggleUnitIssue(detailFloor, currentUnit.id, true);
      }
      return;
    }

    if (!activeAction) {
      Alert.alert(
        `${currentUnit.direction}向 · ${unitShortLabel(currentUnit)}`,
        `完整編號：${currentUnit.id}${currentUnit.hasIssue ? '\n⚠ 已標記異常' : ''}\n請選擇：`,
        (Object.keys(STATUS_CONFIG) as UnitStatus[])
          .map((statusKey) => ({
            text: STATUS_CONFIG[statusKey].label,
            onPress: () => updateUnitStatus(unitIndex, statusKey),
          }))
          .concat([
            {
              text: currentUnit.hasIssue ? '編輯異常紀錄' : '標記異常',
              onPress: () => toggleUnitIssue(detailFloor, currentUnit.id, true),
            } as any,
            {
              text: '移除圖釘位置 (重新標記)',
              style: 'destructive',
              onPress: () => handleRemoveDotWithUndo(currentUnit.id),
            } as any,
            { text: '取消', style: 'cancel', onPress: () => {} } as any,
          ])
      );
      return;
    }
    if (currentUnit.status !== activeAction) updateUnitStatus(unitIndex, activeAction);
  };

  /**
   * 網格印章滑動：以最新 floorDataRef 寫入，避免連續標記時狀態互蓋
   * 異常印章滑動只標記、不開編輯視窗
   */
  const applyStampPaintToUnit = useCallback(
    (unitId: string) => {
      if (!detailFloor || !activeAction) return;
      if (paintVisitedRef.current.has(unitId)) return;
      paintVisitedRef.current.add(unitId);

      const data = floorDataRef.current;
      const floorUnits = [...(data[detailFloor] || [])];
      const idx = floorUnits.findIndex((u) => u.id === unitId);
      if (idx < 0) return;
      const u = floorUnits[idx];

      if (activeAction === 'issue') {
        if (u.hasIssue) return;
        floorUnits[idx] = {
          ...u,
          hasIssue: true,
          issueTags: u.issueTags || [],
          issueNote: u.issueNote || '',
          issuePhotos: u.issuePhotos || [],
          issueUpdatedAt: Date.now(),
        };
      } else {
        if (u.status === activeAction) return;
        floorUnits[idx] = { ...u, status: activeAction };
      }

      const next = { ...data, [detailFloor]: floorUnits };
      floorDataRef.current = next;
      setFloorData(next);
      AsyncStorage.setItem(MATERIAL_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
    },
    [activeAction, detailFloor]
  );

  /** location 相對 gridContainer */
  const hitTestGridUnit = useCallback((lx: number, ly: number): string | null => {
    const pad = 3; // 吃進 gap，滑過縫隙仍能命中
    const visible = displayUnitIdsRef.current;
    for (const [id, L] of cellLayoutsRef.current) {
      if (visible.size > 0 && !visible.has(id)) continue;
      if (
        lx >= L.x - pad &&
        lx <= L.x + L.w + pad &&
        ly >= L.y - pad &&
        ly <= L.y + L.h + pad
      ) {
        return id;
      }
    }
    return null;
  }, []);

  const clearGridTouchTimer = useCallback(() => {
    if (gridTouchRef.current.timer) {
      clearTimeout(gridTouchRef.current.timer);
      gridTouchRef.current.timer = null;
    }
  }, []);

  const endGridPaint = useCallback(() => {
    clearGridTouchTimer();
    gridTouchRef.current.armed = false;
    gridTouchRef.current.moved = false;
    gridPaintingRef.current = false;
    setGridPainting(false);
    paintVisitedRef.current = new Set();
  }, [clearGridTouchTimer]);

  /** 以螢幕座標換算到網格後蓋章（捲動後仍正確） */
  const paintAtPage = useCallback(
    (pageX: number, pageY: number) => {
      const node = gridViewRef.current as View | null;
      if (!node?.measureInWindow) {
        const id = hitTestGridUnit(pageX, pageY);
        if (id) applyStampPaintToUnit(id);
        return;
      }
      node.measureInWindow((gx, gy) => {
        const id = hitTestGridUnit(pageX - gx, pageY - gy);
        if (id) applyStampPaintToUnit(id);
      });
    },
    [applyStampPaintToUnit, hitTestGridUnit]
  );

  const armGridPaint = useCallback(
    (pageX: number, pageY: number) => {
      if (!activeAction) return;
      gridTouchRef.current.armed = true;
      gridPaintingRef.current = true;
      setGridPainting(true);
      paintVisitedRef.current = new Set();
      paintAtPage(pageX, pageY);
    },
    [activeAction, paintAtPage]
  );

  const onGridTouchStart = useCallback(
    (e: GestureResponderEvent) => {
      if (!activeAction) return;
      const { pageX, pageY } = e.nativeEvent;
      clearGridTouchTimer();
      gridTouchRef.current.startPageX = pageX;
      gridTouchRef.current.startPageY = pageY;
      gridTouchRef.current.moved = false;
      gridTouchRef.current.armed = false;
      // 長按 ~220ms 進入連續刷子；立刻滑動則視為捲動，取消長按
      gridTouchRef.current.timer = setTimeout(() => {
        armGridPaint(
          gridTouchRef.current.startPageX,
          gridTouchRef.current.startPageY
        );
      }, 220);
    },
    [activeAction, armGridPaint, clearGridTouchTimer]
  );

  const onGridTouchMove = useCallback(
    (e: GestureResponderEvent) => {
      if (!activeAction) return;
      const { pageX, pageY } = e.nativeEvent;
      const dx = pageX - gridTouchRef.current.startPageX;
      const dy = pageY - gridTouchRef.current.startPageY;
      if (!gridTouchRef.current.armed) {
        if (Math.hypot(dx, dy) > 10) {
          // 使用者在捲動畫面 → 不啟動刷子
          clearGridTouchTimer();
          gridTouchRef.current.moved = true;
        }
        return;
      }
      paintAtPage(pageX, pageY);
    },
    [activeAction, clearGridTouchTimer, paintAtPage]
  );

  const onGridTouchEnd = useCallback(
    (e: GestureResponderEvent) => {
      if (!activeAction) {
        endGridPaint();
        return;
      }
      const wasArmed = gridTouchRef.current.armed;
      const wasMoved = gridTouchRef.current.moved;
      clearGridTouchTimer();
      if (!wasArmed && !wasMoved) {
        // 輕點：只蓋當下那一樘
        const { pageX, pageY } = e.nativeEvent;
        paintVisitedRef.current = new Set();
        paintAtPage(pageX, pageY);
      }
      endGridPaint();
    },
    [activeAction, clearGridTouchTimer, endGridPaint, paintAtPage]
  );

  const onGridPaintMove = useCallback(
    (e: GestureResponderEvent) => {
      if (!activeAction || !gridPaintingRef.current) return;
      paintAtPage(e.nativeEvent.pageX, e.nativeEvent.pageY);
    },
    [activeAction, paintAtPage]
  );

  // 關閉印章時清掉刷子計時，避免殘留鎖捲動
  useEffect(() => {
    if (!activeAction) {
      clearGridTouchTimer();
      gridPaintingRef.current = false;
      setGridPainting(false);
      paintVisitedRef.current = new Set();
    }
  }, [activeAction, clearGridTouchTimer]);

  // ── 手勢畫布邏輯（與 MapMarkingStudio 相同算法） ──────────────────────
  // 目前選定樓層的畫布尺寸
  const _mapRatio = (detailFloor && floorImages[detailFloor]?.ratio) ? floorImages[detailFloor].ratio! : A3_LANDSCAPE_RATIO;
  const mapBaseW = A3_PLAN_BASE_W;
  const mapBaseH = mapBaseW / _mapRatio;

  const _mapFitScale = Math.min(SCREEN_W / mapBaseW, MAP_CANVAS_H / mapBaseH, 1);

  // 切換樓層時重置畫布視角
  useEffect(() => {
    const fit = Math.min(SCREEN_W / mapBaseW, MAP_CANVAS_H / mapBaseH, 1);
    mapScale.value = fit;
    mapScaleSaved.value = fit;
    mapTx.value = 0;
    mapTy.value = 0;
    mapTxSaved.value = 0;
    mapTySaved.value = 0;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailFloor]);

  const mapClampPan = (s: number, x: number, y: number) => {
    'worklet';
    const maxX = (mapBaseW * (s - 1)) / 2 + mapBaseW * 0.15;
    const maxY = (mapBaseH * (s - 1)) / 2 + mapBaseH * 0.15;
    return {
      x: Math.min(maxX, Math.max(-maxX, x)),
      y: Math.min(maxY, Math.max(-maxY, y)),
    };
  };

  const placeFromGestureTap = (localX: number, localY: number, s: number, ox: number, oy: number) => {
    if (Date.now() < suppressMapTapRef.current) return;
    if (!bindingUnitId) return;
    const cx = mapBaseW / 2;
    const cy = mapBaseH / 2;
    const imgX = (localX - cx - ox) / s + cx;
    const imgY = (localY - cy - oy) / s + cy;
    const xPct = Math.min(100, Math.max(0, (imgX / mapBaseW) * 100));
    const yPct = Math.min(100, Math.max(0, (imgY / mapBaseH) * 100));
    placePinAt(bindingUnitId, xPct, yPct);
  };

  const mapPinch = Gesture.Pinch()
    .onUpdate((e) => {
      const next = Math.min(5, Math.max(_mapFitScale, mapScaleSaved.value * e.scale));
      mapScale.value = next;
      const p = mapClampPan(next, mapTx.value, mapTy.value);
      mapTx.value = p.x;
      mapTy.value = p.y;
    })
    .onEnd(() => {
      mapScaleSaved.value = mapScale.value;
      mapTxSaved.value = mapTx.value;
      mapTySaved.value = mapTy.value;
    });

  const mapPan = Gesture.Pan()
    .minPointers(1)
    .maxPointers(1)
    .activeOffsetX([-5, 5])
    .activeOffsetY([-5, 5])
    .enabled(!mapPinDragging)
    .onUpdate((e) => {
      const p = mapClampPan(mapScale.value, mapTxSaved.value + e.translationX, mapTySaved.value + e.translationY);
      mapTx.value = p.x;
      mapTy.value = p.y;
    })
    .onEnd(() => {
      mapTxSaved.value = mapTx.value;
      mapTySaved.value = mapTy.value;
    });

  const mapTap = Gesture.Tap()
    .maxDuration(250)
    .enabled(!mapPinDragging)
    .onEnd((e) => {
      runOnJS(placeFromGestureTap)(e.x, e.y, mapScale.value, mapTx.value, mapTy.value);
    });

  const mapComposed = Gesture.Simultaneous(mapPinch, Gesture.Exclusive(mapPan, mapTap));

  const mapAnimStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: mapTx.value },
      { translateY: mapTy.value },
      { scale: mapScale.value },
    ],
  }));

  const resetMapView = () => {
    const fit = Math.min(SCREEN_W / mapBaseW, MAP_CANVAS_H / mapBaseH, 1);
    mapScale.value = fit;
    mapScaleSaved.value = fit;
    mapTx.value = 0;
    mapTy.value = 0;
    mapTxSaved.value = 0;
    mapTySaved.value = 0;
  };

  const handleMapPinPress = (unitId: string) => {
    suppressMapTapRef.current = Date.now() + 350;
    const idx = currentUnits.findIndex((u) => u.id === unitId);
    if (idx >= 0) handleUnitPress(idx, currentUnits[idx]);
  };

  const handleMapPinDragActive = (active: boolean) => {
    if (active) suppressMapTapRef.current = Date.now() + 350;
    setMapPinDragging(active);
  };

  const handleRemoveDotWithUndo = (unitId: string) => {
    pushPinUndo();
    handleRemoveDot(unitId);
  };

  const pickFloorImage = async () => {
    if (!detailFloor) return;
    const { status } = await MediaLibrary.requestPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('需要相簿權限', '請開啟權限以上傳底圖');
      return;
    }
    Alert.alert(
      '選擇平面圖',
      '上傳後會自動縮放並套入 A3 橫向大畫布（等比不變形），打點較不擠。\n\n請用 PNG／JPG（PDF 請先轉圖）。',
      [
        { text: '取消', style: 'cancel' },
        {
          text: '從相簿選圖',
          onPress: async () => {
            try {
              const result = await ImagePicker.launchImageLibraryAsync({
                mediaTypes: ['images'],
                quality: 1,
              });
              if (result.canceled || !result.assets?.length) return;
              const asset = result.assets[0];
              // 標準化為 A3 比例框架 + 合理解析度
              const normalized = await normalizeImageToA3(asset.uri);
              saveImages({
                ...floorImages,
                [detailFloor]: {
                  uri: normalized.uri,
                  ratio: A3_LANDSCAPE_RATIO,
                },
              });
              Alert.alert(
                '已套用 A3',
                '平面圖已調整為 A3 比例高解析畫布，預設顯示整圖。\n可雙指放大細看。'
              );
            } catch (e) {
              console.log('上傳平面圖失敗', e);
              Alert.alert('上傳失敗', '請再試一次');
            }
          },
        },
      ]
    );
  };

  const handleExportMap = async () => {
    if (!mapShotRef.current) {
      Alert.alert('匯出失敗', '尚未載入地圖，請稍後再試');
      return;
    }
    try {
      // width/height 指定最終輸出尺寸，react-native-view-shot 會自動縮放
      const uri = await captureRef(mapShotRef, {
        format: 'png',
        quality: 1,
        width: A3_EXPORT_W,
        height: A3_EXPORT_H,
      });
      if (!uri) {
        Alert.alert('匯出失敗', '請稍後再試');
        return;
      }
      if (Platform.OS !== 'web') {
        await MediaLibrary.saveToLibraryAsync(uri);
        Alert.alert('匯出成功', '高解析平面圖已儲存至相簿');
      }
    } catch (e) {
      console.error('exportMap error:', e);
      Alert.alert('發生錯誤', '匯出失敗，請稍後再試');
    }
  };

  const clearFloorData = () => {
    if (!detailFloor) return;
    Alert.alert(
      '重設確認',
      `確定清空「${detailFloor}」所有單元與打點？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '確定清空',
          style: 'destructive',
          onPress: () => {
            const newData = { ...floorData };
            delete newData[detailFloor];
            saveData(newData);
          },
        },
      ]
    );
  };

  const floorSummary = useCallback(
    (floorKey: string) => {
      const units = floorData[floorKey] || [];
      const count = units.length;
      if (count === 0) {
        return { count: 0, installed: 0, mapped: 0, pct: 0, empty: true, hasImage: !!floorImages[floorKey] };
      }
      const installed = units.filter((u) => u.status === 'installed').length;
      const mapped = units.filter((u) => u.x !== undefined).length;
      return {
        count,
        installed,
        mapped,
        pct: Math.round((installed / count) * 100),
        empty: false,
        hasImage: !!floorImages[floorKey],
      };
    },
    [floorData, floorImages]
  );

  const currentUnits = detailFloor ? floorData[detailFloor] || [] : [];
  const displayUnits = currentUnits.filter(
    (u) => activeDirection === '全部' || u.direction === activeDirection
  );
  const unboundUnits = currentUnits.filter((u) => u.x === undefined);
  const totalCount = currentUnits.length;
  // 已安裝計入已上樓、已到料；已上樓計入已到料
  const deliveredCount = currentUnits.filter((u) => statusAtLeast(u.status, 'delivered')).length;
  const onFloorCount = currentUnits.filter((u) => statusAtLeast(u.status, 'on_floor')).length;
  const installedCount = currentUnits.filter((u) => statusAtLeast(u.status, 'installed')).length;
  const issueCountOnFloor = currentUnits.filter((u) => u.hasIssue).length;

  /** 全案異常單元彙整（樓層清單用） */
  const allIssueItems = useMemo(() => {
    const items: { floorKey: string; unit: Unit }[] = [];
    Object.entries(floorData).forEach(([floorKey, units]) => {
      units.forEach((u) => {
        if (u.hasIssue) items.push({ floorKey, unit: u });
      });
    });
    items.sort((a, b) => {
      const ta = a.unit.issueUpdatedAt || 0;
      const tb = b.unit.issueUpdatedAt || 0;
      return tb - ta;
    });
    return items;
  }, [floorData]);

  // —— 子分頁：預埋／二次／樑下佔位 ——
  const renderPlaceholderTab = (title: string, hint: string) => (
    <View style={styles.placeholderBox}>
      <Ionicons name="construct-outline" size={48} color={AppTheme.textDim} />
      <Text style={styles.placeholderTitle}>{title}</Text>
      <Text style={styles.placeholderHint}>{hint}</Text>
    </View>
  );

  const renderFloorRow = (key: string, indented?: boolean) => {
    const s = floorSummary(key);
    const isBase = isBaseUnitFloor(key);
    return (
      <TouchableOpacity
        key={key}
        style={[
          styles.floorListRow,
          !s.empty && styles.floorListRowHasData,
          indented && styles.floorListRowIndent,
          isBase && styles.floorListRowBase,
        ]}
        onPress={() => openFloorDetail(key)}
        activeOpacity={0.75}
      >
        <View style={styles.floorListLeft}>
          <Text
            style={[
              styles.floorListTitle,
              !s.empty && { color: AppTheme.accentSoft },
              isBase && styles.floorListTitleBase,
            ]}
          >
            {key}
          </Text>
          <Text style={styles.floorListMeta}>
            {s.empty
              ? '尚未建立單元'
              : `${s.count} 片 · 安裝 ${s.pct}% · 打點 ${s.mapped}`}
          </Text>
        </View>
        <View style={styles.floorListBadges}>
          {!s.empty && (
            <View style={styles.badgeHas}>
              <Text style={styles.badgeHasText}>有資料</Text>
            </View>
          )}
          {s.hasImage && (
            <View style={styles.badgeMap}>
              <Ionicons name="image" size={12} color={AppTheme.accentSoft} />
            </View>
          )}
          {!s.empty && (
            <View style={styles.miniProgressTrack}>
              <View style={[styles.miniProgressFill, { width: `${s.pct}%` }]} />
            </View>
          )}
          <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
        </View>
      </TouchableOpacity>
    );
  };

  // —— 帷幕：樓層清單（每 10 層一組可收合；異常追蹤置頂） ——
  const renderCurtainFloorList = () => (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: bottomInset + 16, paddingTop: 8 }}
      showsVerticalScrollIndicator={false}
    >
      <Text style={styles.listIntro}>
        點選樓層進入管理 · 已有單元／平面圖會標示
      </Text>

      {/* 異常追蹤 */}
      <View style={styles.issueSectionBlock}>
        <TouchableOpacity
          style={styles.groupHeaderRow}
          onPress={() => setIssueSectionOpen((v) => !v)}
          activeOpacity={0.75}
        >
          <View style={{ flex: 1 }}>
            <Text style={styles.issueSectionTitle}>⚠ 異常追蹤</Text>
            <Text style={styles.issueSectionSub}>
              {allIssueItems.length === 0
                ? '尚無標記 · 在樓層內用「異常」印章標示'
                : `${allIssueItems.length} 件待追蹤 · 可附照片與備註`}
            </Text>
          </View>
          <View style={styles.collapseBtn}>
            <Ionicons
              name={issueSectionOpen ? 'chevron-up' : 'chevron-down'}
              size={18}
              color={AppTheme.accentSoft}
            />
            <Text style={styles.collapseBtnText}>{issueSectionOpen ? '收起' : '展開'}</Text>
          </View>
        </TouchableOpacity>
        {issueSectionOpen &&
          (allIssueItems.length === 0 ? (
            <Text style={styles.issueEmptyHint}>
              進入樓層 → 選印章「異常」→ 點單元 → 填寫類型／備註／照片
            </Text>
          ) : (
            allIssueItems.map(({ floorKey, unit }) => (
              <TouchableOpacity
                key={`${floorKey}_${unit.id}`}
                style={styles.issueCard}
                onPress={() => openIssueEditor(floorKey, unit.id)}
                activeOpacity={0.8}
              >
                <View style={{ flex: 1 }}>
                  <Text style={styles.issueCardTitle}>
                    {floorKey} · {unit.id}
                  </Text>
                  <Text style={styles.issueCardMeta}>
                    {unit.direction}向 · {STATUS_CONFIG[unit.status].label}
                    {unit.issueTags?.length ? ` · ${unit.issueTags.join('、')}` : ''}
                  </Text>
                  {!!unit.issueNote && (
                    <Text style={styles.issueCardNote} numberOfLines={2}>
                      {unit.issueNote}
                    </Text>
                  )}
                  {!!unit.issuePhotos?.length && (
                    <Text style={styles.issueCardPhotos}>
                      📷 {unit.issuePhotos.length} 張照片
                    </Text>
                  )}
                </View>
                <Ionicons name="create-outline" size={18} color={AppTheme.danger} />
              </TouchableOpacity>
            ))
          ))}
      </View>

      {FLOOR_LIST_GROUPS.map((group) => {
        const open = groupExpanded[group.title] !== false;
        return (
          <View key={group.title} style={styles.floorGroupBlock}>
            <TouchableOpacity
              style={styles.groupHeaderRow}
              onPress={() =>
                setGroupExpanded((prev) => ({
                  ...prev,
                  [group.title]: !open,
                }))
              }
              activeOpacity={0.75}
            >
              <Text style={styles.listSectionLabelInline}>{group.title}</Text>
              <View style={styles.collapseBtn}>
                <Ionicons
                  name={open ? 'chevron-up' : 'chevron-down'}
                  size={18}
                  color={AppTheme.accentSoft}
                />
                <Text style={styles.collapseBtnText}>{open ? '收起' : '展開'}</Text>
              </View>
            </TouchableOpacity>
            {open && group.keys.map((key) => renderFloorRow(key, true))}
          </View>
        );
      })}
    </ScrollView>
  );

  // —— 帷幕：樓層詳情 ——
  const renderCurtainDetail = () => {
    if (!detailFloor) return null;
    return (
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: bottomInset + 16 }}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled
        scrollEnabled={!gridPainting}
        onScrollBeginDrag={() => {
          // 一開始捲動就取消長按刷子，避免誤觸
          if (!gridPaintingRef.current) {
            clearGridTouchTimer();
            gridTouchRef.current.moved = true;
          }
        }}
      >
        <View style={styles.generatorCard}>
          <Text style={styles.cardSectionTitle}>🛠️ 區間單元快速生成 · {detailFloor}</Text>
          <View style={styles.rowLabelContainer}>
            <Text style={styles.inputLabel}>生成方向</Text>
            <View style={styles.genDirRow}>
              {DIRECTIONS.map((d) => (
                <TouchableOpacity
                  key={d}
                  style={[styles.genDirBtn, genDirection === d && styles.genDirBtnActive]}
                  onPress={() => setGenDirection(d)}
                >
                  <Text style={[styles.genDirBtnText, genDirection === d && styles.genDirBtnTextActive]}>
                    {d}向
                  </Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <View style={{ marginTop: 12 }}>
            <Text style={styles.inputLabel}>編號前綴</Text>
            <TextInput
              style={styles.textInput}
              value={genPrefix}
              onChangeText={setGenPrefix}
              placeholder={
                detailFloor && isBaseUnitFloor(detailFloor)
                  ? '例如: TC1-S5-（將自動加 U）'
                  : '例如: TC1-W12-'
              }
              placeholderTextColor={AppTheme.textMuted}
              autoCapitalize="characters"
            />
            {detailFloor && isBaseUnitFloor(detailFloor) && (
              <Text style={styles.baseUnitIdHint}>起底單元編號自動加後綴 U，例 TC1-S5-08U</Text>
            )}
          </View>
          <View style={styles.rangeControls}>
            {/* 起始 */}
            <View style={styles.rangeControlBlock}>
              <View style={styles.rangeControlHeader}>
                <Text style={styles.inputLabel}>起始編號</Text>
                <Text style={styles.rangeBoundHint}>
                  {GEN_NUM_MIN}~{GEN_NUM_MAX}
                </Text>
              </View>
              <View style={styles.rangeStepperRow}>
                <TouchableOpacity
                  style={[styles.rangeStepBtn, genStartNum <= GEN_NUM_MIN && styles.rangeStepBtnDisabled]}
                  onPress={() => setGenStartNum(genStartNum - 1)}
                  disabled={genStartNum <= GEN_NUM_MIN}
                  hitSlop={6}
                >
                  <Text style={styles.rangeStepBtnText}>−1</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.rangeNumInput}
                  value={genStart}
                  onChangeText={(t) => {
                    const digits = t.replace(/[^\d]/g, '');
                    setGenStart(digits);
                  }}
                  onBlur={() => setGenStartNum(parseGenNumInput(genStart))}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  maxLength={2}
                  placeholderTextColor={AppTheme.textMuted}
                />
                <TouchableOpacity
                  style={[styles.rangeStepBtn, genStartNum >= GEN_NUM_MAX && styles.rangeStepBtnDisabled]}
                  onPress={() => setGenStartNum(genStartNum + 1)}
                  disabled={genStartNum >= GEN_NUM_MAX}
                  hitSlop={6}
                >
                  <Text style={styles.rangeStepBtnText}>+1</Text>
                </TouchableOpacity>
              </View>
              <Slider
                style={styles.rangeSlider}
                minimumValue={GEN_NUM_MIN}
                maximumValue={GEN_NUM_MAX}
                step={1}
                value={genStartNum}
                onValueChange={(v) => setGenStartNum(v)}
                minimumTrackTintColor={AppTheme.accentSoft}
                maximumTrackTintColor={AppTheme.border}
                thumbTintColor={AppTheme.accentSoft}
              />
            </View>

            {/* 結束 */}
            <View style={styles.rangeControlBlock}>
              <View style={styles.rangeControlHeader}>
                <Text style={styles.inputLabel}>結束編號</Text>
                <Text style={styles.rangePreviewCount}>
                  共 {Math.max(0, genEndNum - genStartNum + 1)} 片
                </Text>
              </View>
              <View style={styles.rangeStepperRow}>
                <TouchableOpacity
                  style={[styles.rangeStepBtn, genEndNum <= GEN_NUM_MIN && styles.rangeStepBtnDisabled]}
                  onPress={() => setGenEndNum(genEndNum - 1)}
                  disabled={genEndNum <= GEN_NUM_MIN}
                  hitSlop={6}
                >
                  <Text style={styles.rangeStepBtnText}>−1</Text>
                </TouchableOpacity>
                <TextInput
                  style={styles.rangeNumInput}
                  value={genEnd}
                  onChangeText={(t) => {
                    const digits = t.replace(/[^\d]/g, '');
                    setGenEnd(digits);
                  }}
                  onBlur={() => setGenEndNum(parseGenNumInput(genEnd))}
                  keyboardType="number-pad"
                  selectTextOnFocus
                  maxLength={2}
                  placeholderTextColor={AppTheme.textMuted}
                />
                <TouchableOpacity
                  style={[styles.rangeStepBtn, genEndNum >= GEN_NUM_MAX && styles.rangeStepBtnDisabled]}
                  onPress={() => setGenEndNum(genEndNum + 1)}
                  disabled={genEndNum >= GEN_NUM_MAX}
                  hitSlop={6}
                >
                  <Text style={styles.rangeStepBtnText}>+1</Text>
                </TouchableOpacity>
              </View>
              <Slider
                style={styles.rangeSlider}
                minimumValue={GEN_NUM_MIN}
                maximumValue={GEN_NUM_MAX}
                step={1}
                value={genEndNum}
                onValueChange={(v) => setGenEndNum(v)}
                minimumTrackTintColor={AppTheme.accent}
                maximumTrackTintColor={AppTheme.border}
                thumbTintColor={AppTheme.accent}
              />
            </View>

            {!!genPrefix.trim() && (
              <Text style={styles.rangeIdPreview} numberOfLines={1}>
                預覽{' '}
                {genPrefix.trim()}
                {String(genStartNum).padStart(2, '0')}
                {detailFloor && isBaseUnitFloor(detailFloor) ? 'U' : ''}
                {' ~ '}
                {genPrefix.trim()}
                {String(genEndNum).padStart(2, '0')}
                {detailFloor && isBaseUnitFloor(detailFloor) ? 'U' : ''}
              </Text>
            )}
          </View>
          <TouchableOpacity style={styles.generateBtn} onPress={handleGenerateUnits}>
            <Ionicons name="flash-outline" size={16} color={AppTheme.white} />
            <Text style={styles.generateBtnText}>
              {detailFloor && isBaseUnitFloor(detailFloor)
                ? '生成該方向起底單元（+U）'
                : '生成該方向單元'}
            </Text>
          </TouchableOpacity>
        </View>

        {totalCount === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="layers-outline" size={48} color={AppTheme.textDim} />
            <Text style={styles.emptyText}>此樓層尚未生成單元</Text>
            <Text style={styles.emptySubText}>請上方指定方向與起訖後生成</Text>
          </View>
        ) : (
          <>
            <View style={styles.statsCard}>
              <View style={styles.statsRow}>
                <View style={styles.statItem}>
                  <Text style={styles.statValue}>{totalCount}</Text>
                  <Text style={styles.statLabel}>總片數</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: STATUS_CONFIG.delivered.color }]}>
                    {deliveredCount}
                  </Text>
                  <Text style={styles.statLabel}>已到料</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: STATUS_CONFIG.on_floor.color }]}>
                    {onFloorCount}
                  </Text>
                  <Text style={styles.statLabel}>已上樓</Text>
                </View>
                <View style={styles.statDivider} />
                <View style={styles.statItem}>
                  <Text style={[styles.statValue, { color: STATUS_CONFIG.installed.color }]}>
                    {installedCount}
                  </Text>
                  <Text style={styles.statLabel}>已安裝</Text>
                </View>
              </View>
              {issueCountOnFloor > 0 && (
                <Text style={styles.issueStatLine}>
                  ⚠ 本樓異常 {issueCountOnFloor} 片（不影響上方進度色）
                </Text>
              )}
              <View style={styles.progressTrack}>
                <View
                  style={[
                    styles.progressFill,
                    { width: `${totalCount > 0 ? (installedCount / totalCount) * 100 : 0}%` },
                  ]}
                />
              </View>
            </View>

            <View style={styles.quickActionContainer}>
              <Text style={styles.sectionTitle}>
                快速印章（狀態會改色；「異常」只加標記不覆蓋狀態）
              </Text>
              {!!activeAction && (
                <Text style={styles.stampPaintHint}>
                  輕點標記一樘 · 長按後滑動可連續多樘 · 可正常上下捲動
                  {activeAction === 'issue' ? '（異常只標記不開編輯）' : ''}
                </Text>
              )}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                <TouchableOpacity
                  style={[styles.actionBtn, activeAction === null && styles.actionBtnActive]}
                  onPress={() => setActiveAction(null)}
                >
                  <Text style={[styles.actionBtnText, activeAction === null && { color: AppTheme.white }]}>
                    關閉印章
                  </Text>
                </TouchableOpacity>
                {(Object.keys(STATUS_CONFIG) as UnitStatus[]).map((status) => {
                  const isActive = activeAction === status;
                  const cfg = STATUS_CONFIG[status];
                  return (
                    <TouchableOpacity
                      key={status}
                      style={[
                        styles.actionBtn,
                        { borderColor: cfg.color },
                        isActive && { backgroundColor: cfg.color },
                      ]}
                      onPress={() => setActiveAction(isActive ? null : status)}
                    >
                      <Ionicons name={cfg.icon} size={14} color={isActive ? AppTheme.white : cfg.color} />
                      <Text style={[styles.actionBtnText, { color: isActive ? AppTheme.white : cfg.color }]}>
                        {cfg.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
                <TouchableOpacity
                  style={[
                    styles.actionBtn,
                    styles.issueStampBtn,
                    activeAction === 'issue' && styles.issueStampBtnActive,
                  ]}
                  onPress={() => setActiveAction(activeAction === 'issue' ? null : 'issue')}
                >
                  <Ionicons
                    name="warning"
                    size={14}
                    color={activeAction === 'issue' ? AppTheme.white : AppTheme.danger}
                  />
                  <Text
                    style={[
                      styles.actionBtnText,
                      { color: activeAction === 'issue' ? AppTheme.white : AppTheme.danger },
                    ]}
                  >
                    異常
                  </Text>
                </TouchableOpacity>
              </ScrollView>
            </View>

            <View style={styles.viewModeToggleRow}>
              <TouchableOpacity
                style={[styles.viewModeBtn, viewMode === 'grid' && styles.viewModeBtnActive]}
                onPress={() => setViewMode('grid')}
              >
                <Ionicons name="grid" size={16} color={viewMode === 'grid' ? AppTheme.white : AppTheme.textSecondary} />
                <Text style={[styles.viewModeBtnText, viewMode === 'grid' && { color: AppTheme.white }]}>
                  網格清單
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.viewModeBtn, viewMode === 'map' && styles.viewModeBtnActive]}
                onPress={() => setViewMode('map')}
              >
                <Ionicons name="map" size={16} color={viewMode === 'map' ? AppTheme.white : AppTheme.textSecondary} />
                <Text style={[styles.viewModeBtnText, viewMode === 'map' && { color: AppTheme.white }]}>
                  圖面打點
                </Text>
              </TouchableOpacity>
            </View>

            {viewMode === 'grid' && (
              <>
                <View style={styles.directionTabs}>
                  {(['全部', ...DIRECTIONS] as const).map((dir) => (
                    <TouchableOpacity
                      key={dir}
                      style={[styles.dirTab, activeDirection === dir && styles.dirTabActive]}
                      onPress={() => setActiveDirection(dir)}
                    >
                      <Text
                        style={[styles.dirTabText, activeDirection === dir && styles.dirTabTextActive]}
                      >
                        {dir === '全部' ? '全部' : `${dir}向`}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <View
                  ref={gridViewRef}
                  collapsable={false}
                  style={styles.gridContainer}
                  // 只有「長按進入刷子後」才搶手勢；平時交給 ScrollView 捲動
                  onStartShouldSetResponder={() => gridPaintingRef.current}
                  onMoveShouldSetResponder={() => gridPaintingRef.current}
                  onResponderTerminationRequest={() => !gridPaintingRef.current}
                  onResponderMove={onGridPaintMove}
                  onResponderRelease={endGridPaint}
                  onResponderTerminate={endGridPaint}
                  onTouchStart={onGridTouchStart}
                  onTouchMove={onGridTouchMove}
                  onTouchEnd={onGridTouchEnd}
                  onTouchCancel={endGridPaint}
                >
                  {(() => {
                    displayUnitIdsRef.current = new Set(displayUnits.map((u) => u.id));
                    for (const id of [...cellLayoutsRef.current.keys()]) {
                      if (!displayUnitIdsRef.current.has(id)) cellLayoutsRef.current.delete(id);
                    }
                    return null;
                  })()}
                  {displayUnits.map((unit) => {
                    const realIndex = currentUnits.findIndex((u) => u.id === unit.id);
                    const cfg = STATUS_CONFIG[unit.status];
                    const stampMode = !!activeAction;
                    return (
                      <View
                        key={unit.id}
                        collapsable={false}
                        // 印章模式：觸控交給外層網格，才能區分捲動／輕點／長按刷
                        pointerEvents={stampMode ? 'none' : 'auto'}
                        style={[
                          styles.unitBox,
                          { backgroundColor: cfg.color },
                          unit.hasIssue && styles.unitBoxIssue,
                          stampMode &&
                            (activeAction as string) !== 'issue' &&
                            (activeAction as string) !== 'remove_issue' &&
                            unit.status === activeAction &&
                            styles.unitBoxStampMatch,
                        ]}
                        onLayout={(e) => {
                          const { x, y, width, height } = e.nativeEvent.layout;
                          if (width > 0 && height > 0) {
                            cellLayoutsRef.current.set(unit.id, {
                              x,
                              y,
                              w: width,
                              h: height,
                            });
                          }
                        }}
                        {...(!stampMode
                          ? {
                              onStartShouldSetResponder: () => true,
                              onResponderRelease: () => handleUnitPress(realIndex, unit),
                            }
                          : {})}
                      >
                        {unit.hasIssue && (
                          <View style={styles.unitIssueBadge}>
                            <Text style={styles.unitIssueBadgeText}>異</Text>
                          </View>
                        )}
                        <View style={styles.unitBoxInner} pointerEvents="none">
                          <Text
                            style={[styles.unitBoxDir, { color: cfg.textColor }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.5}
                            allowFontScaling={false}
                          >
                            {DIR_LETTER[unit.direction]}
                          </Text>
                          <Text
                            style={[styles.unitBoxText, { color: cfg.textColor }]}
                            numberOfLines={1}
                            adjustsFontSizeToFit
                            minimumFontScale={0.45}
                            allowFontScaling={false}
                          >
                            {unit.num}
                          </Text>
                        </View>
                      </View>
                    );
                  })}
                </View>
              </>
            )}

            {viewMode === 'map' && (
              <View style={styles.mapSectionContainer}>
                <View style={styles.bindingPanel}>
                  <Text style={styles.sectionTitle}>
                    尚未打點 · 已選：
                    {(() => {
                      const u = currentUnits.find((x) => x.id === bindingUnitId);
                      return u ? unitShortLabel(u) : '無';
                    })()}
                  </Text>
                  {unboundUnits.length > 0 ? (
                    <ScrollView
                      horizontal
                      showsHorizontalScrollIndicator={false}
                      contentContainerStyle={{ gap: 6, paddingVertical: 8 }}
                    >
                      {unboundUnits.map((u) => (
                        <TouchableOpacity
                          key={u.id}
                          style={[
                            styles.unboundChip,
                            bindingUnitId === u.id && styles.unboundChipActive,
                          ]}
                          onPress={() =>
                            setBindingUnitId(bindingUnitId === u.id ? null : u.id)
                          }
                        >
                          <Text
                            style={[
                              styles.unboundChipText,
                              bindingUnitId === u.id && { color: AppTheme.white },
                            ]}
                          >
                            {unitShortLabel(u)}
                          </Text>
                        </TouchableOpacity>
                      ))}
                    </ScrollView>
                  ) : (
                    <Text style={styles.emptySubText}>本樓層單元皆已打點</Text>
                  )}
                </View>

                {/* 打點工具：復原／清除 */}
                <View style={styles.pinToolRow}>
                  <TouchableOpacity
                    style={[styles.pinToolBtn, !canPinUndo && styles.pinToolBtnDisabled]}
                    onPress={handlePinUndo}
                    disabled={!canPinUndo}
                  >
                    <Ionicons
                      name="arrow-undo"
                      size={16}
                      color={canPinUndo ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                    <Text
                      style={[styles.pinToolBtnText, !canPinUndo && { color: AppTheme.textDim }]}
                    >
                      復原上一步
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={[styles.pinToolBtn, styles.pinToolBtnDanger]}
                    onPress={clearAllPins}
                  >
                    <Ionicons name="trash-outline" size={16} color={AppTheme.danger} />
                    <Text style={[styles.pinToolBtnText, { color: AppTheme.danger }]}>
                      清除全部打點
                    </Text>
                  </TouchableOpacity>
                </View>

                {/* 自動佈點（A3 大圖橢圓） */}
                <TouchableOpacity
                  style={styles.autoLayoutBtn}
                  onPress={handleAutoLayoutEllipse}
                  activeOpacity={0.85}
                >
                  <Ionicons name="ellipse-outline" size={22} color={AppTheme.inset} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.autoLayoutTitle}>自動佈點 · A3 橢圓</Text>
                    <Text style={styles.autoLayoutSub}>
                      單環 · 東小號偏南 · 西大號偏南 · 東西少量時靠南收合
                    </Text>
                  </View>
                  <Ionicons name="flash" size={18} color={AppTheme.inset} />
                </TouchableOpacity>

                {/* AI 微調輸入框 */}
                <View style={styles.aiFineTuneContainer}>
                  <TextInput
                    style={styles.aiFineTuneInput}
                    placeholder="輸入 AI 微調指令 (如：新增東向單元E1~E5)"
                    placeholderTextColor={AppTheme.textDim}
                    value={aiPrompt}
                    onChangeText={setAiPrompt}
                    editable={!isAILoading}
                    returnKeyType="send"
                    onSubmitEditing={handleAIFineTune}
                  />
                  <TouchableOpacity
                    style={[styles.aiFineTuneBtn, isAILoading && { opacity: 0.5 }]}
                    onPress={handleAIFineTune}
                    disabled={isAILoading || !aiPrompt.trim()}
                  >
                    {isAILoading ? (
                      <ActivityIndicator size="small" color={AppTheme.white} />
                    ) : (
                      <Ionicons name="sparkles" size={18} color={AppTheme.white} />
                    )}
                  </TouchableOpacity>
                </View>

                {!floorImages[detailFloor] ? (
                  <View style={styles.uploadMapContainer}>
                    <Ionicons name="image-outline" size={48} color={AppTheme.textDim} />
                    <Text style={styles.emptyText}>尚未設定平面圖</Text>
                    <TouchableOpacity style={styles.uploadMapBtn} onPress={handleAutoLayoutEllipse}>
                      <Text style={styles.uploadMapBtnText}>自動佈點（A3 空白橢圓）</Text>
                    </TouchableOpacity>
                    
                    <TouchableOpacity
                      style={[styles.uploadMapBtn, { backgroundColor: AppTheme.status.installed, marginTop: 10 }]}
                      onPress={handleAIUploadAndExtract}
                    >
                      <Text style={styles.uploadMapBtnText}>✨ AI 讀圖並自動建檔（需設定 API Key）</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      style={[styles.uploadMapBtn, { backgroundColor: AppTheme.border, marginTop: 10 }]}
                      onPress={pickFloorImage}
                    >
                      <Text style={styles.uploadMapBtnText}>上傳實景平面圖（PNG／JPG）</Text>
                    </TouchableOpacity>
                    <TouchableOpacity style={{ marginTop: 12 }} onPress={ensureBlankA3}>
                      <Text style={{ color: AppTheme.accentSoft, fontWeight: '700', fontSize: 13 }}>
                        僅建立 A3 空白大圖（稍後手動打點）
                      </Text>
                    </TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ flex: 1, minHeight: MAP_CANVAS_H }}>
                    {/* 工具列：換圖 | 重排橢圓 | 輸出 */}
                    <View style={styles.mapActionRow}>
                      <TouchableOpacity style={styles.changeMapBtn} onPress={pickFloorImage}>
                        <Ionicons name="refresh-outline" size={14} color={AppTheme.textSecondary} />
                        <Text style={styles.changeMapBtnText}>換圖</Text>
                      </TouchableOpacity>
                      <TouchableOpacity style={styles.changeMapBtn} onPress={handleAutoLayoutEllipse}>
                        <Ionicons name="ellipse-outline" size={14} color={AppTheme.accentSoft} />
                        <Text style={[styles.changeMapBtnText, { color: AppTheme.accentSoft }]}>重排橢圓</Text>
                      </TouchableOpacity>
                      <View style={{ flex: 1 }} />
                      <TouchableOpacity style={styles.exportMapBtn} onPress={handleExportMap}>
                        <Ionicons name="share-outline" size={14} color={AppTheme.white} />
                        <Text style={styles.exportMapBtnText}>輸出</Text>
                      </TouchableOpacity>
                    </View>

                    {/* 點位大小拉桿 */}
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginHorizontal: 16, marginBottom: 12 }}>
                      <Text style={{ fontSize: 13, color: AppTheme.textSecondary, marginRight: 8, fontWeight: '600' }}>點位大小</Text>
                      <Text style={{ fontSize: 14, color: AppTheme.accentSoft, marginRight: 12, fontWeight: '700', width: 20 }}>{Math.round(pinSize)}</Text>
                      <Slider
                        style={{ flex: 1, height: 30 }}
                        minimumValue={3}
                        maximumValue={20}
                        step={1}
                        value={pinSize}
                        onValueChange={setPinSize}
                        minimumTrackTintColor={AppTheme.accentSoft}
                        maximumTrackTintColor="#f0e6dd"
                        thumbTintColor={AppTheme.accentSoft}
                      />
                    </View>

                    {/* 手勢畫布 */}
                    <GestureHandlerRootView style={{ flex: 1, overflow: 'hidden', backgroundColor: '#e8ddd3', borderRadius: 12, marginHorizontal: 16, marginBottom: 16, justifyContent: 'center', alignItems: 'center' }}>
                      <GestureDetector gesture={mapComposed}>
                        <Animated.View style={[{ width: mapBaseW, height: mapBaseH, backgroundColor: AppTheme.white }, mapAnimStyle]}>
                          <ViewShot ref={mapShotRef} options={{ format: 'png', quality: 1, ...(Platform.OS === 'ios' ? { useRenderInContext: true } : {}) }} style={{ width: mapBaseW, height: mapBaseH }}>
                            <PlanSurface uri={floorImages[detailFloor].uri} width={mapBaseW} height={mapBaseH} floorTitle={`C1-${detailFloor}`} />
                            {currentUnits.filter((u) => u.x !== undefined).map((u) => {
                              return (
                                <DraggablePin
                                  key={u.id}
                                  unit={u}
                                  pin={pinMetrics(pinSize)}
                                  baseW={mapBaseW}
                                  baseH={mapBaseH}
                                  scale={mapScale}
                                  onMove={(id, x, y) => movePinAt(id, x, y)}
                                  onPress={handleMapPinPress}
                                  onDragActiveChange={handleMapPinDragActive}
                                />
                              );
                            })}

                            {/* ── 圖例（匯出圖面正中央） ── */}
                            {(() => {
                              const fs = Math.max(8, Math.min(20, mapBaseW * 0.016));
                              const pillH = Math.max(12, Math.min(24, mapBaseW * 0.022));
                              const pillW = Math.max(36, Math.min(60, mapBaseW * 0.055));
                              const gap = Math.max(4, mapBaseW * 0.008);
                              const pad = Math.max(8, mapBaseW * 0.016);
                              const borderR = pillH * 0.35;
                              return (
                                <View
                                  style={{
                                    position: 'absolute',
                                    left: 0,
                                    right: 0,
                                    top: 0,
                                    bottom: 0,
                                    justifyContent: 'center',
                                    alignItems: 'center',
                                  }}
                                  pointerEvents="none"
                                >
                                  <View
                                    style={{
                                      backgroundColor: 'rgba(255,255,255,0.88)',
                                      borderRadius: Math.max(6, mapBaseW * 0.01),
                                      borderWidth: 1,
                                      borderColor: 'rgba(0,0,0,0.12)',
                                      padding: pad * 1.2,
                                      minWidth: mapBaseW * 0.18,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: fs * 0.85,
                                        fontWeight: '700',
                                        color: AppTheme.textMuted,
                                        letterSpacing: 0.5,
                                        marginBottom: gap * 0.8,
                                        textAlign: 'center',
                                      }}
                                      allowFontScaling={false}
                                    >
                                      圖例 LEGEND
                                    </Text>
                                    {(Object.entries(STATUS_CONFIG) as [UnitStatus, typeof STATUS_CONFIG[UnitStatus]][]).map(
                                      ([key, cfg]) => (
                                        <View key={key} style={{ flexDirection: 'row', alignItems: 'center', marginBottom: gap * 0.6 }}>
                                          <View style={{ width: pillW, height: pillH, borderRadius: borderR, backgroundColor: cfg.color, justifyContent: 'center', alignItems: 'center', marginRight: gap * 1.5 }}>
                                            <Text style={{ color: cfg.textColor, fontSize: fs * 0.7, fontWeight: '700' }} allowFontScaling={false}>{cfg.label.slice(1)}</Text>
                                          </View>
                                          <Text style={{ fontSize: fs, color: AppTheme.textDim, fontWeight: '500' }} allowFontScaling={false}>{cfg.label}</Text>
                                        </View>
                                      )
                                    )}
                                  </View>
                                </View>
                              );
                            })()}
                          </ViewShot>
                        </Animated.View>
                      </GestureDetector>
                      <TouchableOpacity style={{ position: 'absolute', right: 12, top: 12, backgroundColor: 'rgba(255,255,255,0.8)', padding: 8, borderRadius: 20 }} onPress={resetMapView} hitSlop={8}>
                        <Ionicons name="scan-outline" size={20} color={AppTheme.accentSoft} />
                      </TouchableOpacity>
                      <Text style={{ position: 'absolute', bottom: 12, alignSelf: 'center', backgroundColor: 'rgba(255,255,255,0.85)', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, fontSize: 11, color: '#665', overflow: 'hidden' }}>雙指縮放 · 空白處平移 · 點擊打點 · 拖曳點位移動</Text>
                    </GestureHandlerRootView>
                  </View>

                )}
              </View>

            )}

            <View style={{ alignItems: 'center', marginTop: 28, marginBottom: 24 }}>
              <TouchableOpacity onPress={clearFloorData}>
                <Text style={{ color: AppTheme.danger, fontWeight: '600', fontSize: 14 }}>
                  ⚠️ 清空本樓層單元
                </Text>
              </TouchableOpacity>
            </View>
          </>
        )}
      </ScrollView>
    );
  };

  const navTitle =
    materialTab === 'curtain'
      ? detailFloor
        ? detailFloor
        : '帷幕單元'
      : MATERIAL_TABS.find((t) => t.id === materialTab)?.label || '材料管控';

  return (
    <IosScreen>
      <IosNavBar
        title={navTitle}
        subtitle={
          materialTab === 'curtain' && !detailFloor
            ? '選擇樓層管理單元與平面圖'
            : materialTab === 'curtain' && detailFloor
              ? '網格清單／圖面打點'
              : '材料控管子模組'
        }
        leftExtra={
          materialTab === 'curtain' && detailFloor ? (
            <IosNavIconButton accessibilityLabel="回樓層清單" onPress={backToFloorList}>
              <Ionicons name="chevron-back" size={24} color={AppTheme.accentSoft} />
            </IosNavIconButton>
          ) : undefined
        }
      >
        {/* 四大子分頁（詳情中仍可切換，會離開詳情） */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.tabBar}
        >
          {MATERIAL_TABS.map((tab) => {
            const active = materialTab === tab.id;
            return (
              <TouchableOpacity
                key={tab.id}
                style={[styles.tabChip, active && styles.tabChipActive]}
                onPress={() => {
                  setMaterialTab(tab.id);
                  if (tab.id !== 'curtain') setDetailFloor(null);
                }}
              >
                <Ionicons
                  name={tab.icon}
                  size={14}
                  color={active ? AppTheme.inset : AppTheme.textSecondary}
                />
                <Text style={[styles.tabChipText, active && styles.tabChipTextActive]}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </IosNavBar>

      {materialTab === 'curtain' && !detailFloor && renderCurtainFloorList()}
      {materialTab === 'curtain' && detailFloor && renderCurtainDetail()}
      {materialTab === 'embed' &&
        renderPlaceholderTab('預埋件', '預埋件進度管控將在此管理（規劃中）')}
      {materialTab === 'secondary' &&
        renderPlaceholderTab('二次件', '二次件進度管控將在此管理（規劃中）')}
      {materialTab === 'beam' &&
        renderPlaceholderTab('樑下件', '樑下件進度管控將在此管理（規劃中）')}


      {/* 異常回報編輯 */}
      <Modal
        visible={!!issueModal}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (issuePhotoPreviewUri) {
            setIssuePhotoPreviewUri(null);
            return;
          }
          Keyboard.dismiss();
          setIssueModal(null);
        }}
      >
        <View style={styles.issueModalKav}>
          <KeyboardAvoidingView
            style={styles.issueModalKav}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            keyboardVerticalOffset={Platform.OS === 'ios' ? 8 : 0}
          >
            <View style={styles.issueModalOverlay}>
              {/* 點擊上方遮罩：先收鍵盤，再關閉 */}
              <Pressable
                style={styles.issueModalDismissArea}
                onPress={() => {
                  Keyboard.dismiss();
                  setIssuePhotoPreviewUri(null);
                  setIssueModal(null);
                }}
              />
              <View style={[styles.issueModalCard, { paddingBottom: Math.max(bottomInset, 16) }]}>
                <View style={styles.issueModalHeader}>
                  <Text style={styles.issueModalTitle}>異常回報</Text>
                  <TouchableOpacity
                    onPress={() => {
                      Keyboard.dismiss();
                      setIssuePhotoPreviewUri(null);
                      setIssueModal(null);
                    }}
                    hitSlop={8}
                  >
                    <Ionicons name="close" size={24} color={AppTheme.textSecondary} />
                  </TouchableOpacity>
                </View>
                {issueModal && (
                  <>
                    <ScrollView
                      style={styles.issueModalScroll}
                      contentContainerStyle={styles.issueModalScrollContent}
                      keyboardShouldPersistTaps="handled"
                      keyboardDismissMode="on-drag"
                      showsVerticalScrollIndicator={false}
                      bounces={false}
                    >
                      <Text style={styles.issueModalUnit}>
                        {issueModal.floorKey} · {issueModal.unitId}
                      </Text>
                      <TouchableOpacity
                        style={styles.issueCopyBtn}
                        onPress={copyIssueTextInfo}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="copy-outline" size={16} color={AppTheme.inset} />
                        <Text style={styles.issueCopyBtnText}>複製文字資訊</Text>
                      </TouchableOpacity>
                      <Text style={styles.issueModalLabel}>問題類型（可多選）</Text>
                      <View style={styles.issueTagRow}>
                        {ISSUE_TAG_OPTIONS.map((tag) => {
                          const on = issueDraftTags.includes(tag);
                          return (
                            <TouchableOpacity
                              key={tag}
                              style={[styles.issueTagChip, on && styles.issueTagChipOn]}
                              onPress={() =>
                                setIssueDraftTags((prev) =>
                                  on ? prev.filter((t) => t !== tag) : [...prev, tag]
                                )
                              }
                            >
                              <Text style={[styles.issueTagText, on && styles.issueTagTextOn]}>
                                {tag}
                              </Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={styles.issueModalLabel}>備註說明</Text>
                      <TextInput
                        style={styles.issueNoteInput}
                        value={issueDraftNote}
                        onChangeText={setIssueDraftNote}
                        placeholder="例：南側玻璃裂縫約 15cm，待更換…"
                        placeholderTextColor={AppTheme.textMuted}
                        multiline
                        textAlignVertical="top"
                        blurOnSubmit={false}
                        returnKeyType="default"
                      />
                      <TouchableOpacity
                        style={styles.issueKeyboardDismissBtn}
                        onPress={() => Keyboard.dismiss()}
                        hitSlop={6}
                      >
                        <Ionicons name="chevron-down" size={16} color={AppTheme.accentSoft} />
                        <Text style={styles.issueKeyboardDismissText}>收起鍵盤</Text>
                      </TouchableOpacity>
                      <Text style={styles.issueModalLabel}>照片（點縮圖可放大）</Text>
                      <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        style={{ marginBottom: 12 }}
                        contentContainerStyle={{ paddingRight: 4 }}
                        keyboardShouldPersistTaps="always"
                        nestedScrollEnabled
                      >
                        <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
                          {issueDraftPhotos.map((uri) => (
                            <View key={uri} style={styles.issuePhotoCard}>
                              <Pressable
                                style={styles.issuePhotoPress}
                                onPress={() => openIssuePhotoPreview(uri)}
                                accessibilityRole="imagebutton"
                                accessibilityLabel="放大檢視照片"
                              >
                                <Image source={{ uri }} style={styles.issuePhoto} />
                                <View style={styles.issuePhotoZoomHint} pointerEvents="none">
                                  <Ionicons name="expand-outline" size={14} color={AppTheme.white} />
                                </View>
                              </Pressable>
                              <View style={styles.issuePhotoBtnRow}>
                                <TouchableOpacity
                                  style={styles.issuePhotoActionBtn}
                                  onPress={() => downloadIssuePhoto(uri)}
                                  disabled={issuePhotoSaving}
                                  accessibilityLabel="下載照片"
                                >
                                  <Ionicons name="download-outline" size={15} color={AppTheme.accentSoft} />
                                  <Text style={styles.issuePhotoActionBtnText}>下載</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                  style={[styles.issuePhotoActionBtn, styles.issuePhotoDelBtn]}
                                  onPress={() => removeIssuePhoto(uri)}
                                  accessibilityLabel="刪除照片"
                                >
                                  <Ionicons name="trash-outline" size={15} color={AppTheme.dangerBright} />
                                  <Text style={[styles.issuePhotoActionBtnText, { color: AppTheme.dangerBright }]}>
                                    刪除
                                  </Text>
                                </TouchableOpacity>
                              </View>
                            </View>
                          ))}
                          <TouchableOpacity style={styles.issuePhotoAdd} onPress={addIssuePhoto}>
                            <Ionicons name="camera-outline" size={28} color={AppTheme.accentSoft} />
                            <Text style={styles.issuePhotoAddText}>加照片</Text>
                          </TouchableOpacity>
                        </View>
                      </ScrollView>
                    </ScrollView>
                    <View style={styles.issueModalActions}>
                      <TouchableOpacity
                        style={styles.issueClearBtn}
                        onPress={() => {
                          Keyboard.dismiss();
                          clearIssueFlag();
                        }}
                      >
                        <Text style={styles.issueClearBtnText}>解除異常</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={styles.issueSaveBtn}
                        onPress={() => {
                          Keyboard.dismiss();
                          saveIssueEditor();
                        }}
                      >
                        <Text style={styles.issueSaveBtnText}>儲存</Text>
                      </TouchableOpacity>
                    </View>
                  </>
                )}
              </View>
            </View>
          </KeyboardAvoidingView>

          {/* 同 Modal 內全螢幕覆蓋預覽（避免第二個 Modal 被擋住） */}
          {!!issuePhotoPreviewUri && (
            <View style={styles.issuePhotoPreviewRoot} pointerEvents="box-none">
              <View
                style={[
                  styles.issuePhotoPreviewTop,
                  { paddingTop: Math.max(safeInsets.top, 12) },
                ]}
              >
                <TouchableOpacity
                  style={styles.issuePhotoPreviewTopBtn}
                  onPress={() => setIssuePhotoPreviewUri(null)}
                  hitSlop={8}
                >
                  <Ionicons name="close" size={22} color={AppTheme.text} />
                  <Text style={styles.issuePhotoPreviewTopBtnText}>關閉</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[
                    styles.issuePhotoPreviewTopBtn,
                    styles.issuePhotoPreviewDlBtn,
                    issuePhotoSaving && { opacity: 0.5 },
                  ]}
                  onPress={() => {
                    if (issuePhotoPreviewUri) downloadIssuePhoto(issuePhotoPreviewUri);
                  }}
                  disabled={issuePhotoSaving || !issuePhotoPreviewUri}
                  hitSlop={8}
                >
                  <Ionicons name="download-outline" size={20} color={AppTheme.inset} />
                  <Text style={styles.issuePhotoPreviewDlBtnText}>
                    {issuePhotoSaving ? '下載中…' : '下載到相簿'}
                  </Text>
                </TouchableOpacity>
              </View>
              <Pressable
                style={styles.issuePhotoPreviewBody}
                onPress={() => setIssuePhotoPreviewUri(null)}
              >
                <Image
                  source={{ uri: issuePhotoPreviewUri }}
                  style={styles.issuePhotoPreviewImg}
                  resizeMode="contain"
                />
              </Pressable>
              <View
                style={[
                  styles.issuePhotoPreviewBottom,
                  { paddingBottom: Math.max(safeInsets.bottom, bottomInset, 12) },
                ]}
              >
                <TouchableOpacity
                  style={styles.issuePhotoPreviewTrash}
                  onPress={() => {
                    if (issuePhotoPreviewUri) removeIssuePhoto(issuePhotoPreviewUri);
                  }}
                >
                  <Ionicons name="trash-outline" size={18} color={AppTheme.dangerBright} />
                  <Text style={styles.issuePhotoPreviewTrashText}>刪除此照片</Text>
                </TouchableOpacity>
                <Text style={styles.issuePhotoPreviewHint}>點空白處關閉</Text>
              </View>
            </View>
          )}
        </View>
      </Modal>

    </IosScreen>
  );
}

const styles = StyleSheet.create({
  aiFineTuneContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 16,
    marginBottom: 16,
    backgroundColor: AppTheme.white,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    padding: 4,
  },
  aiFineTuneInput: {
    flex: 1,
    height: 40,
    paddingHorizontal: 12,
    fontSize: 14,
    color: AppTheme.text,
  },
  aiFineTuneBtn: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: AppTheme.status.installed,
    justifyContent: 'center',
    alignItems: 'center',
  },
  tabBar: {
    flexDirection: 'row',
    gap: 8,
    paddingHorizontal: 12,
    paddingBottom: 10,
  },
  tabChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  tabChipActive: {
    backgroundColor: AppTheme.accentSoft,
    borderColor: AppTheme.accentSoft,
  },
  tabChipText: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  tabChipTextActive: { color: AppTheme.inset },

  listIntro: {
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  listSectionLabel: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '800',
    paddingHorizontal: 16,
    marginBottom: 8,
    marginTop: 4,
    letterSpacing: 0.3,
  },
  listSectionLabelInline: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  groupHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    marginBottom: 4,
  },
  collapseBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  collapseBtnText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  floorGroupBlock: {
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(74,56,44,0.6)',
  },
  issueSectionBlock: {
    marginHorizontal: 12,
    marginBottom: 14,
    paddingBottom: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: 'rgba(196,107,90,0.4)',
    backgroundColor: 'rgba(196,107,90,0.08)',
  },
  issueSectionTitle: {
    color: AppTheme.dangerBright,
    fontSize: 15,
    fontWeight: '800',
  },
  issueSectionSub: {
    color: AppTheme.textMuted,
    fontSize: 11,
    marginTop: 2,
    fontWeight: '600',
  },
  issueEmptyHint: {
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingHorizontal: 16,
    paddingBottom: 12,
    lineHeight: 18,
  },
  issueCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: 10,
    marginBottom: 8,
    padding: 12,
    borderRadius: 10,
    backgroundColor: AppTheme.surface,
    borderWidth: 1,
    borderColor: 'rgba(196,107,90,0.35)',
  },
  issueCardTitle: { color: AppTheme.text, fontSize: 13, fontWeight: '800' },
  issueCardMeta: { color: AppTheme.textSecondary, fontSize: 11, marginTop: 3, fontWeight: '600' },
  issueCardNote: { color: AppTheme.textMuted, fontSize: 12, marginTop: 4, lineHeight: 17 },
  issueCardPhotos: { color: AppTheme.accentSoft, fontSize: 11, marginTop: 4, fontWeight: '700' },
  floorListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 12,
    marginBottom: 6,
    paddingVertical: 12,
    paddingHorizontal: 12,
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  /** 組內縮排 */
  floorListRowIndent: {
    marginLeft: 22,
    marginRight: 12,
  },
  floorListRowBase: {
    borderStyle: 'dashed',
    borderColor: 'rgba(201,149,90,0.45)',
  },
  floorListRowHasData: {
    borderColor: 'rgba(224, 178, 122, 0.45)',
    backgroundColor: AppTheme.surface,
  },
  floorListLeft: { flex: 1 },
  floorListTitle: { color: AppTheme.text, fontSize: 16, fontWeight: '800' },
  floorListTitleBase: { fontSize: 14, color: AppTheme.accentSoft },
  floorListMeta: { color: AppTheme.textMuted, fontSize: 11, marginTop: 3, fontWeight: '600' },
  floorListBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeHas: {
    backgroundColor: 'rgba(111, 155, 92, 0.25)',
    borderRadius: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: 'rgba(111, 155, 92, 0.5)',
  },
  badgeHasText: { color: '#9bc48a', fontSize: 10, fontWeight: '800' },
  badgeMap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(224, 178, 122, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  miniProgressTrack: {
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: AppTheme.border,
    overflow: 'hidden',
  },
  miniProgressFill: { height: '100%', backgroundColor: '#6f9b5c', borderRadius: 3 },

  placeholderBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  placeholderTitle: {
    color: AppTheme.text,
    fontSize: 18,
    fontWeight: '700',
    marginTop: 12,
  },
  placeholderHint: {
    color: AppTheme.textMuted,
    fontSize: 13,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },

  generatorCard: {
    backgroundColor: AppTheme.card,
    margin: 16,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  cardSectionTitle: { fontSize: 15, fontWeight: '700', color: AppTheme.accent, marginBottom: 14 },
  rowLabelContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  inputLabel: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  baseUnitIdHint: {
    color: AppTheme.accentSoft,
    fontSize: 11,
    fontWeight: '600',
    marginTop: 6,
  },
  textInput: {
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 14,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  genDirRow: { flexDirection: 'row', gap: 6 },
  genDirBtn: {
    backgroundColor: AppTheme.bg,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  genDirBtnActive: { backgroundColor: AppTheme.accent, borderColor: AppTheme.accent },
  genDirBtnText: { color: AppTheme.textSecondary, fontWeight: '600', fontSize: 13 },
  genDirBtnTextActive: { color: AppTheme.white },
  rangeControls: { marginTop: 14, gap: 14 },
  rangeControlBlock: {
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 6,
  },
  rangeControlHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  rangeBoundHint: { color: AppTheme.textDim, fontSize: 11, fontWeight: '600' },
  rangePreviewCount: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  rangeStepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 2,
  },
  rangeStepBtn: {
    minWidth: 52,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: '#5a4638',
    alignItems: 'center',
  },
  rangeStepBtnDisabled: {
    opacity: 0.35,
  },
  rangeStepBtnText: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '800',
  },
  rangeNumInput: {
    flex: 1,
    backgroundColor: AppTheme.surface,
    color: AppTheme.text,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingVertical: 10,
    paddingHorizontal: 8,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  rangeSlider: {
    width: '100%',
    height: 36,
  },
  rangeIdPreview: {
    color: AppTheme.textMuted,
    fontSize: 11,
    fontWeight: '600',
    textAlign: 'center',
  },
  generateBtn: {
    backgroundColor: AppTheme.accentStrong,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    borderRadius: 10,
    marginTop: 16,
  },
  generateBtnText: { color: AppTheme.white, fontSize: 14, fontWeight: '700' },

  emptyContainer: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32 },
  emptyText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600', marginTop: 12 },
  emptySubText: { color: AppTheme.textMuted, fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 18 },

  statsCard: {
    backgroundColor: AppTheme.card,
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 16,
  },
  statsRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  statItem: { alignItems: 'center', flex: 1 },
  statValue: { fontSize: 22, fontWeight: '800', color: AppTheme.text },
  statLabel: { fontSize: 11, color: AppTheme.textSecondary, marginTop: 4, fontWeight: '600' },
  statDivider: { width: 1, height: 26, backgroundColor: AppTheme.border },
  progressTrack: {
    height: 6,
    backgroundColor: AppTheme.border,
    borderRadius: 3,
    marginTop: 16,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: AppTheme.status.installed, borderRadius: 3 },

  quickActionContainer: { paddingHorizontal: 16, marginTop: 16, marginBottom: 4 },
  sectionTitle: { color: AppTheme.textSecondary, fontSize: 11, fontWeight: '600', marginBottom: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
  },
  actionBtnActive: { backgroundColor: AppTheme.textDim, borderColor: AppTheme.textDim },
  actionBtnText: { fontSize: 12, fontWeight: '700', color: AppTheme.textSecondary },

  viewModeToggleRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginTop: 16,
    gap: 8,
  },
  viewModeBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.card,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  viewModeBtnActive: { backgroundColor: AppTheme.accentStrong, borderColor: AppTheme.accentStrong },
  viewModeBtnText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '700' },

  directionTabs: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginTop: 16,
    marginBottom: 12,
    gap: 6,
  },
  dirTab: {
    flex: 1,
    paddingVertical: 8,
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  dirTabActive: { backgroundColor: AppTheme.accent, borderColor: AppTheme.accent },
  dirTabText: { color: AppTheme.textSecondary, fontWeight: '600', fontSize: 12 },
  dirTabTextActive: { color: AppTheme.white },

  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 5,
  },
  unitBox: {
    width: (SCREEN_W - 24 - 5 * 5) / 6,
    aspectRatio: 0.92,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 6,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(255,255,255,0.12)',
    paddingHorizontal: 2,
    paddingVertical: 2,
    overflow: 'hidden',
  },
  unitBoxStampMatch: {
    opacity: 0.92,
  },
  unitBoxIssue: {
    borderWidth: 2,
    borderColor: AppTheme.danger,
  },
  stampPaintHint: {
    color: AppTheme.accentSoft,
    fontSize: 11,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 2,
  },
  unitIssueBadge: {
    position: 'absolute',
    top: 1,
    right: 1,
    zIndex: 2,
    backgroundColor: AppTheme.danger,
    borderRadius: 4,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  unitIssueBadgeText: { color: AppTheme.white, fontSize: 8, fontWeight: '900' },
  unitBoxInner: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  issueStatLine: {
    color: AppTheme.dangerBright,
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
    textAlign: 'center',
  },
  issueStampBtn: {
    borderColor: AppTheme.danger,
    backgroundColor: 'rgba(196,107,90,0.12)',
  },
  issueStampBtnActive: {
    backgroundColor: AppTheme.danger,
    borderColor: AppTheme.danger,
  },
  issueModalKav: {
    flex: 1,
  },
  issueModalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(12,8,5,0.78)',
    justifyContent: 'flex-end',
  },
  issueModalDismissArea: {
    flex: 1,
  },
  issueModalCard: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    paddingHorizontal: 16,
    paddingTop: 14,
    maxHeight: SCREEN_H * 0.88,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issueModalScroll: {
    // 限制高度讓鍵盤彈出時內容可捲動，避免輸入框被遮住又無法滾到
    maxHeight: SCREEN_H * 0.52,
  },
  issueModalScrollContent: {
    paddingBottom: 8,
  },
  issueModalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  issueModalTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '800' },
  issueModalUnit: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  issueCopyBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginBottom: 14,
  },
  issueCopyBtnText: {
    color: AppTheme.inset,
    fontSize: 13,
    fontWeight: '800',
  },
  issueModalLabel: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 6,
  },
  issueTagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  issueTagChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issueTagChipOn: {
    backgroundColor: 'rgba(196,107,90,0.25)',
    borderColor: AppTheme.danger,
  },
  issueTagText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600' },
  issueTagTextOn: { color: AppTheme.dangerBright, fontWeight: '800' },
  issueNoteInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
    color: AppTheme.text,
    minHeight: 88,
    maxHeight: 140,
    padding: 12,
    fontSize: 14,
    marginBottom: 8,
  },
  issueKeyboardDismissBtn: {
    alignSelf: 'flex-end',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingVertical: 4,
    paddingHorizontal: 8,
    marginBottom: 10,
  },
  issueKeyboardDismissText: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
  },
  issuePhotoCard: {
    width: 88,
  },
  issuePhotoPress: {
    width: 88,
    height: 88,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issuePhoto: { width: 88, height: 88 },
  issuePhotoZoomHint: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(12,8,5,0.72)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  issuePhotoBtnRow: {
    flexDirection: 'row',
    gap: 4,
    marginTop: 6,
  },
  issuePhotoActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issuePhotoDelBtn: {
    borderColor: 'rgba(196,107,90,0.55)',
    backgroundColor: 'rgba(196,107,90,0.12)',
  },
  issuePhotoActionBtnText: {
    color: AppTheme.accentSoft,
    fontSize: 10,
    fontWeight: '800',
  },
  issuePhotoAdd: {
    width: 88,
    height: 88,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.bg,
    marginTop: 0,
  },
  issuePhotoAddText: { color: AppTheme.accentSoft, fontSize: 10, fontWeight: '700', marginTop: 2 },
  issuePhotoPreviewRoot: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 50,
    elevation: 50,
    backgroundColor: 'rgba(8,6,4,0.96)',
  },
  issuePhotoPreviewTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 10,
  },
  issuePhotoPreviewTopBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  issuePhotoPreviewTopBtnText: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  issuePhotoPreviewDlBtn: {
    backgroundColor: AppTheme.accentSoft,
    borderRadius: 10,
    paddingHorizontal: 12,
  },
  issuePhotoPreviewDlBtnText: {
    color: AppTheme.inset,
    fontSize: 14,
    fontWeight: '800',
  },
  issuePhotoPreviewBody: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 8,
  },
  issuePhotoPreviewImg: {
    width: '100%',
    height: '100%',
  },
  issuePhotoPreviewBottom: {
    alignItems: 'center',
    gap: 8,
    paddingTop: 8,
  },
  issuePhotoPreviewTrash: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(196,107,90,0.55)',
    backgroundColor: 'rgba(196,107,90,0.12)',
  },
  issuePhotoPreviewTrashText: {
    color: AppTheme.dangerBright,
    fontSize: 13,
    fontWeight: '800',
  },
  issuePhotoPreviewHint: {
    textAlign: 'center',
    color: 'rgba(196,176,160,0.75)',
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 16,
  },
  issueModalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  issueClearBtn: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.danger,
    alignItems: 'center',
  },
  issueClearBtnText: { color: AppTheme.danger, fontWeight: '800', fontSize: 14 },
  issueSaveBtn: {
    flex: 1.4,
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: AppTheme.accentStrong,
    alignItems: 'center',
  },
  issueSaveBtnText: { color: AppTheme.white, fontWeight: '800', fontSize: 14 },
  unitBoxDir: {
    fontSize: 8,
    fontWeight: '800',
    textAlign: 'center',
    width: '100%',
    includeFontPadding: false,
  },
  unitBoxText: {
    fontWeight: '800',
    fontSize: 11,
    marginTop: 1,
    textAlign: 'center',
    width: '100%',
    includeFontPadding: false,
  },

  mapSectionContainer: { marginHorizontal: 16, marginTop: 16 },
  pinToolRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 12,
  },
  pinToolBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  pinToolBtnDisabled: { opacity: 0.55 },
  pinToolBtnDanger: { borderColor: 'rgba(196,107,90,0.45)' },
  pinToolBtnText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  autoLayoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppTheme.accent,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  autoLayoutTitle: { color: AppTheme.inset, fontSize: 15, fontWeight: '800' },
  autoLayoutSub: { color: 'rgba(28,21,16,0.72)', fontSize: 11, fontWeight: '600', marginTop: 2 },
  studioEnterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: AppTheme.accentSoft,
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    marginBottom: 12,
  },
  studioEnterTitle: { color: AppTheme.inset, fontSize: 15, fontWeight: '800' },
  studioEnterSub: { color: 'rgba(28,21,16,0.7)', fontSize: 11, fontWeight: '600', marginTop: 2 },
  bindingPanel: {
    backgroundColor: AppTheme.card,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    marginBottom: 12,
  },
  unboundChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: AppTheme.bg,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  unboundChipActive: { backgroundColor: AppTheme.accent, borderColor: AppTheme.accent },
  unboundChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600' },
  uploadMapContainer: {
    backgroundColor: AppTheme.card,
    borderRadius: 12,
    padding: 32,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
  },
  uploadMapBtn: {
    backgroundColor: AppTheme.accent,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 8,
    marginTop: 16,
  },
  uploadMapBtnText: { color: AppTheme.white, fontWeight: 'bold' },
  mapActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  changeMapBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4 },
  changeMapBtnText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600' },
  zoomControls: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  zoomBtn: {
    width: 34,
    height: 34,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomLabelBtn: {
    paddingHorizontal: 10,
    height: 34,
    borderRadius: 8,
    backgroundColor: AppTheme.surface,
    borderWidth: 1,
    borderColor: AppTheme.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  zoomLabelText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '800' },
  exportMapBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: AppTheme.success,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 6,
  },
  exportMapBtnText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  zoomHint: {
    color: AppTheme.textMuted,
    fontSize: 11,
    marginBottom: 8,
    fontWeight: '600',
  },
  /** 視窗高度依可見寬 × A3 比例，預設整圖入鏡 */
  mapViewport: {
    width: '100%',
    height: Math.round(A3_VIEW_W / A3_LANDSCAPE_RATIO) + 4,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
  },
  mapDotContainer: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  mapDot: {
    paddingHorizontal: 5,
    borderWidth: 1,
    borderColor: AppTheme.textOnAccent,
    elevation: 3,
    shadowColor: AppTheme.black,
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.35,
    shadowRadius: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  mapDotInnerText: {
    fontWeight: '800',
    letterSpacing: 0,
    includeFontPadding: false,
    textAlign: 'center',
    width: '100%',
  },
});