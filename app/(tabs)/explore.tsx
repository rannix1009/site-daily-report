import { SitePresetItemChoices } from '@/components/site/SitePresetItemFields';
import { siteOptionBorder, siteOptionGroup, siteOptionControl } from '@/components/site/siteOptionBorders';
import { PhotoStamp } from '@/components/photo/PhotoStamp';
import { PhotoStampLayoutSettings } from '@/components/photo/PhotoStampLayoutSettings';
import { buildStampText, defaultStampAppearance, defaultStampLayout, loadStampAppearance, loadStampLayout, saveStampLayout } from '@/lib/photoStampPrefs';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import Slider from '@react-native-community/slider';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as Clipboard from 'expo-clipboard';
import {
  requestPhotoLibraryWritePermissionAsync,
  savePhotoToLibraryAsync,
} from '@/lib/photoLibrary';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useFocusEffect } from '@react-navigation/native';
import React, { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import ViewShot from 'react-native-view-shot';
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import { SitePresetsSettingsModal } from '@/components/site/SitePresetsSettingsModal';
import {
  buildDraftPayload,
  clearCameraReportDraft,
  isMeaningfulDraft,
  loadCameraReportDraft,
  saveCameraReportDraft,
  type CameraReportDraftPhoto,
} from '@/lib/cameraReportDraft';
import { getLocalDateString } from '@/lib/dateUtils';
import { AppTheme, AppThemeHex, colorWithAlpha } from '@/constants/app-theme';
import PhotoEditorModal, {
  type PhotoEditorAnnotation,
  type PhotoEditorResult,
} from '@/components/photo/PhotoEditorModal';
import {
  BUILDING_LAST_KEY,
  DEFAULT_FLOOR_KEY,
  FLOOR_LAST_KEY,
  PROJECT_NAME_KEY,
  REMEMBER_FLOOR_KEY,
} from '@/lib/siteInputPrefs';
import {
  addEmbedTypeCode,
  categoryIsShown,
  formatEmbedType,
  sortCategories,
  getBuildingItemsAll,
  getEmbedTypeCategory,
  getEmbedTypeCodes,
  getProjectItemsAll,
  loadSitePresets,
  removeEmbedTypeCode,
  saveSitePresets,
  type SitePresetCategory,
} from '@/lib/sitePresets';
import {
  clampNum,
  MaterialCodeKind,
  pad2,
  pad3,
  UnitDir,
  UNIT_DIR_LABEL,
  UNIT_DIRS,
} from '@/lib/materialTypes';
import { addCameraReportToVoiceLogs } from '@/lib/voiceLogStorage';
import { getImageAsset, makeImageAttachment, releaseImageAsset } from '@/lib/siteImageAssets';
import { findSiteImage, importSiteImage } from '@/lib/siteImageLibrary';
import { captureWebReportPhoto } from '@/lib/reportPhotoCapture';
import {
  cleanupUnreferencedManagedMediaFiles,
  isManagedMediaUri,
  persistMediaFile,
} from '@/lib/persistentFiles';

const REPORTS_STORAGE_KEY = 'dailyReports';
const AUTO_SAVE_COMPOSITED_PHOTOS_KEY = '@camera_report_auto_save_composited_photos';
/** 浮水印合成分辨率上限。愈高愈清橚但愈容易發熱；1600 對工地紀錄已足夠 */
const MAX_PHOTO_DIM = 1600;
const PHOTO_PREPARE_TIMEOUT_MS = 25_000;
const PHOTO_LOAD_TIMEOUT_MS = 20_000;
const PHOTO_CAPTURE_TIMEOUT_MS = 20_000;
const PHOTO_PERSIST_TIMEOUT_MS = 25_000;
const PHOTO_ALBUM_TIMEOUT_MS = 30_000;
const FLOOR_RANGE_TOKEN_RE = /\b\d{1,3}F(?:~\d{1,3}F)?\b/g;
const FLOOR_MAX = 50;
const UNIT_SEQ_MAX = 50;

type EmbedFormPrefix = 'MJ' | 'PMJ';

/** 材料編號類型 */

const MATERIAL_CODE_META: Record<
  MaterialCodeKind,
  { label: string; prefix: string; max: number }
> = {
  embed: { label: '預埋件', prefix: 'M', max: 144 },
  secondary: { label: '二次件', prefix: 'L', max: 144 },
  unit: { label: '單元', prefix: 'TC1', max: UNIT_SEQ_MAX },
};

/**
 * 編號滑桿：拖曳中只更新本地顯示，放手才回寫父層，避免連續 setState 造成發熱
 */
const CodeStepper = memo(function CodeStepper({
  label,
  value,
  min,
  max,
  formatDisplay,
  onDelta,
  onCommit,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  formatDisplay: (n: number) => string;
  onDelta: (d: number) => void;
  onCommit: (v: number) => void;
}) {
  const [local, setLocal] = useState(value);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    if (!dragging) setLocal(value);
  }, [value, dragging]);

  const shown = clampNum(dragging ? local : value, min, max);

  return (
    <View style={styles.codeStepperBlock}>
      <View style={styles.codeStepperTop}>
        <Text numberOfLines={1} style={styles.codeMiniLabel}>{label}</Text>
        <Text style={styles.codeValueText}>{formatDisplay(shown)}</Text>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(-10)}>
          <Text style={styles.codeStepBtnText}>-10</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(-1)}>
          <Text style={styles.codeStepBtnText}>-1</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(1)}>
          <Text style={styles.codeStepBtnText}>+1</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.codeStepBtn} onPress={() => onDelta(10)}>
          <Text style={styles.codeStepBtnText}>+10</Text>
        </TouchableOpacity>
      </View>
      <Slider
        style={styles.codeSlider}
        minimumValue={min}
        maximumValue={max}
        step={1}
        value={shown}
        onValueChange={(v) => {
          setDragging(true);
          setLocal(Math.round(v));
        }}
        onSlidingComplete={(v) => {
          const n = Math.round(v);
          setLocal(n);
          setDragging(false);
          onCommit(n);
        }}
        minimumTrackTintColor={AppTheme.accentSoft}
        maximumTrackTintColor={AppThemeHex.border}
        thumbTintColor={AppTheme.accentSoft}
      />
    </View>
  );
});

/** M/L：單號或區間 M010~M015 */
const formatMLRange = (prefix: 'M' | 'L', start: number, end: number): string => {
  const a = Math.min(start, end);
  const b = Math.max(start, end);
  if (a === b) return `${prefix}${pad3(a)}`;
  return `${prefix}${pad3(a)}~${prefix}${pad3(b)}`;
};

/** 單元：TC1-N13-05；同向連續序號可縮成 TC1-N13-05~TC1-N13-16 */
const formatUnitCodes = (
  dirs: UnitDir[],
  floor: number,
  startNum: number,
  endNum: number
): string => {
  const a = Math.min(startNum, endNum);
  const b = Math.max(startNum, endNum);
  const parts: string[] = [];
  for (const d of dirs) {
    if (a === b) {
      parts.push(`TC1-${d}${floor}-${pad2(a)}`);
    } else {
      parts.push(`TC1-${d}${floor}-${pad2(a)}~TC1-${d}${floor}-${pad2(b)}`);
    }
  }
  return parts.join(' ');
};

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const withTimeout = <T,>(promise: Promise<T>, timeoutMs: number, message: string): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => {
    if (timer) clearTimeout(timer);
  });
};

const scalePhotoSize = (originalW: number, originalH: number) => {
  const scale = Math.min(1, MAX_PHOTO_DIM / Math.max(originalW, originalH));
  return {
    width: Math.round(originalW * scale),
    height: Math.round(originalH * scale),
  };
};

type PhotoAssetInput = {
  uri: string;
  width?: number;
  height?: number;
  mimeType?: string | null;
  fileSize?: number;
};

/**
 * 先在背景把相簿原圖真正縮到合成尺寸，再交給 ViewShot。
 * 只縮小畫面上的 Image 寬高不會降低原圖解碼記憶體，因此必須產生較小的新檔。
 */
const preparePhotoAsset = async (asset: PhotoAssetInput) => {
  const originalW = asset.width || 4032;
  const originalH = asset.height || 3024;
  const target = scalePhotoSize(originalW, originalH);

  if (Platform.OS === 'web') {
    return { uri: asset.uri, ...target };
  }

  const context = ImageManipulator.manipulate(asset.uri);
  let rendered: Awaited<ReturnType<typeof context.renderAsync>> | null = null;
  try {
    context.resize({ width: target.width, height: target.height });
    rendered = await withTimeout(
      context.renderAsync(),
      PHOTO_PREPARE_TIMEOUT_MS,
      '照片縮小處理逾時',
    );
    const saved = await withTimeout(
      rendered.saveAsync({ compress: 0.78, format: SaveFormat.JPEG }),
      PHOTO_PREPARE_TIMEOUT_MS,
      '照片轉檔處理逾時',
    );
    return { uri: saved.uri, width: saved.width, height: saved.height };
  } finally {
    rendered?.release();
    context.release();
  }
};

/** 浮水印合成任務：預覽 / 相簿 / 歷史共用同一張成品 */
type WatermarkJob = {
  jobId: string;
  photoId: string;
  rawUri: string;
  width: number;
  height: number;
  stamp: NonNullable<CameraReportDraftPhoto['reportStamp']>;
  generation: number;
  saveToAlbum: boolean;
};

type PhotoItem = {
  id: string;
  rawUri: string;
  /** 最終成品 URI（有浮水印）；processing 時可能仍是 raw */
  uri: string;
  text: string;
  width: number;
  height: number;
  status: 'processing' | 'ready' | 'error';
  generation: number;
  savedToAlbum: boolean;
  /** 尚未壓平的照片編輯圖層；空陣列代表使用者已刪除所有物件。 */
  editorAnnotations?: PhotoEditorAnnotation[];
  reportStamp?: CameraReportDraftPhoto['reportStamp'];
  reportDate?: string;
  projectName?: string;
  libraryPhotoId?: string;
};

const persistPhotoUri = async (sourceUri: string): Promise<string> => {
  if (Platform.OS === 'web') return makeImageAttachment(sourceUri, 'report');
  return persistMediaFile(sourceUri, 'reportPhotos', 'photo');
};

const isStoredReportPhoto = (uri: string) => Platform.OS === 'web'
  ? uri.startsWith('data:image/') : isManagedMediaUri(uri, 'reportPhotos');

/**
 * 離屏浮水印合成：完成後回傳單一成品 URI。
 * 使用 Image.onLoad + 短延遲，比固定 sleep(600) 更穩。
 */
const HiddenWatermarkProcessor = ({
  job,
  onDone,
  onError,
}: {
  job: WatermarkJob;
  onDone: (job: WatermarkJob, uri: string) => void;
  onError: (job: WatermarkJob, error?: unknown) => void;
}) => {
  const viewShotRef = useRef<ViewShot>(null);
  const webCaptureRef = useRef<View>(null);
  const finishedRef = useRef(false);
  const callbacksRef = useRef({ onDone, onError });
  const [imageLoaded, setImageLoaded] = useState(false);

  useEffect(() => {
    callbacksRef.current = { onDone, onError };
  }, [onDone, onError]);

  useEffect(() => {
    finishedRef.current = false;
    setImageLoaded(false);
  }, [job.jobId]);

  useEffect(() => {
    if (imageLoaded) return;
    const timer = setTimeout(() => {
      if (finishedRef.current) return;
      finishedRef.current = true;
      callbacksRef.current.onError(job, new Error('照片載入逾時'));
    }, PHOTO_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [imageLoaded, job]);

  useEffect(() => {
    if (!imageLoaded) return;
    let cancelled = false;

    const run = async () => {
      // 等一幀讓 ViewShot 完成 layout
      await sleep(120);
      if (cancelled || finishedRef.current) return;
      try {
        const capture = Platform.OS === 'web' ? captureWebReportPhoto(webCaptureRef.current) : viewShotRef.current?.capture?.();
        if (!capture) throw new Error('照片版面尚未載入。');
        const uri = await withTimeout<string>(
          capture,
          PHOTO_CAPTURE_TIMEOUT_MS,
          '照片合成逾時',
        );
        if (cancelled || finishedRef.current) return;
        finishedRef.current = true;
        callbacksRef.current.onDone(job, uri);
      } catch (e) {
        if (cancelled || finishedRef.current) return;
        finishedRef.current = true;
        callbacksRef.current.onError(job, e);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [imageLoaded, job]);

  const { width, height, rawUri, stamp } = job;

  const content = (
    <View ref={Platform.OS === 'web' ? webCaptureRef : undefined} style={{ width, height, backgroundColor: AppTheme.black }}>
      <Image
        source={{ uri: rawUri }}
        style={{ width, height }}
        resizeMode="contain"
        onLoad={() => setImageLoaded(true)}
        onError={() => {
          if (finishedRef.current) return;
          finishedRef.current = true;
          callbacksRef.current.onError(job, new Error('照片載入失敗'));
        }}
      />
      <PhotoStamp text={stamp.text} anchor={stamp.position} appearance={stamp.appearance} width={width} height={height} />
    </View>
  );
  return (
    <View style={styles.captureContainer} pointerEvents="none">
      {Platform.OS === 'web' ? content : (
        <ViewShot ref={viewShotRef} options={{ format: 'jpg', quality: 0.8 }} style={{ width, height }}>
          {content}
        </ViewShot>
      )}
    </View>
  );
};

export default function DailyReportScreen() {
  const router = useRouter();
  const {
    incomingPhotoId,
    incomingPhotoUri,
    incomingPhotoWidth,
    incomingPhotoHeight,
    fromImageId,
  } = useLocalSearchParams<{
    incomingPhotoId?: string;
    incomingPhotoUri?: string;
    incomingPhotoWidth?: string;
    incomingPhotoHeight?: string;
    fromImageId?: string;
  }>();
  const bottomInset = useIosBottomInset(8);
  const dockPadding = useInputBottomPadding(Math.max(bottomInset, 12));
  const [today] = useState(new Date());
  const [reportDate, setReportDate] = useState(getLocalDateString(today));

  useFocusEffect(
    useCallback(() => {
      setReportDate(getLocalDateString(new Date()));
    }, [])
  );
  const [floorNumber, setFloorNumber] = useState('');
  const [floorEnd, setFloorEnd] = useState('');
  const [floorRangeMode, setFloorRangeMode] = useState<'single' | 'range'>('single');
  const [projectName, setProjectName] = useState('雙星');
  const [floorWorkItem, setFloorWorkItem] = useState('');
  const [currentBuilding, setCurrentBuilding] = useState<string>('');
  const [rememberLastFloor, setRememberLastFloor] = useState(true);
  const [defaultFloor, setDefaultFloor] = useState('12');
  /** 預設關閉：只有使用者按「僅存相簿」才寫入系統相簿。 */
  const [autoSaveCompositedPhotos, setAutoSaveCompositedPhotos] = useState(false);

  // 材料編號選擇器（數字用滑桿／±；預設單號，可切區間）
  const [codeKind, setCodeKind] = useState<MaterialCodeKind>('embed');
  const [codeRangeMode, setCodeRangeMode] = useState<'single' | 'range'>('single');
  const [mlStart, setMlStart] = useState(1);
  const [mlEnd, setMlEnd] = useState(1);
  /** 單元方位：一次只能選一個 */
  const [unitDir, setUnitDir] = useState<UnitDir>('N');
  const [unitStart, setUnitStart] = useState(1);
  const [unitEnd, setUnitEnd] = useState(1);
  const [progressNum, setProgressNum] = useState(1);
  const [progressTotal, setProgressTotal] = useState(152);
  const [progressBodyShown, setProgressBodyShown] = useState(true);
  const [customMjCode, setCustomMjCode] = useState('');
  const [customPmjCode, setCustomPmjCode] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitProgress, setSubmitProgress] = useState('');
  const [isSavingAlbum, setIsSavingAlbum] = useState(false);
  const [isImportingPhotos, setIsImportingPhotos] = useState(false);
  const [importProgress, setImportProgress] = useState('');
  const [isArchivingLibrary, setIsArchivingLibrary] = useState(false);
  const [libraryMessage, setLibraryMessage] = useState('');
  /** 是否已從草稿還原（顯示橫幅） */
  const [draftBanner, setDraftBanner] = useState<{ updatedAt: number } | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);

  const [photoItems, setPhotoItems] = useState<PhotoItem[]>([]);
  const [watermarkJobs, setWatermarkJobs] = useState<WatermarkJob[]>([]);
  const photoItemsRef = useRef<PhotoItem[]>([]);
  /** 照片編輯器：編輯目前預覽中的成品（或合成中的原圖） */
  const [editingPhotoId, setEditingPhotoId] = useState<string | null>(null);
  const captionDebounceRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const isBusyRef = useRef(false);
  const isImportingPhotosRef = useRef(false);
  /** 初始載入完成前不寫草稿，避免空狀態覆蓋 */
  const draftHydratedRef = useRef(false);
  const [draftHydrated, setDraftHydrated] = useState(false);
  const handledIncomingPhotoIdRef = useRef<string | null>(null);
  const attachingLibraryPhotoRef = useRef(false);
  const draftSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const skipNextDraftSaveRef = useRef(false);

  /** 復原堆疊：點錯 preset／編號／刪照片可反悔 */
  type UndoSnapshot = {
    floorWorkItem: string;
    currentBuilding: string;
    floorNumber: string;
    photos: PhotoItem[];
  };
  const undoStackRef = useRef<UndoSnapshot[]>([]);
  const [canUndo, setCanUndo] = useState(false);
  const typingUndoArmedRef = useRef(false);
  const applyingUndoRef = useRef(false);
  const uiStateRef = useRef({
    floorWorkItem: '',
    currentBuilding: '',
    floorNumber: '',
  });

  useEffect(() => {
    photoItemsRef.current = photoItems;
  }, [photoItems]);

  useEffect(() => {
    uiStateRef.current = { floorWorkItem, currentBuilding, floorNumber };
  }, [floorWorkItem, currentBuilding, floorNumber]);

  const pushUndo = useCallback(() => {
    if (applyingUndoRef.current) return;
    const s = uiStateRef.current;
    const photos = photoItemsRef.current.map((p) => ({ ...p }));
    const last = undoStackRef.current[undoStackRef.current.length - 1];
    if (
      last &&
      last.floorWorkItem === s.floorWorkItem &&
      last.currentBuilding === s.currentBuilding &&
      last.floorNumber === s.floorNumber &&
      last.photos.length === photos.length &&
      last.photos.every(
        (p, i) => p.id === photos[i]?.id && p.text === photos[i]?.text && p.uri === photos[i]?.uri
      )
    ) {
      return;
    }
    undoStackRef.current = [
      ...undoStackRef.current.slice(-29),
      {
        floorWorkItem: s.floorWorkItem,
        currentBuilding: s.currentBuilding,
        floorNumber: s.floorNumber,
        photos,
      },
    ];
    setCanUndo(true);
  }, []);

  const handleUndo = useCallback(() => {
    const stack = undoStackRef.current;
    if (stack.length === 0) return;
    const prev = stack[stack.length - 1];
    undoStackRef.current = stack.slice(0, -1);
    setCanUndo(undoStackRef.current.length > 0);

    applyingUndoRef.current = true;
    typingUndoArmedRef.current = false;
    setFloorWorkItem(prev.floorWorkItem);
    setCurrentBuilding(prev.currentBuilding);
    setFloorNumber(prev.floorNumber);
    setPhotoItems(prev.photos.map((p) => ({ ...p })));
    photoItemsRef.current = prev.photos;
    // 清掉已不存在照片的浮水印任務
    setWatermarkJobs((jobs) => jobs.filter((j) => prev.photos.some((p) => p.id === j.photoId)));
    requestAnimationFrame(() => {
      applyingUndoRef.current = false;
    });
  }, []);

  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [stampLayout, setStampLayout] = useState(defaultStampLayout);
  const [draftStampLayout, setDraftStampLayout] = useState(defaultStampLayout);
  const [stampAppearance, setStampAppearance] = useState(defaultStampAppearance.report);
  useFocusEffect(useCallback(() => {
    let active = true;
    Promise.all([loadStampLayout(), loadStampAppearance('report')]).then(([layout, appearance]) => {
      if (active) { setStampLayout(layout); setStampAppearance(appearance); }
    }).catch(error => console.warn('讀取浮水印設定失敗', error));
    return () => { active = false; };
  }, []));

  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const projectPresets = useMemo(() => getProjectItemsAll(siteCategories), [siteCategories]);
  const buildingPresets = useMemo(() => getBuildingItemsAll(siteCategories), [siteCategories]);
  const mjCat = useMemo(() => getEmbedTypeCategory(siteCategories, 'MJ'), [siteCategories]);
  const pmjCat = useMemo(() => getEmbedTypeCategory(siteCategories, 'PMJ'), [siteCategories]);
  const mjCodes = useMemo(() => getEmbedTypeCodes(siteCategories, 'MJ'), [siteCategories]);
  const pmjCodes = useMemo(() => getEmbedTypeCodes(siteCategories, 'PMJ'), [siteCategories]);

  const isCatBodyShown = (cat: SitePresetCategory | undefined) => categoryIsShown(cat);

  const toggleCategoryBody = useCallback((catId: string) => {
    setSiteCategories((prev) => {
      const next = prev.map((c) => {
        if (c.id !== catId) return c;
        return { ...c, visible: c.visible === false ? true : false };
      });
      saveSitePresets(next).catch(() => {});
      return next;
    });
  }, []);
  // 從其他頁回來時同步詞庫（節流 30 秒，減少反覆讀寫與重繪）
  useFocusEffect(
    useCallback(() => {
      if (!draftHydratedRef.current) return;
      loadSitePresets()
        .then(setSiteCategories)
        .catch((e) => console.log('同步全站 preset 失敗', e));
    }, [])
  );

  const extractBuildingPrefix = useCallback((text: string): { found: string | null; rest: string } => {
    let rest = text.trim();
    const sortedPresets = buildingPresets.slice().sort((a, b) => b.length - a.length);
    for (const b of sortedPresets) {
      const withDash = `${b}-`;
      const idx = rest.indexOf(withDash);
      if (idx !== -1) {
        rest = (rest.slice(0, idx) + ' ' + rest.slice(idx + withDash.length)).replace(/\s+/g, ' ').trim();
        return { found: b, rest };
      }
      const words = rest.split(/\s+/);
      const index = words.indexOf(b);
      if (index >= 0) {
        words.splice(index, 1);
        return { found: b, rest: words.join(' ') };
      }
    }
    return { found: null, rest };
  }, [buildingPresets]);

  const updateWorkItemContent = (updater: (rest: string) => string, opts?: { undo?: boolean }) => {
    const recordUndo = opts?.undo !== false;
    const prevFull = uiStateRef.current.floorWorkItem;
    const { rest: strippedRest } = extractBuildingPrefix(prevFull);
    const newRest = updater(strippedRest).trim();
    const prefix = currentBuilding ? `${currentBuilding}-` : '';
    const next = newRest ? `${prefix}${newRest}` : prefix;
    if (next === prevFull) return;
    if (recordUndo && !applyingUndoRef.current) pushUndo();
    setFloorWorkItem(next);
  };

  const appendToFloorWorkItem = (value: string) => {
    updateWorkItemContent((rest) => {
      const words = rest.split(/\s+/).filter(Boolean);
      if (words.includes(value)) return rest;
      return rest ? `${rest} ${value}` : value;
    });
  };

  /** 附加一段文字到工項（允許含空白的區間字串，不做單字去重） */
  const appendPhraseToWorkItem = (phrase: string) => {
    const p = phrase.trim();
    if (!p) return;
    updateWorkItemContent((rest) => {
      if (rest.includes(p)) return rest;
      return rest ? `${rest} ${p}` : p;
    });
  };

  const materialCodePreview = useMemo(() => {
    if (codeKind === 'embed' || codeKind === 'secondary') {
      const meta = MATERIAL_CODE_META[codeKind];
      const s = clampNum(mlStart, 1, meta.max);
      // 單號：只用起號；區間：起～迄
      const e = codeRangeMode === 'single' ? s : clampNum(mlEnd, 1, meta.max);
      return formatMLRange(meta.prefix as 'M' | 'L', s, e);
    }
    const floor = parseInt(floorNumber, 10);
    if (isNaN(floor) || floor < 1) return '';
    const s = clampNum(unitStart, 1, UNIT_SEQ_MAX);
    const e = codeRangeMode === 'single' ? s : clampNum(unitEnd, 1, UNIT_SEQ_MAX);
    return formatUnitCodes([unitDir], floor, s, e);
  }, [codeKind, codeRangeMode, mlStart, mlEnd, unitDir, unitStart, unitEnd, floorNumber]);

  const setCodeRangeModeSafe = (mode: 'single' | 'range') => {
    setCodeRangeMode(mode);
    if (mode === 'range') {
      // 切入區間時迄＝起，避免亂跳
      setMlEnd(mlStart);
      setUnitEnd(unitStart);
    }
  };

  const nudgeMlStart = (delta: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    setMlStart((v) => {
      const next = clampNum(v + delta, 1, max);
      if (codeRangeMode === 'single') setMlEnd(next);
      return next;
    });
  };
  const setMlStartSafe = (v: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    const next = clampNum(v, 1, max);
    setMlStart(next);
    if (codeRangeMode === 'single') setMlEnd(next);
  };
  const nudgeMlEnd = (delta: number) => {
    const max = MATERIAL_CODE_META[codeKind === 'secondary' ? 'secondary' : 'embed'].max;
    setMlEnd((v) => clampNum(v + delta, 1, max));
  };
  const nudgeUnitStart = (delta: number) => {
    setUnitStart((v) => {
      const next = clampNum(v + delta, 1, UNIT_SEQ_MAX);
      if (codeRangeMode === 'single') setUnitEnd(next);
      return next;
    });
  };
  const setUnitStartSafe = (v: number) => {
    const next = clampNum(v, 1, UNIT_SEQ_MAX);
    setUnitStart(next);
    if (codeRangeMode === 'single') setUnitEnd(next);
  };
  const nudgeUnitEnd = (delta: number) =>
    setUnitEnd((v) => clampNum(v + delta, 1, UNIT_SEQ_MAX));

  const handleWriteMaterialCode = () => {
    if (!materialCodePreview) {
      if (codeKind === 'unit' && !floorNumber) {
        Alert.alert('請先設定樓層', '單元編號需要樓層（例如 TC1-N13-05）');
        return;
      }
      Alert.alert('編號無效', '請檢查起迄與方位');
      return;
    }
    appendPhraseToWorkItem(materialCodePreview);
  };

  /** 將樓層 token（如 12F）寫入／更新工項說明（自動，不必再按加入） */
  const applyFloorToWorkItem = (floorNum: string, buildingOverride?: string) => {
    const n = parseInt(floorNum, 10);
    const floorText = !isNaN(n) && n > 0 ? `${n}F` : '';
    const building = buildingOverride !== undefined ? buildingOverride : currentBuilding;

    setFloorWorkItem((prevFull) => {
      const { rest: strippedRest } = extractBuildingPrefix(prevFull);
      let rest = strippedRest.replace(FLOOR_RANGE_TOKEN_RE, ' ').replace(/\s+/g, ' ').trim();
      if (floorText) {
        rest = rest ? `${floorText} ${rest}` : floorText;
      }
      const prefix = building ? `${building}-` : '';
      const next = rest ? `${prefix}${rest}` : prefix;
      // setFloorAndSync 已 pushUndo，此處不再重複
      return next;
    });
  };

  const setFloorAndSync = (raw: string | number) => {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
    if (isNaN(n) || n < 1) {
      if (floorNumber !== '' || floorWorkItem) pushUndo();
      setFloorNumber('');
      applyFloorToWorkItem('');
      return;
    }
    const clamped = Math.min(50, Math.max(1, n));
    const str = String(clamped);
    if (str !== floorNumber) pushUndo();
    setFloorNumber(str);
    applyFloorToWorkItem(str);
  };

  /** 與快速輸入一致：樓層可選單號或區間，再以「寫入」更新回報內容。 */
  const floorWritePhrase = useMemo(() => {
    const startRaw = parseInt(floorNumber, 10);
    if (isNaN(startRaw) || startRaw < 1) return '';
    const start = clampNum(startRaw, 1, FLOOR_MAX);
    if (floorRangeMode === 'single') return `${start}F`;
    const endRaw = parseInt(floorEnd || floorNumber, 10);
    if (isNaN(endRaw) || endRaw < 1) return `${start}F`;
    const end = clampNum(endRaw, 1, FLOOR_MAX);
    const a = Math.min(start, end);
    const b = Math.max(start, end);
    return a === b ? `${a}F` : `${a}F~${b}F`;
  }, [floorEnd, floorNumber, floorRangeMode]);

  const floorStartNum = clampNum(parseInt(floorNumber || '1', 10) || 1, 1, FLOOR_MAX);
  const floorEndNum = clampNum(
    parseInt(floorEnd || floorNumber || '1', 10) || 1,
    1,
    FLOOR_MAX
  );

  const setFloorStartOnly = (raw: string | number) => {
    setFloorAndSync(raw);
    const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
    if (floorRangeMode === 'single' && !isNaN(n)) {
      setFloorEnd(String(clampNum(n, 1, FLOOR_MAX)));
    }
  };

  const setFloorEndOnly = (raw: string | number) => {
    const n = typeof raw === 'number' ? raw : parseInt(String(raw).replace(/\D/g, ''), 10);
    if (isNaN(n) || n < 1) {
      setFloorEnd('');
      return;
    }
    setFloorEnd(String(clampNum(n, 1, FLOOR_MAX)));
  };

  const setFloorRangeModeSafe = (mode: 'single' | 'range') => {
    setFloorRangeMode(mode);
    if (mode === 'range') setFloorEnd(floorNumber || floorEnd || '1');
  };

  const handleWriteFloor = () => {
    if (!floorWritePhrase) {
      Alert.alert('請先設定樓層', '選擇單號或區間後再按「寫入」');
      return;
    }
    updateWorkItemContent((rest) => {
      const cleaned = rest.replace(FLOOR_RANGE_TOKEN_RE, ' ').replace(/\s+/g, ' ').trim();
      return cleaned ? `${floorWritePhrase} ${cleaned}` : floorWritePhrase;
    });
  };

  const selectBuilding = (building: string) => {
    const next = currentBuilding === building ? '' : building;
    if (next === currentBuilding) return;
    pushUndo();
    setCurrentBuilding(next);
    setFloorWorkItem((prevFull) => {
      const { rest } = extractBuildingPrefix(prevFull);
      if (!next) return rest;
      return rest ? `${next}-${rest}` : `${next}-`;
    });
  };

  const handleWriteEmbed = (prefix: EmbedFormPrefix, raw: string) => {
    const full = formatEmbedType(prefix, raw);
    if (full) appendPhraseToWorkItem(full);
  };

  const updateEmbedCodes = (
    prefix: EmbedFormPrefix,
    updater: (categories: SitePresetCategory[]) => SitePresetCategory[]
  ) => {
    setSiteCategories((previous) => {
      const next = updater(previous);
      saveSitePresets(next).catch((error) => {
        console.log(`儲存 ${prefix} 埋件選項失敗`, error);
        Alert.alert('儲存失敗', '目前無法更新埋件選項，請稍後再試。');
      });
      return next;
    });
  };

  const handleAddEmbedCode = (
    prefix: EmbedFormPrefix,
    raw: string,
    clear: () => void
  ) => {
    const code = raw.trim();
    if (!code) return;
    updateEmbedCodes(prefix, (categories) => addEmbedTypeCode(categories, prefix, code));
    clear();
  };

  const handleRemoveEmbedCode = (prefix: EmbedFormPrefix, code: string) => {
    Alert.alert(
      '移除代碼',
      `確定從 ${prefix}- 清單移除「${code}」？`,
      [
        { text: '取消', style: 'cancel' },
        {
          text: '移除',
          style: 'destructive',
          onPress: () => {
            updateEmbedCodes(prefix, (categories) =>
              removeEmbedTypeCode(categories, prefix, code)
            );
          },
        },
      ],
      { cancelable: true }
    );
  };

  useEffect(() => {
    const loadPresetsAndDraft = async () => {
      try {
        const [
          loadedCats,
          savedProject,
          savedLastBuilding,
          savedLastFloor,
          savedRememberFloor,
          savedDefaultFloor,
          savedAutoSaveCompositedPhotos,
          draft,
        ] = await Promise.all([
          loadSitePresets(),
          AsyncStorage.getItem(PROJECT_NAME_KEY),
          AsyncStorage.getItem(BUILDING_LAST_KEY),
          AsyncStorage.getItem(FLOOR_LAST_KEY),
          AsyncStorage.getItem(REMEMBER_FLOOR_KEY),
          AsyncStorage.getItem(DEFAULT_FLOOR_KEY),
          AsyncStorage.getItem(AUTO_SAVE_COMPOSITED_PHOTOS_KEY),
          loadCameraReportDraft(),
        ]);
        setSiteCategories(loadedCats);
        if (savedProject?.trim()) setProjectName(savedProject.trim());

        const rememberFloor = savedRememberFloor !== '0';
        setRememberLastFloor(rememberFloor);
        if (savedDefaultFloor?.trim()) setDefaultFloor(savedDefaultFloor.trim());
        setAutoSaveCompositedPhotos(savedAutoSaveCompositedPhotos === '1');

        if (draft) {
          // 有未完成草稿：整筆還原（優先於單純偏好）
          skipNextDraftSaveRef.current = true;
          // 取消還原草稿日期，以符合使用者「每次打開預設為今天」的期望
          // setReportDate(draft.reportDate);
          if (draft.projectName?.trim()) setProjectName(draft.projectName);
          setFloorNumber(draft.floorNumber || '');
          setCurrentBuilding(draft.currentBuilding || '');
          setFloorWorkItem(draft.floorWorkItem || '');
          const restoredPhotos: PhotoItem[] = draft.photos
            .filter((photo) => isStoredReportPhoto(photo.uri))
            .map((photo) => ({
              ...photo,
              rawUri: isStoredReportPhoto(photo.rawUri) ? photo.rawUri : photo.uri,
              status: 'ready' as const,
              generation: 1,
            }));
          setPhotoItems(restoredPhotos);
          setDraftBanner({ updatedAt: draft.updatedAt });
        } else {
          const lastBuilding = savedLastBuilding?.trim() || '';
          if (lastBuilding) setCurrentBuilding(lastBuilding);

          const floorToUse = rememberFloor
            ? (savedLastFloor?.trim() || savedDefaultFloor?.trim() || '')
            : (savedDefaultFloor?.trim() || '');
          if (floorToUse) {
            setFloorNumber(floorToUse);
          }

          if (lastBuilding || floorToUse) {
            setFloorWorkItem((prev) => {
              if (prev.trim()) return prev;
              const floorText = floorToUse ? `${parseInt(floorToUse, 10)}F` : '';
              const rest = isNaN(parseInt(floorToUse, 10)) ? '' : floorText;
              return lastBuilding ? (rest ? `${lastBuilding}-${rest}` : `${lastBuilding}-`) : rest;
            });
          }
        }
        // 等一幀再允許自動存，避免還原當下被空寫入蓋掉
        requestAnimationFrame(() => {
          draftHydratedRef.current = true;
          setDraftHydrated(true);
        });
      } catch (e) {
        console.log('載入相機回報預設／草稿失敗', e);
        Alert.alert('無法讀取相機草稿', '已暫停自動儲存。請重新開啟頁面後再編輯。');
      }
    };
    loadPresetsAndDraft();
  }, []);

  // 偏好寫入防抖，避免每打一字就寫 AsyncStorage
  const prefsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    prefsTimerRef.current = setTimeout(() => {
      if (projectName.trim()) {
        AsyncStorage.setItem(PROJECT_NAME_KEY, projectName.trim()).catch(() => {});
      }
      AsyncStorage.setItem(BUILDING_LAST_KEY, currentBuilding).catch(() => {});
      if (rememberLastFloor && floorNumber) {
        AsyncStorage.setItem(FLOOR_LAST_KEY, floorNumber).catch(() => {});
      }
    }, 1200);
    return () => {
      if (prefsTimerRef.current) clearTimeout(prefsTimerRef.current);
    };
  }, [projectName, currentBuilding, floorNumber, rememberLastFloor]);

  // 用 ref 讀最新欄位，避免 AppState listener 反覆重建
  const draftFieldsRef = useRef({
    reportDate,
    projectName,
    floorNumber,
    floorWorkItem,
    currentBuilding,
  });
  useEffect(() => {
    draftFieldsRef.current = {
      reportDate,
      projectName,
      floorNumber,
      floorWorkItem,
      currentBuilding,
    };
  }, [reportDate, projectName, floorNumber, floorWorkItem, currentBuilding]);

  /** 避免內容沒變仍反覆寫 AsyncStorage／setState 造成閒置發熱 */
  const lastDraftFingerprintRef = useRef<string>('');

  const persistDraftNow = useCallback(async (opts?: { silent?: boolean }) => {
    if (!draftHydratedRef.current || isBusyRef.current) return;
    if (skipNextDraftSaveRef.current) {
      skipNextDraftSaveRef.current = false;
      return;
    }

    const f = draftFieldsRef.current;
    const photos: CameraReportDraftPhoto[] = photoItemsRef.current
      .filter((photo) => photo.status === 'ready' && isStoredReportPhoto(photo.uri))
      .map((photo) => ({
        id: photo.id,
        uri: photo.uri,
        rawUri: isStoredReportPhoto(photo.rawUri) ? photo.rawUri : photo.uri,
        text: photo.text,
        width: photo.width,
        height: photo.height,
        savedToAlbum: photo.savedToAlbum,
        editorAnnotations: photo.editorAnnotations,
        reportStamp: photo.reportStamp,
        reportDate: photo.reportDate,
        projectName: photo.projectName,
        libraryPhotoId: photo.libraryPhotoId,
      }));
    const fingerprint = [
      f.reportDate,
      f.projectName,
      f.floorNumber,
      f.floorWorkItem,
      f.currentBuilding,
      JSON.stringify(photos),
    ].join('\u0001');

    if (!isMeaningfulDraft({ ...f, photos })) {
      if (lastDraftFingerprintRef.current === '__empty__') return;
      lastDraftFingerprintRef.current = '__empty__';
      try {
        await clearCameraReportDraft();
      } catch {}
      setDraftBanner(null);
      return;
    }

    // 內容與上次已存完全相同 → 不寫檔、不 setState
    if (fingerprint === lastDraftFingerprintRef.current) return;

    const payload = buildDraftPayload({
      reportDate: f.reportDate,
      projectName: f.projectName,
      floorNumber: f.floorNumber,
      floorWorkItem: f.floorWorkItem,
      currentBuilding: f.currentBuilding,
      photos,
    });

    try {
      // 自動存不閃「儲存中」，減少重繪
      if (!opts?.silent) setDraftSaving(true);
      await saveCameraReportDraft(payload);
      lastDraftFingerprintRef.current = fingerprint;
      setDraftBanner((prev) =>
        prev && prev.updatedAt === payload.updatedAt ? prev : { updatedAt: payload.updatedAt }
      );
    } catch (e) {
      console.log('儲存草稿失敗', e);
    } finally {
      if (!opts?.silent) setDraftSaving(false);
    }
  }, []);

  const scheduleDraftSave = useCallback(() => {
    if (!draftHydratedRef.current) return;
    if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
    // 拉長防抖：拖曳／連點時不要狂寫檔
    draftSaveTimerRef.current = setTimeout(() => {
      persistDraftNow({ silent: true });
    }, 2000);
  }, [persistDraftNow]);

  // 內容變更 → 自動存草稿（只跟文字欄位有關，照片不觸發）
  useEffect(() => {
    scheduleDraftSave();
  }, [
    reportDate,
    projectName,
    floorNumber,
    floorWorkItem,
    currentBuilding,
    photoItems,
    scheduleDraftSave,
  ]);

  // App 進背景時立刻存一次（畫面失焦時自動移除，避免首頁駐留 listener 發熱）
  useFocusEffect(
    useCallback(() => {
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'background' || state === 'inactive') {
          if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
          persistDraftNow({ silent: true });
        }
      });
      return () => {
        // 畫面失焦（回首頁）時移除 listener 並取消待機處理中的草稿 timer
        sub.remove();
        if (draftSaveTimerRef.current) clearTimeout(draftSaveTimerRef.current);
      };
    }, [persistDraftNow])
  );

  const discardDraft = () => {
    Alert.alert('捨棄草稿', '將清除未送出的工項說明與照片，此動作無法復原。', [
      { text: '取消', style: 'cancel' },
      {
        text: '捨棄',
        style: 'destructive',
        onPress: async () => {
          const discardedUris = photoItemsRef.current.flatMap((photo) => [photo.rawUri, photo.uri]);
          skipNextDraftSaveRef.current = true;
          setWatermarkJobs([]);
          setPhotoItems([]);
          setDraftBanner(null);
          // 保留專案／棟別／樓層偏好，僅重建精簡工項前綴
          setFloorWorkItem(() => {
            const floorText = floorNumber ? `${parseInt(floorNumber, 10)}F` : '';
            if (currentBuilding) {
              return floorText ? `${currentBuilding}-${floorText}` : `${currentBuilding}-`;
            }
            return floorText;
          });
          try {
            await clearCameraReportDraft();
            await cleanupUnreferencedManagedMediaFiles(discardedUris);
          } catch (e) {
            console.log('清除草稿失敗', e);
          }
          setTimeout(() => {
            skipNextDraftSaveRef.current = false;
          }, 300);
        },
      },
    ]);
  };

  useEffect(() => {
    const captionTimers = captionDebounceRef.current;
    return () => {
      Object.values(captionTimers).forEach((t) => clearTimeout(t));
    };
  }, []);

  const enqueueWatermark = useCallback((photo: PhotoItem, opts: { text: string; saveToAlbum: boolean; generation: number }) => {
    const { found, rest } = extractBuildingPrefix(opts.text);
    const stamp = {
      text: buildStampText(stampLayout, {
        date: photo.reportDate || reportDate, project: photo.projectName || projectName,
        building: found || '', caption: rest,
      }),
      position: stampLayout.position,
      appearance: stampAppearance,
    };
    const job: WatermarkJob = {
      jobId: `${photo.id}_${opts.generation}_${Date.now()}`,
      photoId: photo.id,
      rawUri: photo.rawUri,
      width: photo.width,
      height: photo.height,
      stamp,
      generation: opts.generation,
      saveToAlbum: opts.saveToAlbum,
    };
    setWatermarkJobs((prev) => {
      // 同 photo 只保留最新 generation 的任務
      const filtered = prev.filter((j) => j.photoId !== photo.id);
      return [...filtered, job];
    });
  }, [extractBuildingPrefix, projectName, reportDate, stampAppearance, stampLayout]);

  const handleWatermarkDone = async (job: WatermarkJob, capturedUri: string) => {
    try {
      const latest = photoItemsRef.current.find((p) => p.id === job.photoId);
      if (!latest || latest.generation !== job.generation) return;

      const finalUri = await withTimeout(
        persistPhotoUri(capturedUri),
        PHOTO_PERSIST_TIMEOUT_MS,
        '合成照片保存逾時',
      );
      let rawUri = job.rawUri;
      if (!isStoredReportPhoto(rawUri)) {
        rawUri = await withTimeout(
          persistPhotoUri(rawUri),
          PHOTO_PERSIST_TIMEOUT_MS,
          '原始照片保存逾時',
        );
      }

      // 再次確認 generation，避免慢速 persist 期間又改了說明
      const still = photoItemsRef.current.find((p) => p.id === job.photoId);
      if (!still || still.generation !== job.generation) return;

      setPhotoItems((prev) =>
        prev.map((p) =>
          p.id === job.photoId && p.generation === job.generation
            ? { ...p, rawUri, uri: finalUri, status: 'ready' as const, reportStamp: job.stamp }
            : p
        )
      );
      if (still.libraryPhotoId) requestAnimationFrame(() => void persistDraftNow({ silent: true }));

      if (job.saveToAlbum && Platform.OS !== 'web') {
        try {
          const granted = await requestPhotoLibraryWritePermissionAsync();
          if (granted) {
            await withTimeout(
              savePhotoToLibraryAsync(finalUri),
              PHOTO_ALBUM_TIMEOUT_MS,
              '寫入系統相簿逾時',
            );
            setPhotoItems((prev) =>
              prev.map((p) =>
                p.id === job.photoId && p.generation === job.generation
                  ? { ...p, savedToAlbum: true }
                  : p
              )
            );
          }
        } catch (e) {
          // 成品已完成；相簿寫入失敗不應阻塞後續照片，使用者仍可按「僅存相簿」重試。
          console.log('存入相簿失敗', e);
        }
      }
    } catch (error) {
      handleWatermarkError(job, error);
    } finally {
      // 完成「合成＋App 檔案保存」後才啟動下一張，避免多張照片同時占用記憶體與磁碟。
      setWatermarkJobs((prev) => prev.filter((j) => j.jobId !== job.jobId));
    }
  };

  const handleWatermarkError = (job: WatermarkJob, error?: unknown) => {
    console.log('浮水印合成失敗', error);
    setWatermarkJobs((prev) => prev.filter((j) => j.jobId !== job.jobId));
    setPhotoItems((prev) =>
      prev.map((p) => {
        if (p.id !== job.photoId || p.generation !== job.generation) return p;
        // 失敗時仍保留原圖，避免整張消失
        return { ...p, uri: p.rawUri, status: 'error' as const };
      })
    );
  };

  /** 相機／相簿共用：加入照片並走同一條浮水印管線 */
  const addPhotoAssets = useCallback(async (
    assets: PhotoAssetInput[],
    options?: { saveToAlbum?: boolean; libraryPhotoId?: string; caption?: string }
  ) => {
    if (!assets.length || isImportingPhotosRef.current) return 0;
    isImportingPhotosRef.current = true;
    setIsImportingPhotos(true);
    pushUndo();
    const saveToAlbum = options?.saveToAlbum !== false;
    const text = options?.caption || floorWorkItem.trim();
    const now = Date.now();
    let failedCount = 0;
    const newItems: PhotoItem[] = [];
    const itemsToCompose: PhotoItem[] = [];

    try {
      // 先逐張縮圖，全部準備完才啟動 ViewShot，避免「縮圖」和「合成」同時搶記憶體。
      for (let index = 0; index < assets.length; index++) {
        const asset = assets[index];
        setImportProgress(`準備照片 ${index + 1}/${assets.length}`);
        try {
          const prepared = await preparePhotoAsset(asset);
          const item: PhotoItem = {
            id: `photo_${now}_${index}_${Math.floor(Math.random() * 10000)}`,
            rawUri: prepared.uri,
            uri: prepared.uri,
            text,
            width: prepared.width,
            height: prepared.height,
            status: 'processing' as const,
            generation: 1,
            savedToAlbum: false,
            reportDate,
            projectName,
            libraryPhotoId: options?.libraryPhotoId,
          };
          newItems.push(item);
          itemsToCompose.push(item);
        } catch (error) {
          failedCount += 1;
          console.log(`第 ${index + 1} 張照片準備失敗`, error);
          if (options?.libraryPhotoId) continue;
          const fallbackSize = scalePhotoSize(asset.width || 4032, asset.height || 3024);
          const fallback: PhotoItem = {
            id: `photo_${now}_${index}_${Math.floor(Math.random() * 10000)}`,
            rawUri: asset.uri,
            uri: asset.uri,
            text,
            width: fallbackSize.width,
            height: fallbackSize.height,
            status: 'error' as const,
            generation: 1,
            savedToAlbum: false,
            reportDate,
            projectName,
          };
          newItems.push(fallback);
        }
      }

      setPhotoItems((prev) => [...prev, ...newItems]);
      itemsToCompose.forEach((item) => {
        enqueueWatermark(item, { text, saveToAlbum, generation: 1 });
      });
    } finally {
      isImportingPhotosRef.current = false;
      setIsImportingPhotos(false);
      setImportProgress('');
    }

    if (failedCount > 0 && !options?.libraryPhotoId) {
      Alert.alert(
        '部分照片需要重試',
        `${failedCount} 張照片未能完成前置處理，原圖已保留。請在照片下方按「重新合成」。`,
      );
    }
    return newItems.length;
  }, [enqueueWatermark, floorWorkItem, projectName, pushUndo, reportDate]);

  useEffect(() => {
    if (!draftHydrated || typeof fromImageId !== 'string' || !fromImageId || attachingLibraryPhotoRef.current ||
        isImportingPhotosRef.current || isBusyRef.current || isSavingAlbum) return;
    attachingLibraryPhotoRef.current = true;
    router.setParams({ fromImageId: undefined });
    void (async () => {
      let uri: string | null = null;
      try {
        if (photoItemsRef.current.some((photo) => photo.libraryPhotoId === fromImageId)) {
          setLibraryMessage('這張照片已在目前回報中。');
          return;
        }
        const photo = await findSiteImage(fromImageId);
        if (photo) uri = await getImageAsset(photo.id, false);
        if (!photo || !uri) throw new Error('找不到這張資料庫照片。');
        skipNextDraftSaveRef.current = false;
        const imported = await addPhotoAssets([{
          uri: await makeImageAttachment(uri, 'report'), width: photo.width, height: photo.height,
        }], { saveToAlbum: false, libraryPhotoId: photo.id, caption: photo.name });
        if (!imported) throw new Error('照片未能加入目前回報，請再試一次。');
        setLibraryMessage('已加入目前回報。確認內容後即可提出回報。');
      } catch (error) {
        setLibraryMessage(error instanceof Error ? error.message : '無法加入資料庫照片。');
      } finally {
        if (uri) releaseImageAsset(uri);
        attachingLibraryPhotoRef.current = false;
      }
    })();
  }, [addPhotoAssets, draftHydrated, fromImageId, isImportingPhotos, isSavingAlbum, isSubmitting, isArchivingLibrary, router]);

  useEffect(() => {
    if (!draftHydrated || !incomingPhotoId || !incomingPhotoUri) return;
    if (handledIncomingPhotoIdRef.current === incomingPhotoId) return;

    handledIncomingPhotoIdRef.current = incomingPhotoId;
    void addPhotoAssets([
      {
        uri: incomingPhotoUri,
        width: Number(incomingPhotoWidth) || undefined,
        height: Number(incomingPhotoHeight) || undefined,
      },
    ], { saveToAlbum: autoSaveCompositedPhotos });
    router.setParams({
      incomingPhotoId: '',
      incomingPhotoUri: '',
      incomingPhotoWidth: '',
      incomingPhotoHeight: '',
    });
  }, [
    addPhotoAssets,
    autoSaveCompositedPhotos,
    draftHydrated,
    incomingPhotoHeight,
    incomingPhotoId,
    incomingPhotoUri,
    incomingPhotoWidth,
    router,
  ]);

  const takePhoto = async () => {
    if (isBusyRef.current || isSubmitting || isImportingPhotosRef.current) return;
    const permissionResult = await ImagePicker.requestCameraPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert('需要相機權限', '請到設定開啟相機權限');
      return;
    }
    // quality 0.7：相機檔較小，後續浮水印合成較不燙
    const result = await ImagePicker.launchCameraAsync({ allowsEditing: false, quality: 0.7 });
    if (result.canceled || !result.assets?.length) return;
    await addPhotoAssets(result.assets, { saveToAlbum: autoSaveCompositedPhotos });
  };

  const pickFromLibrary = async () => {
    if (isBusyRef.current || isSubmitting || isImportingPhotosRef.current) return;

    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert('需要相簿權限', '請允許讀取相簿以匯入既有照片');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      quality: 0.7,
      selectionLimit: 12,
    });
    if (result.canceled || !result.assets?.length) return;
    await addPhotoAssets(result.assets, { saveToAlbum: autoSaveCompositedPhotos });
  };

  const updatePhotoCaption = (photoId: string, newText: string) => {
    // 打字中只改文字，不立刻標 processing／加 generation，避免每字重繪＋排隊重合成
    setPhotoItems((prev) =>
      prev.map((p) => (p.id === photoId ? { ...p, text: newText, savedToAlbum: false } : p))
    );

    if (captionDebounceRef.current[photoId]) {
      clearTimeout(captionDebounceRef.current[photoId]);
    }

    captionDebounceRef.current[photoId] = setTimeout(() => {
      const photo = photoItemsRef.current.find((p) => p.id === photoId);
      if (!photo) return;
      const nextGen = photo.generation + 1;
      setPhotoItems((prev) =>
        prev.map((p) =>
          p.id === photoId
            ? { ...p, text: photo.text, status: 'processing' as const, generation: nextGen, savedToAlbum: false }
            : p
        )
      );
      // 改說明後重合成；不自動寫相簿。可用「重新儲存照片」更新相簿。
      enqueueWatermark(
        { ...photo, text: photo.text, generation: nextGen, status: 'processing' },
        {
          text: photo.text,
          saveToAlbum: false,
          generation: nextGen,
        }
      );
    }, 900);
  };

  const retryPhotoProcessing = async (photoId: string) => {
    if (isImportingPhotosRef.current) return;
    const photo = photoItemsRef.current.find((item) => item.id === photoId);
    if (!photo) return;

    isImportingPhotosRef.current = true;
    setIsImportingPhotos(true);
    setImportProgress('重新準備照片…');
    pushUndo();

    try {
      const prepared = await preparePhotoAsset({
        uri: photo.rawUri,
        width: photo.width,
        height: photo.height,
      });
      const nextGeneration = photo.generation + 1;
      const nextPhoto: PhotoItem = {
        ...photo,
        rawUri: prepared.uri,
        uri: prepared.uri,
        width: prepared.width,
        height: prepared.height,
        generation: nextGeneration,
        status: 'processing',
        savedToAlbum: false,
      };
      setPhotoItems((prev) => prev.map((item) => (item.id === photoId ? nextPhoto : item)));
      enqueueWatermark(nextPhoto, {
        text: nextPhoto.text,
        saveToAlbum: autoSaveCompositedPhotos,
        generation: nextGeneration,
      });
    } catch (error) {
      console.log('重新準備照片失敗', error);
      setPhotoItems((prev) =>
        prev.map((item) => (item.id === photoId ? { ...item, status: 'error' as const } : item)),
      );
      Alert.alert('重新合成失敗', '照片可能尚未從 iCloud 完整下載，請確認網路後再試一次。');
    } finally {
      isImportingPhotosRef.current = false;
      setIsImportingPhotos(false);
      setImportProgress('');
    }
  };

  const editingPhoto = useMemo(
    () => (editingPhotoId ? photoItems.find((p) => p.id === editingPhotoId) ?? null : null),
    [editingPhotoId, photoItems]
  );

  const openPhotoEditor = (photoId: string) => {
    const p = photoItemsRef.current.find((x) => x.id === photoId);
    if (!p) {
      Alert.alert('找不到照片', '請重新拍攝或匯入後再試');
      return;
    }
    // 合成中仍允許編輯原圖（rawUri），避免永遠等不到按鈕
    setEditingPhotoId(photoId);
  };

  const handlePhotoEditorSave = async (result: PhotoEditorResult) => {
    if (!editingPhotoId) return;
    pushUndo();
    let finalUri = result.uri;
    let editorBaseUri = result.baseUri;
    try {
      finalUri = await persistPhotoUri(result.uri);
      const previousBaseUri = photoItemsRef.current.find((photo) => photo.id === editingPhotoId)?.rawUri;
      if (result.baseUri !== previousBaseUri) {
        editorBaseUri = await persistPhotoUri(result.baseUri);
      }
    } catch (e) {
      console.log('persist edited photo failed', e);
    }
    const id = editingPhotoId;
    setPhotoItems((prev) =>
      prev.map((p) =>
        p.id === id
          ? {
              ...p,
              rawUri: editorBaseUri,
              uri: finalUri,
              width: result.width,
              height: result.height,
              status: 'ready' as const,
              savedToAlbum: false,
              editorAnnotations: result.annotations,
            }
          : p
      )
    );
    setEditingPhotoId(null);
  };

  const removePhoto = (photoId: string) => {
    pushUndo();
    if (captionDebounceRef.current[photoId]) {
      clearTimeout(captionDebounceRef.current[photoId]);
      delete captionDebounceRef.current[photoId];
    }
    setWatermarkJobs((prev) => prev.filter((j) => j.photoId !== photoId));
    setPhotoItems((prev) => prev.filter((p) => p.id !== photoId));
  };

  const saveReport = async (report: any) => {
    const existingReports = await AsyncStorage.getItem(REPORTS_STORAGE_KEY);
    const reportsArray = existingReports ? JSON.parse(existingReports) : [];
    const newReport = { ...report, id: Date.now().toString(), date: report.reportDate };
    reportsArray.unshift(newReport);
    await AsyncStorage.setItem(REPORTS_STORAGE_KEY, JSON.stringify(reportsArray));
  };

  const addReportToVoiceMemo = async (report: {
    reportDate: string;
    projectName: string;
    floorWorkItem: string;
    floorNumber: string;
    photoItems: { uri: string; text: string }[];
  }, openAfterSave: boolean) => {
    try {
      await addCameraReportToVoiceLogs(report);
      if (openAfterSave) router.push('/voice_log');
    } catch (error) {
      console.log('加入 AI 語音備忘錄失敗', error);
      Alert.alert('加入失敗', '回報已完成，但暫時無法加入 AI 語音備忘錄，請稍後再試。');
    }
  };

  const anyProcessing =
    isImportingPhotos || photoItems.some((p) => p.status === 'processing') || watermarkJobs.length > 0;
  const readyCount = photoItems.filter((p) => p.status === 'ready').length;
  const processingCount = photoItems.filter((p) => p.status === 'processing').length;

  const archiveReportPhotos = async () => {
    if (isBusyRef.current || isSavingAlbum || isImportingPhotosRef.current || attachingLibraryPhotoRef.current || !photoItems.length) return;
    isBusyRef.current = true;
    setIsArchivingLibrary(true);
    let added = 0;
    let already = 0;
    let failed = 0;
    const location = [currentBuilding.trim(), floorWritePhrase].filter(Boolean).join('-');
    for (const [index, photo] of photoItems.entries()) {
      setLibraryMessage(`正在存入影像資料庫 ${index + 1} / ${photoItems.length}…`);
      try {
        const result = await importSiteImage({
          source: { uri: photo.rawUri || photo.uri, width: photo.width, height: photo.height },
          sourceReportPhotoId: photo.id, existingPhotoId: photo.libraryPhotoId,
          projectAlbum: projectName,
          date: reportDate, location,
          name: photo.text.trim() || floorWorkItem.trim() || '相機回報照片',
          tags: floorWorkItem.trim() || photo.text.trim(),
        });
        if (result.added) added++; else already++;
      } catch (error) {
        failed++;
        console.log('相機回報入庫失敗', error);
      }
    }
    setLibraryMessage(`已入庫 ${added} 張${already ? `，${already} 張已在資料庫` : ''}${failed ? `，${failed} 張未能存入，可重試` : ''}。`);
    isBusyRef.current = false;
    setIsArchivingLibrary(false);
    scheduleDraftSave();
  };

  const handleJustSavePhotos = async () => {
    if (photoItems.length === 0) {
      Alert.alert('提示', '目前沒有照片可供儲存');
      return;
    }
    if (anyProcessing) {
      Alert.alert('請稍候', '仍有照片正在合成浮水印，完成後再儲存');
      return;
    }
    if (isSavingAlbum || isSubmitting) return;

    setIsSavingAlbum(true);
    try {
      if (Platform.OS === 'web') {
        Alert.alert('提示', 'Web 版無法寫入手機相簿');
        return;
      }
      const photosToSave = photoItems.filter((photo) => !photo.savedToAlbum && photo.status === 'ready');
      if (photosToSave.length === 0) {
        Alert.alert('已完成', '目前所有照片都已存入相簿');
        return;
      }
      const writePermissionGranted = await requestPhotoLibraryWritePermissionAsync();
      if (!writePermissionGranted) {
        Alert.alert('需要權限', '請允許存取相簿');
        return;
      }
      let savedCount = 0;
      for (let i = 0; i < photosToSave.length; i++) {
        setSubmitProgress(`儲存相簿 ${i + 1}/${photosToSave.length}`);
        await savePhotoToLibraryAsync(photosToSave[i].uri);
        savedCount++;
      }
      const savedIds = new Set(photosToSave.map((photo) => photo.id));
      setPhotoItems((prev) => prev.map((p) => savedIds.has(p.id) ? { ...p, savedToAlbum: true } : p));
      Alert.alert('儲存成功', `已將 ${savedCount} 張（含浮水印）照片儲存至相簿`);
    } catch (error) {
      console.log(error);
      Alert.alert('發生錯誤', '儲存失敗，請稍後再試');
    } finally {
      setIsSavingAlbum(false);
      setSubmitProgress('');
    }
  };

  const handleSubmit = async () => {
    if (isBusyRef.current || isSubmitting || isImportingPhotosRef.current) return;
    if (photoItems.length === 0 && !floorWorkItem.trim()) {
      Alert.alert('請填寫完整', '請至少拍攝一張照片，或輸入工項名稱');
      return;
    }
    if (anyProcessing) {
      Alert.alert('請稍候', '仍有照片正在合成浮水印，完成後再送出');
      return;
    }

    isBusyRef.current = true;
    setIsSubmitting(true);

    try {
      const processedPhotos: { uri: string; text: string }[] = [];
      const total = photoItems.length;

      for (let i = 0; i < photoItems.length; i++) {
        setSubmitProgress(total > 0 ? `處理照片 ${i + 1}/${total}` : '儲存中…');
        const item = photoItems[i];
        // 成品已是最終圖，再 copy 進 app 持久目錄即可；不再二次 ViewShot
        const persistedUri = await persistPhotoUri(item.uri);
        processedPhotos.push({ uri: persistedUri, text: item.text });
      }

      setSubmitProgress('儲存回報…');
      const reportData = {
        reportDate,
        projectName,
        floorWorkItem,
        floorNumber,
        photoItems: processedPhotos,
        photoUri: processedPhotos.length > 0 ? processedPhotos[0].uri : null,
      };
      await saveReport(reportData);

      // 相簿：僅補存「尚未寫入相簿」的成品，避免重複
      if (autoSaveCompositedPhotos && Platform.OS !== 'web') {
        const needAlbum = photoItems.filter((p) => !p.savedToAlbum && p.status === 'ready');
        if (needAlbum.length > 0) {
          const writePermissionGranted = await requestPhotoLibraryWritePermissionAsync();
          if (writePermissionGranted) {
            for (let i = 0; i < needAlbum.length; i++) {
              setSubmitProgress(`補存相簿 ${i + 1}/${needAlbum.length}`);
              try {
                await savePhotoToLibraryAsync(needAlbum[i].uri);
              } catch (e) {
                console.log('補存相簿失敗', e);
              }
            }
          }
        }
      }

      // 正式送出成功 → 清除草稿
      skipNextDraftSaveRef.current = true;
      await clearCameraReportDraft();
      try {
        await cleanupUnreferencedManagedMediaFiles(
          photoItems.flatMap((photo) => [photo.rawUri, photo.uri]),
        );
      } catch (cleanupError) {
        console.log('submit media cleanup failed', cleanupError);
      }
      setDraftBanner(null);
      undoStackRef.current = [];
      setCanUndo(false);
      setPhotoItems([]);
      setWatermarkJobs([]);
      setFloorWorkItem(() => {
        const floorText = floorNumber ? `${parseInt(floorNumber, 10)}F` : '';
        if (currentBuilding) {
          return floorText ? `${currentBuilding}-${floorText}` : `${currentBuilding}-`;
        }
        return floorText;
      });
      Alert.alert(
        '回報完成',
        '這次回報會加入 AI 語音備忘錄。您可以留在此頁，或立即前往查看。',
        [
          {
            text: '完成',
            style: 'cancel',
            onPress: () => {
              void addReportToVoiceMemo(reportData, false);
            },
          },
          {
            text: '加入並查看',
            onPress: () => {
              void addReportToVoiceMemo(reportData, true);
            },
          },
        ],
        { cancelable: false },
      );
      setTimeout(() => {
        skipNextDraftSaveRef.current = false;
      }, 2500);
    } catch (error) {
      console.log('送出失敗', error);
      Alert.alert('發生錯誤', '送出失敗，請稍後再試');
    } finally {
      isBusyRef.current = false;
      setIsSubmitting(false);
      setSubmitProgress('');
    }
  };

  // 一次只跑 1 筆浮水印合成，避免多張並行解圖／ViewShot 把 CPU/GPU 打滿發燙
  const activeWatermarkJob = watermarkJobs[0] ?? null;

  const renderPhotoGallery = () => {
    if (photoItems.length === 0) {
      return libraryMessage ? <Text accessibilityLiveRegion="polite" style={styles.floorHint}>{libraryMessage}</Text> : null;
    }
    return (
      <View style={styles.photoGallerySection}>
        <View style={styles.photoGalleryHeader}>
          <Text style={styles.photoGalleryLabel}>
            已選照片 {readyCount}/{photoItems.length}{processingCount > 0 ? ` · 處理中 ${processingCount}` : ''}
          </Text>
          <TouchableOpacity style={styles.archiveLibraryButton} onPress={() => void archiveReportPhotos()}
            disabled={isArchivingLibrary || isSubmitting || isImportingPhotos} accessibilityRole="button" accessibilityLabel="存入影像資料庫">
            <Ionicons name="folder-open-outline" size={17} color={AppTheme.accentSoft} />
            <Text style={styles.archiveLibraryText}>存入影像資料庫</Text>
          </TouchableOpacity>
        </View>
        {libraryMessage ? <Text accessibilityLiveRegion="polite" style={styles.floorHint}>{libraryMessage}</Text> : null}
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={styles.photoGalleryRow}>
            {photoItems.map((p, index) => (
              <View key={p.id} style={styles.photoCard}>
                <View style={styles.photoThumbWrap}>
                  <Image
                    source={{ uri: p.uri || p.rawUri }}
                    style={styles.photoThumbImage}
                  />
                  {p.status === 'processing' && (
                    <View style={styles.photoProcessingOverlay}>
                      <ActivityIndicator color={AppTheme.white} />
                      <Text style={styles.photoProcessingText}>
                        {activeWatermarkJob?.photoId === p.id ? '合成中…' : '等待處理'}
                      </Text>
                    </View>
                  )}
                  {p.status === 'error' && (
                    <View style={styles.photoProcessingOverlay}>
                      <Text style={styles.photoErrorText}>合成失敗{'\n'}仍可編輯原圖</Text>
                    </View>
                  )}
                  <View style={styles.photoIndexBadge}>
                    <Text style={styles.photoIndexBadgeText}>{index + 1}</Text>
                  </View>
                  <TouchableOpacity
                    style={styles.photoDeleteBtn}
                    onPress={() => removePhoto(p.id)}
                    accessibilityLabel="刪除照片"
                    accessibilityRole="button"
                    hitSlop={10}
                  >
                    <Ionicons name="close" size={16} color={AppTheme.white} />
                  </TouchableOpacity>
                </View>

                {p.status === 'error' && (
                  <TouchableOpacity
                    style={styles.photoRetryBtn}
                    onPress={() => void retryPhotoProcessing(p.id)}
                    disabled={isImportingPhotos}
                    accessibilityLabel={`重新合成第 ${index + 1} 張照片`}
                    accessibilityRole="button"
                  >
                    <Ionicons name="refresh" size={16} color={AppTheme.accentSoft} />
                    <Text style={styles.photoRetryBtnText}>重新合成</Text>
                  </TouchableOpacity>
                )}

                <TouchableOpacity
                  style={[
                    styles.photoEditBtn,
                    p.status === 'processing' && styles.photoEditBtnDisabled,
                  ]}
                  onPress={() => openPhotoEditor(p.id)}
                  disabled={p.status === 'processing'}
                  accessibilityLabel={`編輯第 ${index + 1} 張照片`}
                  accessibilityRole="button"
                >
                  <Ionicons
                    name="create-outline"
                    size={16}
                    color={p.status === 'processing' ? AppTheme.textDim : AppTheme.white}
                  />
                  <Text
                    style={[
                      styles.photoEditBtnText,
                      p.status === 'processing' && { color: AppTheme.textDim },
                    ]}
                  >
                    {p.status === 'processing' ? '請稍候…' : '編輯照片'}
                  </Text>
                </TouchableOpacity>

                <TextInput
                  style={styles.photoCaptionInput}
                  placeholder="照片說明..."
                  placeholderTextColor={AppTheme.textMuted}
                  value={p.text}
                  onChangeText={(text) => updatePhotoCaption(p.id, text)}
                  multiline
                />
              </View>
            ))}
          </View>
        </ScrollView>
      </View>
    );
  };

  return (
    <IosScreen>
      {activeWatermarkJob && (
        <HiddenWatermarkProcessor
          key={activeWatermarkJob.jobId}
          job={activeWatermarkJob}
          onDone={handleWatermarkDone}
          onError={handleWatermarkError}
        />
      )}

      <IosNavBar
        title="相機回報"
        subtitle="回報日期與現場照片"
        right={
          <IosNavIconButton
            accessibilityLabel="設定預設詞"
            onPress={() => { setDraftStampLayout(stampLayout); setShowSettingsModal(true); }}
          >
            <Ionicons name="settings-outline" size={22} color={AppTheme.accentSoft} />
          </IosNavIconButton>
        }
      />

      {/* 輕量週曆：可收起，多留畫面給表單與照片 */}
      <ReportDateStrip
        selectedDate={reportDate}
        onSelectDate={setReportDate}
        collapsible
        defaultCollapsed
      />

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        
        {/* 主流程：基本資訊 → 快速標籤 → 照片 → 送出 */}
        <ScrollView style={styles.content} showsVerticalScrollIndicator={false} keyboardDismissMode="on-drag" keyboardShouldPersistTaps="handled">

          {/* 拍攝／匯入後立即顯示在日期列下方，方便先確認照片。 */}
          {renderPhotoGallery()}

          {/* 單一連續捲動：欄位 + 選項 + 照片 + 送出 */}
          <View style={styles.flowBlock}>
            {sortCategories(siteCategories).map((cat: SitePresetCategory) => {
              if (cat.role === 'project') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '專案名稱'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合專案名稱' : '展開專案名稱'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <View style={styles.chipRow}>
                        {projectPresets.length === 0 ? (
                          <Text style={styles.floorHint}>尚無選項，請至設定新增</Text>
                        ) : (
                          projectPresets.map((name) => {
                            const active = projectName === name;
                            return (
                              <TouchableOpacity
                                key={name}
                                style={[styles.presetButton, active && styles.presetButtonActive]}
                                onPress={() => setProjectName(name)}
                              >
                                <Text style={[styles.presetButtonText, active && styles.presetButtonTextActive]}>
                                  {name}
                                </Text>
                              </TouchableOpacity>
                            );
                          })
                        )}
                      </View>
                    )}
                  </View>
                );
              }

              if (cat.role === 'building') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '棟別'}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={isCatBodyShown(cat) ? '收合棟別選項' : '展開棟別選項'}
                      >
                        <Ionicons
                          name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={isCatBodyShown(cat) ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    </View>
                    {isCatBodyShown(cat) && (
                      <View style={styles.chipRow}>
                        {buildingPresets.length === 0 ? (
                          <Text style={styles.floorHint}>尚無選項，請至設定新增</Text>
                        ) : (
                          buildingPresets.map((building) => (
                            <TouchableOpacity
                              key={building}
                              style={[styles.presetButton, currentBuilding === building && styles.presetButtonActive]}
                              onPress={() => selectBuilding(building)}
                            >
                              <Text style={[styles.presetButtonText, currentBuilding === building && styles.presetButtonTextActive]}>
                                {building}
                              </Text>
                            </TouchableOpacity>
                          ))
                        )}
                      </View>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'floor') {
                const floorBodyShown = isCatBodyShown(cat);
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '樓層'}</Text>
                      <View style={styles.titleRightActions}>
                        {floorBodyShown && (
                          <TouchableOpacity
                            style={[
                              styles.titleWriteBtn,
                              !floorWritePhrase && styles.titleWriteBtnDisabled,
                            ]}
                            onPress={handleWriteFloor}
                            disabled={!floorWritePhrase}
                          >
                            <Text style={styles.titleWriteBtnText}>寫入</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.sectionEyeBtn}
                          onPress={() => toggleCategoryBody(cat.id)}
                          accessibilityLabel={floorBodyShown ? '收合樓層控件' : '展開樓層控件'}
                        >
                          <Ionicons
                            name={floorBodyShown ? 'eye-outline' : 'eye-off-outline'}
                            size={20}
                            color={floorBodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                    {floorBodyShown && (
                      <>
                        <View style={styles.codeModeRow}>
                          <TouchableOpacity
                            style={[
                              styles.codeModeChip,
                              floorRangeMode === 'single' && styles.codeModeChipActive,
                            ]}
                            onPress={() => setFloorRangeModeSafe('single')}
                          >
                            <Text
                              style={[
                                styles.codeModeChipText,
                                floorRangeMode === 'single' && styles.codeModeChipTextActive,
                              ]}
                            >
                              單號
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[
                              styles.codeModeChip,
                              floorRangeMode === 'range' && styles.codeModeChipActive,
                            ]}
                            onPress={() => setFloorRangeModeSafe('range')}
                          >
                            <Text
                              style={[
                                styles.codeModeChipText,
                                floorRangeMode === 'range' && styles.codeModeChipTextActive,
                              ]}
                            >
                              區間
                            </Text>
                          </TouchableOpacity>
                        </View>
                        <CodeStepper
                          label={floorRangeMode === 'single' ? '樓' : '起'}
                          value={floorStartNum}
                          min={1}
                          max={FLOOR_MAX}
                          formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`}
                          onDelta={(delta) =>
                            setFloorStartOnly(clampNum(floorStartNum + delta, 1, FLOOR_MAX))
                          }
                          onCommit={setFloorStartOnly}
                        />
                        {floorRangeMode === 'range' && (
                          <CodeStepper
                            label="迄"
                            value={floorEndNum}
                            min={1}
                            max={FLOOR_MAX}
                            formatDisplay={(n) => `${clampNum(n, 1, FLOOR_MAX)}F`}
                            onDelta={(delta) =>
                              setFloorEndOnly(clampNum(floorEndNum + delta, 1, FLOOR_MAX))
                            }
                            onCommit={setFloorEndOnly}
                          />
                        )}
                      </>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'materialCode') {
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title || '材料編號'}</Text>
                      <View style={styles.titleRightActions}>
                        {isCatBodyShown(cat) && (
                          <TouchableOpacity
                            style={[
                              styles.titleWriteBtn,
                              !materialCodePreview && styles.titleWriteBtnDisabled,
                            ]}
                            onPress={handleWriteMaterialCode}
                            disabled={!materialCodePreview}
                          >
                            <Text style={styles.titleWriteBtnText}>寫入</Text>
                          </TouchableOpacity>
                        )}
                        <TouchableOpacity
                          style={styles.sectionEyeBtn}
                          onPress={() => toggleCategoryBody(cat.id)}
                          accessibilityLabel={isCatBodyShown(cat) ? '收合材料編號' : '展開材料編號'}
                        >
                          <Ionicons
                            name={isCatBodyShown(cat) ? 'eye-outline' : 'eye-off-outline'}
                            size={20}
                            color={isCatBodyShown(cat) ? AppTheme.accentSoft : AppTheme.textDim}
                          />
                        </TouchableOpacity>
                      </View>
                    </View>
                    {isCatBodyShown(cat) && (
                      <>
                        <View style={styles.codeKindRow}>
                          {(['embed', 'secondary', 'unit'] as MaterialCodeKind[]).map((k) => {
                            const active = codeKind === k;
                            return (
                              <TouchableOpacity
                                key={k}
                                style={[styles.codeKindChip, active && styles.codeKindChipActive]}
                                onPress={() => setCodeKind(k)}
                              >
                                <Text style={[styles.codeKindChipText, active && styles.codeKindChipTextActive]}>
                                  {MATERIAL_CODE_META[k].label}
                                </Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <View style={styles.codeModeRow}>
                          <TouchableOpacity
                            style={[styles.codeModeChip, codeRangeMode === 'single' && styles.codeModeChipActive]}
                            onPress={() => setCodeRangeModeSafe('single')}
                          >
                            <Text style={[styles.codeModeChipText, codeRangeMode === 'single' && styles.codeModeChipTextActive]}>
                              單號
                            </Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.codeModeChip, codeRangeMode === 'range' && styles.codeModeChipActive]}
                            onPress={() => setCodeRangeModeSafe('range')}
                          >
                            <Text style={[styles.codeModeChipText, codeRangeMode === 'range' && styles.codeModeChipTextActive]}>
                              區間
                            </Text>
                          </TouchableOpacity>
                        </View>

                        {(codeKind === 'embed' || codeKind === 'secondary') && (
                          <View style={styles.codeControls}>
                            <CodeStepper
                              label={codeRangeMode === 'single' ? '編號' : '起'}
                              value={mlStart}
                              min={1}
                              max={MATERIAL_CODE_META[codeKind].max}
                              formatDisplay={(n) =>
                                `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                              }
                              onDelta={nudgeMlStart}
                              onCommit={setMlStartSafe}
                            />
                            {codeRangeMode === 'range' && (
                              <CodeStepper
                                label="迄"
                                value={mlEnd}
                                min={1}
                                max={MATERIAL_CODE_META[codeKind].max}
                                formatDisplay={(n) =>
                                  `${MATERIAL_CODE_META[codeKind].prefix}${pad3(clampNum(n, 1, 144))}`
                                }
                                onDelta={nudgeMlEnd}
                                onCommit={(v) => setMlEnd(clampNum(v, 1, MATERIAL_CODE_META[codeKind].max))}
                              />
                            )}
                          </View>
                        )}

                        {codeKind === 'unit' && (
                          <View style={styles.codeControls}>
                            <View style={styles.unitDirRow}>
                              {UNIT_DIRS.map((d) => {
                                const active = unitDir === d;
                                return (
                                  <TouchableOpacity
                                    key={d}
                                    style={[styles.unitDirChip, active && styles.unitDirChipActive]}
                                    onPress={() => setUnitDir(d)}
                                  >
                                    <Text style={[styles.unitDirChipText, active && styles.unitDirChipTextActive]}>
                                      {UNIT_DIR_LABEL[d]}
                                    </Text>
                                  </TouchableOpacity>
                                );
                              })}
                            </View>
                            <CodeStepper
                              label={codeRangeMode === 'single' ? '序號' : '起'}
                              value={clampNum(unitStart, 1, UNIT_SEQ_MAX)}
                              min={1}
                              max={UNIT_SEQ_MAX}
                              formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
                              onDelta={nudgeUnitStart}
                              onCommit={setUnitStartSafe}
                            />
                            {codeRangeMode === 'range' && (
                              <CodeStepper
                                label="迄"
                                value={clampNum(unitEnd, 1, UNIT_SEQ_MAX)}
                                min={1}
                                max={UNIT_SEQ_MAX}
                                formatDisplay={(n) => pad2(clampNum(n, 1, UNIT_SEQ_MAX))}
                                onDelta={nudgeUnitEnd}
                                onCommit={(v) => setUnitEnd(clampNum(v, 1, UNIT_SEQ_MAX))}
                              />
                            )}
                            {!floorNumber && (
                              <Text style={styles.floorHint}>單元編號需先設定樓層</Text>
                            )}
                          </View>
                        )}

                        {cat.items.length > 0 && (
                          <View style={[styles.chipRow, { marginTop: 12 }]}>
                            {cat.items.map((item: string) => (
                              <TouchableOpacity
                                key={`${cat.id}_${item}`}
                                style={[styles.presetButton, cat.color ? { borderColor: cat.color } : null]}
                                onPress={() => appendToFloorWorkItem(item)}
                              >
                                <Text style={styles.presetButtonText}>{item}</Text>
                              </TouchableOpacity>
                            ))}
                          </View>
                        )}
                      </>
                    )}
                  </View>
                );
              }

              const embedPrefix =
                cat.role === 'mjType' || cat.id === 'mjType'
                  ? ('MJ' as const)
                  : cat.role === 'pmjType' || cat.id === 'pmjType'
                    ? ('PMJ' as const)
                    : null;

              if (embedPrefix) {
                const codes = embedPrefix === 'MJ' ? mjCodes : pmjCodes;
                const custom = embedPrefix === 'MJ' ? customMjCode : customPmjCode;
                const setCustom = embedPrefix === 'MJ' ? setCustomMjCode : setCustomPmjCode;
                const bodyShown = isCatBodyShown(cat);
                return (
                  <View key={cat.id} style={styles.sectionBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={bodyShown ? `收合${cat.title}` : `展開${cat.title}`}
                      >
                        <Ionicons
                          name={bodyShown ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={bodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    </View>
                    {bodyShown && (
                      <>
                        <View style={styles.embedCustomRow}>
                          <Text style={styles.embedPrefixBadge}>{embedPrefix}-</Text>
                          <TextInput
                            style={styles.embedCustomInput}
                            value={custom}
                            onChangeText={setCustom}
                            placeholder={`新增 ${embedPrefix} 代碼（如 80A）`}
                            placeholderTextColor={AppTheme.textDim}
                            autoCapitalize="characters"
                            autoCorrect={false}
                          />
                          <TouchableOpacity
                            style={[styles.titleWriteBtn, !custom.trim() && styles.titleWriteBtnDisabled]}
                            onPress={() => {
                              if (!custom.trim()) return;
                              appendPhraseToWorkItem(formatEmbedType(embedPrefix, custom));
                              setCustom('');
                            }}
                            disabled={!custom.trim()}
                          >
                            <Text style={styles.titleWriteBtnText}>寫入</Text>
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={[styles.embedAddBtn, !custom.trim() && styles.titleWriteBtnDisabled]}
                            onPress={() => handleAddEmbedCode(embedPrefix, custom, () => setCustom(''))}
                            disabled={!custom.trim()}
                          >
                            <Text style={styles.titleWriteBtnText}>加入</Text>
                          </TouchableOpacity>
                        </View>
                        <View style={styles.chipRow}>
                          {codes.map((code) => {
                            const full = formatEmbedType(embedPrefix, code);
                            return (
                              <TouchableOpacity
                                key={`${embedPrefix}_${code}`}
                                style={styles.presetButton}
                                onPress={() => appendPhraseToWorkItem(full)}
                                onLongPress={() => handleRemoveEmbedCode(embedPrefix, code)}
                                delayLongPress={420}
                              >
                                <Text style={styles.presetButtonText}>{full}</Text>
                              </TouchableOpacity>
                            );
                          })}
                        </View>
                        <Text style={styles.floorHint}>點選寫入 · 「加入」會存進此清單 · 長按可移除</Text>
                      </>
                    )}
                  </View>
                );
              }

              if (cat.kind === 'preset') {
                const bodyShown = isCatBodyShown(cat);
                return (
                  <View key={cat.id} style={styles.tagCategoryBlock}>
                    <View style={styles.fieldLabelRow}>
                      <Text style={styles.fieldLabelInline}>{cat.title}</Text>
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(cat.id)}
                        accessibilityLabel={bodyShown ? `收合${cat.title}` : `展開${cat.title}`}
                      >
                        <Ionicons
                          name={bodyShown ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={bodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    </View>
                    {bodyShown && <SitePresetItemChoices category={cat} onAppend={appendToFloorWorkItem} />}
                  </View>
                );
              }

              return null;
            })}

            {/* 與快速輸入一致：MJ / PMJ 各自可寫入、加入，長按既有代碼可移除。 */}
            {(
              [
                {
                  prefix: 'MJ' as const,
                  title: mjCat?.title || 'MJ- 埋件編號',
                  cat: mjCat,
                  codes: mjCodes,
                  custom: customMjCode,
                  setCustom: setCustomMjCode,
                  placeholder: '新增 MJ 代碼（如 80A）',
                },
                {
                  prefix: 'PMJ' as const,
                  title: pmjCat?.title || 'PMJ- 埋件編號',
                  cat: pmjCat,
                  codes: pmjCodes,
                  custom: customPmjCode,
                  setCustom: setCustomPmjCode,
                  placeholder: '新增 PMJ 代碼（如 80A）',
                },
              ] as const
            )
              .filter((block) => !block.cat)
              .map((block) => {
              const categoryId =
                block.cat?.id || (block.prefix === 'MJ' ? 'mjType' : 'pmjType');
              const bodyShown = block.cat ? isCatBodyShown(block.cat) : true;
              return (
                <View key={block.prefix} style={styles.sectionBlock}>
                  <View style={styles.fieldLabelRow}>
                    <Text style={styles.fieldLabelInline}>{block.title}</Text>
                    {block.cat && (
                      <TouchableOpacity
                        style={styles.sectionEyeBtn}
                        onPress={() => toggleCategoryBody(categoryId)}
                        accessibilityLabel={bodyShown ? `收合${block.title}` : `展開${block.title}`}
                      >
                        <Ionicons
                          name={bodyShown ? 'eye-outline' : 'eye-off-outline'}
                          size={20}
                          color={bodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                        />
                      </TouchableOpacity>
                    )}
                  </View>
                  {bodyShown && (
                    <>
                      <View style={styles.embedCustomRow}>
                        <Text style={styles.embedPrefixBadge}>{block.prefix}-</Text>
                        <TextInput
                          style={styles.embedCustomInput}
                          value={block.custom}
                          onChangeText={block.setCustom}
                          placeholder={block.placeholder}
                          placeholderTextColor={AppTheme.textDim}
                          autoCapitalize="characters"
                          autoCorrect={false}
                        />
                        <TouchableOpacity
                          style={[
                            styles.titleWriteBtn,
                            !block.custom.trim() && styles.titleWriteBtnDisabled,
                          ]}
                          onPress={() => {
                            if (!block.custom.trim()) return;
                            handleWriteEmbed(block.prefix, block.custom);
                            block.setCustom('');
                          }}
                          disabled={!block.custom.trim()}
                        >
                          <Text style={styles.titleWriteBtnText}>寫入</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={[
                            styles.embedAddBtn,
                            !block.custom.trim() && styles.titleWriteBtnDisabled,
                          ]}
                          onPress={() =>
                            handleAddEmbedCode(block.prefix, block.custom, () =>
                              block.setCustom('')
                            )
                          }
                          disabled={!block.custom.trim()}
                        >
                          <Text style={styles.titleWriteBtnText}>加入</Text>
                        </TouchableOpacity>
                      </View>
                      <View style={styles.chipRow}>
                        {block.codes.map((code) => {
                          const full = formatEmbedType(block.prefix, code);
                          return (
                            <TouchableOpacity
                              key={`${block.prefix}_${code}`}
                              style={styles.presetButton}
                              onPress={() => appendPhraseToWorkItem(full)}
                              onLongPress={() => handleRemoveEmbedCode(block.prefix, code)}
                              delayLongPress={420}
                            >
                              <Text style={styles.presetButtonText}>{full}</Text>
                            </TouchableOpacity>
                          );
                        })}
                      </View>
                      <Text style={styles.floorHint}>
                        點選寫入 · 「加入」會存進此清單 · 長按可移除
                      </Text>
                    </>
                  )}
                </View>
              );
            })}
            <View style={styles.sectionBlock}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabelInline}>完成進度</Text>
                <View style={styles.titleRightActions}>
                  {progressBodyShown && (
                    <TouchableOpacity
                      style={styles.titleWriteBtn}
                      onPress={() => {
                        const percentage = Math.round((progressNum / progressTotal) * 100);
                        appendPhraseToWorkItem(
                          `${progressNum}/${progressTotal}完成${percentage}%`
                        );
                      }}
                    >
                      <Text style={styles.titleWriteBtnText}>寫入</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.sectionEyeBtn}
                    onPress={() => setProgressBodyShown((shown) => !shown)}
                    accessibilityLabel={progressBodyShown ? '收合完成進度' : '展開完成進度'}
                  >
                    <Ionicons
                      name={progressBodyShown ? 'eye-outline' : 'eye-off-outline'}
                      size={20}
                      color={progressBodyShown ? AppTheme.accentSoft : AppTheme.textDim}
                    />
                  </TouchableOpacity>
                </View>
              </View>
              {progressBodyShown && (
                <View style={styles.progressControls}>
                  <CodeStepper
                    label="數量"
                    value={progressNum}
                    min={1}
                    max={152}
                    formatDisplay={(value) => value.toString()}
                    onDelta={(delta) =>
                      setProgressNum((value) => clampNum(value + delta, 1, 152))
                    }
                    onCommit={(value) => setProgressNum(clampNum(value, 1, 152))}
                  />
                  <CodeStepper
                    label="總數"
                    value={progressTotal}
                    min={1}
                    max={152}
                    formatDisplay={(value) => value.toString()}
                    onDelta={(delta) =>
                      setProgressTotal((value) => clampNum(value + delta, 1, 152))
                    }
                    onCommit={(value) => setProgressTotal(clampNum(value, 1, 152))}
                  />
                </View>
              )}
            </View>

          </View>

          </ScrollView>

        {/* 底部固定輸入列：操作按鈕 + 輸入區 */}
        <View style={[styles.bottomDockedContainer, { paddingBottom: dockPadding }]}>

          <View style={styles.dockedActionRow}>
            <TouchableOpacity
              style={[
                styles.dockedActionBtn,
                { backgroundColor: AppTheme.card },
                isImportingPhotos && styles.dockedCameraBtnDisabled,
              ]}
              onPress={pickFromLibrary}
              disabled={isSubmitting || isSavingAlbum || isImportingPhotos}
            >
              {isImportingPhotos ? (
                <ActivityIndicator size="small" color={AppTheme.accentSoft} style={{ marginRight: 4 }} />
              ) : (
                <Ionicons name="images" size={16} color={AppTheme.accentSoft} style={{ marginRight: 4 }} />
              )}
              <Text
                style={[styles.dockedActionBtnText, { color: AppTheme.accentSoft }]}
                numberOfLines={1}
              >
                {isImportingPhotos ? (importProgress || '準備照片…') : '相簿匯入'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dockedActionBtn, { backgroundColor: AppTheme.card }]}
              onPress={handleJustSavePhotos}
              disabled={isSavingAlbum || isSubmitting || isImportingPhotos}
            >
              <Ionicons name="save-outline" size={16} color={AppTheme.accentSoft} style={{ marginRight: 4 }} />
              <Text style={[styles.dockedActionBtnText, { color: AppTheme.accentSoft }]} numberOfLines={1}>
                {isSavingAlbum ? (submitProgress || '儲存中…') : '僅存相簿'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dockedActionBtn, { backgroundColor: AppTheme.accentMuted, borderColor: AppTheme.accentSoft }]}
              onPress={handleSubmit}
              disabled={isSubmitting || isImportingPhotos}
            >
              <Ionicons name="paper-plane-outline" size={16} color={AppTheme.accentSoft} style={{ marginRight: 4 }} />
              <Text style={[styles.dockedActionBtnText, { color: AppTheme.accentSoft }]} numberOfLines={1}>
                {isSubmitting ? (submitProgress || '處理中…') : '提出回報'}
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.dockedUtilityRow}>
            <TouchableOpacity
              style={[styles.pasteDockBtn, (!floorWorkItem || isSubmitting) && styles.undoDockBtnDisabled]}
              onPress={async () => {
                if (floorWorkItem) {
                  await Clipboard.setStringAsync(floorWorkItem);
                }
              }}
              disabled={isSubmitting || !floorWorkItem}
              accessibilityLabel="複製"
            >
              <Ionicons
                name="copy-outline"
                size={20}
                color={floorWorkItem && !isSubmitting ? AppTheme.accentSoft : AppTheme.textDim}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.pasteDockBtn}
              onPress={async () => {
                const text = await Clipboard.getStringAsync();
                if (text) {
                  pushUndo();
                  setFloorWorkItem((prev) => prev + text);
                }
              }}
              disabled={isSubmitting}
              accessibilityLabel="貼上"
            >
              <Ionicons name="clipboard-outline" size={20} color={AppTheme.accentSoft} />
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.undoDockBtn, (!canUndo || isSubmitting) && styles.undoDockBtnDisabled]}
              onPress={handleUndo}
              disabled={!canUndo || isSubmitting}
              accessibilityLabel="復原上一步"
            >
              <Ionicons
                name="arrow-undo"
                size={20}
                color={canUndo && !isSubmitting ? AppTheme.accentSoft : AppTheme.textDim}
              />
            </TouchableOpacity>

            <TouchableOpacity
              style={[
                styles.dockedCameraBtn,
                (isSubmitting || isSavingAlbum || isImportingPhotos) && styles.dockedCameraBtnDisabled,
              ]}
              onPress={takePhoto}
              disabled={isSubmitting || isSavingAlbum || isImportingPhotos}
              accessibilityLabel="相機拍照"
            >
              <Ionicons name="camera" size={24} color={AppTheme.white} style={{ marginLeft: 1 }} />
            </TouchableOpacity>
          </View>

          <View style={styles.dockedInputRow}>
            <View style={styles.dockedInputWrapper}>
              <TextInput
                style={styles.dockedInput}
                placeholder="工項名稱..."
                placeholderTextColor={AppTheme.textDim}
                value={floorWorkItem}
                onChangeText={(t) => {
                  if (!typingUndoArmedRef.current && t !== floorWorkItem) {
                    pushUndo();
                    typingUndoArmedRef.current = true;
                  }
                  setFloorWorkItem(t);
                }}
                onBlur={() => {
                  typingUndoArmedRef.current = false;
                }}
                multiline={false}
                returnKeyType="done"
                editable={!isSubmitting}
                maxLength={500}
                accessibilityLabel="工項名稱"
              />
              {floorWorkItem.length > 0 && (
                <TouchableOpacity
                  onPress={() => {
                    pushUndo();
                    setFloorWorkItem('');
                    typingUndoArmedRef.current = false;
                  }}
                  disabled={isSubmitting}
                  hitSlop={8}
                  style={styles.dockedInputClearButton}
                  accessibilityLabel="清除工項名稱"
                >
                  <Ionicons name="close-circle" size={19} color={AppTheme.textMuted} />
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>

      {showSettingsModal && (
      <SitePresetsSettingsModal
        visible={showSettingsModal}
        onClose={() => setShowSettingsModal(false)}
        initialCategories={siteCategories}
        initialPrefs={{
          projectName,
          preferredBuilding: currentBuilding,
          rememberLastFloor,
          defaultFloor,
        }}
        initialAutoSaveCompositedPhotos={autoSaveCompositedPhotos}
        extraSettings={(onDragActiveChange) => <>
          {draftBanner && (
            <View style={styles.draftBanner}>
              <Ionicons name="document-text-outline" size={21} color={AppTheme.accentSoft} />
              <View style={{ flex: 1 }}>
                <Text style={styles.draftBannerTitle}>{draftSaving ? '正在儲存草稿…' : '未送出草稿'}</Text>
                <Text style={styles.draftBannerSub}>最後更新 {new Date(draftBanner.updatedAt).toLocaleString('zh-TW')}</Text>
              </View>
              <TouchableOpacity style={styles.draftDiscardBtn} onPress={discardDraft}>
                <Text style={styles.draftDiscardText}>捨棄</Text>
              </TouchableOpacity>
            </View>
          )}
          {showSettingsModal && <PhotoStampLayoutSettings layout={draftStampLayout}
            appearance={stampAppearance} change={setDraftStampLayout} onDragActiveChange={onDragActiveChange} />}
        </>}
        onSave={async ({ categories, prefs, autoSaveCompositedPhotos: nextAutoSave }) => {
          const applied = categories.map((c) => ({
            ...c,
            items: [...c.items],
            visible: c.visible === false ? false : true,
          }));
          await saveStampLayout(draftStampLayout);
          setStampLayout(draftStampLayout);
          await saveSitePresets(applied);
          setSiteCategories(applied);

          setProjectName(prefs.projectName);
          setRememberLastFloor(prefs.rememberLastFloor);
          setDefaultFloor(prefs.defaultFloor || '12');
          const resolvedAutoSave = nextAutoSave ?? autoSaveCompositedPhotos;
          setAutoSaveCompositedPhotos(resolvedAutoSave);

          if (prefs.preferredBuilding !== currentBuilding) {
            if (prefs.preferredBuilding) {
              setCurrentBuilding(prefs.preferredBuilding);
              setFloorWorkItem((prevFull) => {
                const { rest } = extractBuildingPrefix(prevFull);
                return rest
                  ? `${prefs.preferredBuilding}-${rest}`
                  : `${prefs.preferredBuilding}-`;
              });
            } else {
              setCurrentBuilding('');
              setFloorWorkItem((prevFull) => {
                const { rest } = extractBuildingPrefix(prevFull);
                return rest;
              });
            }
          }

          if (!prefs.rememberLastFloor && prefs.defaultFloor) {
            setFloorAndSync(prefs.defaultFloor);
          } else if (prefs.rememberLastFloor && !floorNumber && prefs.defaultFloor) {
            setFloorAndSync(prefs.defaultFloor);
          }

          await AsyncStorage.setItem(PROJECT_NAME_KEY, prefs.projectName);
          await AsyncStorage.setItem(BUILDING_LAST_KEY, prefs.preferredBuilding);
          await AsyncStorage.setItem(REMEMBER_FLOOR_KEY, prefs.rememberLastFloor ? '1' : '0');
          await AsyncStorage.setItem(DEFAULT_FLOOR_KEY, prefs.defaultFloor || '12');
          await AsyncStorage.setItem(AUTO_SAVE_COMPOSITED_PHOTOS_KEY, resolvedAutoSave ? '1' : '0');
          if (prefs.rememberLastFloor && floorNumber) {
            await AsyncStorage.setItem(FLOOR_LAST_KEY, floorNumber);
          }
        }}
      />
      )}

      <PhotoEditorModal
        visible={!!editingPhoto}
        uri={editingPhoto?.rawUri || ''}
        width={editingPhoto?.width || 1600}
        height={editingPhoto?.height || 1200}
        initialAnnotations={editingPhoto?.editorAnnotations}
        initialReportStamp={editingPhoto?.reportStamp}
        onStampDefaultChanged={(kind, appearance) => { if (kind === 'report') setStampAppearance(appearance); }}
        initialReportText={
          editingPhoto
            ? [
                `${editingPhoto.reportDate || reportDate} ${editingPhoto.projectName || projectName}`.trim(),
                editingPhoto.text.trim(),
              ].filter(Boolean).join('\n')
            : ''
        }
        onCancel={() => setEditingPhotoId(null)}
        onSave={handlePhotoEditorSave}
      />
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  dateSelectorContainer: { backgroundColor: AppTheme.bg, paddingBottom: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: AppTheme.card },
  dateHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 16, marginBottom: 8 },
  dateRangeLabel: { fontSize: 14, fontWeight: '600', color: AppTheme.textSecondary },
  calendarButtonText: { fontSize: 22, padding: 4 },
  weekPage: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', paddingHorizontal: 8 },
  dateItem: { alignItems: 'center', width: 50 },
  dayOfWeekText: { fontSize: 12, color: AppTheme.textMuted, fontWeight: '600', marginBottom: 8 },
  dayCircle: { width: 36, height: 36, borderRadius: 18, justifyContent: 'center', alignItems: 'center' },
  dayCircleSelected: { backgroundColor: AppTheme.accentStrong },
  dayNumberText: { fontSize: 16, fontWeight: '600', color: AppTheme.textSecondary },
  dayNumberTextSelected: { color: AppTheme.white },
  fullDateDisplay: { fontSize: 15, fontWeight: '500', color: AppTheme.textSecondary, paddingHorizontal: 16, marginTop: 12 },
  
  content: { flex: 1, paddingHorizontal: 14, paddingTop: 4 },
  draftBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.14),
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colorWithAlpha(AppTheme.accent, 0.35),
  },
  draftBannerTitle: {
    color: AppTheme.accentSoft,
    fontSize: 14,
    fontWeight: '700',
  },
  draftBannerSub: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    marginTop: 3,
  },
  draftDiscardBtn: {
    ...siteOptionBorder,
    borderColor: AppTheme.danger,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    backgroundColor: colorWithAlpha(AppTheme.danger, 0.2),
  },
  draftDiscardText: {
    color: AppTheme.danger,
    fontSize: 13,
    fontWeight: '700',
  },
  flowBlock: {
    paddingTop: 4,
  },
  tagCategoryBlock: { ...siteOptionGroup },
  fieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    marginBottom: 4,
    marginTop: 8,
  },
  floorHint: { color: AppTheme.textMuted, fontSize: 11, marginTop: 2, marginBottom: 2 },
  floorInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  floorInput: {
    width: 48,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    borderRadius: 7,
    paddingHorizontal: 4,
    paddingVertical: 5,
    fontSize: 14,
    textAlign: 'center',
    borderWidth: 1,
    borderColor: AppTheme.border,
    minHeight: 30,
  },
  floorUnitLabel: {
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '700',
    marginRight: 2,
  },
  floorSlider: {
    width: '100%',
    height: 28,
  },
  codeKindRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  codeKindChip: {
    flex: 1,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    alignItems: 'center',
    ...siteOptionBorder,
  },
  codeKindChipActive: {
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.3),
    borderColor: AppTheme.accentSoft,
  },
  codeKindChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeKindChipTextActive: { color: AppTheme.accentSoft },
  codeModeRow: {
    flexDirection: 'row',
    gap: 6,
    marginBottom: 6,
  },
  codeModeChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  codeModeChipActive: {
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.3),
    borderColor: AppTheme.accentSoft,
  },
  codeModeChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  codeModeChipTextActive: { color: AppTheme.accentSoft },
  embedCustomRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginBottom: 8,
    ...siteOptionControl,
  },
  embedPrefixBadge: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '800',
    minWidth: 36,
  },
  embedCustomInput: {
    flex: 1,
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderColor: AppTheme.border,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 14,
  },
  embedAddBtn: {
    backgroundColor: AppTheme.accentStrong,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    ...siteOptionBorder,
  },
  progressControls: { marginBottom: 2 },
  codeControls: { marginBottom: 4 },
  unitDirRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 },
  unitDirChip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: AppTheme.card,
    ...siteOptionBorder,
  },
  unitDirChipActive: {
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.3),
    borderColor: AppTheme.accentSoft,
  },
  unitDirChipText: { color: AppTheme.textSecondary, fontSize: 12, fontWeight: '700' },
  unitDirChipTextActive: { color: AppTheme.accentSoft },
  codeRangeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 5,
    marginBottom: 4,
  },
  codeMiniLabel: { color: AppTheme.textMuted, fontSize: 11, fontWeight: '600', width: 24 },
  codeHint: { color: AppTheme.textMuted, fontSize: 11, marginLeft: 2 },
  codeStepperBlock: { ...siteOptionControl, marginBottom: 5 },
  codeStepperTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 0,
  },
  codeValueText: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  codeStepBtn: {
    backgroundColor: AppTheme.border,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    ...siteOptionBorder,
  },
  codeStepBtnText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  codeSlider: { width: '100%', height: 28 },

  codePreviewRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  codePreviewText: {
    flex: 1,
    color: AppTheme.accentSoft,
    fontSize: 12,
    fontWeight: '600',
  },
  codeWriteBtn: {
    backgroundColor: AppTheme.accentStrong,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
  },
  codeWriteBtnText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  /** 標題列右側寫入：尺寸對齊 -10 小按鈕 */
  titleWriteBtn: {
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
    ...siteOptionBorder,
  },
  titleWriteBtnDisabled: { opacity: 0.45 },
  titleWriteBtnText: { color: AppTheme.white, fontSize: 12, fontWeight: '700' },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    marginBottom: 2,
  },
  emptyPhotoHint: {
    marginTop: 8,
    textAlign: 'center',
    color: AppTheme.textMuted,
    fontSize: 12,
    paddingVertical: 10,
  },
  photoActionRow: { flexDirection: 'row', gap: 8 },
  photoActionPrimary: { backgroundColor: AppTheme.accentStrong },
  photoActionSecondary: {
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  photoActionPrimaryText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
  photoActionSecondaryText: { color: AppTheme.accentSoft, fontSize: 16, fontWeight: '700' },

  input: {
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
    fontSize: 15,
    marginBottom: 2,
    borderWidth: 1,
    borderColor: AppTheme.border,
    minHeight: 38,
  },

  photoGallerySection: { gap: 6, paddingTop: 3, paddingBottom: 7 },
  photoGalleryHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 6 },
  photoGalleryLabel: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  archiveLibraryButton: {
    alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44,
    paddingHorizontal: 10, borderRadius: 9, backgroundColor: AppTheme.accentMuted,
    ...siteOptionBorder,
  },
  archiveLibraryText: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '700' },
  photoGalleryRow: {
    flexDirection: 'row',
    gap: 12,
    paddingBottom: 4,
  },
  photoCard: {
    width: 168,
    ...siteOptionControl, padding: 6,
  },
  photoThumbWrap: {
    position: 'relative',
    width: '100%',
    height: 126,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
  },
  photoThumbImage: {
    width: '100%',
    height: '100%',
  },
  photoPreviewFrame: {
    width: 200,
    height: 140,
    borderRadius: 10,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: AppTheme.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: AppTheme.inset,
  },
  photoProcessingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: colorWithAlpha(AppTheme.bg, 0.72),
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  photoProcessingText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '600' },
  photoErrorText: { color: AppTheme.danger, fontSize: 12, fontWeight: '600', textAlign: 'center' },
  photoDeleteBtn: {
    ...siteOptionBorder,
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: 'rgba(0,0,0,0.7)',
    borderRadius: 12,
    width: 28,
    height: 28,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 3,
  },
  photoIndexBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: 'rgba(0,0,0,0.65)',
    borderRadius: 8,
    minWidth: 24,
    height: 24,
    paddingHorizontal: 6,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  photoIndexBadgeText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '800',
  },
  photoRetryBtn: {
    marginTop: 8,
    minHeight: 40,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
    backgroundColor: AppTheme.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  photoRetryBtnText: {
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '800',
  },
  photoEditBtn: {
    marginTop: 8,
    minHeight: 44,
    borderRadius: 10,
    backgroundColor: AppTheme.accentStrong,
    borderWidth: 1,
    borderColor: AppTheme.accentSoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  photoEditBtnDisabled: {
    backgroundColor: AppTheme.card,
    borderColor: AppTheme.border,
  },
  photoEditBtnText: {
    color: AppTheme.white,
    fontSize: 14,
    fontWeight: '800',
    letterSpacing: 0.2,
  },
  albumBadge: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    backgroundColor: colorWithAlpha(AppTheme.successStrong, 0.92),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  albumBadgeText: { color: AppTheme.white, fontSize: 11, fontWeight: '700' },
  photoCaptionInput: {
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderRadius: 8,
    padding: 10,
    fontSize: 14,
    marginTop: 8,
    minHeight: 56,
    textAlignVertical: 'top',
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  statusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginBottom: 12,
    backgroundColor: AppTheme.card,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  statusBannerText: { color: AppTheme.accentSoft, fontWeight: '700', fontSize: 14 },
  successBanner: {
    backgroundColor: AppTheme.card,
    padding: 12,
    borderRadius: 10,
    marginBottom: 16,
    alignItems: 'center',
    marginTop: 12,
    borderWidth: 1,
    borderColor: AppTheme.success,
  },
  successBannerText: { color: AppTheme.success, fontSize: 16, fontWeight: '600' },
  buttonRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  buttonDisabled: { opacity: 0.55 },
  submissionProgress: {
    marginBottom: 4,
    textAlign: 'center',
    color: AppTheme.accentSoft,
    fontSize: 13,
    fontWeight: '600',
  },
  
  submitButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentDeep,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
    marginBottom: 8,
  },
  submitButtonText: { color: 'white', fontSize: 15, fontWeight: '700' },
  photoActionBtn: {
    backgroundColor: AppTheme.accentDeep,
    paddingVertical: 13,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoActionBtnText: {
    color: AppTheme.white,
    fontSize: 15,
    fontWeight: '700',
  },
  saveOnlyButton: {
    backgroundColor: AppTheme.card,
    paddingVertical: 11,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 4,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  saveOnlyButtonText: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  
  presetButton: {
    backgroundColor: AppTheme.card,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    ...siteOptionBorder,
  },
  presetButtonActive: {
    backgroundColor: colorWithAlpha(AppTheme.accent, 0.35),
    borderColor: AppTheme.accentSoft,
  },
  presetButtonText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  
  floorAdjustButton: {
    flex: 1,
    backgroundColor: AppTheme.border,
    height: 44,
    borderRadius: 7,
    justifyContent: 'center',
    alignItems: 'center',
    minWidth: 44,
  },
  floorAdjustButtonText: {
    color: AppTheme.white,
    fontSize: 12,
    fontWeight: '700',
  },
  bottomDockedContainer: {
    flexDirection: 'column',
    paddingHorizontal: 12,
    paddingTop: 7,
    gap: 6,
    backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  dockedActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  dockedActionBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 8,
    ...siteOptionBorder,
  },
  dockedActionBtnText: {
    fontSize: 13,
    fontWeight: '600',
  },
  dockedUtilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dockedInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dockedInputWrapper: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: AppTheme.card,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: AppTheme.border,
    paddingHorizontal: 14,
    height: 48,
  },
  dockedInput: {
    flex: 1,
    height: 46,
    color: AppTheme.accentSoft,
    fontSize: 16,
    lineHeight: 21,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
  },
  dockedInputClearButton: {
    width: 32,
    height: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  pasteDockBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
    ...siteOptionBorder,
  },
  pasteDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  undoDockBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: AppTheme.accentDeep,
    paddingHorizontal: 6,
    ...siteOptionBorder,
  },
  undoDockBtnDisabled: {
    opacity: 0.55,
  },
  undoDockBtnText: {
    color: AppTheme.white,
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  dockedCameraBtn: {
    flex: 1,
    backgroundColor: AppTheme.accentDeep,
    minWidth: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    ...siteOptionBorder,
  },
  dockedCameraBtnDisabled: {
    opacity: 0.5,
  },


  settingsKeyboardRoot: {
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: AppTheme.overlay,
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 8,
    paddingTop: Platform.OS === 'ios' ? 56 : 40,
  },
  modalContent: {
    backgroundColor: AppTheme.surface,
    borderRadius: 24,
    width: '100%',
    maxWidth: 420,
    borderWidth: 1,
    borderColor: AppTheme.border,
    padding: 20,
  },
  modalTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text },

  settingsModalCard: {
    backgroundColor: AppTheme.surface,
    borderRadius: 24,
    width: '100%',
    maxWidth: 420,
    maxHeight: '92%',
    flexShrink: 1,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.borderSoft,
    overflow: 'hidden',
  },
  settingsModalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 18,
    paddingBottom: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  settingsModalBody: {
    paddingHorizontal: 18,
    paddingTop: 8,
    flexGrow: 0,
    flexShrink: 1,
  },
  settingsModalBodyContent: {
    paddingBottom: 8,
    flexGrow: 1,
  },
  settingsModalFooter: {
    flexDirection: 'row',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
  },
  settingsSectionLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    marginTop: 14,
    marginBottom: 4,
    letterSpacing: 0.2,
  },
  settingsSectionHint: {
    fontSize: 12,
    color: AppTheme.textMuted,
    marginBottom: 10,
    lineHeight: 17,
  },
  settingsFieldLabel: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    marginTop: 12,
    marginBottom: 8,
  },
  sectionBlock: { ...siteOptionGroup },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 2,
    marginBottom: 4,
    minHeight: 28,
  },
  fieldLabelInline: {
    fontSize: 13,
    fontWeight: '700',
    color: AppTheme.accentSoft,
    flex: 1,
  },
  titleRightActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  sectionEyeBtn: {
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 8,
    ...siteOptionBorder,
  },
  settingsInput: {
    backgroundColor: AppTheme.bg,
    color: AppTheme.text,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    borderWidth: 1,
    borderColor: AppTheme.border,
    marginBottom: 4,
  },
  settingsChipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  settingsChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 999,
    backgroundColor: AppTheme.bg,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  settingsChipActive: {
    backgroundColor: AppTheme.accentStrong,
    borderColor: AppTheme.accentStrong,
  },
  settingsChipText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  settingsChipTextActive: { color: AppTheme.white },
  settingsToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: AppTheme.bg,
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  settingsToggleTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  settingsToggleSub: { color: AppTheme.textMuted, fontSize: 12, marginTop: 3 },
  settingsSwitch: {
    width: 48,
    height: 28,
    borderRadius: 14,
    backgroundColor: AppTheme.border,
    padding: 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  settingsSwitchOn: { backgroundColor: AppTheme.accentStrong, justifyContent: 'flex-end' },
  settingsSwitchKnob: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: AppTheme.textSecondary,
  },
  settingsSwitchKnobOn: {
    backgroundColor: AppTheme.white,
  },
  settingsGroupBlock: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: AppTheme.border,
  },
  settingsGroupRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
  },
  settingsGroupTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  settingsGroupCount: { color: AppTheme.textMuted, fontSize: 12, marginTop: 2 },
  settingsOrderCol: {
    marginRight: 6,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  settingsOrderBtn: {
    width: 32,
    height: 28,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  settingsOrderBtnDisabled: {
    backgroundColor: 'transparent',
    opacity: 0.55,
  },
  settingsTitleInput: {
    color: AppTheme.text,
    fontSize: 15,
    fontWeight: '700',
    paddingVertical: 2,
    paddingHorizontal: 0,
  },
  settingsIconBtn: { padding: 6 },
  settingsAddCatBox: {
    marginTop: 16,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
    borderStyle: 'dashed',
    backgroundColor: AppTheme.bg,
  },
  settingsGroupBody: { paddingBottom: 14, paddingLeft: 2 },
  settingsItemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingLeft: 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colorWithAlpha(AppTheme.border, 0.7),
    gap: 4,
  },
  settingsItemOrderCol: {
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 2,
  },
  settingsItemOrderBtn: {
    width: 28,
    height: 24,
    borderRadius: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  settingsItemText: { flex: 1, color: AppTheme.text, fontSize: 14, fontWeight: '500' },
  settingsItemInput: {
    flex: 1,
    color: AppTheme.text,
    fontSize: 14,
    fontWeight: '500',
    paddingVertical: 6,
    paddingHorizontal: 10,
    marginRight: 4,
    borderRadius: 8,
    backgroundColor: AppTheme.bg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  settingsEmptyHint: { color: AppTheme.textMuted, fontSize: 13, paddingVertical: 8 },
  settingsAddRow: { flexDirection: 'row', alignItems: 'center', marginTop: 12, gap: 8 },
  settingsAddBtn: {
    backgroundColor: AppTheme.accentStrong,
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },

  modalCancelBtn: {
    flex: 1,
    backgroundColor: AppTheme.border,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelBtnText: { color: AppTheme.textSecondary, fontSize: 16, fontWeight: '700' },
  modalSaveBtn: {
    flex: 1,
    backgroundColor: AppTheme.accentStrong,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalSaveBtnText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },

  monthNavRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 },
  monthTitle: { fontSize: 18, fontWeight: '700', color: AppTheme.text },
  monthNavButton: { fontSize: 28, color: AppTheme.accentSoft, paddingHorizontal: 16 },
  weekdayHeaderRow: { flexDirection: 'row', marginBottom: 8 },
  weekdayHeaderText: { flex: 1, textAlign: 'center', color: AppTheme.textMuted, fontSize: 12, fontWeight: '600' },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  calendarDay: { width: '14.28%', aspectRatio: 1, justifyContent: 'center', alignItems: 'center', borderRadius: 8 },
  calendarDaySelected: { backgroundColor: AppTheme.accentStrong },
  calendarDayText: { color: AppTheme.text, fontSize: 15, fontWeight: '500' },
  modalCloseButton: { backgroundColor: AppTheme.border, paddingVertical: 14, borderRadius: 12, alignItems: 'center', marginTop: 8, borderWidth: 1, borderColor: AppTheme.border },
  modalCloseButtonText: { color: AppTheme.textSecondary, fontSize: 16, fontWeight: '700' },
  
  captureContainer: { position: 'absolute', left: 0, top: 0, zIndex: -100, opacity: 0 },
});
