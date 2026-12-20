import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useFocusEffect } from '@react-navigation/native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, AppState, FlatList, Image as NativeImage, Keyboard, KeyboardAvoidingView, Linking, Modal, Platform,
  Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { FadeIn, FadeOut, LinearTransition, runOnJS, useAnimatedStyle, useReducedMotion,
  useSharedValue, withTiming } from 'react-native-reanimated';
import { IosNavBar, IosNavIconButton, IosNavTextButton, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { PhoneLibraryBatchSheet } from '@/components/site/PhoneLibraryBatchSheet';
import { SiteImageCrop } from '@/components/site/SiteImageCrop';
import PhotoEditorModal from '@/components/photo/PhotoEditorModal';
import type { PhotoEditorResult, PhotoEditorState } from '@/lib/photoEditorTypes';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme } from '@/constants/app-theme';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import { getLocalDateString } from '@/lib/dateUtils';
import { captureGalleryAnchor, galleryColumns, galleryGridMetrics, galleryOffsetForAnchor, galleryPinchTarget,
  maxGalleryColumns, type GalleryAnchor, type GalleryColumns } from '@/lib/siteGalleryDensity';
import {
  PHOTO_PDF_MAX_PHOTOS, PHOTO_PDF_PER_PAGE, photoPdfCaption, photoPdfPageCount, photoPdfSlots, type PhotoPdfOrientation,
  type PhotoPdfPerPage,
} from '@/lib/photoPdf';
import { useReportQuickFill } from '@/components/daily-report/quick-fill';
import { exportPhotoPdf } from '@/lib/photoPdfExport';
import { FREE_LIMITS, photosLeft } from '@/constants/pro-plan';
import { showProUpsell } from '@/lib/proUpsell';
import { useIsPro } from '@/lib/subscription';
import { pdfAllowed, recordPdf } from '@/lib/usageQuota';
import {
  clearPhoneImageIndex, getImageAsset, getImageEditorState, imageSearchAvailable, imageSharingAvailable, linkedPhoneImagesAvailable,
  openGalleryImage, preparePhoneImageIndex, releaseImageAsset, searchImageAssets, shareGalleryImages,
} from '@/lib/siteImageAssets';
import {
  changeSiteImageCatalog, deleteSiteImages, importSiteImage, isSiteImageDate, loadSiteImageCatalog, makeSiteImageId, saveEditedSiteImage,
  type ImageRegion, type ImageSource, type SiteImage, type SiteImageCatalog,
} from '@/lib/siteImageLibrary';
import {
  addPhoneLibraryPhotos, changePhoneLibrarySelection, deletePhonePhotos, emptyPhoneAlbums, getPhonePhotoPermission,
  hasFullPhotoAccess, phoneAlbumPrefix, phoneLibraryScope, phoneLibraryTitle, readPhoneAlbums, removePhoneLibraryPhotos,
  savePhoneAlbumSelection, type GalleryImage, type PhoneImage,
} from '@/lib/sitePhoneAlbums';

type SheetName = 'add' | 'albums' | 'phoneAlbums' | 'phoneBatch' | 'filters' | 'photo' | 'edit' | 'search' | 'import' | 'remove' | 'move' | 'pdf';
type PdfLayout = { orientation: PhotoPdfOrientation; perPage: PhotoPdfPerPage; fill: boolean };
type Scope = string | null;
const allAlbums = 'all';
const galleryDensityKey = '@site_image_gallery_columns_v1';
const pdfLayoutKey = '@site_image_pdf_layout_v1';
const defaultPdfLayout: PdfLayout = { orientation: 'portrait', perPage: 4, fill: false };
/** 建立 PDF 的說明一次先列幾張，太多張再按「顯示全部」 */
const pdfCaptionPreview = 12;
const galleryTopPadding = 12;
const densityTileTransition = LinearTransition.duration(165);
const densityPreviewIn = FadeIn.duration(145);
const densityPreviewOut = FadeOut.duration(145);
const emptyCatalog: SiteImageCatalog = { albums: [], photos: [] };
const normalize = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase();

/** 「新增」選單的一列：圖示、名稱、一句說明 */
function MenuRow({ icon, title, detail, onPress, disabled }: {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  detail: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [styles.menuRow, pressed && styles.pressed, disabled && styles.disabled]}>
      <View style={styles.menuIcon}><Ionicons name={icon} size={20} color={AppTheme.accentSoft} /></View>
      <View style={styles.resultText}>
        <Text style={styles.label}>{title}</Text>
        <Text style={styles.hint}>{detail}</Text>
      </View>
      <Ionicons name="chevron-forward" size={18} color={AppTheme.textMuted} />
    </Pressable>
  );
}

function Action({ label, icon, onPress, primary, disabled, danger, grow }: {
  label: string;
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  primary?: boolean;
  disabled?: boolean;
  danger?: boolean;
  /** 撐滿一列的大按鈕 */
  grow?: boolean;
}) {
  const color = primary ? AppTheme.textOnPrimary : danger ? AppTheme.dangerBright : AppTheme.accentSoft;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [
        styles.action, grow && styles.actionGrow, primary && styles.primary, pressed && styles.pressed, disabled && styles.disabled,
      ]}>
      {icon && <Ionicons name={icon} size={grow ? 20 : 18} color={color} />}
      <Text style={[styles.actionText, { color }]}>{label}</Text>
    </Pressable>
  );
}

/** A4 版面小預覽：照片會放在哪裡 */
function PdfLayoutPreview({ orientation, perPage }: { orientation: PhotoPdfOrientation; perPage: PhotoPdfPerPage }) {
  const { columns, rows, slots } = photoPdfSlots(perPage, orientation);
  const [width, height] = orientation === 'portrait' ? [106, 150] : [150, 106];
  const pad = 7;
  const gap = 3;
  const header = 7;
  const cellWidth = (width - pad * 2 - gap * (columns - 1)) / columns;
  const cellHeight = (height - pad * 2 - header - gap * (rows - 1)) / rows;
  return (
    <View style={styles.pdfPreviewBox} accessibilityLabel={`A4 ${orientation === 'portrait' ? '直式' : '橫式'}，每頁 ${perPage} 張照片`}>
      <View style={[styles.pdfPage, { width, height }]}>
        <View style={[styles.pdfPageHeader, { left: pad, right: pad, top: pad }]} />
        {slots.map((slot, index) => (
          <View key={index} style={[styles.pdfCell, {
            width: cellWidth, height: cellHeight,
            left: pad + (slot.column + slot.offset) * (cellWidth + gap), top: pad + header + slot.row * (cellHeight + gap),
          }]}>
            <Text style={styles.pdfCellText}>{index + 1}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function Field({ label, value, onChange, placeholder, maxLength }: {
  label: string; value: string; onChange: (value: string) => void; placeholder?: string; maxLength: number;
}) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} value={value} onChangeText={onChange} maxLength={maxLength}
        placeholder={placeholder} placeholderTextColor={AppTheme.textMuted} style={styles.input} />
    </View>
  );
}

function LibraryPhoto({ id, thumbnail, label }: { id: string; thumbnail: boolean; label: string }) {
  const [uri, setUri] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    let active = true;
    let acquired: string | null = null;
    setUri(null);
    setUnavailable(false);
    void getImageAsset(id, thumbnail).then((next) => {
      acquired = next;
      if (active) { setUri(next); setUnavailable(!next); }
      else if (next) releaseImageAsset(next);
    }).catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; if (acquired) releaseImageAsset(acquired); };
  }, [id, thumbnail]);
  if (!uri || unavailable) {
    return <View style={styles.centered}>{unavailable
      ? <Text style={styles.hint}>照片無法讀取</Text>
      : <ActivityIndicator size="small" color={AppTheme.accentSoft} />}</View>;
  }
  return (
    <Image source={{ uri }} accessibilityLabel={label} contentFit={thumbnail ? 'cover' : 'contain'}
      style={StyleSheet.absoluteFill} recyclingKey={id} onError={() => setUnavailable(true)} />
  );
}

function GalleryPhoto({ photo, thumbnail }: { photo: GalleryImage; thumbnail: boolean }) {
  const [unavailable, setUnavailable] = useState(false);
  if (!photo.phone) return <LibraryPhoto id={photo.id} thumbnail={thumbnail} label={photo.name} />;
  return unavailable ? <View style={styles.centered}><Text style={styles.hint}>照片無法讀取</Text></View> : (
    <NativeImage source={{ uri: photo.phone.uri }} accessibilityLabel={photo.name}
      resizeMode={thumbnail ? 'cover' : 'contain'} style={StyleSheet.absoluteFill} onError={() => setUnavailable(true)} />
  );
}

function photoDate(asset: ImagePicker.ImagePickerAsset, camera: boolean) {
  const raw = asset.exif?.DateTimeOriginal ?? asset.exif?.['{Exif}']?.DateTimeOriginal;
  const date = typeof raw === 'string' ? raw.slice(0, 10).replace(/:/g, '-') : '';
  return isSiteImageDate(date) ? date : camera ? getLocalDateString(new Date()) : '';
}

function photoAddedDate(photo: GalleryImage) {
  if (photo.phone || !/^[a-z0-9]{8}-[a-z0-9]{8,12}$/.test(photo.id)) return '';
  const time = Number.parseInt(photo.id.split('-')[0], 36);
  return time >= Date.UTC(2020, 0, 1) && time <= Date.UTC(2100, 0, 1) ? getLocalDateString(new Date(time)) : '';
}

export default function SiteImageLibraryScreen() {
  const router = useRouter();
  const { photoId } = useLocalSearchParams<{ photoId?: string }>();
  const bottom = useIosBottomInset(12);
  const { width } = useAppWindowDimensions();
  const galleryWidth = Math.min(width, 1060);
  const [density, setDensity] = useState<GalleryColumns | null>(null);
  const columns = density ?? (galleryWidth >= 800 ? 4 : galleryWidth >= 570 ? 3 : 2);
  const { gap: tileGap, tile, height: tileHeight } = galleryGridMetrics(galleryWidth, columns);
  const galleryList = useRef<FlatList<GalleryImage>>(null);
  const galleryOffset = useRef(0);
  const galleryHeader = useRef(0);
  const galleryViewport = useRef(0);
  const galleryAnchor = useRef<{ columns: GalleryColumns; anchor: GalleryAnchor } | null>(null);
  const userSetDensity = useRef(false);
  const lastPinchEnd = useRef(0);
  const pinchAnchor = useRef<GalleryAnchor | null>(null);
  const [densityPreview, setDensityPreview] = useState<{ index: number; columns: GalleryColumns } | null>(null);
  const pinching = useSharedValue(false);
  const pinchTarget = useSharedValue<GalleryColumns>(columns);
  const pinchScale = useSharedValue(1);
  const reduceMotion = useReducedMotion();
  const densityMotion = useAnimatedStyle(() => ({ transform: [{ scale: pinchScale.value }] }));
  const [catalog, setCatalog] = useState(emptyCatalog);
  const pro = useIsPro();
  /** 免費版最多 200 張；專業版不限 */
  const maxPhotos = pro ? undefined : FREE_LIMITS.photos;
  const [ready, setReady] = useState(false);
  const [scope, setScope] = useState<Scope>(allAlbums);
  const [keyword, setKeyword] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [month, setMonth] = useState('');
  const [draftMonth, setDraftMonth] = useState('');
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [activeId, setActiveId] = useState('');
  const [draft, setDraft] = useState<SiteImage | null>(null);
  const [editor, setEditor] = useState<{ photo: GalleryImage; state: PhotoEditorState } | null>(null);
  useEffect(() => () => { if (editor) releaseImageAsset(editor.state.baseUri); }, [editor]);
  const [albumName, setAlbumName] = useState('');
  const [editingAlbum, setEditingAlbum] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [phoneAlbums, setPhoneAlbums] = useState(emptyPhoneAlbums);
  const [phoneAlbumDraft, setPhoneAlbumDraft] = useState<string[]>([]);
  const [selection, setSelection] = useState<Set<string> | null>(null);
  /** 從「建立 PDF」進來挑照片：按「完成」要回到建立 PDF，不是取消選取 */
  const [pickingPdf, setPickingPdf] = useState(false);
  useEffect(() => { if (!selection) setPickingPdf(false); }, [selection]);
  const [removalTargets, setRemovalTargets] = useState<GalleryImage[]>([]);
  const [moveTargets, setMoveTargets] = useState<GalleryImage[]>([]);
  const [pdfPhotos, setPdfPhotos] = useState<{ photos: GalleryImage[]; selected: boolean }>({ photos: [], selected: false });
  const [pdfTitle, setPdfTitle] = useState('');
  const [pdfLayout, setPdfLayout] = useState<PdfLayout>(defaultPdfLayout);
  /** 使用者改過的照片說明（照片 id → 文字）；沒改過的用照片名稱、樓層和日期 */
  const [pdfCaptions, setPdfCaptions] = useState<Record<string, string>>({});
  const [pdfCaptionsAll, setPdfCaptionsAll] = useState(false);
  const captionQuickFill = useReportQuickFill();
  const [query, setQuery] = useState<(ImageSource & { id?: string }) | null>(null);
  const [importAssets, setImportAssets] = useState<ImagePicker.ImagePickerAsset[]>([]);
  const [batch, setBatch] = useState<{ albumId: string | null; location: string; tags: string; date: string; camera: boolean }>({
    albumId: null, location: '', tags: '', date: '', camera: false,
  });
  const [selecting, setSelecting] = useState(false);
  const [region, setRegion] = useState<ImageRegion | null>(null);
  const [ranking, setRanking] = useState<{ ids: string[]; scope: 'crop' | 'whole'; skipped: number } | null>(null);
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const inFlight = useRef(false);
  const phoneRequest = useRef(0);
  const phoneSettingsOpen = useRef(false);
  const searchAbort = useRef<AbortController | null>(null);
  const indexAbort = useRef<AbortController | null>(null);
  const [indexState, setIndexState] = useState<'idle' | 'running' | 'paused' | 'ready'>('idle');
  useEffect(() => {
    let mounted = true;
    AsyncStorage.getItem(pdfLayoutKey).then((saved) => {
      const value = saved ? JSON.parse(saved) as Partial<PdfLayout> : {};
      if (!mounted) return;
      setPdfLayout({
        orientation: value.orientation === 'landscape' ? 'landscape' : 'portrait',
        perPage: PHOTO_PDF_PER_PAGE.find((count) => count === value.perPage) ?? defaultPdfLayout.perPage,
        fill: value.fill === true,
      });
    }).catch(() => {});
    AsyncStorage.getItem(galleryDensityKey).then(saved => {
      const value = Number(saved) as GalleryColumns;
      if (mounted && !userSetDensity.current && galleryColumns.includes(value)) setDensity(value);
    }).catch(() => {});
    return () => { mounted = false; };
  }, []);
  const batchPhotos = useMemo(() => phoneAlbums.photos.filter((photo) => photo.phone.albumIds.includes(phoneLibraryScope)),
    [phoneAlbums.photos]);
  const phoneChips = useMemo(() => {
    const albums = phoneAlbums.albums.filter((album) => phoneAlbums.selectedIds.includes(album.id))
      .map((album) => ({ id: phoneAlbumPrefix + album.id, name: album.title }));
    if (phoneAlbums.libraryIds.length && hasFullPhotoAccess(phoneAlbums.permission)) {
      albums.push({ id: phoneLibraryScope, name: phoneLibraryTitle });
    }
    return albums;
  }, [phoneAlbums.albums, phoneAlbums.libraryIds.length, phoneAlbums.permission, phoneAlbums.selectedIds]);
  const albumsById = useMemo(() => new Map([...catalog.albums, ...phoneChips].map((album) => [album.id, album.name])),
    [catalog.albums, phoneChips]);
  const active: GalleryImage | undefined = catalog.photos.find((photo) => photo.id === activeId) ??
    phoneAlbums.photos.find((photo) => photo.id === activeId);
  const activeAddedDate = active ? photoAddedDate(active) : '';
  const albumTitle = (id: Scope) => id === null ? '未分類' : albumsById.get(id) ?? '未分類';

  const refreshPhoneAlbums = useCallback(async () => {
    if (!linkedPhoneImagesAvailable || inFlight.current) return;
    const request = ++phoneRequest.current;
    try {
      const snapshot = await readPhoneAlbums({ showAll: phoneSettingsOpen.current });
      if (request !== phoneRequest.current) return;
      if ((snapshot.selectedIds.length || snapshot.libraryIds.length) && !hasFullPhotoAccess(snapshot.permission)) {
        clearPhoneImageIndex();
        setIndexState('idle');
      }
      setPhoneAlbums(snapshot);
      setScope((current) => {
        if (current === phoneLibraryScope && (!snapshot.libraryIds.length || !hasFullPhotoAccess(snapshot.permission))) return allAlbums;
        if (current?.startsWith(phoneAlbumPrefix) && !snapshot.albums.some((album) => phoneAlbumPrefix + album.id === current)) return allAlbums;
        return current;
      });
    } catch {
      if (request !== phoneRequest.current) return;
      setPhoneAlbums((current) => ({ ...emptyPhoneAlbums, selectedIds: current.selectedIds, libraryIds: current.libraryIds }));
      setScope((current) => current === phoneLibraryScope || current?.startsWith(phoneAlbumPrefix) ? allAlbums : current);
      setNotice('無法讀取 iPhone 照片，請重新整理。');
    }
  }, []);

  const load = useCallback(() => {
    setNotice('');
    void loadSiteImageCatalog().then((next) => { setCatalog(next); setReady(true); })
      .catch((error: Error) => setNotice(error.message || '無法讀取影像資料庫。'));
  }, []);
  useFocusEffect(load);
  useFocusEffect(useCallback(() => {
    void refreshPhoneAlbums();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void refreshPhoneAlbums();
      if (state === 'background') indexAbort.current?.abort();
    });
    return () => {
      phoneRequest.current++;
      searchAbort.current?.abort();
      indexAbort.current?.abort();
      subscription.remove();
    };
  }, [refreshPhoneAlbums]));
  useEffect(() => () => { if (query) releaseImageAsset(query.uri); }, [query]);
  useEffect(() => () => { importAssets.forEach((asset) => releaseImageAsset(asset.uri)); }, [importAssets]);
  useFocusEffect(useCallback(() => {
    if (!ready || typeof photoId !== 'string' || !photoId) return;
    let active = true;
    void loadSiteImageCatalog().then((next) => {
      if (!active) return;
      setCatalog(next);
      if (next.photos.some((photo) => photo.id === photoId)) {
        setActiveId(photoId); setConfirmDelete(false); setSheet('photo');
      } else setNotice('找不到這張資料庫照片。');
      router.setParams({ photoId: undefined });
    }).catch(() => {
      if (active) setNotice('無法讀取這張資料庫照片。');
    });
    return () => { active = false; };
  }, [ready, photoId, router]));

  const eligiblePhotos = useMemo(() => {
    const terms = normalize(keyword).split(/[\s、,，]+/).filter(Boolean);
    const items: GalleryImage[] = [...catalog.photos, ...phoneAlbums.photos];
    const filtered = items.filter((photo) => {
      if (scope !== allAlbums && (photo.phone ? !scope || !photo.phone.albumIds.includes(scope) : photo.albumId !== scope)) return false;
      if (month && !photo.date.startsWith(month)) return false;
      const album = (photo.phone?.albumIds ?? (photo.albumId ? [photo.albumId] : [])).map((id) => albumsById.get(id)).join(' ');
      const searchable = normalize([photo.name, photo.tags, photo.location, photo.date, album].join(' '));
      return terms.every((term) => searchable.includes(term));
    });
    if (scope !== allAlbums) return filtered;
    const copies = new Set(filtered.map((photo) => photo.sourcePhoneAssetId));
    return filtered.filter((photo) => !photo.phone || !copies.has(photo.phone.assetId));
  }, [albumsById, catalog.photos, keyword, month, phoneAlbums.photos, scope]);
  const photos = useMemo(() => {
    if (!ranking) return eligiblePhotos;
    const byId = new Map(eligiblePhotos.map((photo) => [photo.id, photo]));
    return ranking.ids.flatMap((id) => {
      const photo = byId.get(id);
      return photo ? [photo] : [];
    });
  }, [eligiblePhotos, ranking]);
  const photoCount = photos.length;
  const getGalleryAnchor = useCallback((focusX?: number, focusY?: number) => captureGalleryAnchor({
    offset: Math.max(0, galleryOffset.current), gridTop: galleryHeader.current + galleryTopPadding,
    columns, tile, gap: tileGap, height: tileHeight, photoCount,
    focusX: focusX === undefined ? 0 : focusX - (width - galleryWidth) / 2 - 16,
    focusY,
  }), [columns, galleryWidth, photoCount, tile, tileGap, tileHeight, width]);
  const changeDensity = useCallback((next: GalleryColumns, anchor?: GalleryAnchor) => {
    if (next === columns) return;
    galleryAnchor.current = { columns: next, anchor: anchor ?? galleryAnchor.current?.anchor ?? getGalleryAnchor() };
    userSetDensity.current = true;
    setDensity(next);
    AsyncStorage.setItem(galleryDensityKey, String(next)).catch(() => {});
  }, [columns, getGalleryAnchor]);
  const beginGalleryPinch = useCallback((x: number, y: number) => {
    const anchor = getGalleryAnchor(x, y);
    pinchAnchor.current = anchor;
    setDensityPreview({ index: 'index' in anchor ? anchor.index : 0, columns });
  }, [columns, getGalleryAnchor]);
  const previewGalleryPinch = useCallback((next: GalleryColumns) => {
    setDensityPreview(preview => preview && { ...preview, columns: next });
  }, []);
  const finishGalleryPinch = useCallback((next: GalleryColumns) => {
    lastPinchEnd.current = Date.now();
    const anchor = pinchAnchor.current;
    pinchAnchor.current = null;
    setDensityPreview(null);
    if (anchor) changeDensity(next, anchor);
  }, [changeDensity]);
  const galleryGesture = useMemo(() => Gesture.Simultaneous(Gesture.Native(),
    Gesture.Pinch().enabled(Platform.OS !== 'web' && ready && photoCount > 0 && !busy && !sheet)
      .onStart(({ focalX, focalY }) => {
        pinching.value = true;
        pinchTarget.value = columns;
        runOnJS(beginGalleryPinch)(focalX, focalY);
      })
      .onUpdate(({ scale }) => {
        if (!Number.isFinite(scale) || scale <= 0) return;
        if (!reduceMotion) pinchScale.value = Math.max(0.94, Math.min(1.05, 1 + Math.log(scale) * 0.10));
        const next = galleryPinchTarget(columns, scale, pinchTarget.value);
        if (next !== pinchTarget.value) {
          pinchTarget.value = next;
          runOnJS(previewGalleryPinch)(next);
        }
      })
      .onFinalize((_, success) => {
        if (!pinching.value) return;
        pinching.value = false;
        pinchScale.value = withTiming(1, { duration: 170 });
        runOnJS(finishGalleryPinch)(success ? pinchTarget.value : columns);
      }),
  ), [beginGalleryPinch, busy, columns, finishGalleryPinch, photoCount, pinchScale, pinchTarget,
    pinching, previewGalleryPinch, ready, reduceMotion, sheet]);
  const selectedPhotos = selection ? photos.filter((photo) => selection.has(photo.id)) : [];

  const showSheet = (next: SheetName | null) => {
    Keyboard.dismiss();
    setNotice('');
    setConfirmDelete(false);
    phoneSettingsOpen.current = next === 'phoneAlbums';
    if (next !== 'remove') setRemovalTargets([]);
    if (next !== 'search') setQuery(null);
    if (next !== 'import') setImportAssets([]);
    setSheet(next);
  };
  const dismissSheet = () => {
    if (!busy) showSheet((sheet === 'remove' || sheet === 'move') && !selection && active ? 'photo' : null);
  };
  const run = async (label: string, work: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    phoneRequest.current++;
    setBusy(label);
    setNotice('');
    try { await work(); } catch (error) {
      setNotice(error instanceof Error ? error.message : '操作失敗，請再試一次。');
    } finally {
      inFlight.current = false;
      setBusy('');
    }
  };

  const openPhoneSettings = () => {
    showSheet('phoneAlbums');
    void run('正在讀取相簿…', async () => {
      const snapshot = await readPhoneAlbums({ showAll: true });
      setPhoneAlbums(snapshot);
      setPhoneAlbumDraft(snapshot.selectedIds);
    });
  };

  /** 從「新增」選單開相機、相簿或全螢幕畫面：先關選單，等它收好再開，iPhone 才不會卡住 */
  const afterSheet = (work: () => void) => {
    showSheet(null);
    setTimeout(work, Platform.OS === 'ios' ? 450 : 0);
  };

  const requestPhoneAccess = () => void run('正在確認相片權限…', async () => {
    const snapshot = await readPhoneAlbums({ showAll: true, request: true });
    setPhoneAlbums(snapshot);
  });

  const savePhoneSettings = () => void run('正在讀取指定相簿…', async () => {
    const snapshot = await readPhoneAlbums({ showAll: true, selectedIds: phoneAlbumDraft });
    if (phoneAlbumDraft.length && !hasFullPhotoAccess(snapshot.permission)) {
      setPhoneAlbums({ ...snapshot, selectedIds: phoneAlbums.selectedIds });
      throw new Error('請先在 iPhone 設定中允許完整相片取用。');
    }
    if (phoneAlbums.selectedIds.some((id) => !phoneAlbumDraft.includes(id))) {
      clearPhoneImageIndex();
      setIndexState('idle');
    }
    await savePhoneAlbumSelection(phoneAlbumDraft);
    setPhoneAlbums(snapshot);
    setScope((current) => current?.startsWith(phoneAlbumPrefix) && !phoneAlbumDraft.includes(current.slice(phoneAlbumPrefix.length)) ? allAlbums : current);
    setRanking(null);
    showSheet(null);
    setNotice(snapshot.failedAlbums ? '已儲存，部分相簿無法讀取。請重新整理後再試。' :
      phoneAlbumDraft.length ? `已加入 ${phoneAlbumDraft.length} 個 iPhone 相簿到搜尋範圍。` : '已清除 iPhone 相簿的搜尋範圍。');
  });

  const changeScope = (next: Scope) => {
    setScope(next);
    setRanking(null);
  };

  const startBatchIndex = (targets: PhoneImage[]) => {
    if (!targets.length) return;
    void run('正在建立搜尋索引…', async () => {
      const controller = new AbortController();
      indexAbort.current = controller;
      setIndexState('running');
      try {
        const { skipped } = await preparePhoneImageIndex(targets, (done, total) => {
          setBusy(`正在建立搜尋索引 ${done} / ${total}…`);
        }, controller.signal);
        if (controller.signal.aborted) {
          setIndexState('paused');
          setNotice('搜尋索引已暫停，可以稍後繼續。');
        } else {
          setIndexState(skipped ? 'paused' : 'ready');
          setNotice(skipped ? `已處理 ${targets.length} 張，${skipped} 張無法建立索引，可稍後重試。` :
            `已為 ${targets.length} 張照片建立搜尋索引。`);
        }
      } catch (error) {
        setIndexState('paused');
        throw error;
      } finally {
        indexAbort.current = null;
      }
    });
  };

  const commitLibraryBatch = async (chosen: PhoneImage[]) => {
    if (!chosen.length) return;
    const permission = await getPhonePhotoPermission();
    if (!hasFullPhotoAccess(permission)) throw new Error('請先允許完整相片取用。');
    phoneRequest.current++;
    const libraryIds = await changePhoneLibrarySelection(chosen.map((photo) => photo.phone.assetId), 'add');
    const snapshot = addPhoneLibraryPhotos({ ...phoneAlbums, permission }, chosen, libraryIds);
    setPhoneAlbums(snapshot);
    changeScope(phoneLibraryScope);
    setKeyword('');
    setMonth('');
    showSheet(null);
    startBatchIndex(snapshot.photos.filter((photo) => photo.phone.albumIds.includes(phoneLibraryScope)));
  };

  const clearLibraryBatch = async () => {
    phoneRequest.current++;
    const ids = await changePhoneLibrarySelection([], 'clear');
    phoneRequest.current++;
    setPhoneAlbums((current) => removePhoneLibraryPhotos(current, ids));
    clearPhoneImageIndex();
    setIndexState('idle');
    if (scope === phoneLibraryScope) changeScope(allAlbums);
    setRanking(null);
    showSheet(null);
    setNotice('已清除批次搜尋範圍。iPhone 原照已保留。');
  };

  const removeFromBatch = () => void run('正在移除批次照片…', async () => {
    const targets = removalTargets.filter((photo): photo is PhoneImage => !!photo.phone?.albumIds.includes(phoneLibraryScope));
    const removed = new Set(targets.map((photo) => photo.id));
    if (!removed.size) return;
    const ids = await changePhoneLibrarySelection(targets.map((photo) => photo.phone.assetId), 'remove');
    setPhoneAlbums((current) => removePhoneLibraryPhotos(current, ids));
    if (!ids.length && scope === phoneLibraryScope) changeScope(allAlbums);
    setSelection((current) => {
      if (!current) return null;
      const remaining = new Set([...current].filter((id) => !removed.has(id)));
      return remaining.size ? remaining : null;
    });
    setRanking(null);
    showSheet(null);
    setNotice(`已從批次搜尋移除 ${removed.size} 張。iPhone 原照已保留。`);
  });

  const togglePhoto = (id: string) => setSelection((current) => {
    if (!current) return null;
    const next = new Set(current);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  });

  const pickPhotos = (purpose: 'import' | 'search', camera = false) => void run(camera ? '正在開啟相機…' : '正在選擇照片…', async () => {
    if (purpose === 'import' && photosLeft(catalog.photos.length, pro) <= 0) {
      showProUpsell('photos');
      return;
    }
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      throw new Error('請在手機設定開啟相機權限。');
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 1, exif: purpose === 'import' };
    const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({
      ...options, allowsMultipleSelection: purpose === 'import',
    });
    if (result.canceled) return;
    const assets = result.assets;
    if (purpose === 'search' && assets[0]) {
      setQuery(assets[0]); setSelecting(false); setRegion(null); setSheet('search');
      return;
    }
    if (assets.length) {
      setBatch({ albumId: catalog.albums.some((album) => album.id === scope) ? scope : null, location: '', tags: '', date: '', camera });
      setImportAssets(assets); setSheet('import');
    }
  });

  const finishImport = () => void run('正在匯入照片…', async () => {
    const date = batch.date.trim();
    if (date && !isSiteImageDate(date)) throw new Error('請輸入有效日期，例如 2026-12-01。');
    let added = 0;
    let duplicates = 0;
    let full = 0;
    const failures: string[] = [];
    for (const [index, asset] of importAssets.entries()) {
      setBusy(`正在匯入照片 ${index + 1} / ${importAssets.length}…`);
      try {
        if (asset.fileSize && asset.fileSize > 32 * 1024 * 1024) throw new Error('單張上限為 32 MB。');
        const saved = await importSiteImage({
          source: asset, albumId: batch.albumId, name: asset.fileName?.replace(/\.[^.]+$/, '') || '工地照片',
          date: date || photoDate(asset, batch.camera), location: batch.location, tags: batch.tags, maxPhotos,
        });
        setCatalog(saved.catalog);
        if (saved.added) added++;
        else if (saved.full) full++;
        else duplicates++;
      } catch (error) {
        failures.push(error instanceof Error ? error.message : '無法讀取照片。');
      }
    }
    if (added || duplicates) {
      setRanking(null); setScope(batch.albumId); setKeyword(''); setMonth('');
      showSheet(null);
    }
    setNotice(`已加入 ${added} 張照片${duplicates ? `，${duplicates} 張已在資料庫` : ''}${full ? `，${full} 張超過免費版上限沒有加入` : ''}${failures.length ? `，${failures.length} 張未加入。${failures[0]}` : '。'}`);
    if (full) showProUpsell('photos');
  });

  const startMatching = () => {
    if (!query || (selecting && (!region || region.width < .045 || region.height < .045))) return;
    void run('正在讀取照片…', async () => {
      const candidates = eligiblePhotos.filter((photo) => eligiblePhotos.length === 1 || photo.id !== query.id);
      const local = candidates.filter((photo) => !photo.phone).map((photo) => photo.id);
      const phone = candidates.filter((photo): photo is PhoneImage => !!photo.phone);
      const controller = new AbortController();
      searchAbort.current = controller;
      try {
        const result = await searchImageAssets(query, selecting ? region : null, local,
          (done, total) => setBusy(done < total ? `正在建立或讀取索引 ${done} / ${total}…` : '正在排序相似照片…'),
          phone, controller.signal);
        if (controller.signal.aborted) return;
        setRanking({ ...result, scope: selecting ? 'crop' : 'whole' });
        showSheet(null);
      } finally {
        searchAbort.current = null;
      }
    });
  };

  const saveAlbum = () => void run('正在儲存相簿…', async () => {
    const name = albumName.trim();
    if (!name) throw new Error('請輸入相簿名稱。');
    if (name === '全部照片' || name === '未分類') throw new Error('請使用自訂的相簿名稱。');
    const id = editingAlbum || makeSiteImageId();
    const updated = await changeSiteImageCatalog((current) => {
      if (current.albums.some((row) => row.id !== id && normalize(row.name) === normalize(name))) {
        throw new Error('這個相簿名稱已存在。');
      }
      const albums = editingAlbum
        ? current.albums.map((row) => row.id === id ? { ...row, name } : row)
        : [...current.albums, { id, name }];
      return { ...current, albums };
    });
    setCatalog(updated);
    if (!editingAlbum) { setScope(id); showSheet(null); }
    setEditingAlbum(null); setAlbumName(''); setConfirmDelete(false);
  });

  const deleteAlbum = () => void run('正在移除相簿…', async () => {
    setCatalog(await changeSiteImageCatalog((current) => ({
      albums: current.albums.filter((row) => row.id !== editingAlbum),
      photos: current.photos.map((photo) => photo.albumId === editingAlbum ? { ...photo, albumId: null } : photo),
    })));
    if (scope === editingAlbum) setScope(allAlbums);
    setAlbumName(''); setEditingAlbum(null); setConfirmDelete(false);
  });

  const saveDetails = () => {
    if (!draft) return;
    void run('正在儲存照片資訊…', async () => {
      const { id, name, date, location, tags, albumId } = draft;
      if (!name.trim()) throw new Error('請輸入照片名稱。');
      if (date.trim() && !isSiteImageDate(date.trim())) throw new Error('請輸入有效日期，例如 2026-12-01。');
      setCatalog(await changeSiteImageCatalog((current) => ({
        ...current, photos: current.photos.map((photo) => photo.id === id ? {
          ...photo, name: name.trim(), date: date.trim(), location: location.trim(), tags: tags.trim(), albumId,
        } : photo),
      })));
      showSheet('photo');
    });
  };

  const openPhotoEditor = () => {
    if (!active) return;
    void run('正在讀取編輯底圖…', async () => {
      const stored = active.phone ? null : await getImageEditorState(active.id);
      const baseUri = stored?.baseUri ?? await openGalleryImage(active);
      try {
        // The catalog can contain thumbnail dimensions. Read the actual source before cropping.
        const { width, height } = await new Promise<{ width: number; height: number }>((resolve, reject) =>
          NativeImage.getSize(baseUri, (w, h) => resolve({ width: w, height: h }), reject));
        setEditor({ photo: active, state: { baseUri, width, height, annotations: stored?.annotations ?? [] } });
      } catch {
        releaseImageAsset(baseUri);
        throw new Error('無法開啟原圖，請檢查照片是否可讀取。');
      }
    });
  };

  const savePhotoCopy = async (result: PhotoEditorResult) => {
    if (!editor) return;
    const { catalog: next, full } = await saveEditedSiteImage(editor.photo, result, maxPhotos);
    if (full) {
      showProUpsell('photos');
      return;
    }
    setCatalog(next);
    if (editor.photo.phone) changeScope(allAlbums);
    else setRanking(null);
    setActiveId(next.photos[0].id);
    setEditor(null);
    setNotice('已另存到資料庫，原照未變更。可再點「編輯照片」調整標記。');
  };

  /** 用資料庫裡的一張照片當作搜尋照片（照片詳情的「找相似照片」或長按照片） */
  const searchFrom = (photo: GalleryImage) => {
    if (!imageSearchAvailable) return;
    void run('正在讀取搜尋照片…', async () => {
      const uri = await openGalleryImage(photo, true);
      const size = photo.phone ? await NativeImage.getSize(uri).catch(() => photo) : photo;
      showSheet('search'); setQuery({ uri, id: photo.id, width: size.width, height: size.height }); setSelecting(false); setRegion(null);
    });
  };
  const openLibrarySearch = () => { if (active) searchFrom(active); };

  const openMove = (targets: GalleryImage[]) => {
    if (!targets.length) return;
    setMoveTargets(targets);
    setAlbumName('');
    showSheet('move');
  };

  /** 移到相簿：資料庫照片直接換相簿；iPhone 相簿的照片先存一份到資料庫再放進去（原照不動） */
  const movePhotos = (albumId: string | null, newAlbumName?: string) => void run('正在移動照片…', async () => {
    const targets = moveTargets;
    if (!targets.length) return;
    let target = albumId;
    let targetName = albumId === null ? '未分類' : albumTitle(albumId);
    if (newAlbumName !== undefined) {
      const name = newAlbumName.trim();
      if (!name) throw new Error('請輸入相簿名稱。');
      if (name === '全部照片' || name === '未分類') throw new Error('請使用自訂的相簿名稱。');
      const id = makeSiteImageId();
      let existing: string | undefined;
      setCatalog(await changeSiteImageCatalog((current) => {
        existing = current.albums.find((row) => normalize(row.name) === normalize(name))?.id;
        return existing ? current : { ...current, albums: [...current.albums, { id, name }] };
      }));
      target = existing ?? id;
      targetName = name;
    }
    const phone = targets.filter((photo): photo is PhoneImage => !!photo.phone);
    let copied = 0;
    let failed = 0;
    let full = 0;
    for (const [index, photo] of phone.entries()) {
      setBusy(`正在存入 iPhone 照片 ${index + 1} / ${phone.length}…`);
      let uri: string | undefined;
      try {
        uri = await openGalleryImage(photo);
        const result = await importSiteImage({
          source: { uri, width: photo.width, height: photo.height }, name: photo.name, date: photo.date, tags: '', location: '',
          albumId: target, sourcePhoneAssetId: photo.phone.assetId, maxPhotos,
        });
        if (result.added) copied++;
        else if (result.full) full++;
      } catch {
        failed++;
      } finally {
        if (uri) releaseImageAsset(uri);
      }
    }
    const local = new Set(targets.filter((photo) => !photo.phone).map((photo) => photo.id));
    const assets = new Set(phone.map((photo) => photo.phone.assetId));
    setCatalog(await changeSiteImageCatalog((current) => ({
      ...current, photos: current.photos.map((photo) => local.has(photo.id) ||
        (!!photo.sourcePhoneAssetId && assets.has(photo.sourcePhoneAssetId)) ? { ...photo, albumId: target } : photo),
    })));
    setSelection(null);
    setMoveTargets([]);
    setAlbumName('');
    showSheet(null);
    setNotice(`已把 ${targets.length - failed - full} 張照片移到「${targetName}」${copied ? `，其中 ${copied} 張 iPhone 照片已存一份到資料庫` : ''}${full ? `，${full} 張超過免費版上限沒有存入` : ''}${failed ? `，${failed} 張無法讀取` : ''}。`);
    if (full) showProUpsell('photos');
  });

  /** 建立 PDF：沒有選照片時用目前顯示的照片 */
  const openPdf = (targets: GalleryImage[], selected: boolean) => {
    if (!targets.length) return;
    // 免費版每月 3 份；用完了顯示說明，不打開設定
    void pdfAllowed().then((ok) => { if (ok) setupPdf(targets, selected); });
  };
  const setupPdf = (targets: GalleryImage[], selected: boolean) => {
    setPdfPhotos({ photos: targets, selected });
    setPdfCaptionsAll(false);
    setPdfTitle(ranking ? '相似照片' : scope === allAlbums ? '工地照片' : albumTitle(scope));
    showSheet('pdf');
  };
  /** 建立 PDF 裡的「自己挑選照片」：挑好按「完成」就回到建立 PDF，標題和版面都保留 */
  const startPdfPick = () => {
    showSheet(null);
    setSelection(new Set(pdfPhotos.selected ? pdfPhotos.photos.map((photo) => photo.id) : []));
    setPickingPdf(true);
  };
  const finishPdfPick = () => {
    if (!selectedPhotos.length) {
      setNotice('請先點照片，選擇要放進 PDF 的照片。');
      return;
    }
    setPdfPhotos({ photos: selectedPhotos, selected: true });
    setSelection(null);
    showSheet('pdf');
  };
  const cancelPdfPick = () => {
    setSelection(null);
    showSheet('pdf');
  };
  const changePdfLayout = (change: Partial<PdfLayout>) => setPdfLayout((current) => {
    const next = { ...current, ...change };
    AsyncStorage.setItem(pdfLayoutKey, JSON.stringify(next)).catch(() => {});
    return next;
  });
  const pdfCaptionOf = (photo: GalleryImage) => pdfCaptions[photo.id] ?? photoPdfCaption(photo);
  const makePdf = () => {
    const targets = pdfPhotos.photos.slice(0, PHOTO_PDF_MAX_PHOTOS);
    if (!targets.length) return;
    const selected = pdfPhotos.selected;
    const captions = Object.fromEntries(targets.map((photo) => [photo.id, pdfCaptionOf(photo).trim()]));
    showSheet(null);
    void run('正在準備照片…', async () => {
      if (!(await pdfAllowed())) return;
      const message = await exportPhotoPdf({
        photos: targets, title: pdfTitle, ...pdfLayout, captions,
        progress: (done, total) => setBusy(done < total ? `正在準備照片 ${done} / ${total}…` : '正在排版 PDF…'),
      });
      await recordPdf();
      if (selected) setSelection(null);
      setNotice(message);
    });
  };

  const sharePhotos = (targets: GalleryImage[]) => void run('正在準備分享…', async () => {
    const result = await shareGalleryImages(targets, (done) => setBusy(`正在準備分享 ${done} / ${targets.length}…`));
    setNotice(result.failed ? `${result.failed} 張照片無法讀取。` :
      result.completed ? '已完成分享。' : '');
  });

  const retainPhotos = (targets: PhoneImage[]) => void run('正在儲存照片…', async () => {
    let added = 0;
    let existing = 0;
    let failed = 0;
    let full = 0;
    for (const [index, photo] of targets.entries()) {
      setBusy(`正在儲存照片 ${index + 1} / ${targets.length}…`);
      let uri: string | undefined;
      try {
        uri = await openGalleryImage(photo);
        const albumId = scope && photo.phone.albumIds.includes(scope) ? scope : photo.albumId;
        const result = await importSiteImage({
          source: { uri, width: photo.width, height: photo.height },
          name: photo.name, date: photo.date, tags: '', location: '',
          projectAlbum: albumId && albumId !== phoneLibraryScope ? albumsById.get(albumId) : undefined, sourcePhoneAssetId: photo.phone.assetId,
          maxPhotos,
        });
        setCatalog(result.catalog);
        if (result.added) added++;
        else if (result.full) full++;
        else existing++;
      } catch {
        failed++;
      } finally {
        if (uri) releaseImageAsset(uri);
      }
    }
    if (added || existing) {
      setSelection(null);
      if (scope === allAlbums) setRanking(null);
    }
    setNotice(`已存入 ${added} 張${existing ? `，${existing} 張已在資料庫` : ''}${full ? `，${full} 張超過免費版上限沒有存入` : ''}${failed ? `，${failed} 張無法讀取` : ''}。`);
    if (full) showProUpsell('photos');
  });

  const confirmRemoval = (targets: GalleryImage[]) => {
    setRemovalTargets(targets);
    showSheet('remove');
  };

  const deletePhotos = (fromPhone: boolean) => void run('正在刪除照片…', async () => {
    const targets = removalTargets.filter((photo) => !!photo.phone === fromPhone);
    const ids = new Set(targets.map((photo) => photo.id));
    if (!ids.size) return;
    let message: string;
    if (fromPhone) {
      const assetIds = targets.flatMap((photo) => photo.phone ? [photo.phone.assetId] : []);
      await deletePhonePhotos(assetIds);
      const libraryIds = targets.some((photo) => photo.phone?.albumIds.includes(phoneLibraryScope))
        ? await changePhoneLibrarySelection(assetIds, 'remove').catch(() => null) : null;
      setPhoneAlbums((current) => ({ ...current, libraryIds: libraryIds ?? current.libraryIds,
        photos: current.photos.filter((photo) => !ids.has(photo.id)) }));
      if (libraryIds?.length === 0 && scope === phoneLibraryScope) changeScope(allAlbums);
      clearPhoneImageIndex();
      setIndexState('idle');
      message = `已從 iPhone 照片刪除 ${ids.size} 張原照。`;
    } else {
      const { catalog: next, removed, cleanupFailed } = await deleteSiteImages([...ids]);
      setCatalog(next);
      message = `已刪除 ${removed} 張資料庫照片。${cleanupFailed ? '部分本機檔案未能清理。' : ''}`;
    }
    setSelection((current) => {
      if (!current) return null;
      const remaining = new Set([...current].filter((id) => !ids.has(id)));
      return remaining.size ? remaining : null;
    });
    showSheet(null);
    setNotice(message);
  });

  const feedback = !!(busy || notice) && (
    <View style={styles.status}>
      {!!busy && <ActivityIndicator size="small" color={AppTheme.accentSoft} />}
      <Text accessibilityLiveRegion="polite" style={styles.statusText}>{busy || notice}</Text>
    </View>
  );
  const selectedPhonePhotos = selectedPhotos.filter((photo): photo is PhoneImage => !!photo.phone);
  const phoneRemovalCount = removalTargets.filter((photo) => !!photo.phone).length;
  const batchRemovalCount = removalTargets.filter((photo) => photo.phone?.albumIds.includes(phoneLibraryScope)).length;
  const localRemovalCount = removalTargets.length - phoneRemovalCount;
  const title = sheet === 'add' ? '新增' : sheet === 'albums' ? '管理相簿' : sheet === 'phoneAlbums' ? '指定 iPhone 相簿' : sheet === 'filters' ? '篩選照片' :
    sheet === 'edit' ? '編輯照片資訊' : sheet === 'search' ? '以圖搜圖' : sheet === 'import' ? '匯入照片' :
    sheet === 'remove' ? '刪除照片' : sheet === 'move' ? '移到相簿' : sheet === 'pdf' ? '建立 PDF' : sheet === 'photo' ? '照片詳情' : '';
  const searchBlocked = !imageSearchAvailable || !eligiblePhotos.length || !!busy;
  const filtered = !!keyword.trim() || !!month;
  const pdfPages = photoPdfPageCount(Math.min(pdfPhotos.photos.length, PHOTO_PDF_MAX_PHOTOS), pdfLayout.perPage);
  const previewColumns = densityPreview?.columns ?? columns;
  const previewStart = densityPreview ? Math.floor(densityPreview.index / previewColumns) * previewColumns : 0;
  const previewTile = Math.min(96, (Math.min(galleryWidth - 64, 248) - (previewColumns - 1) * 4) / previewColumns);

  return (
    <IosScreen>
      <IosNavBar title={pickingPdf ? '挑選 PDF 照片' : selection ? `已選取 ${selectedPhotos.length} 張` : '工地影像資料庫'}
        subtitle={pickingPdf ? `已選 ${selectedPhotos.length} 張` : selection || !ready ? undefined : `${ranking ? '相似照片' : scope === allAlbums ? '所有照片' : albumTitle(scope)} · ${photos.length} 張`}
        showHome={!selection}
        leftExtra={pickingPdf ? <IosNavTextButton label="取消" disabled={!!busy} onPress={cancelPdfPick} /> : undefined}
        right={selection ? <IosNavTextButton label="完成" bold disabled={!!busy}
          onPress={pickingPdf ? finishPdfPick : () => setSelection(null)} />
          : <View style={styles.navActions}>
            <IosNavIconButton accessibilityLabel="新增" disabled={!!busy} onPress={() => showSheet('add')}>
              <Ionicons name="add" size={30} color={AppTheme.accent} />
            </IosNavIconButton>
            <IosNavTextButton label="選取" disabled={!!busy || !photos.length} onPress={() => {
              Keyboard.dismiss();
              setSelection(new Set());
            }} />
          </View>} />
      <View style={styles.galleryViewport}>
      <Animated.View style={[styles.list, densityMotion]}>
      <GestureDetector gesture={galleryGesture} touchAction="pan-y">
      <FlatList ref={galleryList} key={columns} data={photos} numColumns={columns} keyExtractor={(item) => item.id}
        extraData={selection} scrollEventThrottle={16}
        onLayout={event => { galleryViewport.current = event.nativeEvent.layout.height; }}
        onScroll={event => { galleryOffset.current = event.nativeEvent.contentOffset.y; }}
        onContentSizeChange={(_, height) => {
          const pending = galleryAnchor.current;
          if (!pending || pending.columns !== columns) return;
          const { anchor } = pending;
          galleryAnchor.current = null;
          const target = galleryOffsetForAnchor(anchor, columns, tileHeight + tileGap, galleryHeader.current + galleryTopPadding);
          const offset = Math.max(0, Math.min(target, height - galleryViewport.current));
          const list = galleryList.current;
          requestAnimationFrame(() => {
            if (!list || list !== galleryList.current) return;
            list.scrollToOffset({ offset, animated: false });
            galleryOffset.current = offset;
          });
        }}
        style={styles.list} contentContainerStyle={[styles.listBody, { maxWidth: galleryWidth, paddingBottom: 12 }]}
        columnWrapperStyle={columns > 1 ? { gap: tileGap, marginBottom: tileGap } : undefined} keyboardShouldPersistTaps="handled"
        ListHeaderComponent={<View onLayout={event => { galleryHeader.current = event.nativeEvent.layout.height; }}>
          {selection ? <View style={styles.header}>
          {!sheet && feedback}
          <View style={styles.resultBar}>
            <Text style={[styles.hint, styles.resultText]}>{pickingPdf ? '點照片選擇要放進 PDF 的照片，選好按「完成」。' : '點照片可選取或取消'}</Text>
            <Action label={photos.length > 0 && selectedPhotos.length === photos.length ? '取消全選' : '全選'}
              disabled={!photos.length || !!busy} onPress={() => setSelection(new Set(selectedPhotos.length === photos.length ? [] : photos.map((photo) => photo.id)))} />
          </View>
        </View> : (
          <View style={styles.header}>
            <View style={styles.albumRow}>
              <Pressable accessibilityRole="button" accessibilityLabel={searchOpen ? '收起搜尋' : '搜尋與篩選'}
                aria-expanded={searchOpen} disabled={!!busy}
                style={({ pressed }) => [styles.chip, styles.iconChip, (searchOpen || filtered) && styles.chipActive, pressed && styles.pressed]}
                onPress={() => { if (searchOpen) Keyboard.dismiss(); setSearchOpen(!searchOpen); }}>
                <Ionicons name={searchOpen ? 'chevron-up' : 'search'} size={18} color={AppTheme.accentSoft} />
              </Pressable>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.albumScroll}
                contentContainerStyle={styles.albumChips} keyboardShouldPersistTaps="handled">
                {[{ id: allAlbums, name: '全部照片' }, { id: null, name: '未分類' }, ...catalog.albums, ...phoneChips].map((album) => (
                  <Pressable key={album.id ?? 'uncategorized'} accessibilityRole="button" aria-pressed={scope === album.id} disabled={!!busy}
                    accessibilityLabel={album.id?.startsWith(phoneAlbumPrefix) ? 'iPhone 相簿 ' + album.name : album.name}
                    style={[styles.chip, scope === album.id && styles.chipActive]} onPress={() => changeScope(album.id)}>
                    {(album.id === phoneLibraryScope || album.id?.startsWith(phoneAlbumPrefix)) &&
                      <Ionicons name="phone-portrait-outline" size={13} color={AppTheme.accentSoft} />}
                    <Text numberOfLines={1} style={styles.chipText}>{album.name}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            </View>
            {searchOpen ? <View style={styles.searchRow}>
              <Ionicons name="search" size={19} color={AppTheme.accentSoft} />
              <TextInput accessibilityLabel="搜尋照片" autoFocus={!keyword} value={keyword} onChangeText={setKeyword} editable={!busy}
                style={styles.searchInput} returnKeyType="search" onSubmitEditing={() => Keyboard.dismiss()}
                placeholder="搜尋名稱、樓層、標籤…" placeholderTextColor={AppTheme.textMuted} />
              {!!keyword && <Pressable onPress={() => setKeyword('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="清除關鍵字">
                <Ionicons name="close-circle-outline" size={21} color={AppTheme.textMuted} />
              </Pressable>}
              <Action label={month ? '月份 ' + month : '篩選'} icon="options-outline" disabled={!!busy}
                onPress={() => { setDraftMonth(month); showSheet('filters'); }} />
            </View> : filtered && <View style={styles.filterLine}>
              <Ionicons name="funnel-outline" size={15} color={AppTheme.accentSoft} />
              <Text style={[styles.hint, styles.resultText]} numberOfLines={1}>
                篩選中：{[keyword.trim() && `「${keyword.trim()}」`, month && '月份 ' + month].filter(Boolean).join('、')}
              </Text>
              <Action label="清除篩選" disabled={!!busy} onPress={() => { setKeyword(''); setMonth(''); }} />
            </View>}
            {!!batchPhotos.length && (indexState !== 'ready' || scope === phoneLibraryScope) && <View style={styles.row}>
              <Text style={styles.hint}>批次照片 {batchPhotos.length} 張{indexState === 'ready' ? ' · 索引完成' : ''}</Text>
              {indexState === 'running' ? <Action label="暫停索引" icon="pause-outline" onPress={() => indexAbort.current?.abort()} />
                : indexState !== 'ready' && <Action label={indexState === 'paused' ? '繼續建立索引' : '建立／繼續索引'}
                  disabled={!!busy} icon="play-outline" onPress={() => startBatchIndex(batchPhotos)} />}
            </View>}
            {!!phoneAlbums.libraryIds.length && !hasFullPhotoAccess(phoneAlbums.permission) &&
              <Text style={styles.hint}>批次照片需要完整相片取用權限。</Text>}
            {!!phoneAlbums.failedAlbums && <Text style={styles.hint}>{phoneAlbums.failedAlbums} 個指定相簿未能讀取。</Text>}
            {phoneAlbums.failedLibrary && <Action label="重新讀取批次照片" disabled={!!busy} onPress={() => void refreshPhoneAlbums()} />}
            {!sheet && feedback}
            {!ready && !!notice && <Action label="重新載入" onPress={load} />}
            {ranking ? (
              <View style={styles.resultBar}>
                <View style={styles.resultText}>
                  <Text style={styles.label}>{ranking.scope === 'crop' ? '局部相似結果' : '整張相似結果'} · {photos.length} 張</Text>
                  <Text style={styles.hint}>
                    {Platform.OS === 'web' ? '瀏覽器外觀比對' : '按外觀相似程度排序'}
                    {ranking.skipped ? ` · ${ranking.skipped} 張未能比對` : ''}
                  </Text>
                </View>
                <Action label="清除圖搜" onPress={() => setRanking(null)} />
              </View>
            ) : null}
            {density === null && photos.length > 1 && Platform.OS !== 'web' &&
              <Text style={styles.hint}>兩指捏合可以調整每排張數（1–{maxGalleryColumns} 張）。</Text>}
          </View>
        )}</View>}
        ListEmptyComponent={ready ? (
          <AppEmptyState icon="images-outline"
            title={ranking || catalog.photos.length || phoneChips.length ? '沒有符合條件的照片' : '還沒有工地照片'}
            message={ranking || catalog.photos.length || phoneChips.length ? '可調整相簿、關鍵字或日期篩選。' : '按右上角「＋」加入照片，就能用以圖搜圖找出相似的工地照片。'} />
        ) : !notice ? <ActivityIndicator color={AppTheme.accentSoft} /> : null}
        renderItem={({ item }) => {
          const checked = selection?.has(item.id) ?? false;
          return <Pressable accessibilityRole={selection ? 'checkbox' : 'button'}
            accessibilityState={selection ? { checked } : undefined}
            accessibilityLabel={selection ? item.name : '開啟照片 ' + item.name}
            accessibilityHint={selection || !imageSearchAvailable ? undefined : '長按可找相似照片'}
            disabled={!!busy}
            onPress={() => {
              if (pinchAnchor.current || Date.now() - lastPinchEnd.current < 260) return;
              if (selection) togglePhoto(item.id);
              else { setActiveId(item.id); showSheet('photo'); }
            }}
            delayLongPress={450}
            onLongPress={selection || !imageSearchAvailable ? undefined : () => {
              if (pinchAnchor.current || Date.now() - lastPinchEnd.current < 260) return;
              setActiveId(item.id);
              searchFrom(item);
            }}
            style={({ pressed }) => [styles.tile, { width: tile, borderRadius: columns >= 7 ? 2 : columns >= 4 ? 4 : 8,
              marginBottom: columns === 1 ? tileGap : 0 }, checked && styles.tileSelected, pressed && styles.pressed]}>
            <View style={[styles.tilePhoto, { height: tileHeight }]}>
              <GalleryPhoto key={item.phone?.revision} photo={item} thumbnail />
              {selection && <View style={[styles.selectBadge, columns >= 4 && styles.selectBadgeCompact,
                columns >= 7 && styles.selectBadgeTiny, checked && styles.selectBadgeOn]}>
                {checked && <Ionicons name="checkmark" size={columns >= 7 ? 10 : columns >= 4 ? 14 : 19} color={AppTheme.textOnPrimary} />}
              </View>}
            </View>
          </Pressable>;
        }}
      />
      </GestureDetector>
      </Animated.View>
      {densityPreview && <Animated.View pointerEvents="none" style={styles.densityPreview}
        entering={densityPreviewIn} exiting={densityPreviewOut}>
        <Text style={styles.densityPreviewText}>
          {previewColumns === columns ? `目前每排 ${columns} 張` : `放開後每排 ${previewColumns} 張`}
        </Text>
        <View style={styles.densityPreviewRow} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {galleryColumns.slice(0, previewColumns).map((slot) => {
            const photo = photos[previewStart + slot - 1];
            return <Animated.View key={slot} layout={densityTileTransition}
              style={[styles.densityPreviewTile, { width: previewTile, height: previewTile }]}>
              {photo && <GalleryPhoto key={photo.id} photo={photo} thumbnail />}
            </Animated.View>;
          })}
        </View>
      </Animated.View>}
      </View>
      {!selection && <View style={[styles.searchDock, { paddingBottom: bottom }]}>
        <View style={styles.searchDockInner}>
          <View style={styles.dockLabel}>
            <Text style={styles.dockTitle}>以圖搜圖</Text>
            <Text style={styles.dockHint} numberOfLines={1}>{!imageSearchAvailable ? '這個版本不支援'
              : !eligiblePhotos.length ? '先加入照片' : '長按照片也能找'}</Text>
          </View>
          {Platform.OS !== 'web' && <Action label="拍照搜尋" icon="camera" primary grow disabled={searchBlocked}
            onPress={() => pickPhotos('search', true)} />}
          <Action label="選照片搜尋" icon="images" primary={Platform.OS === 'web'} grow disabled={searchBlocked}
            onPress={() => pickPhotos('search')} />
        </View>
      </View>}
      {selection && pickingPdf && <View style={[styles.searchDock, { paddingBottom: bottom }]}>
        <View style={styles.searchDockInner}>
          <Action label={selectedPhotos.length ? `用這 ${selectedPhotos.length} 張建立 PDF` : '先點照片選擇'} icon="document-text" primary grow
            disabled={!selectedPhotos.length || !!busy} onPress={finishPdfPick} />
        </View>
      </View>}
      {selection && !pickingPdf && <View style={[styles.selectionBar, { paddingBottom: bottom }]}>
        {imageSharingAvailable && <Action label="分享" icon="share-outline" disabled={!selectedPhotos.length || !!busy} onPress={() => sharePhotos(selectedPhotos)} />}
        {!!selectedPhonePhotos.length && <Action label="存入資料庫" icon="save-outline" disabled={!!busy} onPress={() => retainPhotos(selectedPhonePhotos)} />}
        <Action label="移到相簿" icon="folder-open-outline" disabled={!selectedPhotos.length || !!busy} onPress={() => openMove(selectedPhotos)} />
        <Action label="建立 PDF" icon="document-text-outline" disabled={!selectedPhotos.length || !!busy} onPress={() => openPdf(selectedPhotos, true)} />
        <Action label="刪除" icon="trash-outline" danger disabled={!selectedPhotos.length || !!busy} onPress={() => confirmRemoval(selectedPhotos)} />
      </View>}
      {sheet === 'phoneBatch' && <PhoneLibraryBatchSheet linkedCount={phoneAlbums.libraryIds.length}
        onClose={dismissSheet} onCommit={commitLibraryBatch} onClear={clearLibraryBatch} />}
      <Modal visible={sheet !== null && sheet !== 'phoneBatch'} transparent animationType="fade" onRequestClose={dismissSheet}>
        <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={[styles.sheet, { paddingBottom: Math.min(bottom, 26) }]} accessibilityViewIsModal>
            <View style={styles.sheetHeader}>
              <Text accessibilityRole="header" style={styles.title}>{title}</Text>
              <Action label="關閉" disabled={!!busy} onPress={dismissSheet} />
            </View>
            <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
              {feedback}
              {sheet === 'add' && (
                <>
                  <Text style={styles.menuSection}>加入照片</Text>
                  <MenuRow icon="images-outline" title="從手機相簿挑選" detail="可以一次選很多張，存進資料庫"
                    disabled={!ready} onPress={() => afterSheet(() => pickPhotos('import'))} />
                  {Platform.OS !== 'web' && <MenuRow icon="camera-outline" title="拍照存入" detail="拍一張馬上存進資料庫"
                    disabled={!ready} onPress={() => afterSheet(() => pickPhotos('import', true))} />}
                  {linkedPhoneImagesAvailable && <>
                    <MenuRow icon="albums-outline" title="圖庫批次加入" detail="把 iPhone 圖庫的照片一次加入搜尋範圍"
                      onPress={() => afterSheet(() => showSheet('phoneBatch'))} />
                    <MenuRow icon="folder-open-outline" title="指定 iPhone 相簿" detail="選幾個 iPhone 相簿，直接在這裡瀏覽和搜尋"
                      onPress={openPhoneSettings} />
                  </>}
                  <Text style={styles.menuSection}>整理與輸出</Text>
                  <MenuRow icon="document-text-outline" title="建立 PDF"
                    detail={photos.length ? `把目前顯示的 ${photos.length} 張照片排成 A4 PDF；也可以先「選取」照片再建立` : '還沒有照片可以做成 PDF'}
                    disabled={!photos.length} onPress={() => openPdf(photos, false)} />
                  <MenuRow icon="folder-outline" title="相簿管理" detail="新增、改名或刪除資料庫的相簿"
                    disabled={!ready} onPress={() => { setAlbumName(''); setEditingAlbum(null); showSheet('albums'); }} />
                </>
              )}
              {sheet === 'import' && (
                <>
                  <Text style={styles.label}>已選 {importAssets.length} 張照片</Text>
                  <Text style={styles.hint}>選填的樓層、標籤或日期會套用到這次匯入的所有照片。</Text>
                  <Text style={styles.label}>存入相簿</Text>
                  <View style={styles.row}>
                    {[{ id: null, name: '未分類' }, ...catalog.albums].map((album) => (
                      <Pressable key={album.id ?? 'uncategorized'} accessibilityRole="button" aria-pressed={batch.albumId === album.id}
                        disabled={!!busy} style={[styles.chip, batch.albumId === album.id && styles.chipActive]}
                        onPress={() => setBatch({ ...batch, albumId: album.id })}>
                        <Text style={styles.chipText}>{album.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Field label="共同棟別／樓層" value={batch.location} onChange={(location) => setBatch({ ...batch, location })} placeholder="例如 C1-33F" maxLength={60} />
                  <Field label="共同標籤" value={batch.tags} onChange={(tags) => setBatch({ ...batch, tags })} placeholder="例如 預埋件、複查" maxLength={180} />
                  <Field label="共同日期" value={batch.date} onChange={(date) => setBatch({ ...batch, date })} placeholder="留空時使用照片的拍攝資訊" maxLength={10} />
                  <Action label={`匯入 ${importAssets.length} 張照片`} primary disabled={!!busy} onPress={finishImport} />
                </>
              )}
              {sheet === 'albums' && (
                <>
                  <Field label="相簿名稱" value={albumName} onChange={setAlbumName} placeholder="例如 C1 帷幕工程" maxLength={40} />
                  <View style={styles.row}>
                    <Action primary label={editingAlbum ? '儲存名稱' : '建立相簿'} disabled={!albumName.trim() || !!busy} onPress={saveAlbum} />
                    {editingAlbum && <Action label="取消編輯" disabled={!!busy}
                      onPress={() => { setEditingAlbum(null); setAlbumName(''); setConfirmDelete(false); }} />}
                  </View>
                  {confirmDelete && editingAlbum && (
                    <View style={styles.confirm}>
                      <Text style={styles.label}>移除相簿後，裡面的照片會移到「未分類」。</Text>
                      <Action label="確認移除相簿" danger disabled={!!busy} onPress={deleteAlbum} />
                    </View>
                  )}
                  {catalog.albums.map((album) => (
                    <View key={album.id} style={styles.resultBar}>
                      <View style={styles.resultText}>
                        <Text style={styles.label}>{album.name}</Text>
                        <Text style={styles.hint}>{catalog.photos.filter((photo) => photo.albumId === album.id).length} 張照片</Text>
                      </View>
                      <Action label={'編輯 ' + album.name} disabled={!!busy}
                        onPress={() => { setEditingAlbum(album.id); setAlbumName(album.name); setConfirmDelete(false); }} />
                      <Action label="移除" danger disabled={!!busy}
                        onPress={() => { setEditingAlbum(album.id); setAlbumName(album.name); setConfirmDelete(true); }} />
                    </View>
                  ))}
                </>
              )}
              {sheet === 'phoneAlbums' && (
                <>
                  <Text style={styles.hint}>iPhone 圖庫中，只有勾選的相簿會納入搜尋。影像比對在手機上執行。</Text>
                  {hasFullPhotoAccess(phoneAlbums.permission) ? (
                    <>
                      {phoneAlbums.albums.length ? <Text style={styles.label}>要加入搜尋的相簿</Text> :
                        <Text style={styles.label}>找不到自訂相簿，可在 iPhone「照片」App 建立工地相簿。</Text>}
                      {phoneAlbums.albums.map((album) => {
                        const checked = phoneAlbumDraft.includes(album.id);
                        return (
                          <Pressable key={album.id} accessibilityRole="checkbox" accessibilityState={{ checked }}
                            disabled={!!busy} onPress={() => setPhoneAlbumDraft((current) => checked
                              ? current.filter((id) => id !== album.id) : [...current, album.id])}
                            style={[styles.resultBar, styles.albumOption, checked && styles.chipActive]}>
                            <View style={styles.resultText}>
                              <Text style={styles.label}>{album.title}</Text>
                              {!!album.folderName && <Text style={styles.hint}>{album.folderName}</Text>}
                            </View>
                            <Ionicons name={checked ? 'checkbox' : 'square-outline'} size={23} color={AppTheme.accentSoft} />
                          </Pressable>
                        );
                      })}
                      {phoneAlbumDraft.some((id) => !phoneAlbums.albums.some((album) => album.id === id)) &&
                        <Action label="移除找不到的相簿" disabled={!!busy}
                          onPress={() => setPhoneAlbumDraft((current) => current.filter((id) => phoneAlbums.albums.some((album) => album.id === id)))} />}
                      <Action label="儲存搜尋範圍" icon="checkmark-outline" primary disabled={!!busy} onPress={savePhoneSettings} />
                    </>
                  ) : (
                    <>
                      <Text style={styles.label}>顯示 iPhone 相簿需要完整相片取用權限</Text>
                      <Text style={styles.hint}>也可用【加入照片】手動挑選工地照片。</Text>
                      <View style={styles.row}>
                        {phoneAlbums.permission?.status === 'undetermined' && <Action label="允許取用相片" primary disabled={!!busy}
                          onPress={requestPhoneAccess} />}
                        {phoneAlbums.permission?.status !== 'undetermined' && <Action label="開啟 iPhone 設定" primary disabled={!!busy}
                          onPress={() => { void Linking.openSettings().catch(() => setNotice('請手動開啟 iPhone 設定，找到此 App 的相片權限。')); }} />}
                        <Action label="重新整理" disabled={!!busy} onPress={() => void refreshPhoneAlbums()} />
                      </View>
                      {!!phoneAlbums.selectedIds.length && <Action label="清除已指定的相簿" disabled={!!busy}
                        onPress={() => void run('正在清除搜尋範圍…', async () => {
                          clearPhoneImageIndex();
                          await savePhoneAlbumSelection([]);
                          setPhoneAlbums((current) => ({ ...current, selectedIds: [] }));
                          setPhoneAlbumDraft([]); changeScope(allAlbums);
                          setNotice('已清除 iPhone 相簿的搜尋範圍。');
                        })} />}
                    </>
                  )}
                </>
              )}
              {sheet === 'filters' && (
                <>
                  <Field label="照片月份" value={draftMonth} onChange={setDraftMonth} placeholder="YYYY-MM，例如 2026-11" maxLength={7} />
                  <View style={styles.row}>
                    <Action label="套用篩選" primary onPress={() => {
                      const next = draftMonth.trim();
                      if (next && (!/^\d{4}-\d{2}$/.test(next) || !isSiteImageDate(next + '-01'))) {
                        setNotice('請輸入有效月份，例如 2026-11。'); return;
                      }
                      setMonth(next); showSheet(null);
                    }} />
                    <Action label="清除月份" onPress={() => { setMonth(''); showSheet(null); }} />
                  </View>
                </>
              )}
              {sheet === 'photo' && active && (
                <>
                  <View style={styles.preview}><GalleryPhoto key={active.id} photo={active} thumbnail={false} /></View>
                  <Text style={styles.title}>{active.name}</Text>
                  <Text style={styles.hint}>{[active.phone ? 'iPhone 相簿' : '', albumTitle(active.albumId), active.location,
                    active.date && '照片日期 ' + active.date].filter(Boolean).join(' · ')}</Text>
                  {!!activeAddedDate && <Text style={styles.hint}>加入日期 {activeAddedDate}</Text>}
                  {!!active.tags && <Text style={styles.hint}>{active.tags}</Text>}
                  <View style={styles.row}>
                    <Action label="編輯照片" icon="brush-outline" onPress={openPhotoEditor} disabled={!!busy} />
                    <Action label="找相似照片" icon="scan-outline" primary onPress={openLibrarySearch} disabled={!imageSearchAvailable || !!busy} />
                    {active.phone ? <Action label="存入資料庫" icon="save-outline" disabled={!!busy}
                      onPress={() => { if (active.phone) retainPhotos([{ ...active, phone: active.phone }]); }} /> : (
                      <>
                        <Action label="加入待辦" icon="checkbox-outline" disabled={!!busy} onPress={() => {
                          showSheet(null); router.navigate({ pathname: '/todo', params: { fromImageId: active.id } });
                        }} />
                        <Action label="用於回報" icon="camera-outline" disabled={!!busy} onPress={() => {
                          showSheet(null); router.navigate({ pathname: '/explore', params: { fromImageId: active.id } });
                        }} />
                      </>
                    )}
                  </View>
                  <View style={styles.row}>
                    {!active.phone && <Action label="編輯資訊" icon="create-outline" onPress={() => { setDraft({ ...active }); showSheet('edit'); }} disabled={!!busy} />}
                    <Action label="移到相簿" icon="folder-open-outline" onPress={() => openMove([active])} disabled={!!busy} />
                    <Action label="刪除照片" icon="trash-outline" danger onPress={() => confirmRemoval([active])} disabled={!!busy} />
                  </View>
                </>
              )}
              {sheet === 'photo' && !active && <Text style={styles.hint}>這張照片目前無法讀取。</Text>}
              {sheet === 'move' && (
                <>
                  <Text style={styles.label}>{moveTargets.length === 1 ? `把「${moveTargets[0].name}」移到：` : `把 ${moveTargets.length} 張照片移到：`}</Text>
                  {moveTargets.some((photo) => !!photo.phone) &&
                    <Text style={styles.hint}>iPhone 相簿的照片會存一份到這個相簿，iPhone 原照不會移動。</Text>}
                  {[{ id: null, name: '未分類' }, ...catalog.albums].map((album) => {
                    const here = moveTargets.every((photo) => !photo.phone && photo.albumId === album.id);
                    const count = catalog.photos.filter((photo) => photo.albumId === album.id).length;
                    return (
                      <Pressable key={album.id ?? 'uncategorized'} accessibilityRole="button" accessibilityLabel={'移到 ' + album.name}
                        accessibilityState={{ disabled: here || !!busy }} disabled={here || !!busy} onPress={() => movePhotos(album.id)}
                        style={({ pressed }) => [styles.resultBar, styles.albumOption, here && styles.moveCurrent, pressed && styles.pressed]}>
                        <Ionicons name={album.id ? 'folder-outline' : 'file-tray-outline'} size={21} color={AppTheme.accentSoft} />
                        <View style={styles.resultText}>
                          <Text style={styles.label}>{album.name}</Text>
                          <Text style={styles.hint}>{here ? '目前就在這個相簿' : `${count} 張照片`}</Text>
                        </View>
                        <Ionicons name={here ? 'checkmark' : 'chevron-forward'} size={19} color={AppTheme.textMuted} />
                      </Pressable>
                    );
                  })}
                  <Field label="或建立新相簿" value={albumName} onChange={setAlbumName} placeholder="例如 C1 帷幕工程" maxLength={40} />
                  <Action label="建立相簿並移入" icon="add-circle-outline" disabled={!albumName.trim() || !!busy} onPress={() => movePhotos(null, albumName)} />
                </>
              )}
              {sheet === 'pdf' && (
                <>
                  <Text style={styles.label}>{pdfPhotos.selected ? `已選取的 ${pdfPhotos.photos.length} 張照片` : `目前顯示的 ${pdfPhotos.photos.length} 張照片`}</Text>
                  {pdfPhotos.photos.length > PHOTO_PDF_MAX_PHOTOS &&
                    <Text style={styles.hint}>一次最多 {PHOTO_PDF_MAX_PHOTOS} 張，會使用前 {PHOTO_PDF_MAX_PHOTOS} 張。</Text>}
                  <Action label={pdfPhotos.selected ? '重新挑選照片' : '改成自己挑選照片'} icon="checkmark-circle-outline"
                    disabled={!!busy} onPress={startPdfPick} />
                  <Field label="PDF 標題（印在每頁上方）" value={pdfTitle} onChange={setPdfTitle} placeholder="例如 C1 帷幕工程 12 月照片" maxLength={60} />
                  <Text style={styles.label}>A4 紙張方向</Text>
                  <View style={styles.row}>
                    {(['portrait', 'landscape'] as const).map((orientation) => (
                      <Pressable key={orientation} accessibilityRole="button" aria-pressed={pdfLayout.orientation === orientation}
                        accessibilityLabel={orientation === 'portrait' ? 'A4 直式' : 'A4 橫式'}
                        disabled={!!busy} onPress={() => changePdfLayout({ orientation })}
                        style={[styles.chip, styles.pdfChoice, pdfLayout.orientation === orientation && styles.chipActive]}>
                        <Ionicons name={orientation === 'portrait' ? 'phone-portrait-outline' : 'phone-landscape-outline'} size={16} color={AppTheme.accentSoft} />
                        <Text style={styles.chipText}>{orientation === 'portrait' ? '直式' : '橫式'}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.label}>每頁張數</Text>
                  <View style={styles.pdfCountRow}>
                    {PHOTO_PDF_PER_PAGE.map((count) => (
                      <Pressable key={count} accessibilityRole="button" accessibilityLabel={`每頁 ${count} 張`} aria-pressed={pdfLayout.perPage === count}
                        disabled={!!busy} onPress={() => changePdfLayout({ perPage: count })}
                        style={[styles.chip, styles.pdfCount, pdfLayout.perPage === count && styles.chipActive]}>
                        <Text style={styles.chipText}>{count}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.label}>照片放法</Text>
                  <View style={styles.row}>
                    {([false, true] as const).map((fill) => (
                      <Pressable key={String(fill)} accessibilityRole="button" aria-pressed={pdfLayout.fill === fill}
                        accessibilityLabel={fill ? '照片填滿格子' : '完整顯示照片'}
                        disabled={!!busy} onPress={() => changePdfLayout({ fill })}
                        style={[styles.chip, styles.pdfChoice, pdfLayout.fill === fill && styles.chipActive]}>
                        <Ionicons name={fill ? 'expand-outline' : 'image-outline'} size={16} color={AppTheme.accentSoft} />
                        <Text style={styles.chipText}>{fill ? '填滿格子' : '完整照片'}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Text style={styles.hint}>{pdfLayout.fill ? '每一格都填滿照片，照片邊緣可能會被裁掉一點。' : '照片完整不裁切，形狀和格子不同時兩側會留白。'}</Text>
                  <PdfLayoutPreview orientation={pdfLayout.orientation} perPage={pdfLayout.perPage} />
                  <Text style={[styles.hint, styles.center]}>A4 {pdfLayout.orientation === 'portrait' ? '直式' : '橫式'} · 每頁 {pdfLayout.perPage} 張 · 共 {pdfPages} 頁</Text>
                  <View style={styles.captionHead}>
                    <View style={styles.resultText}>
                      <Text style={styles.label}>照片說明</Text>
                      <Text style={styles.hint}>印在每張照片下方，留空就不印。</Text>
                    </View>
                  </View>
                  <View style={styles.row}>
                    <Action label="清空全部說明" icon="close-circle-outline" disabled={!!busy}
                      onPress={() => setPdfCaptions(Object.fromEntries(pdfPhotos.photos.map((photo) => [photo.id, ''])))} />
                    <Action label="自動填入照片資訊" icon="refresh-outline" disabled={!!busy} onPress={() => setPdfCaptions({})} />
                  </View>
                  {pdfPhotos.photos.slice(0, pdfCaptionsAll ? PHOTO_PDF_MAX_PHOTOS : pdfCaptionPreview).map((photo, index) => {
                    const caption = pdfCaptionOf(photo);
                    const setCaption = (text: string) => setPdfCaptions((current) => ({ ...current, [photo.id]: text }));
                    return <View key={photo.id} style={styles.captionRow}>
                      <View style={styles.captionThumb}><GalleryPhoto photo={photo} thumbnail /></View>
                      <Text style={styles.captionIndex}>{index + 1}</Text>
                      <TextInput accessibilityLabel={`第 ${index + 1} 張照片的說明`} value={caption} onChangeText={setCaption}
                        editable={!busy} style={[styles.input, styles.captionInput]} maxLength={80}
                        placeholder="不印說明" placeholderTextColor={AppTheme.textMuted} />
                      <Pressable accessibilityRole="button" accessibilityLabel={`快速輸入第 ${index + 1} 張照片的說明`} disabled={!!busy}
                        hitSlop={4} style={({ pressed }) => [styles.captionQuick, pressed && styles.pressed]}
                        onPress={() => { Keyboard.dismiss(); captionQuickFill.open({ label: `第 ${index + 1} 張照片說明`, value: caption, apply: setCaption }); }}>
                        <Ionicons name="flash" size={20} color={AppTheme.accent} />
                      </Pressable>
                    </View>;
                  })}
                  {!pdfCaptionsAll && pdfPhotos.photos.length > pdfCaptionPreview &&
                    <Action label={`顯示全部 ${Math.min(pdfPhotos.photos.length, PHOTO_PDF_MAX_PHOTOS)} 張的說明`} icon="chevron-down"
                      onPress={() => setPdfCaptionsAll(true)} />}
                  {captionQuickFill.sheet}
                  <Action label="建立 PDF" icon="document-text" primary disabled={!!busy || !pdfPhotos.photos.length} onPress={makePdf} />
                </>
              )}
              {sheet === 'remove' && (
                <>
                  {!!batchRemovalCount && (
                    <View style={styles.confirm}>
                      <Text style={styles.label}>批次搜尋範圍 · {batchRemovalCount} 張</Text>
                      <Text style={styles.hint}>將照片移出批次搜尋，原照留在 iPhone「照片」。</Text>
                      <Action label="從批次搜尋移除" disabled={!!busy} onPress={removeFromBatch} />
                    </View>
                  )}
                  {!!localRemovalCount && (
                    <View style={styles.confirm}>
                      <Text style={styles.label}>工地影像資料庫 · {localRemovalCount} 張</Text>
                      <Text style={styles.hint}>只刪除工地影像資料庫的副本。</Text>
                      <Action label={`刪除 ${localRemovalCount} 張資料庫照片`} danger disabled={!!busy} onPress={() => deletePhotos(false)} />
                    </View>
                  )}
                  {!!phoneRemovalCount && (
                    <View style={styles.confirm}>
                      <Text style={styles.label}>iPhone 照片 · {phoneRemovalCount} 張</Text>
                      <Text style={styles.hint}>刪除原照會影響照片所在的所有 iPhone 相簿。若已開啟 iCloud 照片，也會同步到其他裝置。</Text>
                      <Action label={`刪除 ${phoneRemovalCount} 張 iPhone 原照`} danger disabled={!!busy} onPress={() => deletePhotos(true)} />
                    </View>
                  )}
                </>
              )}
              {sheet === 'edit' && draft && (
                <>
                  <Field label="照片名稱" value={draft.name} onChange={(name) => setDraft({ ...draft, name })} maxLength={90} />
                  <Field label="棟別／樓層" value={draft.location} onChange={(location) => setDraft({ ...draft, location })} placeholder="例如 C1-33F" maxLength={60} />
                  <Field label="照片標籤" value={draft.tags} onChange={(tags) => setDraft({ ...draft, tags })} placeholder="例如 預埋件、止水" maxLength={180} />
                  <Field label="照片日期" value={draft.date} onChange={(date) => setDraft({ ...draft, date })} placeholder="YYYY-MM-DD" maxLength={10} />
                  <Text style={styles.label}>所在相簿</Text>
                  <View style={styles.row}>
                    {[{ id: null, name: '未分類' }, ...catalog.albums].map((album) => (
                      <Pressable key={album.id ?? 'uncategorized'} accessibilityRole="button" aria-pressed={draft.albumId === album.id}
                        style={[styles.chip, draft.albumId === album.id && styles.chipActive]} onPress={() => setDraft({ ...draft, albumId: album.id })}>
                        <Text style={styles.chipText}>{album.name}</Text>
                      </Pressable>
                    ))}
                  </View>
                  <Action label="儲存照片資訊" primary disabled={!!busy} onPress={saveDetails} />
                </>
              )}
              {sheet === 'search' && query && (
                <>
                  <SiteImageCrop key={query.uri} source={query} selecting={selecting && !busy} region={region} onRegionChange={setRegion} />
                  <View style={styles.row}>
                    <Action label="整張搜尋" primary={!selecting} disabled={!!busy} onPress={() => setSelecting(false)} />
                    <Action label="框選範圍" primary={selecting} disabled={!!busy} onPress={() => setSelecting(true)} icon="crop-outline" />
                    {selecting && region && <Action label="重選" disabled={!!busy} onPress={() => setRegion(null)} />}
                  </View>
                  <Text style={styles.hint}>
                    {selecting ? '在照片上拖曳框住構件即可重選。' : '可用整張照片搜尋，也可只框選要找的構件。'}
                  </Text>
                  <Action label="開始搜尋" icon="search" primary onPress={startMatching}
                    disabled={!!busy || !eligiblePhotos.length || (selecting && (!region || region.width < .045 || region.height < .045))} />
                  {!!busy && searchAbort.current && <Action label="停止搜尋" onPress={() => searchAbort.current?.abort()} />}
                </>
              )}
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
        {editor && <PhotoEditorModal visible saveAsCopy uri={editor.state.baseUri}
          width={editor.state.width} height={editor.state.height} initialAnnotations={editor.state.annotations}
          onCancel={() => setEditor(null)} onSave={savePhotoCopy} />}
      </Modal>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  list: { flex: 1 },
  listBody: { width: '100%', alignSelf: 'center', paddingHorizontal: 16, paddingTop: galleryTopPadding },
  galleryViewport: { flex: 1, overflow: 'hidden' },
  header: { gap: 10, marginBottom: 12 },
  row: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  action: {
    minHeight: 43, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.md, paddingHorizontal: 9, justifyContent: 'center', alignItems: 'center', flexDirection: 'row', gap: 5,
  },
  primary: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  actionGrow: { flex: 1, minHeight: 48 },
  actionText: { fontSize: 13, fontWeight: '700' },
  moveCurrent: { opacity: .55 },
  pdfChoice: { minWidth: 86, justifyContent: 'center' },
  pdfCountRow: { flexDirection: 'row', gap: 5 },
  pdfCount: { flex: 1, minWidth: 0, paddingHorizontal: 0, justifyContent: 'center' },
  pdfPreviewBox: { alignItems: 'center', paddingVertical: 4 },
  pdfPage: { backgroundColor: AppTheme.white, borderRadius: 3, borderWidth: 1, borderColor: AppTheme.borderMuted },
  pdfPageHeader: { position: 'absolute', height: 3, borderRadius: 2, backgroundColor: '#d6c8bb' },
  pdfCell: { position: 'absolute', borderRadius: 2, backgroundColor: '#e7ddd3', alignItems: 'center', justifyContent: 'center' },
  pdfCellText: { color: '#665b51', fontSize: 11, fontWeight: '700' },
  center: { textAlign: 'center' },
  captionHead: { flexDirection: 'row', alignItems: 'center', marginTop: 4 },
  captionRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  captionThumb: { width: 44, height: 44, borderRadius: AppTheme.radius.sm, overflow: 'hidden', backgroundColor: AppTheme.bg },
  captionIndex: { width: 20, textAlign: 'center', color: AppTheme.textMuted, fontSize: 13, fontWeight: '700' },
  captionInput: { flex: 1, minWidth: 0 },
  captionQuick: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: .74 },
  disabled: { opacity: .43 },
  searchRow: {
    minHeight: 48, backgroundColor: AppTheme.surface, flexDirection: 'row', alignItems: 'center',
    paddingLeft: 10, gap: 7, borderWidth: 1, borderColor: AppTheme.borderMuted, borderRadius: AppTheme.radius.md,
  },
  searchInput: { minWidth: 0, minHeight: 42, flex: 1, fontSize: 16, color: AppTheme.text },
  albumRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  iconChip: { width: 39, paddingHorizontal: 0 },
  filterLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  navActions: { flexDirection: 'row', alignItems: 'center' },
  searchDock: {
    paddingTop: 8, paddingHorizontal: 12,
    backgroundColor: AppTheme.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  searchDockInner: { width: '100%', maxWidth: 640, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 8 },
  dockLabel: { flexShrink: 1, gap: 1 },
  dockTitle: { color: AppTheme.text, fontSize: 15, fontWeight: '800' },
  dockHint: { color: AppTheme.textMuted, fontSize: 11 },
  menuSection: { color: AppTheme.textMuted, fontSize: 13, fontWeight: '700', marginTop: 2 },
  menuRow: {
    minHeight: 58, flexDirection: 'row', alignItems: 'center', gap: 11, paddingHorizontal: 11, paddingVertical: 8,
    borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.borderMuted, backgroundColor: AppTheme.card,
  },
  menuIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted },
  albumScroll: { flex: 1 },
  albumChips: { alignItems: 'center', gap: 6 },
  chip: {
    maxWidth: 175, minHeight: 39, paddingHorizontal: 10, justifyContent: 'center',
    borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.borderMuted, backgroundColor: AppTheme.surface,
    flexDirection: 'row', alignItems: 'center', gap: 4,
  },
  chipActive: AppStyles.chipSelected,
  chipText: { color: AppTheme.text, fontSize: 13, fontWeight: '600' },
  densityPreview: { position: 'absolute', bottom: 14, alignSelf: 'center', gap: 7, padding: 10,
    borderRadius: AppTheme.radius.lg, borderWidth: 1, borderColor: AppTheme.borderMuted, backgroundColor: AppTheme.surface },
  densityPreviewText: { textAlign: 'center', color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  densityPreviewRow: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  densityPreviewTile: { borderRadius: AppTheme.radius.sm, overflow: 'hidden', backgroundColor: AppTheme.card },
  tile: { backgroundColor: AppTheme.card, overflow: 'hidden' },
  tileSelected: { backgroundColor: AppTheme.accentMuted },
  selectBadge: {
    position: 'absolute', top: 7, right: 7, width: 27, height: 27, borderRadius: 14,
    borderWidth: 1.5, borderColor: AppTheme.white, backgroundColor: AppTheme.overlay,
    alignItems: 'center', justifyContent: 'center',
  },
  selectBadgeOn: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  selectBadgeCompact: { top: 3, right: 3, width: 21, height: 21 },
  selectBadgeTiny: { top: 2, right: 2, width: 15, height: 15, borderWidth: 1 },
  selectionBar: {
    flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, paddingTop: 8, paddingHorizontal: 12,
    backgroundColor: AppTheme.surface, borderTopWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  tilePhoto: { backgroundColor: AppTheme.bg, overflow: 'hidden' },
  centered: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'flex-end', backgroundColor: AppTheme.overlay },
  sheet: {
    width: '100%', maxWidth: 640, maxHeight: '88%', backgroundColor: AppTheme.surface,
    borderTopLeftRadius: AppTheme.radius.sheet, borderTopRightRadius: AppTheme.radius.sheet, borderWidth: 1, borderColor: AppTheme.borderMuted, overflow: 'hidden',
  },
  sheetHeader: {
    minHeight: 53, paddingHorizontal: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.borderMuted,
  },
  sheetScroll: { flexShrink: 1, flexGrow: 0 },
  sheetContent: { padding: 14, gap: 10 },
  field: { gap: 5 },
  input: {
    minHeight: 44, paddingHorizontal: 10, fontSize: 16, color: AppTheme.text,
    backgroundColor: AppTheme.bg, borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.border,
  },
  title: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  hint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18 },
  preview: { height: 260, borderRadius: AppTheme.radius.md, overflow: 'hidden', backgroundColor: AppTheme.bg },
  resultBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6, padding: 7,
    borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.borderMuted, backgroundColor: AppTheme.surface,
  },
  resultText: { flex: 1, gap: 2 },
  albumOption: { minHeight: 48, paddingHorizontal: 10 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 8, padding: 8, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.accentMuted },
  statusText: { flex: 1, color: AppTheme.text, fontSize: 13 },
  confirm: { gap: 8, padding: 10, borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.dangerSoft },
});
