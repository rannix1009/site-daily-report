import { ProGate } from '@/components/pro-gate';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { showToast } from '@/lib/toast';
/**
 * 材料管控
 * 預埋件的樓層、編號、進度標籤、缺失與圖面打點。
 */
import { IosNavBackButton, IosNavBar, IosNavTextButton, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { NavMenuButton } from '@/components/ui/nav-menu';
import { flushJsonSoon, saveJsonSoon } from '@/lib/coalescedStorage';
import { deleteStoredMaterialFile, MaterialFloorFiles } from '@/components/material/MaterialFloorFiles';
import { loadMaterialFiles, removeFloorFiles, renameFloorFiles, saveMaterialFiles } from '@/lib/materialFiles';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import PhotoEditorModal, { type PhotoEditorResult } from '@/components/photo/PhotoEditorModal';
import { MaterialPlanEditor, type MaterialPlanPin } from '@/components/material/material-plan-editor';
import { MaterialCodeGenerator } from '@/components/material/MaterialCodeGenerator';
import { DraggableSettingsRow } from '@/components/site/SitePresetsSettingsModal';
import { AppButton } from '@/components/ui/app-button';
import { isSpecialMaterialFloor, materialFloorNumber, projectMaterialFloors,
  type MaterialFloorFilter, type MaterialFloorInfoByCategory, type MaterialFloorSort,
} from '@/lib/materialFloors';
import { restoreMaterialPlanPositions, type PlanPoint } from '@/lib/materialPlan';
import { useLocalSearchParams } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@/lib/projectStorage';
import Slider from '@react-native-community/slider';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import {
  requestPhotoLibraryWritePermissionAsync,
  savePhotoToLibraryAsync,
} from '@/lib/photoLibrary';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  ActivityIndicator,
  AppState,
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
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import ReanimatedSwipeable, {
  type SwipeableMethods,
} from 'react-native-gesture-handler/ReanimatedSwipeable';
import Animated, {
  useAnimatedRef,
  useAnimatedScrollHandler,
  useSharedValue,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppStyles } from '@/constants/app-styles';
import { AppTheme, AppThemeHex, colorWithAlpha, contrastingTextOn } from '@/constants/app-theme';
import { restoreTagColor } from '@/constants/tag-colors';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import {
  cleanupUnreferencedManagedMediaFiles,
  currentMediaUri,
  isManagedMediaUri,
  persistMediaFile,
} from '@/lib/persistentFiles';
import { syncMaterialFloorIssuesToVoiceLogs } from '@/lib/voiceLogStorage';
import { isMaterialRecord, readCustomMaterialNames, readMaterialJson } from '@/lib/materialStorageRecovery';
import { partitionMaterialCodes } from '@/lib/materialCodeGenerator';
import { materialStatusRoles, preserveMaterialStatusRoles } from '@/lib/materialStatusOrder';
import {
  DEFAULT_MATERIAL_PIN_STYLE, MATERIAL_ISSUE_PIN_COLOR, materialPinTextColor, readMaterialPinStyles, type MaterialPinStyle,
} from '@/lib/materialPinStyle';
import {
  addIssueTag, cleanIssueTagName, issueTagChoices, issueTagsFor, MATERIAL_ISSUE_TAG_MAX_LENGTH, readIssueTagOptions,
  removeIssueTag, renameIssueTag, renameTagInSelection,
} from '@/lib/materialIssueTags';
import { checkMaterialName, materialIssueCopyText, materialIssueHeadline } from '@/lib/materialIssueText';
import { persistPhotoEditorResult, replacePhotoEditorState } from '@/lib/photoEditorStorage';
import type { PhotoEditorStateMap } from '@/lib/photoEditorTypes';

const SCREEN_W = Dimensions.get('window').width;
const SCREEN_H = Dimensions.get('window').height;
const MATERIAL_STORAGE_KEY = 'curtainWallMaterials';
const FLOOR_IMAGES_KEY = 'curtainWallFloorImages';
const GENERIC_MATERIALS_KEY = 'materialControlGenericItemsV1';
const GENERIC_FLOOR_IMAGES_KEY = 'materialControlGenericFloorImagesV1';
const MATERIAL_FLOORS_KEY = 'materialControlFloorsV1';
const MATERIAL_FLOOR_INFO_KEY = 'materialControlFloorInfoV1';
const CUSTOM_MATERIALS_KEY = 'materialControlCategoriesV1';
const MATERIAL_STATUS_CATEGORIES_KEY = 'materialControlStatusCategoriesV1';
/** 內建材料（預埋件）改過的名稱 */
const MATERIAL_BUILTIN_LABELS_KEY = 'materialControlBuiltinLabelsV1';
/** 每個材料的圖面點位樣式 */
const MATERIAL_PIN_STYLES_KEY = 'materialControlPinStylesV1';
/** 每個材料的缺失「問題類型」清單 */
const MATERIAL_ISSUE_TAGS_KEY = 'materialControlIssueTagsV1';

/** 網頁版用瀏覽器的確認框，App 用系統對話框。 */
function confirmAction(title: string, message: string, confirmText: string, onConfirm: () => void) {
  if (Platform.OS === 'web') {
    if (window.confirm(title + '\n' + message)) onConfirm();
    return;
  }
  Alert.alert(title, message, [{ text: '取消', style: 'cancel' }, { text: confirmText, style: 'destructive', onPress: onConfirm }]);
}

type MaterialTab = string;
type UnitStatus = string;
type Direction = '東' | '南' | '西' | '北';

type MaterialCategory = {
  id: MaterialTab;
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  kind: 'curtain' | 'generic';
};

type GenericMaterialRecord = {
  id: string;
  code: string;
  status: UnitStatus;
  createdAt: number;
  x?: number;
  y?: number;
  hasIssue?: boolean;
  issueNote?: string;
  issuePhotos?: string[];
  issuePhotoDescriptions?: Record<string, string>;
  /** 編輯過的缺失照片：原始照片與標註，之後可以再編輯 */
  issuePhotoEditorStates?: PhotoEditorStateMap;
  issueTags?: string[];
  issueUpdatedAt?: number;
};

type GenericMaterialFloorData = Record<string, GenericMaterialRecord[]>;
type GenericMaterialData = Record<string, GenericMaterialFloorData>;
type GenericFloorImageData = Record<string, FloorImageData>;
type MaterialFloorsByCategory = Record<string, string[]>;

type MaterialStatusCategory = {
  id: UnitStatus;
  label: string;
  color: string;
  textColor: string;
  icon: keyof typeof Ionicons.glyphMap;
  initial?: boolean;
  completed?: boolean;
};
type MaterialStatusesByCategory = Record<string, MaterialStatusCategory[]>;
type MaterialPointDraft = PlanPoint & { code: string; direction: Direction };
type MaterialItemMenu = { id: string; fromPlan: boolean };

type Unit = {
  id: string;
  num: string;
  direction: Direction;
  status: UnitStatus;
  x?: number;
  y?: number;
  /** 缺失標記：不覆蓋 status，可與到料／上樓／安裝並存 */
  hasIssue?: boolean;
  issueNote?: string;
  issuePhotos?: string[];
  issuePhotoDescriptions?: Record<string, string>;
  /** 編輯過的缺失照片：原始照片與標註，之後可以再編輯 */
  issuePhotoEditorStates?: PhotoEditorStateMap;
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
 * 上傳圖儲存解析度（較高）
 */
const A3_EXPORT_W = 1680;
const A3_EXPORT_H = Math.round(A3_EXPORT_W / A3_LANDSCAPE_RATIO);

type MaterialIssueTarget = {
  categoryId: string;
  categoryLabel: string;
  kind: MaterialCategory['kind'];
  floorKey: string;
  itemId: string;
};

type StampHistorySnapshot = {
  categoryId: string;
  categoryLabel: string;
  kind: MaterialCategory['kind'];
  floorKey: string;
  items: (Unit | GenericMaterialRecord)[];
};

/** 空白 A3 底圖元件（預覽與工作室共用；大像素畫布） */
function BlankA3Plan({
  width,
  height,
  floorTitle,
  planTitle,
}: {
  width: number;
  height: number;
  floorTitle?: string;
  planTitle?: string;
}) {
  return (
    <View style={{ width, height, backgroundColor: AppTheme.text, overflow: 'hidden' }}>
      {/* 淡格線 */}
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        {[0.25, 0.5, 0.75].map((p) => (
          <View
            key={`v${p}`}
            style={{
              position: 'absolute',
              left: width * p,
              top: 0,
              bottom: 0,
              width: StyleSheet.hairlineWidth,
              backgroundColor: colorWithAlpha(AppTheme.border, 0.12),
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
              backgroundColor: colorWithAlpha(AppTheme.border, 0.12),
            }}
          />
        ))}
      </View>
      {floorTitle || planTitle ? (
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
            fontWeight: '700',
          }}
        >
          {planTitle || `${floorTitle} 帷幕單元平面圖`}
        </Text>
      ) : null}
      {/* 方位標註 */}
      {(
        [
          { t: 'N 北', top: height * 0.135, left: 0, right: 0 },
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
            fontWeight: '700',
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
          fontWeight: '700',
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
          fontWeight: '700',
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

/** 預設進度類別；使用者可在各材料子分頁的齒輪設定中改名、新增或刪除。 */
const STATUS_CONFIG: Record<string, MaterialStatusCategory> = {
  pending: { id: 'pending', label: '未到料', color: AppTheme.status.pending, textColor: AppThemeHex.textSecondary, icon: 'ellipse-outline' },
  delivered: { id: 'delivered', label: '到料', color: AppTheme.status.delivered, textColor: AppTheme.white, icon: 'cube-outline' },
  on_floor: { id: 'on_floor', label: '上樓', color: AppTheme.status.on_floor, textColor: AppTheme.white, icon: 'arrow-up-outline' },
  installed: { id: 'installed', label: '安裝', color: AppTheme.status.installed, textColor: AppTheme.white, icon: 'checkmark-circle-outline' },
};
const DEFAULT_STATUS_CATEGORIES = Object.values(STATUS_CONFIG);
const STATUS_COLOR_OPTIONS = [...new Set([...Object.values(AppTheme.status), ...AppTheme.tagPalette])];
const previousStatusColors: Record<string, string> = {
  '#505764': AppTheme.status.pending,
  '#425D4B': AppTheme.status.delivered,
  '#605470': AppTheme.status.on_floor,
  '#71513F': AppTheme.status.installed,
  '#3C6186': AppTheme.status.pending,
  '#237847': AppTheme.status.delivered,
  '#8041CB': AppTheme.status.on_floor,
  '#BF5210': AppTheme.status.installed,
  '#475365': AppTheme.status.pending,
  '#34634F': AppTheme.status.delivered,
  '#605182': AppTheme.status.on_floor,
  '#A45116': AppTheme.status.installed,
  '#783A14': AppTheme.tagPalette[1],
  '#835939': AppTheme.tagPalette[3],
  '#64748B': AppTheme.tagPalette[10],
  '#8B4050': AppTheme.tagPalette[0],
  '#785324': AppTheme.tagPalette[2],
  '#476769': AppTheme.tagPalette[6],
  '#3D3229': AppTheme.status.pending,
  '#75675D': AppTheme.status.pending,
  '#5A9E6F': AppTheme.status.delivered,
  '#657E53': AppTheme.status.delivered,
  '#8B6BB8': AppTheme.status.on_floor,
  '#775E86': AppTheme.status.on_floor,
  '#A65F32': AppTheme.status.installed,
  '#365E98': AppTheme.status.installed,
  '#2A4A78': AppTheme.status.pending,
  '#425E86': AppTheme.tagPalette[7],
  '#4B5C74': AppTheme.tagPalette[10],
  '#344153': AppTheme.status.pending,
  '#B8783E': AppTheme.tagPalette[1],
  '#B05B63': AppTheme.tagPalette[0],
};
const FALLBACK_STATUS_CONFIG: MaterialStatusCategory = {
  id: 'unknown',
  label: '未分類',
  color: AppTheme.status.pending,
  textColor: AppTheme.white,
  icon: 'ellipse-outline',
};

const DIRECTIONS: Direction[] = ['東', '南', '西', '北'];
const DIR_LETTER: Record<Direction, string> = { 東: 'E', 南: 'S', 西: 'W', 北: 'N' };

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
type FloorAddMode = 'single' | 'range' | 'special';
const floorFilters = { all: '全部樓層', issues: '只看有缺失', special: '只看特殊樓層' } as const;
const floorSorts = { manual: '手動順序', descending: '樓層由高到低', newest: '最新新增優先', specialFirst: '特殊樓層優先' } as const;
const floorNameKey = (name: string) => name.normalize('NFKC').trim().toLocaleLowerCase();
const reservedFloorNames = new Set(['__start__', '__end__', '__proto__', 'constructor', 'prototype']);
type FloorInsertAnchor = '__start__' | '__end__' | string;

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
const DEFAULT_MATERIAL_FLOORS = FLOOR_LIST_GROUPS.flatMap((group) => group.keys);

function insertFloorsAtAnchor(
  currentFloors: string[],
  floorNames: string[],
  anchor: FloorInsertAnchor
): string[] {
  const uniqueNames = floorNames.filter(
    (floorName, index) =>
      floorName.trim().length > 0 &&
      floorNames.findIndex((candidate) => candidate.toLocaleLowerCase() === floorName.toLocaleLowerCase()) === index &&
      !currentFloors.some((floor) => floor.toLocaleLowerCase() === floorName.toLocaleLowerCase())
  );
  if (uniqueNames.length === 0) return currentFloors;
  if (anchor === '__start__') return [...uniqueNames, ...currentFloors];
  if (anchor === '__end__') return [...currentFloors, ...uniqueNames];
  const anchorIndex = currentFloors.indexOf(anchor);
  if (anchorIndex < 0) return [...currentFloors, ...uniqueNames];
  return [
    ...currentFloors.slice(0, anchorIndex + 1),
    ...uniqueNames,
    ...currentFloors.slice(anchorIndex + 1),
  ];
}

type MaterialFloorDragPosition = { y: number; height: number };

function moveArrayItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

const EMBEDDED_MATERIAL: MaterialCategory = {
  id: 'embed', label: '預埋件', icon: 'hardware-chip-outline', kind: 'generic',
};
const createDefaultFloorsByCategory = (categories: MaterialCategory[]): MaterialFloorsByCategory =>
  Object.fromEntries(categories.map((category) => [category.id, category.id === 'embed' ? [...DEFAULT_MATERIAL_FLOORS] : []]));

const createDefaultStatusesByCategory = (
  categories: MaterialCategory[]
): MaterialStatusesByCategory =>
  Object.fromEntries(
    categories.map((category) => [
      category.id,
      DEFAULT_STATUS_CATEGORIES.map((status) => ({ ...status })),
    ])
  );

/**
 * 將上傳圖縮放並置入 A3 橫向比例（等比 contain，不變形）
 * 回傳可顯示的 uri；顯示時外框固定 A3 比例 + contain
 */
async function normalizeImageToA3(uri: string) {
  const preview = await ImageManipulator.ImageManipulator.manipulate(uri).renderAsync();
  const scale = Math.min(A3_EXPORT_W / preview.width, A3_EXPORT_H / preview.height, 1);
  const image = scale < 1
    ? await ImageManipulator.ImageManipulator.manipulate(preview)
      .resize({ width: Math.max(1, Math.round(preview.width * scale)) }).renderAsync()
    : preview;
  const web = Platform.OS === 'web';
  const saved = await image.saveAsync({ base64: web, compress: 0.88, format: ImageManipulator.SaveFormat.JPEG });
  if (web && saved.uri.startsWith('blob:')) URL.revokeObjectURL(saved.uri);
  if (web && !saved.base64) throw new Error('無法準備圖面。');
  return {
    uri: web ? 'data:image/jpeg;base64,' + saved.base64 : await persistMediaFile(saved.uri, 'materialPlans', 'plan'),
    ratio: A3_LANDSCAPE_RATIO,
  };
}

type IssuePhotoCarrier = {
  issuePhotos?: string[];
  issuePhotoDescriptions?: Record<string, string>;
  /** 編輯過的缺失照片：原始照片與標註，之後可以再編輯 */
  issuePhotoEditorStates?: PhotoEditorStateMap;
};

async function migrateIssuePhotoCarrier<T extends IssuePhotoCarrier>(item: T): Promise<[T, boolean]> {
  const originalPhotos = Array.isArray(item.issuePhotos) ? item.issuePhotos : [];
  if (originalPhotos.length === 0) return [item, false];

  let changed = false;
  const nextDescriptions: Record<string, string> = {};
  const nextEditorStates: PhotoEditorStateMap = {};
  const nextPhotos: string[] = [];
  for (const uri of originalPhotos) {
    let persistedUri = uri;
    try {
      if (typeof uri === 'string' && uri && !isManagedMediaUri(uri, 'materialIssuePhotos')) {
        persistedUri = await persistMediaFile(uri, 'materialIssuePhotos', 'issue');
        changed = true;
      }
    } catch (error) {
      // Keep the URI so an unavailable file does not erase the issue record.
      console.log('遷移材料缺失照片失敗', error);
    }
    nextPhotos.push(persistedUri);
    const description = item.issuePhotoDescriptions?.[uri];
    if (description) nextDescriptions[persistedUri] = description;
    const editorState = item.issuePhotoEditorStates?.[uri];
    if (editorState) nextEditorStates[persistedUri] = editorState;
  }

  if (!changed) return [item, false];
  return [
    {
      ...item,
      issuePhotos: nextPhotos,
      issuePhotoDescriptions: nextDescriptions,
      ...(item.issuePhotoEditorStates ? { issuePhotoEditorStates: nextEditorStates } : {}),
    },
    true,
  ];
}

/** 平面圖底：空白 A3 或上傳圖（contain 置中於 A3 框） */
function PlanSurface({
  uri,
  width,
  height,
  floorTitle,
  planTitle,
  onLoad,
  onError,
}: {
  uri: string;
  width: number;
  height: number;
  floorTitle?: string;
  planTitle?: string;
  onLoad(): void;
  onError(): void;
}) {
  if (isBlankPlanUri(uri)) {
    return <BlankA3Plan width={width} height={height} floorTitle={floorTitle} planTitle={planTitle} />;
  }
  return (
    <View style={{ width, height, backgroundColor: AppTheme.text, overflow: 'hidden' }}>
      <Image
        source={{ uri: currentMediaUri(uri) }}
        style={{ width, height }}
        resizeMode="contain"
        onLoad={onLoad}
        onError={onError}
      />
      {floorTitle || planTitle ? (
        <Text
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: 6,
            left: 0,
            right: 0,
            textAlign: 'center',
            color: colorWithAlpha(AppTheme.textMuted, 0.75),
            fontSize: Math.max(10, width * 0.014),
            fontWeight: '700',
          }}
        >
          {planTitle || `${floorTitle} 帷幕單元平面圖`}
        </Text>
      ) : null}
    </View>
  );
}

function FloorViewOption({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected }} onPress={onPress}
    style={[styles.floorOption, selected && styles.floorModeButtonActive]}>
    <Text style={[styles.floorModeButtonText, selected && styles.floorModeButtonTextActive]}>{label}</Text>
  </Pressable>;
}

/** 專業版功能：免費版會看到說明和「了解專業版」 */
/**
 * 樓層清單的一列（可以往左滑刪除）。每一列都有自己的滑動手勢，很吃效能；
 * 抽成獨立元件並用 memo：畫面其他地方有變動時，沒變的樓層列不用重畫，按鈕才不會卡。
 */
type MaterialFloorRowProps = {
  floorKey: string;
  meta: string;
  hasData: boolean;
  isBase?: boolean;
  indented?: boolean;
  special: boolean;
  issueCount: number;
  showDataBadge?: boolean;
  hasImage: boolean;
  /** 進度條（%）；沒有資料就不畫 */
  progress: number | null;
  accessibilityLabel?: string;
  onOpen: (floorKey: string) => void;
  onDelete: (floorKey: string) => void;
};
const MaterialFloorRow = React.memo(function MaterialFloorRow(props: MaterialFloorRowProps) {
  const { floorKey, onOpen, onDelete } = props;
  return (
    <ReanimatedSwipeable
      friction={1.8}
      rightThreshold={48}
      overshootRight={false}
      containerStyle={styles.floorSwipeContainer}
      renderRightActions={(_progress, _translation, methods: SwipeableMethods) => (
        <TouchableOpacity
          style={styles.floorSwipeDelete}
          onPress={() => {
            methods.close();
            onDelete(floorKey);
          }}
          accessibilityRole="button"
          accessibilityLabel={`刪除${floorKey}`}
        >
          <Ionicons name="trash-outline" size={20} color={AppTheme.white} />
          <Text style={styles.floorSwipeDeleteText}>刪除</Text>
        </TouchableOpacity>
      )}
    >
      <TouchableOpacity
        style={[
          styles.floorListRow,
          props.hasData && styles.floorListRowHasData,
          props.indented && styles.floorListRowIndent,
          props.isBase && styles.floorListRowBase,
        ]}
        onPress={() => onOpen(floorKey)}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel={props.accessibilityLabel}
      >
        <View style={styles.floorListLeft}>
          <Text style={[styles.floorListTitle, props.hasData && { color: AppTheme.accentSoft }, props.isBase && styles.floorListTitleBase]}>
            {floorKey}
          </Text>
          <Text style={styles.floorListMeta}>{props.meta}</Text>
        </View>
        <View style={styles.floorListBadges}>
          {props.special && <Text style={styles.specialFloorMark}>特殊</Text>}
          {props.issueCount > 0 && <Text style={styles.floorIssueMark}>缺失 {props.issueCount}</Text>}
          {props.showDataBadge && (
            <View style={styles.badgeHas}>
              <Text style={styles.badgeHasText}>有資料</Text>
            </View>
          )}
          {props.hasImage && (
            <View style={styles.badgeMap}>
              <Ionicons name="image" size={12} color={AppTheme.accentSoft} />
            </View>
          )}
          {props.progress !== null && (
            <View style={styles.miniProgressTrack}>
              <View style={[styles.miniProgressFill, { width: `${props.progress}%` }]} />
            </View>
          )}
          <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
        </View>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  );
});

export default function MaterialScreenRoute() {
  return <ProGate feature="material"><MaterialScreen /></ProGate>;
}

function MaterialScreen() {
  const bottomInset = useIosBottomInset(16);
  const safeInsets = useSafeAreaInsets();
  const managerPadding = useInputBottomPadding(Math.max(safeInsets.bottom, 16));
  const issuePadding = useInputBottomPadding(Math.max(bottomInset, 16));
  const genericPadding = useInputBottomPadding(bottomInset + 24);
  const listPadding = useInputBottomPadding(bottomInset + 16);
  const { category: requestedCategory, floor: requestedFloor } = useLocalSearchParams<{ category?: string; floor?: string }>();
  const [materialTab, setMaterialTab] = useState<MaterialTab>('');
  const [materialLoad, setMaterialLoad] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [materialRecovered, setMaterialRecovered] = useState(false);
  const [materialCategories, setMaterialCategories] = useState<MaterialCategory[]>([EMBEDDED_MATERIAL]);
  const [newMaterialVisible, setNewMaterialVisible] = useState(false);
  const [newMaterialName, setNewMaterialName] = useState('');
  const [newMaterialError, setNewMaterialError] = useState('');
  const [addingMaterial, setAddingMaterial] = useState(false);
  /** 有值＝「修改材料名稱」；null＝「新增材料」 */
  const [renamingMaterialId, setRenamingMaterialId] = useState<string | null>(null);
  const materialWriteLock = useRef(false);
  const [genericMaterialData, setGenericMaterialData] = useState<GenericMaterialData>({});
  const [genericFloorImages, setGenericFloorImages] = useState<GenericFloorImageData>({});
  const [materialSettings, setMaterialSettings] = useState(false);
  const settingsWriteLock = useRef(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [materialFloorsByCategory, setMaterialFloorsByCategory] = useState<MaterialFloorsByCategory>(
    () => createDefaultFloorsByCategory([EMBEDDED_MATERIAL])
  );
  const [floorInfoByCategory, setFloorInfoByCategory] = useState<MaterialFloorInfoByCategory>({});
  const floorWriteLock = useRef(false);
  const [floorOptionsOrigin, setFloorOptionsOrigin] = useState<'list' | 'manager' | null>(null);
  const [floorViews, setFloorViews] = useState<Record<string, { filter: MaterialFloorFilter; sort: MaterialFloorSort }>>({});
  const { filter: floorFilter, sort: floorSort } = floorViews[materialTab] ?? { filter: 'all', sort: 'manual' };
  const manualFloorView = floorFilter === 'all' && floorSort === 'manual';
  const materialFloors = useMemo(
    () => materialFloorsByCategory[materialTab] || [],
    [materialFloorsByCategory, materialTab]
  );
  const [materialStatusesByCategory, setMaterialStatusesByCategory] =
    useState<MaterialStatusesByCategory>(
      () => createDefaultStatusesByCategory([EMBEDDED_MATERIAL])
    );
  const activeStatusCategories = materialStatusesByCategory[materialTab]?.length
    ? materialStatusesByCategory[materialTab]
    : DEFAULT_STATUS_CATEGORIES;
  const [newStatusName, setNewStatusName] = useState('');
  const [editingStatusId, setEditingStatusId] = useState<string | null>(null);
  const [statusPaletteId, setStatusPaletteId] = useState<string | null>(null);
  const [statusDragging, setStatusDragging] = useState(false);
  const statusScroll = useAnimatedRef<Animated.ScrollView>();
  const statusScrollOffset = useSharedValue(0);
  const statusContentHeight = useSharedValue(0);
  const statusDragPositions = useSharedValue<MaterialFloorDragPosition[]>([]);
  const statusDropMarker = useSharedValue<{ index: number; after: boolean } | null>(null);
  const onStatusScroll = useAnimatedScrollHandler(event => { statusScrollOffset.value = event.contentOffset.y; });
  const [floorManagerVisible, setFloorManagerVisible] = useState(false);
  const [floorReordering, setFloorReordering] = useState(false);
  const [newFloorName, setNewFloorName] = useState('');
  const [floorAddMode, setFloorAddMode] = useState<FloorAddMode>('single');
  const [rangeFloorStart, setRangeFloorStart] = useState('59');
  const [rangeFloorEnd, setRangeFloorEnd] = useState('70');
  const [floorInsertAnchor, setFloorInsertAnchor] = useState<FloorInsertAnchor>('__end__');
  const [floorPositionPickerVisible, setFloorPositionPickerVisible] = useState(false);
  const [floorPositionSearch, setFloorPositionSearch] = useState('');
  const [movingFloorName, setMovingFloorName] = useState<string | null>(null);
  const [floorListDragging, setFloorListDragging] = useState(false);
  const floorManagerScrollRef = useAnimatedRef<Animated.ScrollView>();
  const floorManagerScrollOffset = useSharedValue(0);
  const floorManagerContentHeight = useSharedValue(0);
  const floorDragPositions = useSharedValue<MaterialFloorDragPosition[]>([]);
  const floorDropIndicator = useSharedValue<{ index: number; after: boolean } | null>(null);
  const [editingFloorName, setEditingFloorName] = useState<string | null>(null);
  const [editingFloorValue, setEditingFloorValue] = useState('');
  /** null = 樓層清單；有值 = 該樓詳情 */
  const [detailFloor, setDetailFloor] = useState<string | null>(null);

  const [floorData, setFloorData] = useState<FloorData>({});
  const [floorImages, setFloorImages] = useState<FloorImageData>({});

  const [activeDirection, setActiveDirection] = useState<Direction | '全部'>('全部');
  /** 狀態印章或缺失印章（issue 不覆蓋 status） */
  const [activeAction, setActiveAction] = useState<UnitStatus | 'issue' | null>(null);
  /** 樓層裡面的三個分頁：網格清單、圖面打點、檔案儲存 */
  const [viewMode, setViewMode] = useState<'grid' | 'map' | 'files'>('grid');
  /** 網格印章滑動中：鎖住外層 ScrollView，避免跟手勢搶 */
  const [gridPainting, setGridPainting] = useState(false);
  const floorDataRef = useRef(floorData);
  const genericMaterialDataRef = useRef(genericMaterialData);
  const [genericGridWidth, setGenericGridWidth] = useState(0);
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
  const [pointDraft, setPointDraft] = useState<MaterialPointDraft | null>(null);
  const [itemMenu, setItemMenu] = useState<MaterialItemMenu | null>(null);
  const [pointSaving, setPointSaving] = useState(false);
  const [pointNotice, setPointNotice] = useState('');
  const [planLoading, setPlanLoading] = useState(false);
  const [planNotice, setPlanNotice] = useState('');
  const [planRevision, setPlanRevision] = useState(0);
  const mapWriteLock = useRef(false);
  const afterItemMenu = useRef<(() => void) | null>(null);
  const floorManagerScrollHandler = useAnimatedScrollHandler({
    onScroll: (event) => {
      floorManagerScrollOffset.value = event.contentOffset.y;
    },
  });
  const getActiveStatusConfig = useCallback(
    (statusId: UnitStatus): MaterialStatusCategory =>
      activeStatusCategories.find((status) => status.id === statusId) ||
      STATUS_CONFIG[statusId] ||
      { ...FALLBACK_STATUS_CONFIG, id: statusId },
    [activeStatusCategories]
  );
  const statusRoles = materialStatusRoles(activeStatusCategories);
  const completedStatusId = statusRoles.completed ?? 'installed';
  const initialStatusId = statusRoles.initial ?? 'pending';
  const [issuePageOpen, setIssuePageOpen] = useState(false);

  /** 缺失回報編輯 */
  const [issueModal, setIssueModal] = useState<MaterialIssueTarget | null>(null);
  const [issueDraftNote, setIssueDraftNote] = useState('');
  const [issueDraftTags, setIssueDraftTags] = useState<string[]>([]);
  const [issueDraftPhotos, setIssueDraftPhotos] = useState<string[]>([]);
  const [issueDraftPhotoDescriptions, setIssueDraftPhotoDescriptions] = useState<Record<string, string>>({});
  /** 缺失照片全螢幕預覽 uri */
  const [issuePhotoPreviewUri, setIssuePhotoPreviewUri] = useState<string | null>(null);
  const [issuePhotoSaving, setIssuePhotoSaving] = useState(false);
  const [issueDraftPhotoEditorStates, setIssueDraftPhotoEditorStates] = useState<PhotoEditorStateMap>({});
  /** 正在編輯的缺失照片 */
  const [issuePhotoEditUri, setIssuePhotoEditUri] = useState<string | null>(null);
  /** 這次打開缺失紀錄後新增或編輯產生的照片檔；沒儲存就關閉時清掉 */
  const issueSessionUrisRef = useRef<string[]>([]);
  /** 問題類型清單編輯 */
  const [issueTagEditing, setIssueTagEditing] = useState(false);
  const [issueTagRenaming, setIssueTagRenaming] = useState<string | null>(null);
  const [issueTagRenameValue, setIssueTagRenameValue] = useState('');
  const [issueTagNewValue, setIssueTagNewValue] = useState('');
  const [issueTagNotice, setIssueTagNotice] = useState('');
  const [issueTagSaving, setIssueTagSaving] = useState(false);

  const [genDirection, setGenDirection] = useState<Direction>('西');
  const [genPrefix, setGenPrefix] = useState<string>('');
  const [genStart, setGenStart] = useState<string>('1');
  const [genEnd, setGenEnd] = useState<string>('17');

  const genStartNum = parseGenNumInput(genStart);
  const genEndNum = parseGenNumInput(genEnd);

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

  /** 每個材料各自的點位樣式（外框、寬高、字體） */
  const [pinStyles, setPinStyles] = useState<Record<string, MaterialPinStyle>>({});
  const pinStylesRef = useRef(pinStyles);
  const pinStyleSaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 每個材料各自的缺失「問題類型」清單 */
  const [issueTagOptions, setIssueTagOptions] = useState<Record<string, string[]>>({});
  const [canPinUndo, setCanPinUndo] = useState(false);
  const pinUndoStackRef = useRef<Unit[][]>([]);
  const [canGenericPinUndo, setCanGenericPinUndo] = useState(false);
  const genericPinUndoStackRef = useRef<GenericMaterialRecord[][]>([]);
  const stampUndoStackRef = useRef<StampHistorySnapshot[]>([]);
  const stampRedoStackRef = useRef<StampHistorySnapshot[]>([]);
  const stampGestureHistoryCapturedRef = useRef(false);
  const [canStampUndo, setCanStampUndo] = useState(false);
  const [canStampRedo, setCanStampRedo] = useState(false);

  useEffect(() => {
    loadData();
    // 首次進入時讀取一次；loadData 會同步執行舊資料遷移，不應隨畫面狀態重跑。
  }, []);
  // 材料資料是改完先更新畫面、稍後才存檔：App 要切到背景或離開這頁時，馬上把還沒存的存進去
  useEffect(() => {
    const listener = AppState.addEventListener('change', state => { if (state !== 'active') void flushJsonSoon(); });
    return () => { listener.remove(); void flushJsonSoon(); };
  }, []);

  const searchData = useRef({ materialCategories, materialFloorsByCategory });
  useEffect(() => { searchData.current = { materialCategories, materialFloorsByCategory }; },
    [materialCategories, materialFloorsByCategory]);
  useFocusEffect(useCallback(() => {
    if (materialLoad !== 'ready') return;
    const data = searchData.current;
    const category = data.materialCategories.find(item => item.id === requestedCategory)?.id ?? '';
    const floors = category ? data.materialFloorsByCategory[category] : [];
    setMaterialTab(category);
    setDetailFloor(typeof requestedFloor === 'string' && floors?.includes(requestedFloor) ? requestedFloor : null);
    setActiveDirection('全部');
    setActiveAction(null);
    setIssuePageOpen(false);
    setBindingUnitId(null);
    setViewMode('grid');
  }, [materialLoad, requestedCategory, requestedFloor]));

  useEffect(() => {
    if (!detailFloor) return;
    const floorNum = detailFloor.replace(/\D/g, '') || '0';
    const dirChar = DIR_LETTER[genDirection];
    setGenPrefix(`TC1-${dirChar}${floorNum}-`);
  }, [detailFloor, genDirection]);

  const loadData = async () => {
    setMaterialLoad('loading');
    try {
      // 還在等著存的材料資料先寫進去，才不會讀到舊的
      await flushJsonSoon().catch(() => {});
      const [savedData, savedImages, savedGenericData, savedGenericFloorImages, savedFloors, savedStatuses, savedMaterials, savedFloorInfo, savedBuiltinLabels, savedPinStyles, savedIssueTags] = await Promise.all([
        AsyncStorage.getItem(MATERIAL_STORAGE_KEY),
        AsyncStorage.getItem(FLOOR_IMAGES_KEY),
        AsyncStorage.getItem(GENERIC_MATERIALS_KEY),
        AsyncStorage.getItem(GENERIC_FLOOR_IMAGES_KEY),
        AsyncStorage.getItem(MATERIAL_FLOORS_KEY),
        AsyncStorage.getItem(MATERIAL_STATUS_CATEGORIES_KEY),
        AsyncStorage.getItem(CUSTOM_MATERIALS_KEY),
        AsyncStorage.getItem(MATERIAL_FLOOR_INFO_KEY),
        AsyncStorage.getItem(MATERIAL_BUILTIN_LABELS_KEY),
        AsyncStorage.getItem(MATERIAL_PIN_STYLES_KEY),
        AsyncStorage.getItem(MATERIAL_ISSUE_TAGS_KEY),
      ]);
      const recovery = new Map<string, string>();
      const preserve = (key: string, raw: string | null) => () => {
        if (raw !== null) recovery.set(key, raw);
      };
      const readRecord = (key: string, raw: string | null) => readMaterialJson(raw, isMaterialRecord, preserve(key, raw)) ?? {};
      const recoverCategories = preserve(CUSTOM_MATERIALS_KEY, savedMaterials);
      const customMaterials = readCustomMaterialNames(readMaterialJson(savedMaterials, Array.isArray, recoverCategories) ?? [], recoverCategories);
      const builtinLabels = readMaterialJson(savedBuiltinLabels, isMaterialRecord, () => {}) ?? {};
      const embedLabel = typeof builtinLabels.embed === 'string' && builtinLabels.embed.trim()
        ? builtinLabels.embed.trim() : EMBEDDED_MATERIAL.label;
      const categories: MaterialCategory[] = [{ ...EMBEDDED_MATERIAL, label: embedLabel }, ...customMaterials.map(item => ({
        ...item, icon: 'cube-outline' as const, kind: 'generic' as const,
      }))];
      const loadedFloorInfo = readRecord(MATERIAL_FLOOR_INFO_KEY, savedFloorInfo) as MaterialFloorInfoByCategory;
      const rawUnits = readRecord(MATERIAL_STORAGE_KEY, savedData);
      let data: FloorData = Object.fromEntries(Object.entries(rawUnits).flatMap(([floor, units]) => {
        if (!Array.isArray(units)) {
          preserve(MATERIAL_STORAGE_KEY, savedData)();
          return [];
        }
        const valid = units.filter(unit => isMaterialRecord(unit) && typeof unit.id === 'string');
        if (valid.length !== units.length) preserve(MATERIAL_STORAGE_KEY, savedData)();
        return [[floor, valid as Unit[]]];
      }));
      const readPlanEntries = (value: Record<string, unknown>, recover: () => void): FloorImageData =>
        Object.fromEntries(Object.entries(value).flatMap(([floor, image]) => {
          if (isMaterialRecord(image) && typeof image.uri === 'string' && typeof image.ratio === 'number') {
            return [[floor, { uri: image.uri, ratio: image.ratio }]];
          }
          recover();
          return [];
        }));
      let images = readPlanEntries(readRecord(FLOOR_IMAGES_KEY, savedImages), preserve(FLOOR_IMAGES_KEY, savedImages));
      let loadedGenericData: GenericMaterialData = {};
      let loadedGenericFloorImages: GenericFloorImageData = {};
      let migratedGenericData = false;
      const sanitizeFloorList = (value: unknown): string[] =>
        Array.isArray(value)
          ? Array.from(
              new Set(
                value
                  .filter((floor): floor is string => typeof floor === 'string' && floor.trim().length > 0)
                  .map((floor) => floor.trim())
              )
            )
          : [];
      let loadedFloorsByCategory = createDefaultFloorsByCategory(categories);
      if (savedFloors) {
        const parsedFloors = readMaterialJson(savedFloors,
          (value): value is unknown[] | Record<string, unknown> => Array.isArray(value) || isMaterialRecord(value),
          preserve(MATERIAL_FLOORS_KEY, savedFloors));
        if (Array.isArray(parsedFloors)) {
          const legacyFloors = sanitizeFloorList(parsedFloors);
          loadedFloorsByCategory = Object.fromEntries(
            categories.map((category) => [
              category.id,
              legacyFloors.length > 0 ? [...legacyFloors] : [...DEFAULT_MATERIAL_FLOORS],
            ])
          );
        } else if (parsedFloors && typeof parsedFloors === 'object') {
          for (const [id, floors] of Object.entries(parsedFloors)) {
            const valid = sanitizeFloorList(floors);
            if (Array.isArray(floors)) loadedFloorsByCategory[id] = valid;
          }
        }
      }

      const sanitizeStatusCategories = (value: unknown): MaterialStatusCategory[] => {
        if (!Array.isArray(value)) return [];
        const ids = new Set<string>();
        return value
          .filter(
            (status): status is MaterialStatusCategory =>
              !!status &&
              typeof status.id === 'string' &&
              status.id.trim().length > 0 &&
              typeof status.label === 'string' &&
              status.label.trim().length > 0 &&
              typeof status.color === 'string' &&
              typeof status.textColor === 'string' &&
              typeof status.icon === 'string'
          )
          .filter((status) => {
            if (ids.has(status.id)) return false;
            ids.add(status.id);
            return true;
          })
          .map((status) => {
            const color = previousStatusColors[status.color.toUpperCase()] ?? restoreTagColor(status.color, status.color);
            return { ...status, label: status.label.trim(), color, textColor: contrastingTextOn(color, status.textColor) };
          });
      };
      let loadedStatusesByCategory = createDefaultStatusesByCategory(categories);
      if (savedStatuses) {
        const parsedStatuses = readRecord(MATERIAL_STATUS_CATEGORIES_KEY, savedStatuses);
        if (parsedStatuses && typeof parsedStatuses === 'object') {
          for (const [id, entries] of Object.entries(parsedStatuses)) {
            const valid = sanitizeStatusCategories(entries);
            if (valid.length) loadedStatusesByCategory[id] = valid;
          }
        }
      }
      if (savedGenericData) {
        const parsedGenericData = readRecord(GENERIC_MATERIALS_KEY, savedGenericData);
        if (parsedGenericData && typeof parsedGenericData === 'object') {
          const recover = preserve(GENERIC_MATERIALS_KEY, savedGenericData);
          const sanitizeRecords = (records: unknown): GenericMaterialRecord[] => {
            if (!Array.isArray(records)) { recover(); return []; }
            const valid = records.filter(record => isMaterialRecord(record) && typeof record.id === 'string' &&
              typeof record.code === 'string' && record.code.trim() && typeof record.status === 'string' && record.status.trim());
            if (valid.length !== records.length) recover();
            return valid as GenericMaterialRecord[];
          };
          const sanitizedData: GenericMaterialData = Object.fromEntries(
            Object.entries(parsedGenericData).map(([categoryId, categoryData]) => {
              if (Array.isArray(categoryData)) {
                migratedGenericData = true;
                const categoryFloors = loadedFloorsByCategory[categoryId] || [...DEFAULT_MATERIAL_FLOORS];
                if (!categoryFloors.includes('6F')) categoryFloors.push('6F');
                loadedFloorsByCategory[categoryId] = categoryFloors;
                return [categoryId, { '6F': sanitizeRecords(categoryData) }];
              }
              if (!isMaterialRecord(categoryData)) { recover(); return [categoryId, {}]; }
              return [
                categoryId,
                Object.fromEntries(
                  Object.entries(categoryData).map(([floorName, records]) => [
                    floorName,
                    sanitizeRecords(records),
                  ])
                ),
              ];
            })
          );
          loadedGenericData = sanitizedData;
        }
      }

      if (savedGenericFloorImages) {
        const parsedGenericImages = readRecord(GENERIC_FLOOR_IMAGES_KEY, savedGenericFloorImages);
        const recover = preserve(GENERIC_FLOOR_IMAGES_KEY, savedGenericFloorImages);
        loadedGenericFloorImages = Object.fromEntries(Object.entries(parsedGenericImages).map(([categoryId, floorEntries]) => {
          if (isMaterialRecord(floorEntries)) return [categoryId, readPlanEntries(floorEntries, recover)];
          recover();
          return [categoryId, {}];
        }));
      }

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

      // 舊資料中的自訂樓層只補回所屬材料，避免不同子分頁再度共用樓層設定。
      const curtainFloors = loadedFloorsByCategory.curtain || [...DEFAULT_MATERIAL_FLOORS];
      [...Object.keys(data), ...Object.keys(images)].forEach((floorName) => {
        const normalized = floorName.trim();
        if (normalized && !curtainFloors.includes(normalized)) curtainFloors.push(normalized);
      });
      loadedFloorsByCategory.curtain = curtainFloors;
      Object.entries(loadedGenericData).forEach(([categoryId, floorRecords]) => {
        const categoryFloors = loadedFloorsByCategory[categoryId] || [...DEFAULT_MATERIAL_FLOORS];
        [
          ...Object.keys(floorRecords),
          ...Object.keys(loadedGenericFloorImages[categoryId] || {}),
        ].forEach((floorName) => {
          const normalized = floorName.trim();
          if (normalized && !categoryFloors.includes(normalized)) categoryFloors.push(normalized);
        });
        loadedFloorsByCategory[categoryId] = categoryFloors;
      });

      // Upgrade historical picker/cache URIs before they can disappear. New media
      // is already written to these folders; this pass protects existing records.
      let persistentMediaMigrated = false;
      const migratePlanImages = async (source: FloorImageData): Promise<FloorImageData> => {
        const entries = await Promise.all(
          Object.entries(source).map(async ([floorName, image]) => {
            try {
              if (Platform.OS === 'web' || !image?.uri || isBlankPlanUri(image.uri) || isManagedMediaUri(image.uri, 'materialPlans')) {
                return [floorName, image] as const;
              }
              const uri = await persistMediaFile(image.uri, 'materialPlans', 'plan');
              persistentMediaMigrated = true;
              return [
                floorName,
                { ...image, uri },
              ] as const;
            } catch (error) {
              console.log('遷移材料平面圖失敗', error);
              return [floorName, image] as const;
            }
          })
        );
        return Object.fromEntries(entries);
      };

      images = await migratePlanImages(images);
      loadedGenericFloorImages = Object.fromEntries(
        await Promise.all(
          Object.entries(loadedGenericFloorImages).map(async ([categoryId, floorImages]) => [
            categoryId,
            await migratePlanImages(floorImages),
          ])
        )
      );

      const migrateIssuePhotos = async <T extends IssuePhotoCarrier>(items: T[]) => {
        if (Platform.OS === 'web') return items;
        const migratedItems = await Promise.all(items.map(migrateIssuePhotoCarrier));
        if (migratedItems.some(([, didMigrate]) => didMigrate)) persistentMediaMigrated = true;
        return migratedItems.map(([item]) => item);
      };

      data = Object.fromEntries(
        await Promise.all(
          Object.entries(data).map(async ([floorName, units]) => [
            floorName,
            await migrateIssuePhotos(Array.isArray(units) ? units : []),
          ])
        )
      );
      loadedGenericData = Object.fromEntries(
        await Promise.all(
          Object.entries(loadedGenericData).map(async ([categoryId, floorRecords]) => [
            categoryId,
            Object.fromEntries(
              await Promise.all(
                Object.entries(floorRecords).map(async ([floorName, records]) => [
                  floorName,
                  await migrateIssuePhotos(Array.isArray(records) ? records : []),
                ])
              )
            ),
          ])
        )
      );

      await Promise.all([...recovery].map(async ([key, raw]) => {
        const backup = 'materialReadRecoveryV1:' + key;
        const previous = await AsyncStorage.getItem(backup);
        if (previous === raw) return;
        await AsyncStorage.setItem(previous === null ? backup : backup + ':' + Date.now(), raw);
      }));

      setFloorData(data);
      setFloorImages(images);
      setGenericMaterialData(loadedGenericData);
      setGenericFloorImages(loadedGenericFloorImages);
      setMaterialCategories(categories);
      const loadedPinStyles = readMaterialPinStyles(readMaterialJson(savedPinStyles, isMaterialRecord, () => {}));
      pinStylesRef.current = loadedPinStyles;
      setPinStyles(loadedPinStyles);
      setIssueTagOptions(readIssueTagOptions(readMaterialJson(savedIssueTags, isMaterialRecord, () => {})));
      setFloorInfoByCategory(loadedFloorInfo || {});
      setMaterialFloorsByCategory(loadedFloorsByCategory);
      setMaterialStatusesByCategory(loadedStatusesByCategory);
      AsyncStorage.setItem(MATERIAL_FLOORS_KEY, JSON.stringify(loadedFloorsByCategory)).catch(() => {});
      AsyncStorage.setItem(MATERIAL_STATUS_CATEGORIES_KEY, JSON.stringify(loadedStatusesByCategory)).catch(() => {});
      if (migrated || migratedGenericData || persistentMediaMigrated) {
        saveJsonSoon(MATERIAL_STORAGE_KEY, data).catch(() => {});
        saveJsonSoon(GENERIC_MATERIALS_KEY, loadedGenericData).catch(() => {});
        AsyncStorage.multiSet([
          [FLOOR_IMAGES_KEY, JSON.stringify(images)],
          [GENERIC_FLOOR_IMAGES_KEY, JSON.stringify(loadedGenericFloorImages)],
        ]).catch(() => {});
      }
      setMaterialRecovered(recovery.size > 0);
      setMaterialLoad('ready');
    } catch (e) {
      console.log('讀取資料失敗', e);
      setMaterialLoad('failed');
    }
  };

  const saveData = async (newData: FloorData) => {
    floorDataRef.current = newData;
    setFloorData(newData);
    // 畫面先更新；整份資料轉成文字存檔放到下一輪，不會擋住這次按鈕的畫面
    await saveJsonSoon(MATERIAL_STORAGE_KEY, newData, 0);
  };

  useEffect(() => {
    floorDataRef.current = floorData;
  }, [floorData]);

  const saveGenericMaterialData = async (next: GenericMaterialData) => {
    genericMaterialDataRef.current = next;
    setGenericMaterialData(next);
    await saveJsonSoon(GENERIC_MATERIALS_KEY, next, 0);
  };

  useEffect(() => {
    genericMaterialDataRef.current = genericMaterialData;
  }, [genericMaterialData]);

  const saveNewMaterial = async () => {
    const label = newMaterialName.normalize('NFKC').trim();
    if (!label || materialWriteLock.current) return;
    if (materialCategories.some(category => floorNameKey(category.label) === floorNameKey(label))) {
      setNewMaterialError('這個材料名稱已存在。');
      return;
    }
    const next: MaterialCategory = { id: 'custom-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      label, icon: 'cube-outline', kind: 'generic' };
    const categories = [...materialCategories, next];
    materialWriteLock.current = true;
    setAddingMaterial(true);
    try {
      await AsyncStorage.setItem(CUSTOM_MATERIALS_KEY, JSON.stringify(categories.filter(category => category.id !== 'embed')));
      setMaterialCategories(categories);
      Keyboard.dismiss();
      setNewMaterialVisible(false);
    } catch {
      setNewMaterialError('新增失敗，請再試一次。');
    } finally {
      materialWriteLock.current = false;
      setAddingMaterial(false);
    }
  };

  const setFloorView = (filter: MaterialFloorFilter, sort: MaterialFloorSort) => {
    if (filter === floorFilter && sort === floorSort) return;
    floorDragPositions.value = [];
    setFloorViews(current => ({ ...current, [materialTab]: { filter, sort } }));
  };

  const saveMaterialFloors = async (next: string[], added: string[] = [], special = false) => {
    const nextByCategory = { ...materialFloorsByCategory, [materialTab]: next };
    if (added.length) {
      const addedAt = Date.now();
      const nextInfo = { ...floorInfoByCategory, [materialTab]: {
        ...floorInfoByCategory[materialTab],
        ...Object.fromEntries(added.map(name => [name, { addedAt, ...(special ? { special: true } : {}) }])),
      } };
      await AsyncStorage.multiSet([
        [MATERIAL_FLOORS_KEY, JSON.stringify(nextByCategory)], [MATERIAL_FLOOR_INFO_KEY, JSON.stringify(nextInfo)],
      ]);
      setFloorInfoByCategory(nextInfo);
    } else {
      await AsyncStorage.setItem(MATERIAL_FLOORS_KEY, JSON.stringify(nextByCategory));
    }
    setMaterialFloorsByCategory(nextByCategory);
  };

  const saveMaterialStatuses = useCallback(async (next: MaterialStatusCategory[]) => {
    const nextByCategory = { ...materialStatusesByCategory, [materialTab]: preserveMaterialStatusRoles(next, activeStatusCategories) };
    await AsyncStorage.setItem(MATERIAL_STATUS_CATEGORIES_KEY, JSON.stringify(nextByCategory));
    setMaterialStatusesByCategory(nextByCategory);
  }, [activeStatusCategories, materialStatusesByCategory, materialTab]);

  const addMaterialFloor = async () => {
    if (floorWriteLock.current) return;
    const floorName = newFloorName.normalize('NFKC').trim();
    if (!floorName || reservedFloorNames.has(floorNameKey(floorName))) {
      Alert.alert('請輸入有效的樓層名稱', '例如 B2F、1F、屋突層或機房層。');
      return;
    }
    if (materialFloors.some(floor => floorNameKey(floor) === floorNameKey(floorName))) {
      Alert.alert('樓層已存在', `「${floorName}」已經在樓層清單中。`);
      return;
    }
    floorWriteLock.current = true;
    try {
      await saveMaterialFloors(insertFloorsAtAnchor(materialFloors, [floorName], floorInsertAnchor), [floorName], floorAddMode === 'special');
      if (floorFilter === 'issues' || (floorFilter === 'special' && floorAddMode === 'single' && materialFloorNumber(floorName) !== null)) {
        setFloorView('all', floorSort);
      }
      setNewFloorName('');
      Keyboard.dismiss();
    } catch (error) {
      console.log('新增材料樓層失敗', error);
      Alert.alert('新增失敗', '目前無法儲存此樓層，請再試一次。');
    } finally {
      floorWriteLock.current = false;
    }
  };

  const addMaterialFloorRange = async () => {
    if (floorWriteLock.current) return;
    const start = Number.parseInt(rangeFloorStart, 10);
    const end = Number.parseInt(rangeFloorEnd, 10);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < 1) {
      Alert.alert('請輸入正確樓層區間', '起始與結束樓層請輸入大於 0 的整數。');
      return;
    }
    if (start > end) {
      Alert.alert('樓層區間錯誤', '起始樓層不可大於結束樓層。');
      return;
    }
    if (end - start + 1 > 200) {
      Alert.alert('一次最多新增 200 層', '請縮小樓層區間後再試一次。');
      return;
    }

    const requestedFloors = Array.from({ length: end - start + 1 }, (_, index) => `${start + index}F`);
    const existingFloors = new Set(materialFloors.map(floorNameKey));
    const newFloors = requestedFloors.filter(floorName => !existingFloors.has(floorNameKey(floorName)));
    if (newFloors.length === 0) {
      Alert.alert('區間已經存在', `${start}F～${end}F 都已經在樓層清單中。`);
      return;
    }

    floorWriteLock.current = true;
    try {
      await saveMaterialFloors(insertFloorsAtAnchor(materialFloors, newFloors, floorInsertAnchor), newFloors);
      if (floorFilter !== 'all') setFloorView('all', floorSort);
      Keyboard.dismiss();
      Alert.alert(
        '區間新增完成',
        `已新增 ${newFloors.length} 個樓層${newFloors.length < requestedFloors.length ? '，重複樓層已自動略過。' : '。'}`
      );
    } catch (error) {
      console.log('批次新增材料樓層失敗', error);
      Alert.alert('新增失敗', '目前無法儲存此樓層區間，請再試一次。');
    } finally {
      floorWriteLock.current = false;
    }
  };

  const openFloorPositionPickerForAdd = () => {
    setMovingFloorName(null);
    setFloorPositionSearch('');
    setFloorPositionPickerVisible(true);
  };

  const openFloorPositionPickerForMove = (floorName: string) => {
    setMovingFloorName(floorName);
    setFloorPositionSearch('');
    setFloorPositionPickerVisible(true);
  };

  const closeFloorPositionPicker = () => {
    Keyboard.dismiss();
    setFloorPositionPickerVisible(false);
    setMovingFloorName(null);
    setFloorPositionSearch('');
  };

  const closeFloorManager = () => {
    Keyboard.dismiss();
    cancelRenameMaterialFloor();
    setFloorPositionPickerVisible(false);
    setMovingFloorName(null);
    setFloorPositionSearch('');
    setFloorListDragging(false);
    setFloorOptionsOrigin(null);
    setFloorManagerVisible(false);
    setFloorReordering(false);
  };

  const openFloorReordering = () => {
    Keyboard.dismiss();
    setFloorView('all', 'manual');
    setFloorOptionsOrigin(null);
    setFloorReordering(true);
    setFloorManagerVisible(true);
  };

  const closeFloorOptions = () => {
    if (floorOptionsOrigin === 'list') closeFloorManager();
    else setFloorOptionsOrigin(null);
  };

  const selectFloorPosition = async (anchor: FloorInsertAnchor) => {
    if (floorWriteLock.current) return;
    if (!movingFloorName) {
      setFloorInsertAnchor(anchor);
      setFloorPositionPickerVisible(false);
      setFloorPositionSearch('');
      return;
    }

    const floorsWithoutMoving = materialFloors.filter((floor) => floor !== movingFloorName);
    const nextFloors = insertFloorsAtAnchor(floorsWithoutMoving, [movingFloorName], anchor);
    floorWriteLock.current = true;
    try {
      await saveMaterialFloors(nextFloors);
      setFloorView('all', 'manual');
      setFloorPositionPickerVisible(false);
      setMovingFloorName(null);
      setFloorPositionSearch('');
    } catch (error) {
      console.log('移動材料樓層失敗', error);
      Alert.alert('移動失敗', '目前無法儲存新的樓層順序，請再試一次。');
    } finally {
      floorWriteLock.current = false;
    }
  };

  const handleFloorDragActiveChange = useCallback((active: boolean) => {
    setFloorListDragging(active);
  }, []);

  const handleFloorDragMove = useCallback(
    (from: number, to: number) => {
      if (from === to || !manualFloorView || floorWriteLock.current) return;
      const previousFloors = materialFloors;
      const nextFloors = moveArrayItem(previousFloors, from, to);
      const nextByCategory = { ...materialFloorsByCategory, [materialTab]: nextFloors };
      floorWriteLock.current = true;
      setMaterialFloorsByCategory(nextByCategory);
      AsyncStorage.setItem(MATERIAL_FLOORS_KEY, JSON.stringify(nextByCategory)).catch((error) => {
        console.log('拖曳移動材料樓層失敗', error);
        setMaterialFloorsByCategory((current) => ({ ...current, [materialTab]: previousFloors }));
        Alert.alert('移動失敗', '目前無法儲存新的樓層順序，請再試一次。');
      }).finally(() => { floorWriteLock.current = false; });
    },
    [manualFloorView, materialFloors, materialFloorsByCategory, materialTab]
  );

  const deleteMaterialFloor = (floorName: string) => {
    const isCurtainCategory = materialTab === 'curtain';
    const itemCount = isCurtainCategory
      ? floorData[floorName]?.length || 0
      : genericMaterialData[materialTab]?.[floorName]?.length || 0;
    const hasImage = isCurtainCategory
      ? !!floorImages[floorName]
      : !!genericFloorImages[materialTab]?.[floorName];
    const dataSummary = [
      itemCount > 0 ? `${itemCount} 筆${activeMaterialCategory?.label || '材料'}` : null,
      hasImage ? '1 張樓層圖面' : null,
    ].filter(Boolean).join('、');

    Alert.alert(
      `刪除 ${floorName}？`,
      dataSummary
        ? `此樓層包含${dataSummary}，刪除後無法復原。`
        : `此樓層還沒有材料資料，刪除後只會從「${activeMaterialCategory?.label || '目前材料'}」移除。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '刪除',
          style: 'destructive',
          onPress: async () => {
            if (floorWriteLock.current) return;
            floorWriteLock.current = true;
            const nextFloors = materialFloors.filter((floor) => floor !== floorName);
            const nextFloorsByCategory = {
              ...materialFloorsByCategory,
              [materialTab]: nextFloors,
            };
            const nextFloorData = { ...floorData };
            const nextFloorImages = { ...floorImages };
            const nextGenericData = { ...genericMaterialData };
            const nextGenericFloorImages = { ...genericFloorImages };
            const nextFloorInfo = { ...floorInfoByCategory[materialTab] };
            delete nextFloorInfo[floorName];
            const nextInfoByCategory = { ...floorInfoByCategory, [materialTab]: nextFloorInfo };
            if (isCurtainCategory) {
              delete nextFloorData[floorName];
              delete nextFloorImages[floorName];
            } else {
              const nextCategoryRecords = { ...(nextGenericData[materialTab] || {}) };
              delete nextCategoryRecords[floorName];
              nextGenericData[materialTab] = nextCategoryRecords;
              const nextCategoryImages = { ...(nextGenericFloorImages[materialTab] || {}) };
              delete nextCategoryImages[floorName];
              nextGenericFloorImages[materialTab] = nextCategoryImages;
            }

            try {
              await Promise.all([
                AsyncStorage.setItem(MATERIAL_FLOORS_KEY, JSON.stringify(nextFloorsByCategory)),
                AsyncStorage.setItem(MATERIAL_FLOOR_INFO_KEY, JSON.stringify(nextInfoByCategory)),
                saveJsonSoon(MATERIAL_STORAGE_KEY, nextFloorData, 0),
                AsyncStorage.setItem(FLOOR_IMAGES_KEY, JSON.stringify(nextFloorImages)),
                saveJsonSoon(GENERIC_MATERIALS_KEY, nextGenericData, 0),
                AsyncStorage.setItem(GENERIC_FLOOR_IMAGES_KEY, JSON.stringify(nextGenericFloorImages)),
              ]);
              setFloorInfoByCategory(nextInfoByCategory);
              setMaterialFloorsByCategory(nextFloorsByCategory);
              floorDataRef.current = nextFloorData;
              setFloorData(nextFloorData);
              setFloorImages(nextFloorImages);
              setGenericMaterialData(nextGenericData);
              setGenericFloorImages(nextGenericFloorImages);
              const deletedCategory = materialCategories.find((item) => item.id === materialTab);
              if (deletedCategory) {
                await syncIssueRecordsForFloor(deletedCategory, floorName, []);
              }
              // 「檔案儲存」裡這層樓的照片和檔案也一起刪掉
              void loadMaterialFiles().then(async files => {
                const { store, removed } = removeFloorFiles(files, materialTab, floorName);
                if (!removed.length) return;
                await saveMaterialFiles(store);
                removed.forEach(deleteStoredMaterialFile);
              }).catch(error => console.log('刪除樓層檔案失敗', error));
              if (floorInsertAnchor === floorName) setFloorInsertAnchor('__end__');
              if (editingFloorName === floorName) cancelRenameMaterialFloor();
              if (detailFloor === floorName) setDetailFloor(null);
            } catch (error) {
              console.log('刪除材料樓層失敗', error);
              Alert.alert('刪除失敗', '目前無法刪除此樓層，請再試一次。');
            } finally {
              floorWriteLock.current = false;
            }
          },
        },
      ]
    );
  };

  const beginRenameMaterialFloor = (floorName: string) => {
    setEditingFloorName(floorName);
    setEditingFloorValue(floorName);
  };

  const cancelRenameMaterialFloor = () => {
    setEditingFloorName(null);
    setEditingFloorValue('');
  };

  const deleteFloorLatest = useRef(deleteMaterialFloor);
  deleteFloorLatest.current = deleteMaterialFloor;
  const deleteFloorStable = useCallback((key: string) => deleteFloorLatest.current(key), []);

  const renameMaterialFloor = async () => {
    if (!editingFloorName || floorWriteLock.current) return;
    const nextName = editingFloorValue.normalize('NFKC').trim();
    if (!nextName || reservedFloorNames.has(floorNameKey(nextName))) {
      Alert.alert('請輸入有效的樓層名稱');
      return;
    }
    if (nextName === editingFloorName) {
      cancelRenameMaterialFloor();
      return;
    }
    if (
      materialFloors.some(
        (floor) =>
          floor !== editingFloorName && floorNameKey(floor) === floorNameKey(nextName)
      )
    ) {
      Alert.alert('樓層名稱重複', `「${nextName}」已經存在。`);
      return;
    }

    const nextFloors = materialFloors.map((floor) =>
      floor === editingFloorName ? nextName : floor
    );
    const nextFloorsByCategory = {
      ...materialFloorsByCategory,
      [materialTab]: nextFloors,
    };
    const nextFloorData = { ...floorData };
    const nextFloorImages = { ...floorImages };
    const nextGenericData = { ...genericMaterialData };
    const nextGenericFloorImages = { ...genericFloorImages };
    const nextFloorInfo = { ...floorInfoByCategory[materialTab] };
    if (Object.hasOwn(nextFloorInfo, editingFloorName)) {
      nextFloorInfo[nextName] = nextFloorInfo[editingFloorName];
      delete nextFloorInfo[editingFloorName];
    }
    const nextInfoByCategory = { ...floorInfoByCategory, [materialTab]: nextFloorInfo };
    if (materialTab === 'curtain') {
      const sourceUnits = floorData[editingFloorName] || [];
      const targetUnits = floorData[nextName] || [];
      const unitIds = new Set(targetUnits.map((unit) => unit.id));
      const mergedUnits = [
        ...targetUnits,
        ...sourceUnits.filter((unit) => !unitIds.has(unit.id)),
      ];
      delete nextFloorData[editingFloorName];
      if (mergedUnits.length > 0) nextFloorData[nextName] = mergedUnits;
      const sourceImage = nextFloorImages[editingFloorName];
      delete nextFloorImages[editingFloorName];
      if (sourceImage && !nextFloorImages[nextName]) nextFloorImages[nextName] = sourceImage;
    } else {
      const categoryRecords = genericMaterialData[materialTab] || {};
      const sourceRecords = categoryRecords[editingFloorName] || [];
      const targetRecords = categoryRecords[nextName] || [];
      const codes = new Set(targetRecords.map((record) => record.code.toLocaleUpperCase()));
      const mergedRecords = [
        ...targetRecords,
        ...sourceRecords.filter((record) => !codes.has(record.code.toLocaleUpperCase())),
      ];
      const nextCategoryRecords = { ...categoryRecords };
      delete nextCategoryRecords[editingFloorName];
      if (mergedRecords.length > 0) nextCategoryRecords[nextName] = mergedRecords;
      nextGenericData[materialTab] = nextCategoryRecords;
      const categoryImages = genericFloorImages[materialTab] || {};
      const nextCategoryImages = { ...categoryImages };
      const sourceImage = nextCategoryImages[editingFloorName];
      delete nextCategoryImages[editingFloorName];
      if (sourceImage && !nextCategoryImages[nextName]) nextCategoryImages[nextName] = sourceImage;
      nextGenericFloorImages[materialTab] = nextCategoryImages;
    }

    floorWriteLock.current = true;
    try {
      await Promise.all([
        AsyncStorage.setItem(MATERIAL_FLOORS_KEY, JSON.stringify(nextFloorsByCategory)),
        AsyncStorage.setItem(MATERIAL_FLOOR_INFO_KEY, JSON.stringify(nextInfoByCategory)),
        saveJsonSoon(MATERIAL_STORAGE_KEY, nextFloorData, 0),
        AsyncStorage.setItem(FLOOR_IMAGES_KEY, JSON.stringify(nextFloorImages)),
        saveJsonSoon(GENERIC_MATERIALS_KEY, nextGenericData, 0),
        AsyncStorage.setItem(GENERIC_FLOOR_IMAGES_KEY, JSON.stringify(nextGenericFloorImages)),
      ]);
      setMaterialFloorsByCategory(nextFloorsByCategory);
      setFloorInfoByCategory(nextInfoByCategory);
      floorDataRef.current = nextFloorData;
      setFloorData(nextFloorData);
      setFloorImages(nextFloorImages);
      setGenericMaterialData(nextGenericData);
      setGenericFloorImages(nextGenericFloorImages);
      const renamedCategory = materialCategories.find((item) => item.id === materialTab);
      if (renamedCategory) {
        const renamedItems = renamedCategory.kind === 'curtain'
          ? nextFloorData[nextName] || []
          : nextGenericData[renamedCategory.id]?.[nextName] || [];
        await syncMaterialFloorIssuesToVoiceLogs({
          categoryId: renamedCategory.id,
          categoryLabel: renamedCategory.label,
          floorKey: editingFloorName,
          issues: [],
        });
        await syncMaterialFloorIssuesToVoiceLogs({
          categoryId: renamedCategory.id,
          categoryLabel: renamedCategory.label,
          floorKey: nextName,
          issues: renamedItems
            .filter((item) => item.hasIssue)
            .map((item) => ({
              itemId: item.id,
              materialCode: 'code' in item ? item.code : item.id,
              note: item.issueNote,
              photoUris: item.issuePhotos,
              photoDescriptions: item.issuePhotoDescriptions,
            })),
        });
      }
      // 「檔案儲存」的檔案跟著搬到新的樓層名稱
      const renamedFrom = editingFloorName;
      void loadMaterialFiles().then(files => {
        const moved = renameFloorFiles(files, materialTab, renamedFrom, nextName);
        return moved === files ? undefined : saveMaterialFiles(moved);
      }).catch(error => console.log('搬移樓層檔案失敗', error));
      if (floorInsertAnchor === editingFloorName) setFloorInsertAnchor(nextName);
      if (detailFloor === editingFloorName) setDetailFloor(nextName);
      cancelRenameMaterialFloor();
    } catch (error) {
      console.log('重新命名材料樓層失敗', error);
      Alert.alert('修改失敗', '資料尚未變更，請再試一次。');
    } finally {
      floorWriteLock.current = false;
    }
  };

  const activeMaterialCategory = materialCategories.find(
    (category) => category.id === materialTab
  );
  const activeGenericFloorData = useMemo(
    () =>
      activeMaterialCategory?.kind === 'generic'
        ? genericMaterialData[activeMaterialCategory.id] || {}
        : {},
    [activeMaterialCategory, genericMaterialData]
  );
  const activeGenericRecords = useMemo(
    () =>
      activeMaterialCategory?.kind === 'generic' && detailFloor
        ? activeGenericFloorData[detailFloor] || []
        : [],
    [activeGenericFloorData, activeMaterialCategory?.kind, detailFloor]
  );
  const activeGenericFloorImage =
    activeMaterialCategory?.kind === 'generic' && detailFloor
      ? genericFloorImages[activeMaterialCategory.id]?.[detailFloor]
      : undefined;

  const cloneIssueItems = useCallback(
    (items: readonly (Unit | GenericMaterialRecord)[]): (Unit | GenericMaterialRecord)[] =>
      items.map((item) => ({
        ...item,
        issuePhotos: [...(item.issuePhotos || [])],
        issueTags: [...(item.issueTags || [])],
        issuePhotoDescriptions: { ...(item.issuePhotoDescriptions || {}) },
        ...(item.issuePhotoEditorStates ? { issuePhotoEditorStates: { ...item.issuePhotoEditorStates } } : {}),
      })),
    []
  );

  const syncIssueRecordsForFloor = useCallback(
    (category: MaterialCategory, floorKey: string, items: (Unit | GenericMaterialRecord)[]) =>
      syncMaterialFloorIssuesToVoiceLogs({
        categoryId: category.id,
        categoryLabel: category.label,
        floorKey,
        issues: items
          .filter((item) => item.hasIssue)
          .map((item) => ({
            itemId: item.id,
            materialCode: 'code' in item ? item.code : item.id,
            note: item.issueNote,
            photoUris: item.issuePhotos,
            photoDescriptions: item.issuePhotoDescriptions,
          })),
      }).catch((error) => console.log('同步缺失至 AI 語音備忘錄失敗', error)),
    []
  );

  /** 修改材料名稱：預埋件另外記在內建名稱，自訂材料改清單；有缺失的樓層會重新同步到備忘錄。 */
  const saveMaterialRename = async () => {
    const id = renamingMaterialId;
    const target = materialCategories.find((category) => category.id === id);
    if (!id || !target || materialWriteLock.current) return;
    const { label, error } = checkMaterialName(
      newMaterialName,
      materialCategories.filter((category) => category.id !== id).map((category) => category.label)
    );
    if (error) {
      setNewMaterialError(error);
      return;
    }
    if (label === target.label) {
      Keyboard.dismiss();
      setNewMaterialVisible(false);
      return;
    }
    const categories = materialCategories.map((category) => category.id === id ? { ...category, label } : category);
    materialWriteLock.current = true;
    setAddingMaterial(true);
    try {
      if (id === EMBEDDED_MATERIAL.id) {
        await AsyncStorage.setItem(MATERIAL_BUILTIN_LABELS_KEY, JSON.stringify({ embed: label }));
      } else {
        await AsyncStorage.setItem(CUSTOM_MATERIALS_KEY, JSON.stringify(categories.filter((category) => category.id !== 'embed')));
      }
      setMaterialCategories(categories);
      Keyboard.dismiss();
      setNewMaterialVisible(false);
      const renamed = { ...target, label };
      const floors: Record<string, (Unit | GenericMaterialRecord)[]> = renamed.kind === 'curtain'
        ? floorDataRef.current
        : genericMaterialDataRef.current[id] || {};
      for (const [floorKey, items] of Object.entries(floors)) {
        if (items.some((item) => item.hasIssue)) await syncIssueRecordsForFloor(renamed, floorKey, items);
      }
    } catch {
      setNewMaterialError('改名失敗，請再試一次。');
    } finally {
      materialWriteLock.current = false;
      setAddingMaterial(false);
    }
  };

  const openMaterialRename = (category: MaterialCategory) => {
    setRenamingMaterialId(category.id);
    setNewMaterialName(category.label);
    setNewMaterialError('');
    setNewMaterialVisible(true);
  };

  /** 點位樣式即時套用；停手 0.4 秒後才寫入，拖拉桿時不會一直存檔。 */
  const changePinStyle = (categoryId: string, style: MaterialPinStyle) => {
    const next = { ...pinStylesRef.current, [categoryId]: style };
    pinStylesRef.current = next;
    setPinStyles(next);
    if (pinStyleSaveTimer.current) clearTimeout(pinStyleSaveTimer.current);
    pinStyleSaveTimer.current = setTimeout(() => {
      AsyncStorage.setItem(MATERIAL_PIN_STYLES_KEY, JSON.stringify(pinStylesRef.current))
        .catch((error) => console.log('儲存點位樣式失敗', error));
    }, 400);
  };

  const makeStampSnapshot = useCallback((): StampHistorySnapshot | null => {
    if (!detailFloor || !activeMaterialCategory) return null;
    const items = activeMaterialCategory.kind === 'curtain'
      ? floorDataRef.current[detailFloor] || []
      : genericMaterialDataRef.current[activeMaterialCategory.id]?.[detailFloor] || [];
    return {
      categoryId: activeMaterialCategory.id,
      categoryLabel: activeMaterialCategory.label,
      kind: activeMaterialCategory.kind,
      floorKey: detailFloor,
      items: cloneIssueItems(items),
    };
  }, [activeMaterialCategory, cloneIssueItems, detailFloor]);

  const pushStampHistory = useCallback(() => {
    const snapshot = makeStampSnapshot();
    if (!snapshot) return;
    stampUndoStackRef.current = [...stampUndoStackRef.current.slice(-29), snapshot];
    stampRedoStackRef.current = [];
    setCanStampUndo(true);
    setCanStampRedo(false);
  }, [makeStampSnapshot]);

  const applyStampSnapshot = useCallback(
    async (snapshot: StampHistorySnapshot) => {
      const category = materialCategories.find((item) => item.id === snapshot.categoryId);
      if (!category) return;
      const snapshotById = new Map(snapshot.items.map((item) => [item.id, item]));
      const restoreStampFields = <T extends Unit | GenericMaterialRecord>(item: T): T => {
        const saved = snapshotById.get(item.id);
        if (!saved) return item;
        const {
          hasIssue: _hasIssue,
          issueNote: _issueNote,
          issuePhotos: _issuePhotos,
          issuePhotoDescriptions: _issuePhotoDescriptions,
          issuePhotoEditorStates: _issuePhotoEditorStates,
          issueTags: _issueTags,
          issueUpdatedAt: _issueUpdatedAt,
          ...base
        } = item;
        return {
          ...base,
          status: saved.status,
          ...(saved.hasIssue
            ? {
                hasIssue: true,
                issueNote: saved.issueNote,
                issuePhotos: [...(saved.issuePhotos || [])],
                issuePhotoDescriptions: { ...(saved.issuePhotoDescriptions || {}) },
                ...(saved.issuePhotoEditorStates ? { issuePhotoEditorStates: { ...saved.issuePhotoEditorStates } } : {}),
                issueTags: [...(saved.issueTags || [])],
                issueUpdatedAt: saved.issueUpdatedAt,
              }
            : {}),
        } as T;
      };
      if (snapshot.kind === 'curtain') {
        const current = floorDataRef.current[snapshot.floorKey] || [];
        const restored = current.map(restoreStampFields);
        await saveData({ ...floorDataRef.current, [snapshot.floorKey]: restored });
        await syncIssueRecordsForFloor(category, snapshot.floorKey, restored);
      } else {
        const data = genericMaterialDataRef.current;
        const current = data[snapshot.categoryId]?.[snapshot.floorKey] || [];
        const restored = current.map(restoreStampFields);
        await saveGenericMaterialData({
          ...data,
          [snapshot.categoryId]: {
            ...(data[snapshot.categoryId] || {}),
            [snapshot.floorKey]: restored,
          },
        });
        await syncIssueRecordsForFloor(category, snapshot.floorKey, restored);
      }
    },
    [materialCategories, syncIssueRecordsForFloor]
  );

  const handleStampUndo = useCallback(() => {
    const previous = stampUndoStackRef.current.at(-1);
    const current = makeStampSnapshot();
    if (!previous || !current) return;
    stampUndoStackRef.current = stampUndoStackRef.current.slice(0, -1);
    stampRedoStackRef.current = [...stampRedoStackRef.current.slice(-29), current];
    setCanStampUndo(stampUndoStackRef.current.length > 0);
    setCanStampRedo(true);
    applyStampSnapshot(previous).catch(() => Alert.alert('復原失敗', '無法復原上一個印章動作，請再試一次。'));
  }, [applyStampSnapshot, makeStampSnapshot]);

  const handleStampRedo = useCallback(() => {
    const next = stampRedoStackRef.current.at(-1);
    const current = makeStampSnapshot();
    if (!next || !current) return;
    stampRedoStackRef.current = stampRedoStackRef.current.slice(0, -1);
    stampUndoStackRef.current = [...stampUndoStackRef.current.slice(-29), current];
    setCanStampRedo(stampRedoStackRef.current.length > 0);
    setCanStampUndo(true);
    applyStampSnapshot(next).catch(() => Alert.alert('重做失敗', '無法套用下一個印章動作，請再試一次。'));
  }, [applyStampSnapshot, makeStampSnapshot]);

  useEffect(() => {
    stampUndoStackRef.current = [];
    stampRedoStackRef.current = [];
    setCanStampUndo(false);
    setCanStampRedo(false);
  }, [detailFloor, materialTab]);
  const [settingsNotice, setSettingsNotice] = useState('');

  const closeMaterialSettings = () => {
    if (settingsWriteLock.current) return;
    Keyboard.dismiss();
    setMaterialSettings(false);
  };

  const openMaterialSettings = () => {
    setSettingsNotice('');
    setNewStatusName('');
    setEditingStatusId(null);
    setStatusPaletteId(null);
    setStatusDragging(false);
    statusDropMarker.value = null;
    statusDragPositions.value = [];
    setMaterialSettings(true);
  };

  const writeMaterialSettings = useCallback(async (work: () => Promise<void>, errorMessage: string) => {
    if (settingsWriteLock.current) return;
    settingsWriteLock.current = true;
    setSavingSettings(true);
    setSettingsNotice('');
    try {
      await work();
    } catch (error) {
      console.log('寫入材料設定失敗', error);
      setSettingsNotice(errorMessage);
    } finally {
      settingsWriteLock.current = false;
      setSavingSettings(false);
    }
  }, []);

  const saveStatusLabel = () => {
    const label = newStatusName.trim();
    if (!materialTab || !label) return;
    if (activeStatusCategories.some((status) => status.id !== editingStatusId &&
      status.label.normalize('NFKC').toLocaleLowerCase() === label.normalize('NFKC').toLocaleLowerCase())) {
      setSettingsNotice('此材料已有同名標籤。');
      return;
    }
    void writeMaterialSettings(async () => {
      const colorChoices = STATUS_COLOR_OPTIONS;
      const color = colorChoices.find((option) => !activeStatusCategories.some((status) => status.color === option)) ??
        colorChoices[activeStatusCategories.length % colorChoices.length];
      const newStatus: MaterialStatusCategory = {
        id: 'status_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6),
        label, color, textColor: contrastingTextOn(color), icon: 'ellipse-outline',
      };
      const next = editingStatusId
        ? activeStatusCategories.map((status) => status.id === editingStatusId ? { ...status, label } : status)
        : [...activeStatusCategories, newStatus];
      await saveMaterialStatuses(next);
      setEditingStatusId(null);
      setNewStatusName('');
      Keyboard.dismiss();
    }, '無法儲存進度標籤，請再試一次。');
  };

  const moveStatus = useCallback((from: number, to: number) => {
    if (from === to || !activeStatusCategories[from] || !activeStatusCategories[to]) return;
    const next = [...activeStatusCategories];
    const [status] = next.splice(from, 1);
    next.splice(to, 0, status);
    void writeMaterialSettings(() => saveMaterialStatuses(next), '無法儲存標籤順序，請再試一次。');
  }, [activeStatusCategories, saveMaterialStatuses, writeMaterialSettings]);

  function changeStatusColor(id: string, color: string) {
    const next = activeStatusCategories.map(status =>
      status.id === id ? { ...status, color, textColor: contrastingTextOn(color) } : status);
    void writeMaterialSettings(() => saveMaterialStatuses(next), '無法儲存標籤顏色，請再試一次。');
  }

  const removeStatusCategory = (status: MaterialStatusCategory) => {
    if (activeStatusCategories.length <= 1) {
      setSettingsNotice('每種材料至少要保留一個進度標籤。');
      return;
    }
    const remaining = activeStatusCategories.filter((item) => item.id !== status.id);
    const fallback = remaining.find(item => item.id === initialStatusId) ?? remaining[0];
    const title = '刪除「' + status.label + '」？';
    const message = '使用此標籤的編號會改成「' + fallback.label + '」。';
    const remove = () => void writeMaterialSettings(async () => {
      const nextStatuses = { ...materialStatusesByCategory,
        [materialTab]: preserveMaterialStatusRoles(remaining, activeStatusCategories) };
      const reassign = <T extends { status: string }>(rows: Record<string, T[]>) =>
        Object.fromEntries(Object.entries(rows).map(([floor, items]) => [floor,
          items.map((item) => item.status === status.id ? { ...item, status: fallback.id } : item)]));
      if (materialTab === 'curtain') {
        const next = reassign(floorDataRef.current);
        await Promise.all([saveJsonSoon(MATERIAL_STORAGE_KEY, next, 0),
          AsyncStorage.setItem(MATERIAL_STATUS_CATEGORIES_KEY, JSON.stringify(nextStatuses))]);
        floorDataRef.current = next;
        setFloorData(next);
      } else {
        const all = genericMaterialDataRef.current;
        const next = { ...all, [materialTab]: reassign(all[materialTab] || {}) };
        await Promise.all([saveJsonSoon(GENERIC_MATERIALS_KEY, next, 0),
          AsyncStorage.setItem(MATERIAL_STATUS_CATEGORIES_KEY, JSON.stringify(nextStatuses))]);
        genericMaterialDataRef.current = next;
        setGenericMaterialData(next);
      }
      setMaterialStatusesByCategory(nextStatuses);
      if (activeAction === status.id) setActiveAction(null);
      if (statusPaletteId === status.id) setStatusPaletteId(null);
      if (editingStatusId === status.id) {
        setEditingStatusId(null);
        setNewStatusName('');
      }
    }, '無法刪除標籤，請再試一次。');
    if (Platform.OS === 'web') {
      if (window.confirm(title + '\n' + message)) remove();
    } else {
      Alert.alert(title, message, [{ text: '取消', style: 'cancel' }, { text: '刪除', style: 'destructive', onPress: remove }]);
    }
  };

  const generateGenericMaterials = async (requested: string[]) => {
    if (!activeMaterialCategory || activeMaterialCategory.kind !== 'generic' || !detailFloor) return 0;
    const category = activeMaterialCategory.id;
    const stored = genericMaterialDataRef.current;
    const floors = stored[category] ?? {};
    const existing = floors[detailFloor] ?? [];
    const { additions } = partitionMaterialCodes(requested, existing.map(record => record.code));
    if (!additions.length) return 0;
    const createdAt = Date.now();
    const batch = createdAt.toString(36) + '-' + Math.random().toString(36).slice(2, 8);
    const newRecords = additions.map((code, index) => ({
      id: category + '-' + batch + '-' + index,
      code,
      status: initialStatusId,
      createdAt,
    }));
    const next = { ...stored, [category]: { ...floors, [detailFloor]: [...existing, ...newRecords] } };
    await saveJsonSoon(GENERIC_MATERIALS_KEY, next, 0);
    genericMaterialDataRef.current = next;
    setGenericMaterialData(next);
    return newRecords.length;
  };

  const updateGenericMaterialStatus = async (recordId: string, status: UnitStatus) => {
    if (!activeMaterialCategory || activeMaterialCategory.kind !== 'generic' || !detailFloor) return;
    pushStampHistory();
    const nextRecords = activeGenericRecords.map((record) =>
      record.id === recordId ? { ...record, status } : record
    );
    try {
      await saveGenericMaterialData({
        ...genericMaterialData,
        [activeMaterialCategory.id]: {
          ...activeGenericFloorData,
          [detailFloor]: nextRecords,
        },
      });
    } catch (error) {
      console.log('更新材料狀態失敗', error);
      Alert.alert('更新失敗', '目前無法儲存材料狀態。');
    }
  };

  const saveActiveGenericRecords = useCallback(
    async (nextRecords: GenericMaterialRecord[]) => {
      if (!activeMaterialCategory || activeMaterialCategory.kind !== 'generic' || !detailFloor) return;
      await saveGenericMaterialData({
        ...genericMaterialData,
        [activeMaterialCategory.id]: {
          ...(genericMaterialData[activeMaterialCategory.id] || {}),
          [detailFloor]: nextRecords,
        },
      });
    },
    [activeMaterialCategory, detailFloor, genericMaterialData]
  );

  const pushGenericPinUndo = useCallback(() => {
    genericPinUndoStackRef.current = [
      ...genericPinUndoStackRef.current.slice(-29),
      activeGenericRecords.map((record) => ({ ...record })),
    ];
    setCanGenericPinUndo(true);
  }, [activeGenericRecords]);

  const handleGenericPinUndo = useCallback(() => {
    const stack = genericPinUndoStackRef.current;
    if (stack.length === 0) return;
    const previous = stack[stack.length - 1];
    genericPinUndoStackRef.current = stack.slice(0, -1);
    setCanGenericPinUndo(genericPinUndoStackRef.current.length > 0);
    saveActiveGenericRecords(restoreMaterialPlanPositions(activeGenericRecords, previous)).catch(() => {
      Alert.alert('復原失敗', '目前無法還原上一個打點位置。');
    });
  }, [activeGenericRecords, saveActiveGenericRecords]);

  const placeGenericPinAt = useCallback(
    (recordId: string, xPct: number, yPct: number) => {
      const recordIndex = activeGenericRecords.findIndex((record) => record.id === recordId);
      if (recordIndex < 0) return;
      pushGenericPinUndo();
      const nextRecords = activeGenericRecords.map((record) =>
        record.id === recordId ? { ...record, x: xPct, y: yPct } : record
      );
      saveActiveGenericRecords(nextRecords).catch(() => {
        Alert.alert('打點失敗', '目前無法儲存此點位。');
      });
      setBindingUnitId(null);
    },
    [activeGenericRecords, pushGenericPinUndo, saveActiveGenericRecords]
  );

  const moveGenericPinAt = useCallback(
    (recordId: string, xPct: number, yPct: number) => {
      if (!activeGenericRecords.some((record) => record.id === recordId)) return;
      pushGenericPinUndo();
      saveActiveGenericRecords(
        activeGenericRecords.map((record) =>
          record.id === recordId ? { ...record, x: xPct, y: yPct } : record
        )
      ).catch(() => {
        Alert.alert('移動失敗', '目前無法儲存新的點位。');
      });
    },
    [activeGenericRecords, pushGenericPinUndo, saveActiveGenericRecords]
  );

  const clearAllGenericPins = useCallback(() => {
    if (!activeGenericRecords.some((record) => record.x !== undefined)) {
      Alert.alert('還沒有打點', '圖面上沒有點位可以清除。');
      return;
    }
    Alert.alert('清除全部打點', '編號與進度狀態會保留，只清除圖面上的點位。', [
      { text: '取消', style: 'cancel' },
      {
        text: '清除打點',
        style: 'destructive',
        onPress: () => {
          pushGenericPinUndo();
          const cleared = activeGenericRecords.map((record) => {
            const { x: _x, y: _y, ...rest } = record;
            return rest;
          });
          saveActiveGenericRecords(cleared).catch(() => {
            Alert.alert('清除失敗', '目前無法清除點位。');
          });
          setBindingUnitId(null);
        },
      },
    ]);
  }, [activeGenericRecords, pushGenericPinUndo, saveActiveGenericRecords]);

  const removeGenericMaterialRecord = (record: GenericMaterialRecord) => {
    if (!activeMaterialCategory || activeMaterialCategory.kind !== 'generic' || !detailFloor) return;
    Alert.alert('刪除材料編號', `確定刪除「${record.code}」？`, [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          const nextRecords = activeGenericRecords.filter((item) => item.id !== record.id);
          saveGenericMaterialData({
            ...genericMaterialData,
            [activeMaterialCategory.id]: {
              ...activeGenericFloorData,
              [detailFloor]: nextRecords,
            },
          })
            .then(() => syncIssueRecordsForFloor(activeMaterialCategory, detailFloor, nextRecords))
            .catch((error) => {
              console.log('刪除材料編號失敗', error);
              Alert.alert('刪除失敗', '目前無法刪除此編號。');
            });
        },
      },
    ]);
  };

  const clearAllGenericMaterialRecords = () => {
    if (!activeMaterialCategory || activeMaterialCategory.kind !== 'generic' || !detailFloor) return;
    if (activeGenericRecords.length === 0) {
      Alert.alert('還沒有編號', `${activeMaterialCategory.label}／${detailFloor} 尚未建立任何編號。`);
      return;
    }
    Alert.alert(
      '清除全部編號？',
      `將刪除「${activeMaterialCategory.label}／${detailFloor}」共 ${activeGenericRecords.length} 筆編號與打點。\n\n樓層與圖面底圖會保留，此動作無法復原。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '清除全部',
          style: 'destructive',
          onPress: () => {
            saveActiveGenericRecords([])
              .then(() => {
                syncIssueRecordsForFloor(activeMaterialCategory, detailFloor, []);
                setBindingUnitId(null);
                genericPinUndoStackRef.current = [];
                setCanGenericPinUndo(false);
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
              })
              .catch(() => Alert.alert('清除失敗', '目前無法清除全部編號，請再試一次。'));
          },
        },
      ]
    );
  };

  const handleGenericGridRecordPress = (record: GenericMaterialRecord) => {
    if (activeAction === 'issue' && activeMaterialCategory && detailFloor) {
      toggleMaterialIssue(activeMaterialCategory, detailFloor, record.id, true);
      return;
    }
    if (activeAction) {
      if (record.status !== activeAction) {
        updateGenericMaterialStatus(record.id, activeAction);
        Haptics.selectionAsync().catch(() => {});
      }
      return;
    }
    setItemMenu({ id: record.id, fromPlan: false });
  };

  const openFloorDetail = (floorKey: string) => {
    setIssuePageOpen(false);
    setDetailFloor(floorKey);
    setActiveDirection('全部');
    setBindingUnitId(null);
    setActiveAction(null);
    setViewMode('grid');
    pinUndoStackRef.current = [];
    setCanPinUndo(false);
    genericPinUndoStackRef.current = [];
    setCanGenericPinUndo(false);
  };

  // 給樓層列用的固定函式（內容永遠是最新的 openFloorDetail／deleteMaterialFloor），樓層列才不會每次都重畫
  const openFloorLatest = useRef(openFloorDetail);
  openFloorLatest.current = openFloorDetail;
  const openFloorStable = useCallback((key: string) => openFloorLatest.current(key), []);

  const backToFloorList = () => {
    setDetailFloor(null);
    setBindingUnitId(null);
    setActiveAction(null);
    pinUndoStackRef.current = [];
    setCanPinUndo(false);
    genericPinUndoStackRef.current = [];
    setCanGenericPinUndo(false);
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
    const current = floorDataRef.current;
    void saveData({ ...current, [detailFloor]: restoreMaterialPlanPositions(current[detailFloor] || [], prev) });
  }, [detailFloor]);

  const clearAllPins = useCallback(() => {
    if (!detailFloor) return;
    const units = floorData[detailFloor] || [];
    const hasPins = units.some((u) => u.x !== undefined);
    if (!hasPins) {
      Alert.alert('還沒有打點', '圖面上沒有點位可以清除。');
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

      setBindingUnitId(null);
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
        status: initialStatusId,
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
    pushStampHistory();
    const floorUnits = [...(floorData[detailFloor] || [])];
    floorUnits[index].status = newStatus;
    saveData({ ...floorData, [detailFloor]: floorUnits });
  };

  const getIssueRecord = (target: MaterialIssueTarget) =>
    target.kind === 'curtain'
      ? (floorDataRef.current[target.floorKey] || []).find((item) => item.id === target.itemId)
      : (genericMaterialDataRef.current[target.categoryId]?.[target.floorKey] || [])
          .find((item) => item.id === target.itemId);

  /** 畫面上看到的材料編號（自訂材料的內部 id 不給使用者看） */
  const issueCodeOf = (target: MaterialIssueTarget) => {
    const item = getIssueRecord(target);
    return item && 'code' in item ? item.code : target.itemId;
  };

  const openIssueEditor = (target: MaterialIssueTarget) => {
    const item = getIssueRecord(target);
    if (!item) return;
    setIssueModal(target);
    setIssueDraftNote(item.issueNote || '');
    setIssueDraftTags([...(item.issueTags || [])]);
    setIssueDraftPhotos([...(item.issuePhotos || [])]);
    setIssueDraftPhotoDescriptions({ ...(item.issuePhotoDescriptions || {}) });
    setIssueDraftPhotoEditorStates({ ...(item.issuePhotoEditorStates || {}) });
    setIssuePhotoEditUri(null);
    issueSessionUrisRef.current = [];
    setIssueTagEditing(false);
    setIssueTagRenaming(null);
    setIssueTagNewValue('');
    setIssueTagNotice('');
  };

  /** 關閉缺失紀錄（不儲存）：這次新增、編輯但沒儲存的照片檔一併清掉。 */
  const closeIssueModal = () => {
    Keyboard.dismiss();
    setIssuePhotoPreviewUri(null);
    setIssuePhotoEditUri(null);
    setIssueModal(null);
    const unsaved = issueSessionUrisRef.current;
    issueSessionUrisRef.current = [];
    if (unsaved.length) {
      cleanupUnreferencedManagedMediaFiles(unsaved).catch((error) => console.log('清理未儲存的缺失照片失敗', error));
    }
  };

  const toggleMaterialIssue = (
    category: MaterialCategory,
    floorKey: string,
    itemId: string,
    openEditor = true,
    captureHistory = true
  ) => {
    const target: MaterialIssueTarget = {
      categoryId: category.id,
      categoryLabel: category.label,
      kind: category.kind,
      floorKey,
      itemId,
    };
    const current = category.kind === 'curtain'
      ? floorDataRef.current[floorKey] || []
      : genericMaterialDataRef.current[category.id]?.[floorKey] || [];
    const items = cloneIssueItems(current);
    const idx = items.findIndex((item) => item.id === itemId);
    if (idx < 0) return;
    if (items[idx].hasIssue) {
      if (openEditor) openIssueEditor(target);
      return;
    }
    if (captureHistory) pushStampHistory();
    items[idx] = {
      ...items[idx],
      hasIssue: true,
      issueTags: items[idx].issueTags || [],
      issueNote: items[idx].issueNote || '',
      issuePhotos: items[idx].issuePhotos || [],
      issuePhotoDescriptions: items[idx].issuePhotoDescriptions || {},
      issueUpdatedAt: Date.now(),
    };
    if (category.kind === 'curtain') {
      saveData({ ...floorDataRef.current, [floorKey]: items as Unit[] }).catch(() => {});
    } else {
      const data = genericMaterialDataRef.current;
      saveGenericMaterialData({
        ...data,
        [category.id]: { ...(data[category.id] || {}), [floorKey]: items as GenericMaterialRecord[] },
      }).catch(() => {});
    }
    syncIssueRecordsForFloor(category, floorKey, items);
    if (openEditor) requestAnimationFrame(() => openIssueEditor(target));
  };

  const toggleUnitIssue = (floorKey: string, unitId: string, openEditor = true) => {
    if (activeMaterialCategory) toggleMaterialIssue(activeMaterialCategory, floorKey, unitId, openEditor);
  };

  const handleMaterialNumberLongPress = (
    category: MaterialCategory,
    floorKey: string,
    itemId: string
  ) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    toggleMaterialIssue(category, floorKey, itemId, true, false);
  };

  const saveIssueEditor = async () => {
    if (!issueModal) return;
    const category = materialCategories.find((item) => item.id === issueModal.categoryId);
    if (!category) return;
    const current = issueModal.kind === 'curtain'
      ? floorDataRef.current[issueModal.floorKey] || []
      : genericMaterialDataRef.current[issueModal.categoryId]?.[issueModal.floorKey] || [];
    const items = cloneIssueItems(current);
    const idx = items.findIndex((item) => item.id === issueModal.itemId);
    if (idx < 0) return;
    const previousIssuePhotos = [
      ...(items[idx].issuePhotos || []),
      ...Object.values(items[idx].issuePhotoEditorStates || {}).map((state) => state.baseUri),
      ...issueSessionUrisRef.current,
    ];
    const keptEditorStates = Object.fromEntries(
      Object.entries(issueDraftPhotoEditorStates).filter(([uri]) => issueDraftPhotos.includes(uri))
    );
    items[idx] = {
      ...items[idx],
      hasIssue: true,
      issueNote: issueDraftNote.trim(),
      issueTags: [...issueDraftTags],
      issuePhotos: [...issueDraftPhotos],
      issuePhotoDescriptions: Object.fromEntries(
        Object.entries(issueDraftPhotoDescriptions)
          .filter(([uri, value]) => issueDraftPhotos.includes(uri) && value.trim())
          .map(([uri, value]) => [uri, value.trim()])
      ),
      issuePhotoEditorStates: keptEditorStates,
      issueUpdatedAt: Date.now(),
    };
    issueSessionUrisRef.current = [];
    if (issueModal.kind === 'curtain') {
      await saveData({ ...floorDataRef.current, [issueModal.floorKey]: items as Unit[] });
    } else {
      const data = genericMaterialDataRef.current;
      await saveGenericMaterialData({
        ...data,
        [issueModal.categoryId]: {
          ...(data[issueModal.categoryId] || {}),
          [issueModal.floorKey]: items as GenericMaterialRecord[],
        },
      });
    }
    await syncIssueRecordsForFloor(category, issueModal.floorKey, items);
    await cleanupUnreferencedManagedMediaFiles(previousIssuePhotos).catch((error) => {
      console.log('清理未使用材料缺失照片失敗', error);
    });
    stampUndoStackRef.current = [];
    stampRedoStackRef.current = [];
    setCanStampUndo(false);
    setCanStampRedo(false);
    setIssuePhotoPreviewUri(null);
    setIssueModal(null);
  };

  const clearIssueFlag = () => {
    if (!issueModal) return;
    Alert.alert('解除缺失', '確定移除此材料的缺失標記、備註與照片？', [
      { text: '取消', style: 'cancel' },
      {
        text: '解除',
        style: 'destructive',
        onPress: async () => {
          const category = materialCategories.find((item) => item.id === issueModal.categoryId);
          if (!category) return;
          const current = issueModal.kind === 'curtain'
            ? floorDataRef.current[issueModal.floorKey] || []
            : genericMaterialDataRef.current[issueModal.categoryId]?.[issueModal.floorKey] || [];
          const items = cloneIssueItems(current);
          const idx = items.findIndex((item) => item.id === issueModal.itemId);
          if (idx < 0) return;
          const removedIssuePhotos = [
            ...(items[idx].issuePhotos || []),
            ...Object.values(items[idx].issuePhotoEditorStates || {}).map((state) => state.baseUri),
            ...issueSessionUrisRef.current,
          ];
          issueSessionUrisRef.current = [];
          const {
            hasIssue: _h,
            issueNote: _n,
            issuePhotos: _p,
            issuePhotoDescriptions: _d,
            issuePhotoEditorStates: _e,
            issueTags: _t,
            issueUpdatedAt: _u,
            ...rest
          } = items[idx];
          items[idx] = rest as Unit | GenericMaterialRecord;
          if (issueModal.kind === 'curtain') {
            await saveData({ ...floorDataRef.current, [issueModal.floorKey]: items as Unit[] });
          } else {
            const data = genericMaterialDataRef.current;
            await saveGenericMaterialData({
              ...data,
              [issueModal.categoryId]: {
                ...(data[issueModal.categoryId] || {}),
                [issueModal.floorKey]: items as GenericMaterialRecord[],
              },
            });
          }
          await syncIssueRecordsForFloor(category, issueModal.floorKey, items);
          await cleanupUnreferencedManagedMediaFiles(removedIssuePhotos).catch((error) => {
            console.log('清理未使用材料缺失照片失敗', error);
          });
          stampUndoStackRef.current = [];
          stampRedoStackRef.current = [];
          setCanStampUndo(false);
          setCanStampRedo(false);
          setIssuePhotoPreviewUri(null);
          setIssueModal(null);
        },
      },
    ]);
  };

  const addIssuePhoto = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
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
    try {
      const persistedUris: string[] = [];
      for (const asset of result.assets) {
        if (asset.uri) {
          persistedUris.push(await persistMediaFile(asset.uri, 'materialIssuePhotos', 'issue'));
        }
      }
      issueSessionUrisRef.current.push(...persistedUris);
      setIssueDraftPhotos((prev) => Array.from(new Set([...prev, ...persistedUris])).slice(0, 12));
    } catch (error) {
      console.log('保存材料缺失照片失敗', error);
      Alert.alert('照片未保存', '無法將照片寫入 App 文件目錄，請再試一次。');
    }
  };

  /** 複製缺失回報文字：第一行「樓層 材料名稱 編號」，之後是類型、備註、照片說明 */
  const copyIssueTextInfo = async () => {
    if (!issueModal) return;
    const text = materialIssueCopyText({
      floor: issueModal.floorKey,
      material: issueModal.categoryLabel,
      code: issueCodeOf(issueModal),
      tags: issueDraftTags,
      note: issueDraftNote,
      photoDescriptions: issueDraftPhotos.map((uri) => issueDraftPhotoDescriptions[uri] || ''),
    });
    try {
      await Clipboard.setStringAsync(text);
      showToast('已複製缺失回報，可以貼到 LINE');
    } catch {
      Alert.alert('複製失敗', '無法寫入剪貼簿，請再試一次');
    }
  };

  /** 將缺失照片存入裝置相簿 */
  const downloadIssuePhoto = async (uri: string) => {
    if (!uri || issuePhotoSaving) return;
    setIssuePhotoSaving(true);
    try {
      const writePermissionGranted = await requestPhotoLibraryWritePermissionAsync();
      if (!writePermissionGranted) {
        Alert.alert('需要相簿權限', '請允許存取相簿以下載照片');
        return;
      }
      await savePhotoToLibraryAsync(uri);
      Alert.alert('已下載', '照片已儲存到相簿');
    } catch (e) {
      console.log('下載缺失照片失敗', e);
      Alert.alert('下載失敗', '無法儲存照片，請確認權限後再試');
    } finally {
      setIssuePhotoSaving(false);
    }
  };

  /** 刪除缺失照片（需確認，防誤觸） */
  const removeIssuePhoto = (uri: string) => {
    Alert.alert('刪除照片', '確定移除此張缺失照片？此操作儲存後才會永久生效。', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          setIssueDraftPhotos((prev) => prev.filter((p) => p !== uri));
          setIssueDraftPhotoDescriptions((prev) => {
            const next = { ...prev };
            delete next[uri];
            return next;
          });
          setIssueDraftPhotoEditorStates((prev) => {
            const next = { ...prev };
            delete next[uri];
            return next;
          });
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

  /** 用和相機回報相同的照片編輯器編輯缺失照片 */
  const openIssuePhotoEditor = (uri: string) => {
    Keyboard.dismiss();
    setIssuePhotoPreviewUri(null);
    requestAnimationFrame(() => setIssuePhotoEditUri(uri));
  };

  const handleIssuePhotoEditorSave = async (result: PhotoEditorResult) => {
    const oldUri = issuePhotoEditUri;
    if (!oldUri) return;
    const { uri: _flatUri, ...webState } = result;
    const persisted = Platform.OS === 'web'
      ? { uri: result.uri, editorState: webState }
      : await persistPhotoEditorResult(result, 'materialIssuePhotos', 'issue');
    issueSessionUrisRef.current.push(persisted.uri, persisted.editorState.baseUri);
    setIssueDraftPhotos((prev) => prev.map((uri) => uri === oldUri ? persisted.uri : uri));
    setIssueDraftPhotoDescriptions((prev) => {
      if (!(oldUri in prev)) return prev;
      const { [oldUri]: description, ...rest } = prev;
      return { ...rest, [persisted.uri]: description };
    });
    setIssueDraftPhotoEditorStates((prev) => replacePhotoEditorState(prev, oldUri, persisted.uri, persisted.editorState));
    setIssuePhotoEditUri(null);
  };

  const saveIssueTagOptions = async (categoryId: string, list: string[]) => {
    const next = { ...issueTagOptions, [categoryId]: list };
    await AsyncStorage.setItem(MATERIAL_ISSUE_TAGS_KEY, JSON.stringify(next));
    setIssueTagOptions(next);
  };

  const addIssueTagOption = async () => {
    if (!issueModal || issueTagSaving) return;
    const result = addIssueTag(issueTagsFor(issueTagOptions, issueModal.categoryId), issueTagNewValue);
    if (result.error) {
      setIssueTagNotice(result.error);
      return;
    }
    setIssueTagSaving(true);
    try {
      await saveIssueTagOptions(issueModal.categoryId, result.list);
      setIssueTagNewValue('');
      setIssueTagNotice(`已新增「${result.list[result.list.length - 1]}」。`);
    } catch {
      setIssueTagNotice('新增失敗，請再試一次。');
    } finally {
      setIssueTagSaving(false);
    }
  };

  /** 已儲存的缺失也把舊類型名稱換成新名稱 */
  const renameTagInStoredIssues = async (categoryId: string, kind: MaterialCategory['kind'], from: string, to: string) => {
    const rename = <T extends Unit | GenericMaterialRecord>(items: T[]) => {
      let changed = false;
      const next = items.map((item) => {
        if (!item.issueTags?.includes(from)) return item;
        changed = true;
        return { ...item, issueTags: renameTagInSelection(item.issueTags, from, to) };
      });
      return { next, changed };
    };
    if (kind === 'curtain') {
      let changed = false;
      const next = Object.fromEntries(Object.entries(floorDataRef.current).map(([floor, units]) => {
        const result = rename(units);
        changed ||= result.changed;
        return [floor, result.next];
      }));
      if (changed) await saveData(next);
      return;
    }
    const data = genericMaterialDataRef.current;
    let changed = false;
    const floors = Object.fromEntries(Object.entries(data[categoryId] || {}).map(([floor, records]) => {
      const result = rename(records);
      changed ||= result.changed;
      return [floor, result.next];
    }));
    if (changed) await saveGenericMaterialData({ ...data, [categoryId]: floors });
  };

  const saveIssueTagRename = async () => {
    if (!issueModal || !issueTagRenaming || issueTagSaving) return;
    const from = issueTagRenaming;
    const to = cleanIssueTagName(issueTagRenameValue);
    if (to === from) {
      setIssueTagRenaming(null);
      return;
    }
    const result = renameIssueTag(issueTagsFor(issueTagOptions, issueModal.categoryId), from, issueTagRenameValue);
    if (result.error) {
      setIssueTagNotice(result.error);
      return;
    }
    setIssueTagSaving(true);
    try {
      await saveIssueTagOptions(issueModal.categoryId, result.list);
      await renameTagInStoredIssues(issueModal.categoryId, issueModal.kind, from, to);
      setIssueDraftTags((prev) => renameTagInSelection(prev, from, to));
      setIssueTagRenaming(null);
      setIssueTagNotice(`已把「${from}」改成「${to}」。`);
    } catch {
      setIssueTagNotice('改名失敗，請再試一次。');
    } finally {
      setIssueTagSaving(false);
    }
  };

  const removeIssueTagOption = (tag: string) => {
    if (!issueModal) return;
    const categoryId = issueModal.categoryId;
    confirmAction('刪除問題類型', `確定從清單刪除「${tag}」？\n已儲存的缺失紀錄不會被改動。`, '刪除', () => {
      void (async () => {
        setIssueTagSaving(true);
        try {
          await saveIssueTagOptions(categoryId, removeIssueTag(issueTagsFor(issueTagOptions, categoryId), tag));
          setIssueTagNotice(`已刪除「${tag}」。`);
        } catch {
          setIssueTagNotice('刪除失敗，請再試一次。');
        } finally {
          setIssueTagSaving(false);
        }
      })();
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

    // 缺失印章：只切換 hasIssue，不改 status
    if (activeAction === 'issue') {
      if (currentUnit.hasIssue) {
        if (activeMaterialCategory) {
          openIssueEditor({
            categoryId: activeMaterialCategory.id,
            categoryLabel: activeMaterialCategory.label,
            kind: activeMaterialCategory.kind,
            floorKey: detailFloor,
            itemId: currentUnit.id,
          });
        }
      } else {
        toggleUnitIssue(detailFloor, currentUnit.id, true);
      }
      return;
    }

    if (!activeAction) {
      setItemMenu({ id: currentUnit.id, fromPlan: false });
      return;
    }
    if (currentUnit.status !== activeAction) updateUnitStatus(unitIndex, activeAction);
  };

  /**
   * 網格印章滑動：依目前材料類別寫入最新 ref，避免連續標記時狀態互蓋。
   * 所有材料都支援缺失印章與進度顏色。
   */
  const applyStampPaintToGridItem = useCallback(
    (itemId: string) => {
      if (!detailFloor || !activeAction || !activeMaterialCategory) return;

      if (activeMaterialCategory.kind === 'generic') {
        if (paintVisitedRef.current.has(itemId)) return;
        paintVisitedRef.current.add(itemId);
        const data = genericMaterialDataRef.current;
        const categoryData = data[activeMaterialCategory.id] || {};
        const records = [...(categoryData[detailFloor] || [])];
        const recordIndex = records.findIndex((record) => record.id === itemId);
        if (recordIndex < 0) return;
        const record = records[recordIndex];
        if (activeAction === 'issue') {
          if (record.hasIssue) return;
        } else if (record.status === activeAction) {
          return;
        }
        if (!stampGestureHistoryCapturedRef.current) {
          pushStampHistory();
          stampGestureHistoryCapturedRef.current = true;
        }
        records[recordIndex] = activeAction === 'issue'
          ? {
              ...record,
              hasIssue: true,
              issueTags: record.issueTags || [],
              issueNote: record.issueNote || '',
              issuePhotos: record.issuePhotos || [],
              issuePhotoDescriptions: record.issuePhotoDescriptions || {},
              issueUpdatedAt: Date.now(),
            }
          : { ...record, status: activeAction };
        const next = {
          ...data,
          [activeMaterialCategory.id]: {
            ...categoryData,
            [detailFloor]: records,
          },
        };
        genericMaterialDataRef.current = next;
        setGenericMaterialData(next);
        saveJsonSoon(GENERIC_MATERIALS_KEY, next).catch(() => {});
        if (activeAction === 'issue') syncIssueRecordsForFloor(activeMaterialCategory, detailFloor, records);
        return;
      }

      if (paintVisitedRef.current.has(itemId)) return;
      paintVisitedRef.current.add(itemId);
      const data = floorDataRef.current;
      const floorUnits = [...(data[detailFloor] || [])];
      const unitIndex = floorUnits.findIndex((unit) => unit.id === itemId);
      if (unitIndex < 0) return;
      const unit = floorUnits[unitIndex];

      if (activeAction === 'issue') {
        if (unit.hasIssue) return;
        floorUnits[unitIndex] = {
          ...unit,
          hasIssue: true,
          issueTags: unit.issueTags || [],
          issueNote: unit.issueNote || '',
          issuePhotos: unit.issuePhotos || [],
          issueUpdatedAt: Date.now(),
        };
      } else {
        if (unit.status === activeAction) return;
      }

      if (!stampGestureHistoryCapturedRef.current) {
        pushStampHistory();
        stampGestureHistoryCapturedRef.current = true;
      }
      if (activeAction !== 'issue') floorUnits[unitIndex] = { ...unit, status: activeAction };

      const next = { ...data, [detailFloor]: floorUnits };
      floorDataRef.current = next;
      setFloorData(next);
      saveJsonSoon(MATERIAL_STORAGE_KEY, next).catch(() => {});
      if (activeAction === 'issue') syncIssueRecordsForFloor(activeMaterialCategory, detailFloor, floorUnits);
    },
    [activeAction, activeMaterialCategory, detailFloor, pushStampHistory, syncIssueRecordsForFloor]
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
    stampGestureHistoryCapturedRef.current = false;
  }, [clearGridTouchTimer]);

  /** 以螢幕座標換算到網格後蓋章（捲動後仍正確） */
  const paintAtPage = useCallback(
    (pageX: number, pageY: number) => {
      const node = gridViewRef.current as View | null;
      if (!node?.measureInWindow) {
        const id = hitTestGridUnit(pageX, pageY);
        if (id) applyStampPaintToGridItem(id);
        return;
      }
      node.measureInWindow((gx, gy) => {
        const id = hitTestGridUnit(pageX - gx, pageY - gy);
        if (id) applyStampPaintToGridItem(id);
      });
    },
    [applyStampPaintToGridItem, hitTestGridUnit]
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
      stampGestureHistoryCapturedRef.current = false;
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

  const handleRemoveDotWithUndo = (unitId: string) => {
    pushPinUndo();
    handleRemoveDot(unitId);
  };

  const changeFloorPlan = async (pickImage: boolean) => {
    if (!detailFloor || !activeMaterialCategory || mapWriteLock.current) return;
    const floor = detailFloor;
    const category = activeMaterialCategory;
    mapWriteLock.current = true;
    setPlanLoading(true);
    setPlanNotice('');
    try {
      let plan: FloorImageData[string] = { uri: BLANK_A3_URI, ratio: A3_LANDSCAPE_RATIO };
      if (pickImage) {
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 1 });
        if (result.canceled || !result.assets[0]) return;
        plan = await normalizeImageToA3(result.assets[0].uri);
      }
      if (category.kind === 'curtain') {
        const next = { ...floorImages, [floor]: plan };
        await AsyncStorage.setItem(FLOOR_IMAGES_KEY, JSON.stringify(next));
        setFloorImages(next);
      } else {
        const next = { ...genericFloorImages, [category.id]: { ...genericFloorImages[category.id], [floor]: plan } };
        await AsyncStorage.setItem(GENERIC_FLOOR_IMAGES_KEY, JSON.stringify(next));
        setGenericFloorImages(next);
      }
      setPlanRevision((revision) => revision + 1);
    } catch (error) {
      console.log('儲存材料底圖失敗', error);
      setPlanNotice('無法儲存圖面，請換一張圖片再試。');
    } finally {
      mapWriteLock.current = false;
      setPlanLoading(false);
    }
  };

  const addPointFromPlan = (point: PlanPoint) => {
    if (!detailFloor || !activeMaterialCategory || mapWriteLock.current || pointDraft) return;
    if (bindingUnitId) {
      if (activeMaterialCategory.kind === 'curtain') placePinAt(bindingUnitId, point.x, point.y);
      else placeGenericPinAt(bindingUnitId, point.x, point.y);
      return;
    }
    setPointNotice('');
    setPointDraft({ ...point, code: '', direction: activeDirection === '全部' ? genDirection : activeDirection });
  };

  const savePointDraft = async () => {
    if (!pointDraft || !detailFloor || !activeMaterialCategory || mapWriteLock.current) return;
    const code = pointDraft.code.normalize('NFKC').trim();
    if (!code) return;
    const normalizedCode = code.toLocaleLowerCase();
    const { x, y, direction } = pointDraft;
    const floor = detailFloor;
    const status = initialStatusId;
    mapWriteLock.current = true;
    setPointSaving(true);
    setPointNotice('');
    try {
      if (activeMaterialCategory.kind === 'curtain') {
        const current = floorDataRef.current;
        const units = current[floor] || [];
        const existing = units.find((unit) => unit.id.normalize('NFKC').toLocaleLowerCase() === normalizedCode);
        if (existing && Number.isFinite(existing.x) && Number.isFinite(existing.y)) {
          setPointNotice('這個編號已有點位，可在圖面上拖曳移動。');
          return;
        }
        const nextUnits = existing
          ? units.map((unit) => unit.id === existing.id ? { ...unit, x, y } : unit)
          : [...units, { id: code, num: code.split('-').filter(Boolean).pop() || code, direction, status, x, y }];
        const next = { ...current, [floor]: nextUnits };
        await saveJsonSoon(MATERIAL_STORAGE_KEY, next, 0);
        pushPinUndo();
        floorDataRef.current = next;
        setFloorData(next);
      } else {
        const id = activeMaterialCategory.id;
        const current = genericMaterialDataRef.current;
        const floors = current[id] || {};
        const records = floors[floor] || [];
        const existing = records.find((record) => record.code.normalize('NFKC').toLocaleLowerCase() === normalizedCode);
        if (existing && Number.isFinite(existing.x) && Number.isFinite(existing.y)) {
          setPointNotice('這個編號已有點位，可在圖面上拖曳移動。');
          return;
        }
        const nextRecords = existing
          ? records.map((record) => record.id === existing.id ? { ...record, x, y } : record)
          : [...records, { id: 'map_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
            code, status, createdAt: Date.now(), x, y }];
        const next = { ...current, [id]: { ...floors, [floor]: nextRecords } };
        await saveJsonSoon(GENERIC_MATERIALS_KEY, next, 0);
        pushGenericPinUndo();
        genericMaterialDataRef.current = next;
        setGenericMaterialData(next);
      }
      Keyboard.dismiss();
      setPointDraft(null);
    } catch (error) {
      console.log('儲存材料點位失敗', error);
      setPointNotice('無法儲存點位，請再試一次。');
    } finally {
      mapWriteLock.current = false;
      setPointSaving(false);
    }
  };

  const closeItemMenu = (then?: () => void) => {
    if (then && Platform.OS === 'ios') afterItemMenu.current = then;
    setItemMenu(null);
    if (then && Platform.OS !== 'ios') then();
  };

  const updateItemLabel = (itemId: string, status: string) => {
    setItemMenu(null);
    if (activeMaterialCategory?.kind === 'curtain') {
      const index = currentUnits.findIndex((unit) => unit.id === itemId);
      if (index !== -1) updateUnitStatus(index, status);
    } else {
      void updateGenericMaterialStatus(itemId, status);
    }
  };

  const removeOnePoint = (id: string) => {
    if (activeMaterialCategory?.kind === 'curtain') {
      handleRemoveDotWithUndo(id);
      return;
    }
    pushGenericPinUndo();
    void saveActiveGenericRecords(activeGenericRecords.map((record) =>
      record.id === id ? { ...record, x: undefined, y: undefined } : record))
      .catch(() => Alert.alert('清除失敗', '目前無法清除此點位。'));
  };

  const renderMaterialPlan = (category: MaterialCategory, floor: string) => {
    const curtain = category.kind === 'curtain';
    const plan = curtain ? floorImages[floor] : activeGenericFloorImage;
    const title = `${category.label} · ${floor}`;
    const pinStyle = pinStyles[category.id] ?? DEFAULT_MATERIAL_PIN_STYLE;
    // 有缺失的點位：紅底白字，一眼就看得到；沒有缺失照進度標籤的顏色
    const colorPin = (status: string, issue?: boolean) => {
      const config = getActiveStatusConfig(status);
      return {
        color: issue ? MATERIAL_ISSUE_PIN_COLOR : config.color,
        textColor: materialPinTextColor(pinStyle, config.textColor, !!issue),
        issue: !!issue,
      };
    };
    const sampleStatus = activeStatusCategories[0] ?? FALLBACK_STATUS_CONFIG;
    const pins: MaterialPlanPin[] = curtain
      ? currentUnits.map((unit) => ({ ...unit, label: unit.id, ...colorPin(unit.status, unit.hasIssue) }))
      : activeGenericRecords.map((record) => ({
          ...record, num: record.code, direction: '東', label: record.code, ...colorPin(record.status, record.hasIssue),
        }));
    return (
      <MaterialPlanEditor key={`${category.id}:${floor}:${planRevision}`}
        title={title} ratio={plan?.ratio} blank={isBlankPlanUri(plan?.uri)}
        pins={pins} legend={activeStatusCategories} selectedId={bindingUnitId}
        pinStyle={pinStyle} materialLabel={category.label}
        sampleColor={sampleStatus.color} sampleTextColor={sampleStatus.textColor}
        canUndo={curtain ? canPinUndo : canGenericPinUndo}
        loading={planLoading} planNotice={planNotice}
        renderSurface={plan ? (width, height, onLoad, onError) => (
          <PlanSurface uri={plan.uri} width={width} height={height} planTitle={title} onLoad={onLoad} onError={onError} />
        ) : undefined}
        onPickImage={() => void changeFloorPlan(true)}
        onCreateBlank={() => void changeFloorPlan(false)}
        onSelect={setBindingUnitId} onPlace={addPointFromPlan}
        onMovePin={curtain ? movePinAt : moveGenericPinAt}
        onTapPin={(id) => setItemMenu({ id, fromPlan: true })}
        onPinStyleChange={(style) => changePinStyle(category.id, style)}
        onUndo={curtain ? handlePinUndo : handleGenericPinUndo}
        onClear={curtain ? clearAllPins : clearAllGenericPins} />
    );
  };

  const clearFloorData = () => {
    if (!detailFloor) return;
    const count = floorData[detailFloor]?.length || 0;
    if (count === 0) {
      Alert.alert('還沒有編號', `帷幕單元／${detailFloor} 尚未建立任何編號。`);
      return;
    }
    Alert.alert(
      '清除全部編號？',
      `將刪除「帷幕單元／${detailFloor}」共 ${count} 筆編號與打點。\n\n樓層與圖面底圖會保留，此動作無法復原。`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '清除全部',
          style: 'destructive',
          onPress: () => {
            const newData = { ...floorData };
            delete newData[detailFloor];
            saveData(newData);
            if (activeMaterialCategory) {
              syncIssueRecordsForFloor(activeMaterialCategory, detailFloor, []);
            }
            setBindingUnitId(null);
            pinUndoStackRef.current = [];
            setCanPinUndo(false);
            Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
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
      const installed = units.filter((u) => u.status === completedStatusId).length;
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
    [completedStatusId, floorData, floorImages]
  );

  const currentUnits = detailFloor ? floorData[detailFloor] || [] : [];
  const displayUnits = currentUnits.filter(
    (u) => activeDirection === '全部' || u.direction === activeDirection
  );
  const totalCount = currentUnits.length;
  const currentStatusCounts = Object.fromEntries(
    activeStatusCategories.map((status) => [
      status.id,
      currentUnits.filter((unit) => unit.status === status.id).length,
    ])
  ) as Record<string, number>;
  const completedCount = currentStatusCounts[completedStatusId] || 0;
  const issueCountOnFloor = currentUnits.filter((u) => u.hasIssue).length;

  /** 目前材料分類的缺失彙整；自訂材料分類會自動共用此頁面。 */
  const activeIssueItems = useMemo(() => {
    if (!activeMaterialCategory) return [];
    const items: {
      target: MaterialIssueTarget;
      code: string;
      status: UnitStatus;
      note?: string;
      photos: string[];
      photoDescriptions: Record<string, string>;
      tags: string[];
      updatedAt: number;
    }[] = [];
    const source: Record<string, (Unit | GenericMaterialRecord)[]> = activeMaterialCategory.kind === 'curtain'
      ? floorData
      : genericMaterialData[activeMaterialCategory.id] || {};
    Object.entries(source).forEach(([floorKey, floorItems]) => {
      floorItems.forEach((item) => {
        if (!item.hasIssue) return;
        items.push({
          target: {
            categoryId: activeMaterialCategory.id,
            categoryLabel: activeMaterialCategory.label,
            kind: activeMaterialCategory.kind,
            floorKey,
            itemId: item.id,
          },
          code: 'code' in item ? item.code : item.id,
          status: item.status,
          note: item.issueNote,
          photos: item.issuePhotos || [],
          photoDescriptions: item.issuePhotoDescriptions || {},
          tags: item.issueTags || [],
          updatedAt: item.issueUpdatedAt || 0,
        });
      });
    });
    items.sort((a, b) => {
      return b.updatedAt - a.updatedAt;
    });
    return items;
  }, [activeMaterialCategory, floorData, genericMaterialData]);

  const floorIssueCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const { target } of activeIssueItems) counts.set(target.floorKey, (counts.get(target.floorKey) || 0) + 1);
    return counts;
  }, [activeIssueItems]);
  const activeFloorInfo = floorInfoByCategory[materialTab];
  const shownFloors = useMemo(() => projectMaterialFloors(materialFloors, activeFloorInfo || {},
    floorIssueCounts, floorFilter, floorSort), [materialFloors, activeFloorInfo, floorIssueCounts, floorFilter, floorSort]);
  const floorViewLabel = [floorFilter !== 'all' ? floorFilters[floorFilter] : '', floorSort !== 'manual' ? floorSorts[floorSort] : '']
    .filter(Boolean).join(' · ');
  const renderFloorMarks = (name: string) => {
    const count = floorIssueCounts.get(name) ?? 0;
    return <>
      {isSpecialMaterialFloor(name, activeFloorInfo?.[name]) && <Text style={styles.specialFloorMark}>特殊</Text>}
      {count > 0 && <Text style={styles.floorIssueMark}>缺失 {count}</Text>}
    </>;
  };
  const renderEmptyFloors = () => (
    <AppEmptyState icon="layers-outline"
      title={materialFloors.length ? '沒有符合條件的樓層' : '還沒有樓層'}
      message={materialFloors.length ? '按右上角「選項」→「篩選與排序」切換顯示條件。' : '按下方「編輯樓層」加入要追蹤的樓層。'} />
  );

  const renderGenericMaterialDetail = (category: MaterialCategory) => {
    if (!detailFloor) return null;
    const records = genericMaterialData[category.id]?.[detailFloor] || [];
    const statusCounts = Object.fromEntries(
      activeStatusCategories.map((status) => [
        status.id,
        records.filter((record) => record.status === status.id).length,
      ])
    ) as Record<string, number>;
    const genericGridCellWidth = genericGridWidth > 0
      ? Math.max(1, (genericGridWidth - 5 * 5) / 6)
      : undefined;
    const genericStampMode = !!activeAction;
    return (
      <GestureHandlerRootView style={{ flex: 1 }}>
      <AppKeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[styles.genericPageContent, { paddingBottom: genericPadding }]}
        bottomOffset={8}
        scrollEnabled={!gridPainting}
        onScrollBeginDrag={() => {
          if (!gridPaintingRef.current) {
            clearGridTouchTimer();
            gridTouchRef.current.moved = true;
          }
        }}
      >
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.genericStatsCard}>
            {[
              { id: 'total', label: '總數', value: records.length, color: AppTheme.text },
              ...activeStatusCategories.map((status) => ({
                id: status.id,
                label: status.label,
                value: statusCounts[status.id] || 0,
                color: status.color,
              })),
            ].map((item, index) => (
              <React.Fragment key={item.id}>
                {index > 0 && <View style={styles.genericStatDivider} />}
                <View style={styles.genericStatItem}>
                  <Text style={[styles.genericStatValue, { color: item.color }]}>{item.value}</Text>
                  <Text style={styles.genericStatLabel}>{item.label}</Text>
                </View>
              </React.Fragment>
            ))}
          </View>
        </ScrollView>

        <MaterialCodeGenerator key={category.id + ':' + detailFloor} category={category.label} floor={detailFloor}
          existingCodes={records.map(record => record.code)} onAdd={generateGenericMaterials} />

        <View style={styles.quickActionContainer}>
          <Text style={styles.sectionTitle}>快速印章</Text>
          <Text style={styles.stampPaintHint}>
            {activeAction
              ? '輕點標記一個 · 長按後滑動可連續標記多個 · 可正常上下捲動'
              : '先選擇進度或缺失，再點選下方編號；切換到圖面後也可直接點圖釘更新。'}
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
          >
            <TouchableOpacity
              style={[styles.actionBtn, activeAction === null && styles.actionBtnActive]}
              onPress={() => setActiveAction(null)}
              accessibilityRole="button"
              accessibilityState={{ selected: activeAction === null }}
            >
              <Text style={[styles.actionBtnText, activeAction === null && { color: AppTheme.white }]}>關閉印章</Text>
            </TouchableOpacity>
            {activeStatusCategories.map((status) => {
              const selected = activeAction === status.id;
              return (
                <TouchableOpacity
                  key={status.id}
                  style={[
                    styles.actionBtn,
                    { borderColor: status.color },
                    selected && { backgroundColor: status.color },
                  ]}
                  onPress={() => setActiveAction(selected ? null : status.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${status.label}快速印章`}
                >
                  <Ionicons name={status.icon} size={14} color={selected ? status.textColor : AppTheme.textSecondary} />
                  <Text style={[styles.actionBtnText, { color: selected ? status.textColor : AppTheme.textSecondary }]}>
                    {status.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
            <TouchableOpacity
              style={[
                styles.actionBtn,
                { borderColor: AppTheme.danger },
                activeAction === 'issue' && { backgroundColor: AppTheme.dangerStrong },
              ]}
              onPress={() => setActiveAction(activeAction === 'issue' ? null : 'issue')}
              accessibilityRole="button"
              accessibilityState={{ selected: activeAction === 'issue' }}
              accessibilityLabel="缺失快速印章"
            >
              <Ionicons name="alert-circle" size={14} color={activeAction === 'issue' ? AppTheme.white : AppTheme.danger} />
              <Text style={[styles.actionBtnText, { color: activeAction === 'issue' ? AppTheme.white : AppTheme.danger }]}>缺失</Text>
            </TouchableOpacity>
          </ScrollView>
          <View style={styles.stampHistoryRow}>
            <TouchableOpacity
              style={[styles.stampHistoryButton, !canStampUndo && styles.stampHistoryButtonDisabled]}
              onPress={handleStampUndo}
              disabled={!canStampUndo}
            >
              <Ionicons name="arrow-undo" size={16} color={canStampUndo ? AppTheme.accentSoft : AppTheme.textDim} />
              <Text style={[styles.stampHistoryText, !canStampUndo && styles.stampHistoryTextDisabled]}>上一動</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.stampHistoryButton, !canStampRedo && styles.stampHistoryButtonDisabled]}
              onPress={handleStampRedo}
              disabled={!canStampRedo}
            >
              <Text style={[styles.stampHistoryText, !canStampRedo && styles.stampHistoryTextDisabled]}>下一動</Text>
              <Ionicons name="arrow-redo" size={16} color={canStampRedo ? AppTheme.accentSoft : AppTheme.textDim} />
            </TouchableOpacity>
          </View>
        </View>

        {viewMode === 'grid' && (
          <>
            <View style={styles.genericListHeader}>
              <View>
                <Text style={styles.genericListTitle}>已建立編號</Text>
                <Text style={styles.genericListCount}>
                  {records.length} 筆 · 點選修改 · 長按新增缺失
                </Text>
              </View>
              <TouchableOpacity
                style={[styles.clearAllCodesButton, records.length === 0 && styles.clearAllCodesButtonDisabled]}
                onPress={clearAllGenericMaterialRecords}
                disabled={records.length === 0}
                accessibilityRole="button"
                accessibilityLabel={`清除 ${category.label} ${detailFloor} 全部編號`}
              >
                <Ionicons name="trash-outline" size={15} color={records.length ? AppTheme.danger : AppTheme.textDim} />
                <Text style={[styles.clearAllCodesText, records.length === 0 && { color: AppTheme.textDim }]}>清除全部</Text>
              </TouchableOpacity>
            </View>
            {records.length === 0 ? (
              <AppEmptyState
                icon="cube-outline"
                title={`還沒有${category.label}`}
                message={`請使用上方「批次生成編號」，建立 ${detailFloor} 的第一批編號`}
              />
            ) : (
              <View
                ref={gridViewRef}
                collapsable={false}
                style={[styles.gridContainer, styles.genericGridContainer]}
                onLayout={(event) => {
                  const nextWidth = Math.round(event.nativeEvent.layout.width * 10) / 10;
                  if (nextWidth > 0 && Math.abs(nextWidth - genericGridWidth) > 0.5) {
                    setGenericGridWidth(nextWidth);
                  }
                }}
                onStartShouldSetResponder={() => gridPaintingRef.current}
                onMoveShouldSetResponder={() => gridPaintingRef.current}
                onResponderTerminationRequest={() => !gridPaintingRef.current}
                onResponderMove={onGridPaintMove}
                onResponderRelease={endGridPaint}
                onResponderTerminate={endGridPaint}
                onTouchStart={genericStampMode ? onGridTouchStart : undefined}
                onTouchMove={genericStampMode ? onGridTouchMove : undefined}
                onTouchEnd={genericStampMode ? onGridTouchEnd : undefined}
                onTouchCancel={genericStampMode ? endGridPaint : undefined}
              >
                {(() => {
                  displayUnitIdsRef.current = new Set(records.map((record) => record.id));
                  for (const id of [...cellLayoutsRef.current.keys()]) {
                    if (!displayUnitIdsRef.current.has(id)) cellLayoutsRef.current.delete(id);
                  }
                  return null;
                })()}
                {records.map((record) => {
                  const status = getActiveStatusConfig(record.status);
                  return (
                    <Pressable
                      key={record.id}
                      collapsable={false}
                      pointerEvents={genericStampMode ? 'none' : 'auto'}
                      style={[
                        styles.unitBox,
                        styles.genericUnitBox,
                        genericGridCellWidth ? { width: genericGridCellWidth } : null,
                        { backgroundColor: status.color },
                        record.hasIssue && styles.unitBoxIssue,
                        activeAction === record.status && styles.unitBoxStampMatch,
                      ]}
                      onLayout={(event) => {
                        const { x, y, width, height } = event.nativeEvent.layout;
                        if (width > 0 && height > 0) {
                          cellLayoutsRef.current.set(record.id, { x, y, w: width, h: height });
                        }
                      }}
                      onPress={genericStampMode ? undefined : () => handleGenericGridRecordPress(record)}
                      onLongPress={
                        genericStampMode
                          ? undefined
                          : () => handleMaterialNumberLongPress(category, detailFloor, record.id)
                      }
                      delayLongPress={420}
                      accessible
                      accessibilityRole="button"
                      accessibilityLabel={`${record.code}，${status.label}${activeAction ? '，點選套用快速印章' : ''}`}
                    >
                      <View style={styles.unitBoxInner} pointerEvents="none">
                        <Text
                          style={[styles.genericUnitBoxCode, { color: status.textColor }]}
                          numberOfLines={2}
                          adjustsFontSizeToFit
                          minimumFontScale={0.38}
                          allowFontScaling={false}
                        >
                          {record.code}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            )}
          </>
        )}

      </AppKeyboardAwareScrollView>
      </GestureHandlerRootView>
    );
  };

  const renderIssueEntry = (category: MaterialCategory) => (
    <TouchableOpacity
      style={styles.issuePageEntry}
      onPress={() => setIssuePageOpen(true)}
      activeOpacity={0.76}
      accessibilityRole="button"
      accessibilityLabel={`${category.label}缺失，共 ${activeIssueItems.length} 件`}
    >
      <View style={styles.issuePageEntryIcon}>
        <Ionicons name="alert-circle" size={21} color={AppTheme.danger} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.issuePageEntryTitle}>缺失</Text>
        <Text style={styles.issuePageEntrySubtitle}>
          {activeIssueItems.length === 0
            ? '還沒有缺失 · 可在材料編號使用「缺失」印章標記'
            : `${activeIssueItems.length} 件待處理 · 可加入備註、照片與照片說明`}
        </Text>
      </View>
      {activeIssueItems.length > 0 && (
        <View style={styles.issuePageCountBadge}>
          <Text style={styles.issuePageCountText}>{activeIssueItems.length}</Text>
        </View>
      )}
      <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
    </TouchableOpacity>
  );

  const renderMaterialIssuePage = (category: MaterialCategory) => (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={[styles.issuePageContent, { paddingBottom: genericPadding }]}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.issuePageHeaderCard}>
        <Ionicons name="alert-circle" size={22} color={AppTheme.danger} />
        <View style={{ flex: 1 }}>
          <Text style={styles.issuePageHeaderTitle}>{category.label}缺失</Text>
          <Text style={styles.issuePageHeaderSubtitle}>儲存後會同步到 AI 語音備忘錄，並自動加上「缺失」標籤。</Text>
        </View>
      </View>
      {activeIssueItems.length === 0 ? (
        <AppEmptyState
          icon="checkmark-circle-outline"
          title="還沒有缺失"
          message="回到樓層，在快速印章選擇「缺失」後點選材料編號即可新增"
        />
      ) : (
        activeIssueItems.map((item) => (
          <TouchableOpacity
            key={`${item.target.floorKey}_${item.target.itemId}`}
            style={styles.issuePageCard}
            onPress={() => openIssueEditor(item.target)}
            activeOpacity={0.78}
          >
            <View style={styles.issuePageCardTop}>
              <View style={{ flex: 1 }}>
                <Text style={styles.issuePageCardCode}>{item.code}</Text>
                <Text style={styles.issuePageCardMeta}>
                  {item.target.floorKey} · {getActiveStatusConfig(item.status).label}
                  {item.tags.length ? ` · ${item.tags.join('、')}` : ''}
                </Text>
              </View>
              <Ionicons name="create-outline" size={19} color={AppTheme.danger} />
            </View>
            {!!item.note && <Text style={styles.issuePageCardNote} numberOfLines={3}>{item.note}</Text>}
            {item.photos.length > 0 && (
              <Text style={styles.issuePageCardPhotos}>
                {item.photos.length} 張照片
                {Object.keys(item.photoDescriptions).length > 0
                  ? ` · ${Object.keys(item.photoDescriptions).length} 則照片說明`
                  : ''}
              </Text>
            )}
          </TouchableOpacity>
        ))
      )}
    </ScrollView>
  );

  const renderGenericFloorRow = (category: MaterialCategory, floorName: string) => {
    const records = genericMaterialData[category.id]?.[floorName] || [];
    const completed = records.filter((record) => record.status === completedStatusId).length;
    const statusSummary = activeStatusCategories
      .map((status) => `${status.label} ${records.filter((record) => record.status === status.id).length}`)
      .join(' · ');
    return <MaterialFloorRow key={floorName} floorKey={floorName} hasData={records.length > 0}
      meta={records.length === 0 ? `還沒有${category.label}` : `${records.length} 筆 · ${statusSummary}`}
      special={isSpecialMaterialFloor(floorName, activeFloorInfo?.[floorName])} issueCount={floorIssueCounts.get(floorName) ?? 0}
      hasImage={!!genericFloorImages[category.id]?.[floorName]}
      progress={records.length > 0 ? Math.round((completed / records.length) * 100) : null}
      accessibilityLabel={`${category.label} ${floorName}，${records.length} 筆`}
      onOpen={openFloorStable} onDelete={deleteFloorStable} />;
  };

  const renderFloorListIntro = (message: string) => (
    <View style={styles.floorListIntroRow}>
      <Text style={styles.floorListIntroText}>{message}</Text>
    </View>
  );

  const renderGenericFloorList = (category: MaterialCategory) => (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: 16, paddingTop: 8 }}
      showsVerticalScrollIndicator={false}
    >
      {renderIssueEntry(category)}
      {renderFloorListIntro(`點選樓層進入${category.label}管理 · 樓層往左滑可刪除`)}
      {shownFloors.length ? shownFloors.map(floorName => renderGenericFloorRow(category, floorName)) : renderEmptyFloors()}
    </ScrollView>
  );

  const renderFloorRow = (key: string, indented?: boolean) => {
    const s = floorSummary(key);
    return <MaterialFloorRow key={key} floorKey={key} hasData={!s.empty} indented={indented} isBase={isBaseUnitFloor(key)}
      meta={s.empty ? '還沒有單元' : `${s.count} 片 · ${getActiveStatusConfig(completedStatusId).label} ${s.pct}% · 打點 ${s.mapped}`}
      special={isSpecialMaterialFloor(key, activeFloorInfo?.[key])} issueCount={floorIssueCounts.get(key) ?? 0}
      showDataBadge={!s.empty} hasImage={s.hasImage} progress={s.empty ? null : s.pct}
      onOpen={openFloorStable} onDelete={deleteFloorStable} />;
  };

  // —— 帷幕：樓層清單 ——
  const renderCurtainFloorList = () => (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingBottom: 16, paddingTop: 8 }}
      showsVerticalScrollIndicator={false}
    >
      {activeMaterialCategory && renderIssueEntry(activeMaterialCategory)}
      {renderFloorListIntro('點選樓層進入管理 · 樓層往左滑可刪除')}

      {shownFloors.length ? shownFloors.map(floorName => renderFloorRow(floorName)) : renderEmptyFloors()}
    </ScrollView>
  );

  // —— 帷幕：樓層詳情 ——
  const renderCurtainDetail = () => {
    if (!detailFloor) return null;
    return (
      <AppKeyboardAwareScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingBottom: listPadding }}
        bottomOffset={8}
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
                maximumTrackTintColor={AppThemeHex.border}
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
                maximumTrackTintColor={AppThemeHex.border}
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
            <Ionicons name="flash" size={16} color={AppTheme.textOnPrimary} />
            <Text style={styles.generateBtnText}>
              {detailFloor && isBaseUnitFloor(detailFloor)
                ? '生成該方向起底單元（+U）'
                : '生成該方向單元'}
            </Text>
          </TouchableOpacity>
        </View>

        {totalCount === 0 ? (
          <AppEmptyState
            icon="layers-outline"
            title="此樓層尚未生成單元"
            message="請在上方指定方向與起訖後生成"
          />
        ) : (
          <>
            <>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.curtainStatsScrollContent}
              >
                <View style={styles.genericStatsCard}>
                  {[
                    { id: 'total', label: '總數', value: totalCount, color: AppTheme.text },
                    ...activeStatusCategories.map((status) => ({
                      id: status.id,
                      label: status.label,
                      value: currentStatusCounts[status.id] || 0,
                      color: status.color,
                    })),
                  ].map((item, index) => (
                    <React.Fragment key={item.id}>
                      {index > 0 && <View style={styles.genericStatDivider} />}
                      <View style={styles.genericStatItem}>
                        <Text style={[styles.genericStatValue, { color: item.color }]}>{item.value}</Text>
                        <Text style={styles.genericStatLabel}>{item.label}</Text>
                      </View>
                    </React.Fragment>
                  ))}
                </View>
              </ScrollView>
              <View style={styles.curtainProgressSummary}>
                {issueCountOnFloor > 0 && (
                  <Text style={styles.issueStatLine}>
                    ⚠ 本樓缺失 {issueCountOnFloor} 片（不影響上方進度色）
                  </Text>
                )}
                <View style={[styles.progressTrack, issueCountOnFloor === 0 && { marginTop: 0 }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        width: `${totalCount > 0 ? (completedCount / totalCount) * 100 : 0}%`,
                        backgroundColor: getActiveStatusConfig(completedStatusId).color,
                      },
                    ]}
                  />
                </View>
              </View>
            </>

            <View style={styles.quickActionContainer}>
              <Text style={styles.sectionTitle}>
                快速印章（狀態會改色；「缺失」只加標記不覆蓋狀態）
              </Text>
              {!!activeAction && (
                <Text style={styles.stampPaintHint}>
                  輕點標記一樘 · 長按後滑動可連續多樘 · 可正常上下捲動
                  {activeAction === 'issue' ? '（缺失只標記不開編輯）' : ''}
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
                {activeStatusCategories.map((cfg) => {
                  const isActive = activeAction === cfg.id;
                  return (
                    <TouchableOpacity
                      key={cfg.id}
                      style={[
                        styles.actionBtn,
                        { borderColor: cfg.color },
                        isActive && { backgroundColor: cfg.color },
                      ]}
                      onPress={() => setActiveAction(isActive ? null : cfg.id)}
                    >
                      <Ionicons name={cfg.icon} size={14} color={isActive ? cfg.textColor : AppTheme.textSecondary} />
                      <Text style={[styles.actionBtnText, { color: isActive ? cfg.textColor : AppTheme.textSecondary }]}>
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
                    缺失
                  </Text>
                </TouchableOpacity>
              </ScrollView>
              <View style={styles.stampHistoryRow}>
                <TouchableOpacity
                  style={[styles.stampHistoryButton, !canStampUndo && styles.stampHistoryButtonDisabled]}
                  onPress={handleStampUndo}
                  disabled={!canStampUndo}
                >
                  <Ionicons name="arrow-undo" size={16} color={canStampUndo ? AppTheme.accentSoft : AppTheme.textDim} />
                  <Text style={[styles.stampHistoryText, !canStampUndo && styles.stampHistoryTextDisabled]}>上一動</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.stampHistoryButton, !canStampRedo && styles.stampHistoryButtonDisabled]}
                  onPress={handleStampRedo}
                  disabled={!canStampRedo}
                >
                  <Text style={[styles.stampHistoryText, !canStampRedo && styles.stampHistoryTextDisabled]}>下一動</Text>
                  <Ionicons name="arrow-redo" size={16} color={canStampRedo ? AppTheme.accentSoft : AppTheme.textDim} />
                </TouchableOpacity>
              </View>
            </View>

            {viewMode === 'grid' && (
              <>
                <View style={styles.curtainGridHeader}>
                  <View>
                    <Text style={styles.genericListTitle}>已建立編號</Text>
                    <Text style={styles.genericListCount}>
                      {currentUnits.length} 筆 · 點選修改狀態 · 長按新增缺失
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={[styles.clearAllCodesButton, currentUnits.length === 0 && styles.clearAllCodesButtonDisabled]}
                    onPress={clearFloorData}
                    disabled={currentUnits.length === 0}
                    accessibilityRole="button"
                    accessibilityLabel={`清除帷幕單元 ${detailFloor} 全部編號`}
                  >
                    <Ionicons name="trash-outline" size={15} color={currentUnits.length ? AppTheme.danger : AppTheme.textDim} />
                    <Text style={[styles.clearAllCodesText, currentUnits.length === 0 && { color: AppTheme.textDim }]}>清除全部</Text>
                  </TouchableOpacity>
                </View>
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
                    const cfg = getActiveStatusConfig(unit.status);
                    const stampMode = !!activeAction;
                    return (
                      <Pressable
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
                        onPress={stampMode ? undefined : () => handleUnitPress(realIndex, unit)}
                        onLongPress={
                          stampMode || !activeMaterialCategory
                            ? undefined
                            : () => handleMaterialNumberLongPress(activeMaterialCategory, detailFloor, unit.id)
                        }
                        delayLongPress={420}
                      >
                        {unit.hasIssue && (
                          <View style={styles.unitIssueBadge}>
                            <Text style={styles.unitIssueBadgeText}>缺</Text>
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
                      </Pressable>
                    );
                  })}
                </View>
              </>
            )}

          </>
        )}
      </AppKeyboardAwareScrollView>
    );
  };

  const navTitle = issuePageOpen
    ? `${activeMaterialCategory?.label || '材料'}缺失`
    : detailFloor || activeMaterialCategory?.label || '材料管控';
  const menuItem = itemMenu && (activeMaterialCategory?.kind === 'curtain'
    ? currentUnits.find((item) => item.id === itemMenu.id)
    : activeGenericRecords.find((item) => item.id === itemMenu.id));
  const closeMaterialSheet = () => {
    if (savingSettings || pointSaving) return;
    if (pointDraft) { Keyboard.dismiss(); setPointDraft(null); }
    else if (itemMenu) closeItemMenu();
    else closeMaterialSettings();
  };

  const requestCloseFloorManager = () => {
    if (floorPositionPickerVisible) closeFloorPositionPicker();
    else if (floorOptionsOrigin) closeFloorOptions();
    else closeFloorManager();
  };

  const floorManagerContent = floorManagerVisible && (
    <>
            {floorPositionPickerVisible ? (
              <>
                <View style={styles.materialManagerHeader}>
                  <TouchableOpacity
                    style={styles.materialManagerClose} hitSlop={8}
                    onPress={closeFloorPositionPicker}
                    accessibilityRole="button"
                    accessibilityLabel="返回編輯樓層"
                  >
                    <Ionicons name="chevron-back" size={22} color={AppTheme.accentSoft} />
                  </TouchableOpacity>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.materialManagerTitle}>
                      {movingFloorName ? `移動 ${movingFloorName}` : '選擇插入位置'}
                    </Text>
                    <Text style={styles.materialManagerSubtitle}>
                      選擇要放在哪個樓層之後，即可安插在兩個樓層之間
                    </Text>
                  </View>
                  <TouchableOpacity
                    style={styles.materialManagerClose} hitSlop={8}
                    onPress={closeFloorManager}
                    accessibilityRole="button"
                    accessibilityLabel="關閉編輯樓層"
                  >
                    <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
                  </TouchableOpacity>
                </View>

                <TextInput
                  style={styles.floorPositionSearch}
                  value={floorPositionSearch}
                  onChangeText={setFloorPositionSearch}
                  placeholder="搜尋樓層"
                  placeholderTextColor={AppTheme.textMuted}
                  returnKeyType="search"
                  autoCapitalize="characters"
                  accessibilityLabel="搜尋插入位置樓層"
                />

                <ScrollView
                  style={[styles.floorPositionList, floorReordering && styles.floorOrderScreen]}
                  contentContainerStyle={{ gap: 7, paddingBottom: 8 }}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                >
                  {floorPositionSearch.trim().length === 0 && (
                    <TouchableOpacity
                      style={[
                        styles.floorPositionOption,
                        !movingFloorName && floorInsertAnchor === '__start__' && styles.floorPositionOptionActive,
                      ]}
                      onPress={() => selectFloorPosition('__start__')}
                      accessibilityRole="button"
                      accessibilityLabel="放在清單最前面"
                    >
                      <Ionicons name="play-skip-back" size={18} color={AppTheme.accentSoft} />
                      <Text style={styles.floorPositionOptionText}>清單最前面</Text>
                      {!movingFloorName && floorInsertAnchor === '__start__' && (
                        <Ionicons name="checkmark-circle" size={20} color={AppTheme.accentSoft} />
                      )}
                    </TouchableOpacity>
                  )}

                  {materialFloors
                    .filter((floorName) => floorName !== movingFloorName)
                    .filter((floorName) =>
                      floorName.toLocaleLowerCase().includes(floorPositionSearch.trim().toLocaleLowerCase())
                    )
                    .map((floorName) => {
                      const active = !movingFloorName && floorInsertAnchor === floorName;
                      return (
                        <TouchableOpacity
                          key={floorName}
                          style={[styles.floorPositionOption, active && styles.floorPositionOptionActive]}
                          onPress={() => selectFloorPosition(floorName)}
                          accessibilityRole="button"
                          accessibilityLabel={`放在 ${floorName} 之後`}
                        >
                          <View style={styles.floorPositionOrderBadge}>
                            <Text style={styles.floorPositionOrderBadgeText}>
                              {materialFloors.indexOf(floorName) + 1}
                            </Text>
                          </View>
                          <Text style={styles.floorPositionOptionText}>在 {floorName} 之後</Text>
                          {active && <Ionicons name="checkmark-circle" size={20} color={AppTheme.accentSoft} />}
                        </TouchableOpacity>
                      );
                    })}

                  {floorPositionSearch.trim().length === 0 && (
                    <TouchableOpacity
                      style={[
                        styles.floorPositionOption,
                        !movingFloorName && floorInsertAnchor === '__end__' && styles.floorPositionOptionActive,
                      ]}
                      onPress={() => selectFloorPosition('__end__')}
                      accessibilityRole="button"
                      accessibilityLabel="放在清單最後"
                    >
                      <Ionicons name="play-skip-forward" size={18} color={AppTheme.accentSoft} />
                      <Text style={styles.floorPositionOptionText}>清單最後</Text>
                      {!movingFloorName && floorInsertAnchor === '__end__' && (
                        <Ionicons name="checkmark-circle" size={20} color={AppTheme.accentSoft} />
                      )}
                    </TouchableOpacity>
                  )}
                </ScrollView>
              </>
            ) : floorOptionsOrigin ? (
              <>
                <View style={styles.materialManagerHeader}>
                  <Text style={[styles.materialManagerTitle, styles.flexLabel]}>篩選與排序</Text>
                  <TouchableOpacity style={styles.materialManagerClose} hitSlop={8} onPress={closeFloorOptions}
                    accessibilityRole="button" accessibilityLabel="關閉樓層篩選與排序">
                    <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
                  </TouchableOpacity>
                </View>
                <ScrollView style={styles.settingsScroller} contentContainerStyle={styles.floorOptions}>
                  <Text style={styles.settingsSectionTitle}>顯示樓層</Text>
                  <View style={styles.floorOptionChips}>
                    {(Object.keys(floorFilters) as MaterialFloorFilter[]).map(filter => (
                      <FloorViewOption key={filter} label={floorFilters[filter]} selected={floorFilter === filter}
                        onPress={() => setFloorView(filter, floorSort)} />
                    ))}
                  </View>
                  <Text style={styles.settingsSectionTitle}>排序方式</Text>
                  <View style={styles.floorOptionChips}>
                    {(Object.keys(floorSorts) as MaterialFloorSort[]).map(sort => (
                      <FloorViewOption key={sort} label={floorSorts[sort]} selected={floorSort === sort}
                        onPress={() => setFloorView(floorFilter, sort)} />
                    ))}
                  </View>
                  {floorSort === 'newest' && <Text style={styles.materialManagerRowMeta}>有新增時間的樓層排在前面。</Text>}
                  <AppButton title="完成" onPress={closeFloorOptions} />
                </ScrollView>
              </>
            ) : (
              <>
            <View style={styles.materialManagerHeader}>
              <View style={{ flex: 1 }}>
                <Text style={styles.materialManagerTitle}>{floorReordering ? '調整樓層順序' : '編輯樓層'}</Text>
                <Text style={styles.materialManagerSubtitle}>
                  {activeMaterialCategory?.label || '目前材料'} · {shownFloors.length} / {materialFloors.length} 層
                </Text>
              </View>
              {!floorReordering && <AppButton title="篩選與排序" variant="plain" size="compact" onPress={() => {
                Keyboard.dismiss();
                setFloorOptionsOrigin('manager');
              }} />}
              <TouchableOpacity
                style={styles.materialManagerClose} hitSlop={8}
                onPress={closeFloorManager}
                accessibilityRole="button"
                accessibilityLabel="關閉編輯樓層"
              >
                <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>

            {!floorReordering && <>
            <View style={styles.floorModeControl}>
              {([
                ['single', '單一樓層'],
                ['range', '區間新增'],
                ['special', '特殊樓層'],
              ] as const).map(([mode, label]) => {
                const active = floorAddMode === mode;
                return (
                  <TouchableOpacity
                    key={mode}
                    style={[styles.floorModeButton, active && styles.floorModeButtonActive]}
                    onPress={() => setFloorAddMode(mode)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.floorModeButtonText, active && styles.floorModeButtonTextActive]}>
                      {label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            {floorAddMode !== 'range' ? (
              <View style={styles.addMaterialRow}>
                <TextInput
                  style={styles.addMaterialInput}
                  value={newFloorName}
                  onChangeText={setNewFloorName}
                  accessibilityLabel={floorAddMode === 'special' ? '特殊樓層名稱' : '樓層名稱'}
                  placeholder={floorAddMode === 'special' ? '例如 屋突層、機房層' : '例如 12F、B2F'}
                  placeholderTextColor={AppTheme.textMuted}
                  returnKeyType="done"
                  onSubmitEditing={addMaterialFloor}
                  maxLength={24}
                  autoCapitalize="characters"
                />
                <TouchableOpacity
                  style={styles.addMaterialButton}
                  onPress={addMaterialFloor}
                  accessibilityRole="button"
                  accessibilityLabel={floorAddMode === 'special' ? '新增特殊樓層' : '新增樓層'}
                >
                  <Ionicons name="add" size={20} color={AppTheme.accent} />
                  <Text style={styles.addMaterialButtonText}>新增</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.floorRangeAddRow}>
                <View style={styles.floorRangeField}>
                  <Text style={styles.floorRangeLabel}>起始樓層</Text>
                  <View style={styles.floorRangeInputWrap}>
                    <TextInput
                      style={styles.floorRangeInput}
                      value={rangeFloorStart}
                      onChangeText={(value) => setRangeFloorStart(value.replace(/\D/g, '').slice(0, 3))}
                      keyboardType="number-pad"
                      selectTextOnFocus
                      accessibilityLabel="區間起始樓層"
                    />
                    <Text style={styles.floorRangeUnit}>F</Text>
                  </View>
                </View>
                <Ionicons name="arrow-forward" size={18} color={AppTheme.textMuted} />
                <View style={styles.floorRangeField}>
                  <Text style={styles.floorRangeLabel}>結束樓層</Text>
                  <View style={styles.floorRangeInputWrap}>
                    <TextInput
                      style={styles.floorRangeInput}
                      value={rangeFloorEnd}
                      onChangeText={(value) => setRangeFloorEnd(value.replace(/\D/g, '').slice(0, 3))}
                      keyboardType="number-pad"
                      selectTextOnFocus
                      accessibilityLabel="區間結束樓層"
                    />
                    <Text style={styles.floorRangeUnit}>F</Text>
                  </View>
                </View>
                <TouchableOpacity
                  style={styles.floorRangeAddButton}
                  onPress={addMaterialFloorRange}
                  accessibilityRole="button"
                  accessibilityLabel="快速新增樓層區間"
                >
                  <Ionicons name="flash" size={18} color={AppTheme.accent} />
                  <Text style={styles.floorRangeAddButtonText}>建立</Text>
                </TouchableOpacity>
              </View>
            )}

            <TouchableOpacity
              style={styles.floorPlacementSelector}
              onPress={openFloorPositionPickerForAdd}
              accessibilityRole="button"
              accessibilityLabel="選擇新樓層插入位置"
            >
              <View style={styles.floorPlacementIcon}>
                <Ionicons name="swap-vertical" size={17} color={AppTheme.accentSoft} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.floorPlacementLabel}>新樓層插入位置</Text>
                <Text style={styles.floorPlacementValue}>
                  {floorInsertAnchor === '__start__'
                    ? '清單最前面'
                    : floorInsertAnchor === '__end__'
                      ? '清單最後'
                      : `在 ${floorInsertAnchor} 之後`}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
            </TouchableOpacity>
            </>}

            <Animated.ScrollView
              key={materialTab + ':' + floorFilter + ':' + floorSort}
              ref={floorManagerScrollRef}
              style={styles.materialManagerList}
              contentContainerStyle={{ gap: 4, paddingBottom: 6 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              scrollEnabled={!floorListDragging}
              onScroll={floorManagerScrollHandler}
              scrollEventThrottle={16}
              onContentSizeChange={(_, height) => {
                floorManagerContentHeight.value = height;
              }}
            >
              {!shownFloors.length && renderEmptyFloors()}
              {shownFloors.map((floorName, floorIndex) => {
                const itemCount = materialTab === 'curtain'
                  ? floorData[floorName]?.length || 0
                  : genericMaterialData[materialTab]?.[floorName]?.length || 0;
                const isEditing = editingFloorName === floorName;
                return (
                  <DraggableSettingsRow
                    key={floorName}
                    index={floorIndex}
                    count={shownFloors.length}
                    estimatedRowHeight={56}
                    disabled={!manualFloorView || !!editingFloorName}
                    positions={floorDragPositions}
                    scrollRef={floorManagerScrollRef}
                    scrollOffset={floorManagerScrollOffset}
                    scrollContentHeight={floorManagerContentHeight}
                    onMove={handleFloorDragMove}
                    onDragActiveChange={handleFloorDragActiveChange}
                    moveLabel={floorName}
                    accessibleMove
                    pressDelay={Platform.OS === 'web' ? 0 : 180}
                    dropIndicator={floorDropIndicator}
                    rowStyle={styles.materialManagerRow}
                    handleStyle={[styles.floorDragHandle, !manualFloorView && styles.inactiveFloorDragHandle]}
                  >
                    {isEditing ? (
                      <View style={styles.floorEditContent}>
                        <TextInput
                          style={styles.floorEditInput}
                          value={editingFloorValue}
                          onChangeText={setEditingFloorValue}
                          autoFocus
                          selectTextOnFocus
                          returnKeyType="done"
                          onSubmitEditing={renameMaterialFloor}
                          maxLength={24}
                          autoCapitalize="characters"
                          accessibilityLabel={`修改 ${floorName} 樓層名稱`}
                        />
                        <View style={styles.floorEditActions}>
                          <TouchableOpacity
                            style={styles.floorEditCancelButton}
                            onPress={cancelRenameMaterialFloor}
                            accessibilityRole="button"
                            accessibilityLabel="取消修改樓層"
                          >
                            <Text style={styles.floorEditCancelText}>取消</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.floorEditSaveButton}
                            onPress={renameMaterialFloor}
                            accessibilityRole="button"
                            accessibilityLabel="儲存樓層名稱"
                          >
                            <Text style={styles.floorEditSaveText}>儲存</Text>
                          </TouchableOpacity>
                        </View>
                      </View>
                    ) : (
                      <>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.materialManagerRowTitle}>{floorName}</Text>
                          <View style={styles.floorOptionChips}>{renderFloorMarks(floorName)}</View>
                          <Text style={styles.materialManagerRowMeta}>
                            {activeMaterialCategory?.label || '材料'} {itemCount} 筆
                            {floorSort === 'newest' && activeFloorInfo?.[floorName]?.addedAt
                              ? ' · ' + new Date(activeFloorInfo[floorName].addedAt).toLocaleDateString('zh-TW') : ''}
                          </Text>
                        </View>
                        <View style={styles.floorRowActions}>
                          <TouchableOpacity
                            style={styles.floorMoveButton}
                            onPress={() => openFloorPositionPickerForMove(floorName)}
                            accessibilityRole="button"
                            accessibilityLabel={`移動 ${floorName}`}
                          >
                            <Ionicons name="swap-vertical" size={18} color={AppTheme.textSecondary} />
                          </TouchableOpacity>
                          {!floorReordering && <><TouchableOpacity
                            style={styles.floorRenameButton}
                            onPress={() => beginRenameMaterialFloor(floorName)}
                            accessibilityRole="button"
                            accessibilityLabel={`修改 ${floorName}`}
                          >
                            <Ionicons name="pencil-outline" size={18} color={AppTheme.accentSoft} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.floorDeleteButton}
                            onPress={() => deleteMaterialFloor(floorName)}
                            accessibilityRole="button"
                            accessibilityLabel={`刪除 ${floorName}`}
                          >
                            <Ionicons name="trash-outline" size={18} color={AppTheme.dangerBright} />
                          </TouchableOpacity></>}
                        </View>
                      </>
                    )}
                  </DraggableSettingsRow>
                );
              })}
            </Animated.ScrollView>
            <Text style={styles.floorManagerFootnote}>{manualFloorView
              ? (Platform.OS === 'web' ? '拖動左側把手，或點右側的移動按鈕指定位置。' : '長按左側把手後拖動，或點右側的移動按鈕指定位置。')
              : '目前依條件排序。用「調整順序」開啟完整清單，或點右側移動按鈕指定位置。'}</Text>
            {floorReordering && <AppButton title="完成" onPress={closeFloorManager} />}
              </>
            )}
    </>
  );

  if (floorManagerVisible && floorReordering) {
    return (
      <GestureHandlerRootView style={styles.floorOrderScreen}>
        <IosScreen style={{ paddingTop: safeInsets.top }}>
          <KeyboardAvoidingView
            style={styles.floorOrderScreen}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={[styles.floorOrderBody, { paddingBottom: managerPadding }]}>
              {floorManagerContent}
            </View>
          </KeyboardAvoidingView>
        </IosScreen>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
    <IosScreen>
      <IosNavBar
        title={navTitle}
        subtitle={detailFloor && !issuePageOpen ? activeMaterialCategory?.label : undefined}
        showHome={!activeMaterialCategory}
        leftExtra={activeMaterialCategory ? (
          <IosNavBackButton
            accessibilityLabel={detailFloor || issuePageOpen ? '返回樓層清單' : '返回材料清單'}
            onPress={() => {
              if (issuePageOpen) setIssuePageOpen(false);
              else if (detailFloor) backToFloorList();
              else setMaterialTab('');
            }}
          />
        ) : undefined}
        right={
          // 樓層清單：右上角「選項」裡有篩選與排序、調整順序、管理標籤；進到樓層裡面只留「標籤」
          activeMaterialCategory && !issuePageOpen && !detailFloor ? (
            <NavMenuButton accessibilityLabel={`${activeMaterialCategory.label} 的選項`} items={[
              { key: 'filter', label: '篩選與排序', icon: 'filter-outline', onPress: () => {
                setFloorOptionsOrigin('list');
                setFloorManagerVisible(true);
              } },
              { key: 'order', label: '調整順序', icon: 'reorder-three-outline', onPress: openFloorReordering,
                disabled: materialFloors.length < 2 },
              { key: 'tags', label: '管理標籤', icon: 'pricetags-outline', onPress: openMaterialSettings },
            ]} />
          ) : activeMaterialCategory && !issuePageOpen ? (
            <IosNavTextButton label="標籤" accessibilityLabel={`管理 ${activeMaterialCategory.label} 的進度標籤`}
              onPress={openMaterialSettings} />
          ) : undefined
        }
      />

      {!activeMaterialCategory && (
        materialLoad === 'loading' ? <ActivityIndicator color={AppTheme.accentSoft} style={styles.materialLoading} /> :
        materialLoad === 'failed' ? <View style={styles.materialEmpty}>
          <AppEmptyState icon="alert-circle-outline" title="無法讀取材料資料" message="請重新讀取後再開始編輯。" />
          <AppButton title="重新讀取" variant="secondary" onPress={() => void loadData()} />
        </View> :
        <>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.materialIndex}
          showsVerticalScrollIndicator={false}>
          {materialRecovered && <Text accessibilityRole="alert" style={styles.materialManagerRowMeta}>
            部分舊資料格式異常，已保留原始資料。可先使用已讀取的材料。
          </Text>}
          {materialCategories.map((category) => {
            const floors = category.kind === 'curtain' ? floorData : genericMaterialData[category.id] || {};
            const count = Object.values(floors).reduce((total, records) => total + records.length, 0);
            return (
              // 打開材料、「···」（改名）是兩顆並排的按鈕（按鈕裡不能再放按鈕）；「···」和施工日報、表單一樣
              <View key={category.id} style={styles.materialIndexRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={category.label}
                accessibilityHint="長按可以修改材料名稱"
                onLongPress={() => {
                  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
                  openMaterialRename(category);
                }}
                onPress={() => {
                  setDetailFloor(null);
                  setIssuePageOpen(false);
                  setFloorInsertAnchor('__end__');
                  floorDragPositions.value = [];
                  setMaterialTab(category.id);
                }}
                style={({ pressed }) => [styles.materialIndexOpen, pressed && styles.rowPressed]}>
                <View style={styles.materialManagerRowIcon}>
                  <Ionicons name={category.icon} size={22} color={AppTheme.accentSoft} />
                </View>
                <View style={styles.flexLabel}>
                  <Text style={styles.materialIndexTitle}>{category.label}</Text>
                  <Text style={styles.materialManagerRowMeta}>{count ? `${count} 筆編號` : '還沒有編號'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel={`管理「${category.label}」：修改名稱`}
                onPress={() => openMaterialRename(category)} hitSlop={4}
                style={({ pressed }) => [styles.materialMoreButton, pressed && styles.rowPressed]}>
                <Ionicons name="ellipsis-horizontal" size={21} color={AppTheme.accentSoft} />
              </Pressable>
              </View>
            );
          })}
        </ScrollView>
        <View style={[styles.materialFooter, { paddingBottom: bottomInset }]}>
          <AppButton title="新增材料" icon={<Ionicons name="add" size={22} color={AppTheme.textOnPrimary} />} onPress={() => {
            setRenamingMaterialId(null); setNewMaterialName(''); setNewMaterialError(''); setNewMaterialVisible(true);
          }} />
        </View>
        </>
      )}

      {activeMaterialCategory && !detailFloor && !issuePageOpen && (
        <View style={styles.materialScopeActions}>
          <View style={styles.flexLabel}>
            <Text style={styles.settingsSectionTitle}>樓層</Text>
            {!!floorViewLabel && <Text style={styles.settingsSectionSubtitle}>{floorViewLabel}</Text>}
          </View>
        </View>
      )}
      {activeMaterialCategory && detailFloor && !issuePageOpen && (
        <View style={styles.materialModeRow}>
          {(['grid', 'map', 'files'] as const).map((mode) => {
            const selected = mode === viewMode;
            const label = mode === 'grid' ? '網格清單' : mode === 'map' ? '圖面打點' : '檔案儲存';
            return (
              <Pressable key={mode} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }}
                disabled={planLoading}
                onPress={() => {
                  if (selected) return;
                  Keyboard.dismiss();
                  setBindingUnitId(null);
                  setActiveAction(null);
                  setPlanNotice('');
                  setViewMode(mode);
                }}
                style={[styles.viewModeBtn, selected && styles.viewModeBtnActive]}>
                <Ionicons name={mode === 'grid' ? 'grid-outline' : mode === 'map' ? 'map-outline' : 'folder-open-outline'} size={17}
                  color={selected ? AppTheme.selectedText : AppTheme.textSecondary} />
                <Text style={[styles.viewModeBtnText, selected && styles.modeSelectedText]}>{label}</Text>
              </Pressable>
            );
          })}
        </View>
      )}
      {issuePageOpen && activeMaterialCategory && renderMaterialIssuePage(activeMaterialCategory)}
      {!issuePageOpen && activeMaterialCategory?.kind === 'curtain' && !detailFloor && renderCurtainFloorList()}
      {!issuePageOpen && activeMaterialCategory?.kind === 'generic' && !detailFloor && renderGenericFloorList(activeMaterialCategory)}
      {/* 「編輯樓層」固定在樓層清單最下面 */}
      {!issuePageOpen && activeMaterialCategory && !detailFloor && <View style={[styles.materialFooter, { paddingBottom: bottomInset }]}>
        <AppButton title="編輯樓層" variant="secondary" icon={<Ionicons name="layers-outline" size={18} color={AppTheme.accent} />}
          onPress={() => setFloorManagerVisible(true)} />
      </View>}
      {!issuePageOpen && activeMaterialCategory && detailFloor && (
        viewMode === 'map' ? renderMaterialPlan(activeMaterialCategory, detailFloor) :
        viewMode === 'files' ? <MaterialFloorFiles key={activeMaterialCategory.id + '/' + detailFloor}
          categoryId={activeMaterialCategory.id} categoryLabel={activeMaterialCategory.label} floorKey={detailFloor}
          bottomInset={bottomInset} /> :
        activeMaterialCategory.kind === 'curtain' ? renderCurtainDetail() : renderGenericMaterialDetail(activeMaterialCategory)
      )}

      <Modal visible={!!(materialSettings || pointDraft || itemMenu)} transparent animationType="slide"
        onRequestClose={closeMaterialSheet} onDismiss={() => {
          const after = afterItemMenu.current;
          afterItemMenu.current = null;
          after?.();
        }}>
        <GestureHandlerRootView style={styles.sheetGestureRoot}>
        <KeyboardAvoidingView style={styles.materialManagerOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <Pressable style={StyleSheet.absoluteFill} onPress={closeMaterialSheet} accessible={false} />
          <View accessibilityViewIsModal style={[styles.materialManagerSheet, { paddingBottom: managerPadding }]}>
            <View style={styles.materialManagerHeader}>
              <View style={styles.flexLabel}>
                <Text accessibilityRole="header" style={styles.materialManagerTitle}>
                  {pointDraft ? '新增圖面點位' : menuItem ? ('code' in menuItem ? menuItem.code : menuItem.id) :
                    materialSettings ? '進度標籤' : ''}
                </Text>
                {materialSettings && <Text style={styles.materialManagerSubtitle}>{activeMaterialCategory?.label}</Text>}
              </View>
              <AppButton title="關閉" variant="plain" size="compact" disabled={savingSettings || pointSaving} onPress={closeMaterialSheet} />
            </View>
            <Animated.ScrollView ref={statusScroll} style={styles.settingsScroller} contentContainerStyle={styles.settingsContent}
              scrollEnabled={!statusDragging || !materialSettings} keyboardShouldPersistTaps="handled"
              onScroll={onStatusScroll} scrollEventThrottle={16} onContentSizeChange={(_, height) => { statusContentHeight.value = height; }}>
              {!!materialSettings && !!settingsNotice &&
                <Text accessibilityLiveRegion="polite" style={styles.settingsFeedback}>{settingsNotice}</Text>}
              {materialSettings && activeMaterialCategory && <>
                <Text style={styles.settingsSectionSubtitle}>每個編號可選一個進度標籤。缺失可另外標記。</Text>
                <Text style={styles.settingsSectionTitle}>{editingStatusId ? '編輯標籤名稱' : '新增標籤'}</Text>
                <View style={styles.labelEditor}>
                  <TextInput style={[styles.addMaterialInput, styles.flexLabel]} value={newStatusName} onChangeText={setNewStatusName}
                    placeholder="例如 已查驗、已滿焊" placeholderTextColor={AppTheme.textMuted} accessibilityLabel="進度標籤名稱"
                    returnKeyType="done" onSubmitEditing={saveStatusLabel} maxLength={20} editable={!savingSettings} />
                  <AppButton title={editingStatusId ? '儲存' : '新增'} loading={savingSettings}
                    disabled={!newStatusName.trim()} onPress={saveStatusLabel} size="compact" />
                  {editingStatusId && <AppButton title="取消" size="compact" variant="plain" disabled={savingSettings}
                    onPress={() => { setEditingStatusId(null); setNewStatusName(''); }} />}
                </View>
                <View style={styles.statusRows}>{activeStatusCategories.map((status, index) => (
                  <DraggableSettingsRow key={status.id} index={index} count={activeStatusCategories.length} estimatedRowHeight={59}
                    scrollRef={statusScroll} scrollOffset={statusScrollOffset} scrollContentHeight={statusContentHeight}
                    positions={statusDragPositions} dropIndicator={statusDropMarker} onMove={moveStatus}
                    onDragActiveChange={setStatusDragging} moveLabel={status.label} accessibleMove
                    disabled={savingSettings} pressDelay={Platform.OS === 'web' ? 0 : 180}
                    rowStyle={styles.materialManagerRow} handleStyle={styles.statusHandle}
                    below={statusPaletteId === status.id ? <View style={styles.statusPalette}>
                      {[...new Set([status.color, ...STATUS_COLOR_OPTIONS])].map((color, colorIndex) => (
                        <Pressable key={color} accessibilityRole="button" accessibilityLabel={`${status.label} 色票 ${colorIndex + 1}`}
                          accessibilityState={{ selected: status.color === color }} disabled={savingSettings}
                          onPress={() => changeStatusColor(status.id, color)} style={styles.statusSwatch}>
                          <View style={[styles.statusSwatchDot, { backgroundColor: color }]}>
                            {status.color === color && <Ionicons name="checkmark" size={17} color={contrastingTextOn(color)} />}
                          </View>
                        </Pressable>
                      ))}
                    </View> : undefined}>
                    <View style={[styles.statusManagerDot, { backgroundColor: status.color }]} />
                    <View style={styles.flexLabel}>
                      <Text style={styles.materialManagerRowTitle}>{status.label}</Text>
                      {status.id === completedStatusId && <Text style={styles.materialManagerRowMeta}>完成統計</Text>}
                    </View>
                    <Pressable accessibilityRole="button" accessibilityLabel={`編輯 ${status.label} 的顏色`}
                      accessibilityState={{ expanded: statusPaletteId === status.id }} disabled={savingSettings}
                      style={styles.statusSwatch} onPress={() => setStatusPaletteId(current => current === status.id ? null : status.id)}>
                      <Ionicons name="color-palette-outline" size={20} color={AppTheme.accentSoft} />
                    </Pressable>
                    <AppButton title="編輯" accessibilityLabel={`編輯 ${status.label}`} size="compact" variant="plain"
                      disabled={savingSettings} onPress={() => {
                        setEditingStatusId(status.id); setNewStatusName(status.label); setSettingsNotice('');
                      }} />
                    <AppButton title="刪除" accessibilityLabel={`刪除 ${status.label}`} size="compact" variant="destructive"
                      disabled={savingSettings} onPress={() => removeStatusCategory(status)} />
                  </DraggableSettingsRow>
                ))}</View>
              </>}
              {pointDraft && <>
                <Text style={styles.settingsSectionTitle}>完整編號</Text>
                <TextInput style={styles.addMaterialInput} value={pointDraft.code} maxLength={72}
                  placeholder={activeMaterialCategory?.kind === 'curtain' ? '例如 TC1-W12-01' : '例如 PJ-01'}
                  placeholderTextColor={AppTheme.textMuted} accessibilityLabel="完整編號" autoCapitalize="characters"
                  autoCorrect={false} editable={!pointSaving} returnKeyType="done" onSubmitEditing={() => void savePointDraft()}
                  onChangeText={(code) => { setPointNotice(''); setPointDraft((draft) => draft && { ...draft, code }); }} />
                {activeMaterialCategory?.kind === 'curtain' && <View style={styles.labelEditor}>
                  {DIRECTIONS.map((direction) => (
                    <AppButton key={direction} title={direction + '向'} disabled={pointSaving}
                      size="compact" selected={pointDraft.direction === direction}
                      onPress={() => setPointDraft((draft) => draft && { ...draft, direction })} />
                  ))}
                </View>}
                {!!pointNotice && <Text accessibilityLiveRegion="polite" style={styles.settingsFeedback}>{pointNotice}</Text>}
                <AppButton title="儲存點位" disabled={!pointDraft.code.trim()} loading={pointSaving} onPress={() => void savePointDraft()} />
              </>}
              {itemMenu && menuItem && <>
                <Text style={styles.settingsSectionTitle}>套用進度標籤</Text>
                {activeStatusCategories.map((status) => (
                  <Pressable key={status.id} accessibilityRole="button" accessibilityState={{ selected: menuItem.status === status.id }}
                    style={styles.materialManagerRow} onPress={() => updateItemLabel(menuItem.id, status.id)}>
                    <View style={[styles.statusManagerDot, { backgroundColor: status.color }]} />
                    <Text style={[styles.materialManagerRowTitle, styles.flexLabel]}>{status.label}</Text>
                    {menuItem.status === status.id && <Ionicons name="checkmark" size={20} color={AppTheme.accentSoft} />}
                  </Pressable>
                ))}
                <AppButton title={menuItem.hasIssue ? '編輯缺失紀錄' : '標記缺失'} variant="secondary" onPress={() => {
                  if (activeMaterialCategory && detailFloor) {
                    closeItemMenu(() => toggleMaterialIssue(activeMaterialCategory, detailFloor, menuItem.id, true));
                  }
                }} />
                {(itemMenu.fromPlan || !('code' in menuItem)) && Number.isFinite(menuItem.x) &&
                  <AppButton title="清除此點位" variant="destructive" onPress={() => { setItemMenu(null); removeOnePoint(menuItem.id); }} />}
                {!itemMenu.fromPlan && 'code' in menuItem &&
                  <AppButton title="刪除此編號" variant="destructive" onPress={() => closeItemMenu(() => removeGenericMaterialRecord(menuItem))} />}
              </>}
            </Animated.ScrollView>
          </View>
        </KeyboardAvoidingView>
        </GestureHandlerRootView>
      </Modal>

      <Modal visible={newMaterialVisible} animationType="slide" transparent
        onRequestClose={() => { if (!addingMaterial) setNewMaterialVisible(false); }}>
        <KeyboardAvoidingView style={styles.materialManagerOverlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View accessibilityViewIsModal style={[styles.materialManagerSheet, { paddingBottom: managerPadding }]}>
            <View style={styles.materialManagerHeader}>
              <Text style={[styles.materialManagerTitle, styles.flexLabel]}>{renamingMaterialId ? '修改材料名稱' : '新增材料'}</Text>
              <TouchableOpacity style={styles.materialManagerClose} hitSlop={8} accessibilityRole="button"
                accessibilityLabel={renamingMaterialId ? '關閉修改材料名稱' : '關閉新增材料'}
                disabled={addingMaterial} onPress={() => { Keyboard.dismiss(); setNewMaterialVisible(false); }}>
                <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
              </TouchableOpacity>
            </View>
            <View style={styles.newMaterialForm}>
              <Text style={styles.settingsSectionTitle}>材料名稱</Text>
              <TextInput style={[styles.addMaterialInput, styles.newMaterialInput]} value={newMaterialName}
                onChangeText={name => { setNewMaterialName(name); setNewMaterialError(''); }}
                accessibilityLabel="材料名稱" placeholder="例如 玻璃、鋼構、消防配管" placeholderTextColor={AppTheme.textMuted}
                maxLength={32} editable={!addingMaterial} returnKeyType="done"
                selectTextOnFocus={!!renamingMaterialId}
                onSubmitEditing={() => void (renamingMaterialId ? saveMaterialRename() : saveNewMaterial())} />
              {!!renamingMaterialId && <Text style={styles.settingsSectionSubtitle}>
                改名後，樓層、編號、圖面點位和缺失紀錄都會保留；AI 語音備忘錄裡的缺失也會換成新名稱。
              </Text>}
              {!!newMaterialError && <Text accessibilityRole="alert" style={styles.settingsFeedback}>{newMaterialError}</Text>}
              <AppButton title={renamingMaterialId ? '儲存名稱' : '建立材料'} loading={addingMaterial} disabled={!newMaterialName.trim()}
                onPress={() => void (renamingMaterialId ? saveMaterialRename() : saveNewMaterial())} />
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      <Modal
        visible={floorManagerVisible}
        animationType="slide"
        transparent
        onRequestClose={requestCloseFloorManager}
      >
        <GestureHandlerRootView style={{ flex: 1 }}>
          <KeyboardAvoidingView
            style={styles.materialManagerOverlay}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={closeFloorManager}
          />
          <View style={[styles.materialManagerSheet, { paddingBottom: managerPadding }]}>
            {floorManagerContent}
          </View>
          </KeyboardAvoidingView>
        </GestureHandlerRootView>
      </Modal>

      {/* 缺失回報編輯 */}
      <Modal
        visible={!!issueModal}
        animationType="slide"
        transparent
        onRequestClose={() => {
          if (issuePhotoPreviewUri) {
            setIssuePhotoPreviewUri(null);
            return;
          }
          closeIssueModal();
        }}
      >
        <View style={styles.issueModalKav}>
          <KeyboardAvoidingView
            style={styles.issueModalKav}
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          >
            <View style={styles.issueModalOverlay}>
              {/* 點擊上方遮罩：先收鍵盤，再關閉 */}
              <Pressable
                style={styles.issueModalDismissArea}
                onPress={closeIssueModal}
                accessible={false}
              />
              <View style={[styles.issueModalCard, { paddingBottom: issuePadding }]}>
                <View style={styles.issueModalHeader}>
                  <Text style={styles.issueModalTitle}>缺失紀錄</Text>
                  <TouchableOpacity
                    onPress={closeIssueModal}
                    style={AppStyles.sheetCloseButton}
                    hitSlop={8}
                    accessibilityLabel="關閉缺失紀錄"
                  >
                    <Ionicons name="close" size={20} color={AppTheme.textSecondary} />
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
                        {materialIssueHeadline(issueModal.floorKey, issueModal.categoryLabel, issueCodeOf(issueModal))}
                      </Text>
                      <TouchableOpacity
                        style={styles.issueCopyBtn}
                        onPress={copyIssueTextInfo}
                        activeOpacity={0.85}
                      >
                        <Ionicons name="copy-outline" size={16} color={AppTheme.inset} />
                        <Text style={styles.issueCopyBtnText}>複製文字資訊</Text>
                      </TouchableOpacity>
                      <View style={styles.issueTagHeader}>
                        <Text style={[styles.issueModalLabel, styles.flexLabel, styles.issueTagHeaderLabel]}>
                          {issueTagEditing ? '編輯問題類型' : '問題類型（可多選）'}
                        </Text>
                        <AppButton title={issueTagEditing ? '完成' : '編輯類型'} size="compact" variant="plain"
                          accessibilityLabel={issueTagEditing ? '完成編輯問題類型' : '新增、修改或刪除問題類型'}
                          icon={issueTagEditing ? undefined : <Ionicons name="create-outline" size={16} color={AppTheme.accent} />}
                          disabled={issueTagSaving} onPress={() => {
                            Keyboard.dismiss();
                            setIssueTagEditing((editing) => !editing);
                            setIssueTagRenaming(null);
                            setIssueTagNewValue('');
                            setIssueTagNotice('');
                          }} />
                      </View>
                      {issueTagEditing ? (
                        <View style={styles.issueTagEditor}>
                          <Text style={styles.issueTagEditorHint}>
                            這是「{issueModal.categoryLabel}」專用的類型。改名時，已選這個類型的缺失會一起改；刪除不會動到已儲存的紀錄。
                          </Text>
                          {issueTagsFor(issueTagOptions, issueModal.categoryId).map((tag) => (
                            issueTagRenaming === tag ? (
                              <View key={tag} style={styles.issueTagEditRow}>
                                <TextInput style={[styles.issueTagInput, styles.flexLabel]} value={issueTagRenameValue}
                                  onChangeText={(value) => { setIssueTagRenameValue(value); setIssueTagNotice(''); }}
                                  accessibilityLabel={`「${tag}」的新名稱`} autoFocus selectTextOnFocus
                                  maxLength={MATERIAL_ISSUE_TAG_MAX_LENGTH} returnKeyType="done" editable={!issueTagSaving}
                                  onSubmitEditing={() => void saveIssueTagRename()} />
                                <AppButton title="儲存" size="compact" loading={issueTagSaving}
                                  disabled={!issueTagRenameValue.trim()} onPress={() => void saveIssueTagRename()} />
                                <AppButton title="取消" size="compact" variant="plain" disabled={issueTagSaving}
                                  onPress={() => { setIssueTagRenaming(null); setIssueTagNotice(''); }} />
                              </View>
                            ) : (
                              <View key={tag} style={styles.issueTagEditRow}>
                                <Text style={[styles.issueTagEditName, styles.flexLabel]}>{tag}</Text>
                                <AppButton title="改名" size="compact" variant="secondary" accessibilityLabel={`修改「${tag}」`}
                                  disabled={issueTagSaving} onPress={() => {
                                    setIssueTagRenaming(tag);
                                    setIssueTagRenameValue(tag);
                                    setIssueTagNotice('');
                                  }} />
                                <AppButton title="刪除" size="compact" variant="destructive" accessibilityLabel={`刪除「${tag}」`}
                                  disabled={issueTagSaving} onPress={() => removeIssueTagOption(tag)} />
                              </View>
                            )
                          ))}
                          {issueTagsFor(issueTagOptions, issueModal.categoryId).length === 0 && (
                            <Text style={styles.issueTagEditorHint}>還沒有類型，在下面輸入後按「新增」。</Text>
                          )}
                          <View style={styles.issueTagEditRow}>
                            <TextInput style={[styles.issueTagInput, styles.flexLabel]} value={issueTagNewValue}
                              onChangeText={(value) => { setIssueTagNewValue(value); setIssueTagNotice(''); }}
                              placeholder="新增類型，例如 位置偏移" placeholderTextColor={AppTheme.textMuted}
                              accessibilityLabel="新增問題類型" maxLength={MATERIAL_ISSUE_TAG_MAX_LENGTH}
                              returnKeyType="done" editable={!issueTagSaving} onSubmitEditing={() => void addIssueTagOption()} />
                            <AppButton title="新增" size="compact" disabled={!issueTagNewValue.trim() || issueTagSaving}
                              icon={<Ionicons name="add" size={18} color={AppTheme.textOnPrimary} />}
                              onPress={() => void addIssueTagOption()} />
                          </View>
                          {!!issueTagNotice && (
                            <Text accessibilityLiveRegion="polite" style={styles.issueTagNotice}>{issueTagNotice}</Text>
                          )}
                        </View>
                      ) : (
                        <View style={styles.issueTagRow}>
                          {issueTagChoices(issueTagsFor(issueTagOptions, issueModal.categoryId), issueDraftTags).map((tag) => {
                            const on = issueDraftTags.includes(tag);
                            return (
                              <TouchableOpacity
                                key={tag}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: on }}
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
                      )}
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
                      <Text style={styles.issueModalLabel}>照片與說明（點縮圖可放大）</Text>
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
                              <TextInput
                                style={styles.issuePhotoDescriptionInput}
                                value={issueDraftPhotoDescriptions[uri] || ''}
                                onChangeText={(value) =>
                                  setIssueDraftPhotoDescriptions((prev) => ({ ...prev, [uri]: value }))
                                }
                                placeholder="輸入照片說明"
                                placeholderTextColor={AppTheme.textMuted}
                                multiline
                                textAlignVertical="top"
                              />
                              <View style={styles.issuePhotoBtnRow}>
                                <TouchableOpacity
                                  style={styles.issuePhotoActionBtn}
                                  onPress={() => openIssuePhotoEditor(uri)}
                                  accessibilityRole="button"
                                  accessibilityLabel="編輯照片"
                                >
                                  <Ionicons name="brush-outline" size={15} color={AppTheme.accentSoft} />
                                  <Text style={styles.issuePhotoActionBtnText}>編輯</Text>
                                </TouchableOpacity>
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
                        <Text style={styles.issueClearBtnText}>解除缺失</Text>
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
                <View style={styles.issuePhotoPreviewActions}>
                  <TouchableOpacity
                    style={styles.issuePhotoPreviewEdit}
                    onPress={() => {
                      if (issuePhotoPreviewUri) openIssuePhotoEditor(issuePhotoPreviewUri);
                    }}
                    accessibilityRole="button"
                  >
                    <Ionicons name="brush-outline" size={18} color={AppTheme.textOnPrimary} />
                    <Text style={styles.issuePhotoPreviewEditText}>編輯照片</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.issuePhotoPreviewTrash}
                    onPress={() => {
                      if (issuePhotoPreviewUri) removeIssuePhoto(issuePhotoPreviewUri);
                    }}
                    accessibilityRole="button"
                  >
                    <Ionicons name="trash-outline" size={18} color={AppTheme.dangerBright} />
                    <Text style={styles.issuePhotoPreviewTrashText}>刪除此照片</Text>
                  </TouchableOpacity>
                </View>
                <Text style={styles.issuePhotoPreviewHint}>點空白處關閉</Text>
              </View>
            </View>
          )}

          {/* 與相機回報相同的照片編輯器；放在缺失紀錄裡面，才會疊在它上方打開 */}
          <PhotoEditorModal
            visible={!!issuePhotoEditUri}
            uri={issuePhotoEditUri
              ? currentMediaUri(issueDraftPhotoEditorStates[issuePhotoEditUri]?.baseUri || issuePhotoEditUri)
              : ''}
            width={(issuePhotoEditUri && issueDraftPhotoEditorStates[issuePhotoEditUri]?.width) || 1600}
            height={(issuePhotoEditUri && issueDraftPhotoEditorStates[issuePhotoEditUri]?.height) || 1200}
            initialAnnotations={issuePhotoEditUri ? issueDraftPhotoEditorStates[issuePhotoEditUri]?.annotations : undefined}
            onCancel={() => setIssuePhotoEditUri(null)}
            onSave={handleIssuePhotoEditorSave}
          />
        </View>
      </Modal>

    </IosScreen>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  materialLoading: { marginTop: 36 },
  materialEmpty: { paddingHorizontal: 20, paddingTop: 24, gap: 10 },
  materialIndex: { paddingTop: 12, paddingHorizontal: 16, gap: 9 },
  materialIndexRow: {
    minHeight: 68, borderRadius: AppTheme.radius.lg, borderWidth: 1, borderColor: AppTheme.border,
    backgroundColor: AppTheme.card, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12,
  },
  materialIndexTitle: { ...AppTheme.typography.headline, color: AppTheme.text, marginBottom: 2 },
  materialIndexOpen: { flex: 1, minWidth: 0, alignSelf: 'stretch', flexDirection: 'row', alignItems: 'center', gap: 12 },
  materialMoreButton: {
    minWidth: AppTheme.control.minimumHitSize, minHeight: AppTheme.control.minimumHitSize,
    alignItems: 'center', justifyContent: 'center', borderRadius: AppTheme.radius.md,
  },
  rowPressed: { opacity: 0.7 },
  flexLabel: { flex: 1, minWidth: 0 },
  materialFooter: { paddingHorizontal: 16, paddingTop: 10, backgroundColor: AppTheme.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border },
  materialScopeActions: {
    gap: 2,
    paddingVertical: 8, paddingHorizontal: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  sheetGestureRoot: { flex: 1 },
  materialModeRow: { flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 10, paddingBottom: 5 },
  modeSelectedText: AppStyles.chipSelectedText,
  settingsScroller: { flexGrow: 0, flexShrink: 1 },
  settingsContent: { gap: 9, paddingBottom: 4 },
  settingsFeedback: { color: AppTheme.dangerBright, fontSize: 13, lineHeight: 19 },
  newMaterialForm: { gap: 9, paddingVertical: 8 },
  newMaterialInput: { flex: 0, fontSize: 16 },
  floorOptions: { gap: 10, paddingVertical: 10 },
  floorOptionChips: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 5 },
  floorOption: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center', borderRadius: AppTheme.radius.md,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card },
  specialFloorMark: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  floorIssueMark: { color: AppTheme.dangerBright, fontSize: 12, fontWeight: '700' },
  labelEditor: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },


  materialManagerOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: AppTheme.overlay,
  },
  floorOrderScreen: { flex: 1 },
  floorOrderBody: { flex: 1, paddingTop: 4, paddingHorizontal: 14 },
  materialManagerSheet: {
    maxHeight: '90%',
    paddingTop: 8,
    paddingHorizontal: 16,
    borderTopLeftRadius: AppTheme.radius.sheet,
    borderTopRightRadius: AppTheme.radius.sheet,
    backgroundColor: AppTheme.surface,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  materialManagerHeader: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  materialManagerTitle: { color: AppTheme.text, fontSize: 20, fontWeight: '700' },
  materialManagerSubtitle: { color: AppTheme.textMuted, fontSize: 12, marginTop: 3 },
  materialManagerClose: AppStyles.sheetCloseButton,
  addMaterialRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 10 },
  addMaterialInput: {
    flex: 1,
    minHeight: 46,
    paddingHorizontal: 13,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    fontSize: 15,
  },
  addMaterialButton: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 14,
    borderRadius: AppTheme.radius.lg,
    ...AppStyles.secondaryButton,
  },
  addMaterialButtonText: { ...AppStyles.secondaryButtonText, fontSize: 15, fontWeight: '700' },
  settingsSectionTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  settingsSectionSubtitle: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2 },
  statusManagerDot: { width: 13, height: 13, borderRadius: AppTheme.radius.sm },
  statusRows: { gap: 7 },
  statusHandle: { backgroundColor: 'transparent', marginRight: 0 },
  statusPalette: { flexDirection: 'row', flexWrap: 'wrap', padding: 4, marginTop: 4, borderRadius: AppTheme.radius.md,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset },
  statusSwatch: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  statusSwatchDot: { width: 27, height: 27, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  materialManagerList: { flex: 1, marginTop: 4 },
  materialManagerRow: {
    minHeight: 52,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  materialManagerRowIcon: {
    width: 38,
    height: 38,
    borderRadius: AppTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  materialManagerRowTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  materialManagerRowMeta: { color: AppTheme.textMuted, fontSize: 12, marginTop: 1 },
  floorModeControl: {
    flexDirection: 'row',
    gap: 4,
    padding: 4,
    marginTop: 8,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  floorModeButton: {
    flex: 1,
    minHeight: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  floorModeButtonActive: AppStyles.chipSelected,
  floorModeButtonText: { color: AppTheme.textMuted, fontSize: 15, fontWeight: '700' },
  floorModeButtonTextActive: AppStyles.chipSelectedText,
  floorRangeAddRow: {
    minHeight: 68,
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 8,
    marginVertical: 10,
  },
  floorRangeField: { flex: 1, gap: 5 },
  floorRangeLabel: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },
  floorRangeInputWrap: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    paddingHorizontal: 10,
  },
  floorRangeInput: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 16,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  floorRangeUnit: { color: AppTheme.textMuted, fontSize: 15, fontWeight: '700' },
  floorRangeAddButton: {
    minWidth: 76,
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: AppTheme.radius.lg,
    ...AppStyles.secondaryButton,
  },
  floorRangeAddButtonText: { ...AppStyles.secondaryButtonText, fontSize: 15, fontWeight: '700' },
  floorPlacementSelector: {
    minHeight: 58,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.accentPressed,
    backgroundColor: AppTheme.accentMuted,
  },
  floorPlacementIcon: {
    width: 34,
    height: 34,
    borderRadius: AppTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.card,
  },
  floorPlacementLabel: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },
  floorPlacementValue: { color: AppTheme.text, fontSize: 15, fontWeight: '700', marginTop: 2 },
  floorEditContent: { flex: 1, gap: 8 },
  floorEditInput: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  floorEditActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 8 },
  floorEditCancelButton: {
    minWidth: 68,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  floorEditCancelText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },
  floorEditSaveButton: {
    minWidth: 68,
    minHeight: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    ...AppStyles.primaryButton,
  },
  floorEditSaveText: { ...AppStyles.primaryButtonText, fontSize: 15, fontWeight: '700' },
  floorDragHandle: {
    width: 44,
    height: 44,
    marginRight: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.accentMuted,
  },
  inactiveFloorDragHandle: { opacity: 0.38 },
  floorRowActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  floorMoveButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.inset,
  },
  floorMoveButtonText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  floorRenameButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.accentMuted,
  },
  floorRenameButtonText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  floorDeleteButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.1),
  },
  floorManagerFootnote: {
    color: AppTheme.textMuted,
    fontSize: 12,
    lineHeight: 17,
    paddingHorizontal: 4,
    paddingTop: 5,
  },
  floorPositionSearch: {
    minHeight: 46,
    paddingHorizontal: 13,
    marginVertical: 8,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    fontSize: 15,
  },
  floorPositionList: { flexGrow: 0, marginTop: 4 },
  floorPositionOption: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 12,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
    backgroundColor: AppTheme.card,
  },
  floorPositionOptionActive: {
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.accentMuted,
  },
  floorPositionOptionText: { flex: 1, color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  floorPositionOrderBadge: {
    minWidth: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.inset,
  },
  floorPositionOrderBadgeText: {
    color: AppTheme.textMuted,
    fontSize: 11,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },

  genericPageContent: { paddingTop: 12, paddingHorizontal: AppTheme.layout.screenPadding, gap: 12 },
  genericStatsCard: {
    minHeight: 78,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  genericStatItem: { minWidth: 76, alignItems: 'center' },
  genericStatValue: { color: AppTheme.text, fontSize: 20, fontWeight: '700', fontVariant: ['tabular-nums'] },
  genericStatLabel: { color: AppTheme.textMuted, fontSize: 12, marginTop: 3, fontWeight: '600' },
  genericStatDivider: { width: StyleSheet.hairlineWidth, height: 34, backgroundColor: AppTheme.border },
  curtainStatsScrollContent: { paddingHorizontal: 16 },
  curtainProgressSummary: {
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  genericListHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, paddingHorizontal: 2 },
  genericListTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  genericListCount: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },
  curtainGridHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingHorizontal: 16,
    marginTop: 16,
  },
  clearAllCodesButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.28),
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.1),
  },
  clearAllCodesButtonDisabled: { opacity: 0.5, borderColor: AppTheme.borderSoft, backgroundColor: AppTheme.inset },
  clearAllCodesText: { color: AppTheme.danger, fontSize: 12, fontWeight: '700' },
  genericGridContainer: { width: '100%', paddingHorizontal: 0 },
  genericUnitBox: { paddingHorizontal: 3, paddingVertical: 4 },
  genericUnitBoxCode: {
    width: '100%',
    flexShrink: 1,
    fontSize: 11,
    lineHeight: 12,
    fontWeight: '700',
    textAlign: 'center',
    includeFontPadding: false,
  },
  genericRecordCard: {
    padding: 12,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.borderSoft,
  },
  genericRecordTop: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 10 },
  genericDragHandle: {
    width: 34,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.accentMuted,
  },
  genericRecordIcon: {
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.accentMuted,
  },
  genericRecordCode: { flex: 1, color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  genericRecordStampTarget: { flex: 1, minHeight: 44, justifyContent: 'center' },
  genericRecordCurrentStatus: { fontSize: 11, fontWeight: '700', marginTop: 2 },
  genericMoveActions: { flexDirection: 'row', gap: 2 },
  genericMoveButton: {
    width: 34,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.inset,
  },
  genericMoveButtonDisabled: { opacity: 0.4 },
  genericDeleteButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: AppTheme.radius.md },
  genericStatusRow: { flexDirection: 'row', gap: 7 },
  genericStatusChip: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
  },
  genericStatusText: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '700' },

  listIntro: {
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingHorizontal: 16,
    marginBottom: 10,
  },
  floorListIntroRow: {
    minHeight: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: AppTheme.layout.screenPadding,
    marginBottom: 4,
  },
  floorListIntroText: { flex: 1, color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  manageFloorButton: {
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 11,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.accentPressed,
    backgroundColor: AppTheme.accentMuted,
  },
  manageFloorButtonText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  listSectionLabel: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '700',
    paddingHorizontal: 16,
    marginBottom: 8,
    marginTop: 4,
    letterSpacing: 0.3,
  },
  listSectionLabelInline: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '700',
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
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  collapseBtnText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  floorGroupBlock: {
    marginBottom: 10,
    paddingBottom: 6,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colorWithAlpha(AppTheme.border, 0.6),
  },
  issueSectionBlock: {
    marginHorizontal: 12,
    marginBottom: 14,
    paddingBottom: 8,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.4),
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.08),
  },
  issueSectionTitle: {
    color: AppTheme.dangerBright,
    fontSize: 15,
    fontWeight: '700',
  },
  issueSectionSub: {
    color: AppTheme.textMuted,
    fontSize: 12,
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
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.surface,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.35),
  },
  issueCardTitle: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  issueCardMeta: { color: AppTheme.textSecondary, fontSize: 12, marginTop: 3, fontWeight: '600' },
  issueCardNote: { color: AppTheme.textMuted, fontSize: 12, marginTop: 4, lineHeight: 17 },
  issueCardPhotos: { color: AppTheme.accentSoft, fontSize: 12, marginTop: 4, fontWeight: '700' },
  issuePageEntry: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: AppTheme.layout.screenPadding,
    marginBottom: 7,
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.44),
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.1),
  },
  issuePageEntryIcon: {
    width: 36,
    height: 36,
    borderRadius: AppTheme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.16),
  },
  issuePageEntryTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  issuePageEntrySubtitle: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 16, marginTop: 2 },
  issuePageCountBadge: {
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.dangerStrong,
  },
  issuePageCountText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  issuePageContent: { paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 10, gap: 8 },
  issuePageHeaderCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 13,
    marginBottom: 4,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issuePageHeaderTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  issuePageHeaderSubtitle: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 16, marginTop: 2 },
  issuePageCard: {
    padding: 13,
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.36),
  },
  issuePageCardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  issuePageCardCode: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  issuePageCardMeta: { color: AppTheme.textMuted, fontSize: 12, fontWeight: '600', marginTop: 3 },
  issuePageCardNote: { color: AppTheme.textSecondary, fontSize: 12, lineHeight: 18, marginTop: 8 },
  issuePageCardPhotos: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700', marginTop: 8 },
  floorSwipeContainer: {
    overflow: 'hidden',
    marginHorizontal: AppTheme.layout.screenPadding,
    marginBottom: 3,
    borderRadius: AppTheme.radius.md,
  },
  floorSwipeDelete: {
    width: 82,
    borderRadius: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: AppTheme.dangerStrong,
  },
  floorSwipeDeleteText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  floorListRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: 0,
    marginBottom: 0,
    paddingVertical: 8,
    paddingHorizontal: 10,
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.md,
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
    borderColor: colorWithAlpha(AppTheme.accent, 0.45),
  },
  floorListRowHasData: {
    borderColor: AppTheme.accentPressed,
    backgroundColor: AppTheme.surface,
  },
  floorListLeft: { flex: 1 },
  floorListTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  floorListTitleBase: { fontSize: 13, color: AppTheme.accentSoft },
  floorListMeta: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2, fontWeight: '600' },
  floorListBadges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  badgeHas: {
    backgroundColor: colorWithAlpha(AppTheme.success, 0.25),
    borderRadius: AppTheme.radius.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.success, 0.5),
  },
  badgeHasText: { color: AppTheme.success, fontSize: 11, fontWeight: '700' },
  badgeMap: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: AppTheme.accentMuted,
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
  miniProgressFill: { height: '100%', backgroundColor: AppTheme.success, borderRadius: 3 },

  placeholderBox: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  placeholderTitle: {
    color: AppTheme.text,
    fontSize: 17,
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
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  cardSectionTitle: { ...AppStyles.cardTitle, marginBottom: 14 },
  rowLabelContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  inputLabel: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600', marginBottom: 6 },
  baseUnitIdHint: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '600',
    marginTop: 6,
  },
  textInput: {
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderRadius: AppTheme.radius.sm,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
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
    borderRadius: AppTheme.radius.sm,
  },
  genDirBtnActive: AppStyles.chipSelected,
  genDirBtnText: { color: AppTheme.textSecondary, fontWeight: '600', fontSize: 13 },
  genDirBtnTextActive: AppStyles.chipSelectedText,
  rangeControls: { marginTop: 14, gap: 14 },
  rangeControlBlock: {
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.md,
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
  rangeBoundHint: { color: AppTheme.textDim, fontSize: 12, fontWeight: '600' },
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
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.card,
    borderWidth: 1,
    borderColor: AppTheme.border,
    alignItems: 'center',
  },
  rangeStepBtnDisabled: {
    opacity: 0.35,
  },
  rangeStepBtnText: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
  },
  rangeNumInput: {
    flex: 1,
    backgroundColor: AppTheme.surface,
    color: AppTheme.text,
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingVertical: 10,
    paddingHorizontal: 8,
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
  },
  rangeSlider: {
    width: '100%',
    height: 36,
  },
  rangeIdPreview: {
    color: AppTheme.textMuted,
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  generateBtn: {
    ...AppStyles.primaryButton,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    marginTop: 16,
  },
  generateBtnText: { ...AppStyles.primaryButtonText, fontSize: 17, fontWeight: '700' },

  emptyContainer: { alignItems: 'center', paddingVertical: 48, paddingHorizontal: 32 },
  emptyText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '600', marginTop: 12 },
  emptySubText: { color: AppTheme.textMuted, fontSize: 12, textAlign: 'center', marginTop: 6, lineHeight: 18 },

  progressTrack: {
    height: 6,
    backgroundColor: AppTheme.border,
    borderRadius: 3,
    marginTop: 16,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', backgroundColor: AppTheme.status.installed, borderRadius: 3 },

  quickActionContainer: { paddingHorizontal: 16, marginTop: 16, marginBottom: 4 },
  sectionTitle: { ...AppStyles.sectionTitle, marginBottom: 8 },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: AppTheme.radius.xl,
    borderWidth: 1.5,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
  },
  actionBtnActive: { backgroundColor: AppTheme.textDim, borderColor: AppTheme.textDim },
  actionBtnText: { fontSize: 12, fontWeight: '700', color: AppTheme.textSecondary },
  stampHistoryRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 9,
  },
  stampHistoryButton: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 13,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
  },
  stampHistoryButtonDisabled: { opacity: 0.45 },
  stampHistoryText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  stampHistoryTextDisabled: { color: AppTheme.textDim },
  viewModeBtn: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.card,
    paddingVertical: 10,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  viewModeBtnActive: AppStyles.chipSelected,
  viewModeBtnText: { color: AppTheme.textSecondary, fontSize: 15, fontWeight: '700' },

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
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  dirTabActive: AppStyles.chipSelected,
  dirTabText: { color: AppTheme.textSecondary, fontWeight: '600', fontSize: 12 },
  dirTabTextActive: AppStyles.chipSelectedText,

  gridContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 12,
    gap: 5,
  },
  unitBox: {
    width: Platform.OS === 'web' ? '15%' : (SCREEN_W - 24 - 5 * 5) / 6,
    aspectRatio: 0.92,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: AppTheme.radius.sm,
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
    fontSize: 12,
    fontWeight: '700',
    marginTop: 6,
    marginBottom: 2,
  },
  unitIssueBadge: {
    position: 'absolute',
    top: 1,
    right: 1,
    zIndex: 2,
    backgroundColor: AppTheme.dangerStrong,
    borderRadius: AppTheme.radius.sm,
    paddingHorizontal: 3,
    paddingVertical: 1,
  },
  unitIssueBadgeText: { color: AppTheme.white, fontSize: 8, fontWeight: '700' },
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
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.12),
  },
  issueStampBtnActive: {
    backgroundColor: AppTheme.dangerStrong,
    borderColor: AppTheme.danger,
  },
  issueModalKav: {
    flex: 1,
  },
  issueModalOverlay: {
    flex: 1,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.78),
    justifyContent: 'flex-end',
  },
  issueModalDismissArea: {
    flex: 1,
  },
  issueModalCard: {
    backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.xl,
    borderTopRightRadius: AppTheme.radius.xl,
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
  issueModalTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  issueModalUnit: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700', marginBottom: 8 },
  issueCopyBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: AppTheme.accentSoft,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: AppTheme.radius.md,
    marginBottom: 14,
  },
  issueCopyBtnText: {
    color: AppTheme.inset,
    fontSize: 13,
    fontWeight: '700',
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
    borderRadius: AppTheme.radius.lg,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issueTagChipOn: {
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.25),
    borderColor: AppTheme.danger,
  },
  issueTagText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '600' },
  issueTagTextOn: { color: AppTheme.dangerBright, fontWeight: '700' },
  issueNoteInput: {
    backgroundColor: AppTheme.bg,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.border,
    color: AppTheme.text,
    minHeight: 88,
    maxHeight: 140,
    padding: 12,
    fontSize: 15,
    marginBottom: 14,
  },
  issueTagHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 2 },
  issueTagHeaderLabel: { marginBottom: 0 },
  issueTagEditor: {
    gap: 8, marginBottom: 12, padding: 10, borderRadius: AppTheme.radius.lg,
    borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.bg,
  },
  issueTagEditorHint: { color: AppTheme.textSecondary, fontSize: 12, lineHeight: 17 },
  issueTagEditRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: AppTheme.control.minimumHitSize },
  issueTagEditName: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  issueTagInput: {
    minHeight: AppTheme.control.minimumHitSize, paddingHorizontal: 10, borderRadius: AppTheme.radius.md, borderWidth: 1,
    borderColor: AppTheme.border, backgroundColor: AppTheme.surface, color: AppTheme.text, fontSize: 15,
  },
  issueTagNotice: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '600' },
  issuePhotoCard: {
    width: 168,
  },
  issuePhotoPress: {
    width: 168,
    height: 100,
    borderRadius: AppTheme.radius.md,
    overflow: 'hidden',
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issuePhoto: { width: 168, height: 100 },
  issuePhotoDescriptionInput: {
    minHeight: 54,
    maxHeight: 82,
    marginTop: 7,
    paddingHorizontal: 8,
    paddingVertical: 7,
    borderRadius: AppTheme.radius.sm,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    fontSize: 11,
    lineHeight: 15,
  },
  issuePhotoZoomHint: {
    position: 'absolute',
    right: 4,
    bottom: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.72),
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
    borderRadius: AppTheme.radius.sm,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  issuePhotoDelBtn: {
    borderColor: colorWithAlpha(AppTheme.danger, 0.55),
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.12),
  },
  issuePhotoActionBtnText: {
    color: AppTheme.accentSoft,
    fontSize: 11,
    fontWeight: '700',
  },
  issuePhotoAdd: {
    width: 88,
    height: 88,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.bg,
    marginTop: 0,
  },
  issuePhotoAddText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700', marginTop: 2 },
  issuePhotoPreviewRoot: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 50,
    elevation: 50,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.96),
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
    borderRadius: AppTheme.radius.md,
    paddingHorizontal: 12,
  },
  issuePhotoPreviewDlBtnText: {
    color: AppTheme.inset,
    fontSize: 15,
    fontWeight: '700',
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
  issuePhotoPreviewActions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 10 },
  issuePhotoPreviewEdit: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: AppTheme.control.minimumHitSize,
    paddingHorizontal: 16,
    borderRadius: AppTheme.radius.md,
    backgroundColor: AppTheme.primaryFill,
  },
  issuePhotoPreviewEditText: { color: AppTheme.textOnPrimary, fontSize: 15, fontWeight: '700' },
  issuePhotoPreviewTrash: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: AppTheme.control.minimumHitSize,
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: AppTheme.radius.md,
    borderWidth: 1,
    borderColor: colorWithAlpha(AppTheme.danger, 0.55),
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.12),
  },
  issuePhotoPreviewTrashText: {
    color: AppTheme.dangerBright,
    fontSize: 13,
    fontWeight: '700',
  },
  issuePhotoPreviewHint: {
    textAlign: 'center',
    color: colorWithAlpha(AppTheme.textSecondary, 0.75),
    fontSize: 12,
    fontWeight: '600',
    paddingHorizontal: 16,
  },
  issueModalActions: { flexDirection: 'row', gap: 10, marginTop: 4 },
  issueClearBtn: {
    flex: 1,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    borderWidth: 1,
    borderColor: AppTheme.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issueClearBtnText: { color: AppTheme.danger, fontWeight: '700', fontSize: 17 },
  issueSaveBtn: {
    flex: 1.4,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    ...AppStyles.primaryButton,
    alignItems: 'center',
    justifyContent: 'center',
  },
  issueSaveBtnText: { ...AppStyles.primaryButtonText, fontWeight: '700', fontSize: 17 },
  unitBoxDir: {
    fontSize: 8,
    fontWeight: '700',
    textAlign: 'center',
    width: '100%',
    includeFontPadding: false,
  },
  unitBoxText: {
    fontWeight: '700',
    fontSize: 12,
    marginTop: 1,
    textAlign: 'center',
    width: '100%',
    includeFontPadding: false,
  },
});
