import { Ionicons } from '@expo/vector-icons';
import { useIsFocused } from '@react-navigation/native';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, FlatList, Image, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppButton } from '@/components/ui/app-button';
import { PdfDockButton } from '@/components/pdf/PdfDockButton';
import { PdfEngine, type PdfEngineHandle } from '@/components/pdf/PdfEngine';
import { PdfPagePreview } from '@/components/pdf/PdfPagePreview';
import { PdfSplitSheet } from '@/components/pdf/PdfSplitSheet';
import PhotoEditorModal, { type PhotoEditorAnnotation, type PhotoEditorResult } from '@/components/photo/PhotoEditorModal';
import { AppTheme, contrastingTextOn } from '@/constants/app-theme';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import { dimensionLabel } from '@/lib/photoDimension';
import { normalizeStampOpacity, stampColors, stampDisplayText, type StampAppearance } from '@/lib/photoStampPrefs';
import {
  composePdfCrop, formatPdfSize, listPdfPages, mergedPdfName, movePdfFile, PDF_TOOL_PAGE_LIMIT, pdfLimitProblem, pdfPageRanges,
  removePdfPages, splitPdfName, type PdfCropRegion, type PdfToolFile, type PdfToolPage,
} from '@/lib/pdfTools';
import { pickPdfFiles, savePageImage, savePdf, sharePdf, type SavedPdf } from '@/lib/pdfToolFiles';

/**
 * PDF 工具：預覽、合併、分割、刪除頁面、標註
 * 原本的檔案不會被修改：所有動作都是做出一份新的 PDF。
 */
type PageMarks = {
  list: PhotoEditorAnnotation[];
  /** 標註時那張頁面圖的大小（有裁剪就是裁好的大小） */
  base: { w: number; h: number };
  /** 畫上標註後的樣子，給縮圖和預覽用 */
  preview: string;
  /** 裁剪範圍；匯出時只改頁面的顯示範圍，原本的內容還在 */
  crop?: PdfCropRegion;
  /** 裁好的頁面圖，下次標註從這張開始 */
  source?: string;
};
type StampAnnotation = Extract<PhotoEditorAnnotation, { kind: 'watermark' }>;

/** 時間印章交給 PDF 引擎畫：先把顏色、底色、顯示文字算好 */
function stampForEngine(mark: StampAnnotation) {
  const appearance: StampAppearance = {
    style: mark.appearance ?? 'dark', size: mark.fontSize, opacity: normalizeStampOpacity(mark.opacity),
    border: mark.border, ink: mark.ink, backdrop: mark.backdrop,
  };
  const colors = stampColors(appearance);
  const ink = appearance.ink ?? (appearance.style === 'dark' || appearance.style === 'plain' ? mark.color : undefined) ?? colors.ink;
  return {
    kind: 'stamp', text: stampDisplayText(mark.text, appearance.style), anchor: mark.anchor, at: mark.at,
    size: appearance.size, style: appearance.style, background: colors.background, ink, border: appearance.border ?? 'none',
  };
}
const marksForEngine = (list?: PhotoEditorAnnotation[]) => list?.map(mark => mark.kind === 'watermark' ? stampForEngine(mark)
  : mark.kind === 'dim' ? { ...mark, label: dimensionLabel(mark.value, mark.unit), ink: contrastingTextOn(mark.color) } : mark);
type Output = SavedPdf & { id: string; pages: string };

const GAP = 10;
const fileColors = AppTheme.tagPalette;

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}
function confirm(title: string, message: string, action: string) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n' + message));
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: action, style: 'destructive', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}
const errorText = (error: unknown) => error instanceof Error ? error.message : '處理失敗，請再試一次。';
/** iPhone 要等選單完全關掉，才能打開分享選單 */
const sheetClosed = () => new Promise(resolve => setTimeout(resolve, Platform.OS === 'ios' ? 450 : 0));

export default function PdfToolsScreen() {
  const focused = useIsFocused();
  // 離開這一頁就整個關掉，把 PDF 佔用的記憶體還給手機
  return focused ? <PdfToolsWorkspace /> : null;
}

function PdfToolsWorkspace() {
  const router = useRouter();
  const bottom = useIosBottomInset();
  const { width } = useAppWindowDimensions();
  const engine = useRef<PdfEngineHandle>(null);
  const [attempt, setAttempt] = useState(0);
  const [failure, setFailure] = useState('');
  const [files, setFiles] = useState<PdfToolFile[]>([]);
  const sources = useRef(new Map<string, string>());
  const [thumbs, setThumbs] = useState<Record<string, string>>({});
  const thumbFailed = useRef(new Set<string>());
  const thumbBusy = useRef(false);
  const [thumbTick, setThumbTick] = useState(0);
  const [marks, setMarks] = useState<Record<string, PageMarks>>({});
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ files: PdfToolFile[]; count: number } | null>(null);
  const [outputs, setOutputs] = useState<Output[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{ id: string; uri: string } | null>(null);
  const previewCache = useRef(new Map<string, string>());
  // list：打開編輯器時的標註。要固定住，不然背景畫好縮圖時，編輯器會被重設、畫的東西不見
  const [editing, setEditing] = useState<{
    id: string; uri: string; w: number; h: number; list: PhotoEditorAnnotation[];
  } | null>(null);
  const [splitOpen, setSplitOpen] = useState(false);

  const pages = useMemo(() => listPdfPages(files), [files]);
  const pageById = useMemo(() => new Map(pages.map(page => [page.id, page])), [pages]);
  const selectedPages = useMemo(() => pages.filter(page => selected.has(page.id)), [pages, selected]);
  const columns = width >= 700 ? 5 : 3;
  const tileWidth = Math.floor((Math.min(width, 900) - AppTheme.layout.screenPadding * 2 - GAP * (columns - 1)) / columns);

  /* ---------- 引擎 ---------- */
  const onFailure = useCallback((message: string) => setFailure(message), []);
  const filesRef = useRef(files);
  filesRef.current = files;
  const onRestart = useCallback(() => {
    // 手機曾把背景網頁關掉：把目前的檔案重新交給引擎
    const list = filesRef.current;
    if (!list.length) return;
    setBusy('正在重新準備檔案…');
    void (async () => {
      try {
        for (const file of list) {
          const data = sources.current.get(file.key);
          if (data) await engine.current?.call('open', { key: file.key, name: file.name, data });
        }
      } catch (error) {
        notify('重新準備檔案失敗', errorText(error));
      } finally {
        setBusy(null);
        setThumbTick(n => n + 1);
      }
    })();
  }, []);

  /* ---------- 縮圖：一頁一頁慢慢畫，不會讓手機卡住 ---------- */
  useEffect(() => {
    if (thumbBusy.current || !engine.current) return;
    const next = pages.find(page => !thumbs[page.id] && !thumbFailed.current.has(page.id));
    if (!next) return;
    thumbBusy.current = true;
    engine.current.call<{ data: string }>('render', { key: next.key, page: next.page, width: 260, quality: 0.72 })
      .then(result => setThumbs(previous => ({ ...previous, [next.id]: 'data:image/jpeg;base64,' + result.data })))
      .catch(() => { thumbFailed.current.add(next.id); })
      .finally(() => { thumbBusy.current = false; setThumbTick(n => n + 1); });
  }, [pages, thumbs, thumbTick]);

  /* ---------- 預覽：畫一張比較清楚的 ---------- */
  const previewPage = previewId ? pageById.get(previewId) ?? null : null;
  useEffect(() => {
    if (!previewPage) return;
    const id = previewPage.id;
    const marked = marks[id]?.preview;
    if (marked) { setPreviewImage({ id, uri: marked }); return; }
    const cached = previewCache.current.get(id);
    if (cached) { setPreviewImage({ id, uri: cached }); return; }
    let active = true;
    engine.current?.call<{ data: string }>('render', { key: previewPage.key, page: previewPage.page, max: 1600, quality: 0.85 })
      .then(result => {
        const uri = 'data:image/jpeg;base64,' + result.data;
        previewCache.current.set(id, uri);
        // 只留最近 6 張，避免佔太多記憶體
        while (previewCache.current.size > 6) previewCache.current.delete(previewCache.current.keys().next().value!);
        if (active) setPreviewImage({ id, uri });
      })
      .catch(error => { if (active) notify('無法顯示這一頁', errorText(error)); });
    return () => { active = false; };
  }, [marks, previewPage]);
  useEffect(() => {
    if (previewId && !pageById.has(previewId)) setPreviewId(null);
  }, [pageById, previewId]);

  /* ---------- 開啟／加入 PDF ---------- */
  const addFiles = useCallback(async () => {
    let picked;
    try { picked = await pickPdfFiles(); } catch (error) { notify('無法選擇檔案', errorText(error)); return; }
    if (!picked.length) return;
    const problem = pdfLimitProblem(filesRef.current, picked);
    if (problem) { notify('檔案太大', problem); return; }
    const problems: string[] = [];
    const added: PdfToolFile[] = [];
    let pageCount = listPdfPages(filesRef.current).length;
    try {
      for (const [i, item] of picked.entries()) {
        setBusy(`正在開啟「${item.name}」（${i + 1} / ${picked.length}）…`);
        const key = 'f' + Date.now().toString(36) + i + Math.random().toString(36).slice(2, 6);
        try {
          const data = await item.read();
          const result = await engine.current!.call<{ pages: [number, number][] }>('open', { key, name: item.name, data });
          if (pageCount + result.pages.length > PDF_TOOL_PAGE_LIMIT) {
            await engine.current!.call('close', { key });
            problems.push(`「${item.name}」加進來會超過 ${PDF_TOOL_PAGE_LIMIT} 頁，請分批處理。`);
            continue;
          }
          pageCount += result.pages.length;
          sources.current.set(key, data);
          added.push({ key, name: item.name, size: item.size, sizes: result.pages, removed: [] });
        } catch (error) {
          problems.push(errorText(error));
        }
      }
    } finally {
      setBusy(null);
    }
    if (added.length) {
      setUndo(null);
      setFiles(previous => [...previous, ...added]);
    }
    if (problems.length) notify(added.length ? '有些檔案沒有開啟' : '無法開啟檔案', problems.join('\n'));
  }, []);

  /* ---------- 選取 ---------- */
  const toggle = useCallback((id: string) => setSelected(previous => {
    const next = new Set(previous);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  }), []);
  const allSelected = pages.length > 0 && selectedPages.length === pages.length;

  /* ---------- 刪除頁面 ---------- */
  const deletePages = useCallback(async (ids: string[]) => {
    if (!ids.length) {
      notify('還沒選頁面', '請先點頁面右上角的圓圈，選取要刪除的頁面。');
      return;
    }
    const ok = await confirm(`刪除 ${ids.length} 頁？`, '只會從這次的工作拿掉，原本的檔案不會改變。刪錯了可以按「復原」。', '刪除');
    if (!ok) return;
    setUndo({ files: filesRef.current, count: ids.length });
    setFiles(previous => removePdfPages(previous, ids));
    setSelected(previous => {
      const next = new Set(previous);
      ids.forEach(id => next.delete(id));
      return next;
    });
  }, []);

  /* ---------- 輸出新的 PDF ---------- */
  const build = useCallback(async (list: PdfToolPage[], name: string): Promise<SavedPdf> => {
    const result = await engine.current!.call<{ data: string; size: number }>('build', {
      pages: list.map(page => ({
        key: page.key, page: page.page, marks: marksForEngine(marks[page.id]?.list), base: marks[page.id]?.base,
        crop: marks[page.id]?.crop,
      })),
    });
    return savePdf(result.data, name, result.size);
  }, [marks]);

  const exportAll = useCallback(async () => {
    if (!pages.length) return;
    setBusy(files.length > 1 ? `正在合併 ${files.length} 個檔案…` : '正在做新的 PDF…');
    try {
      const output = await build(pages, mergedPdfName(files));
      setBusy(null);
      await sharePdf(output);
    } catch (error) {
      notify('無法匯出 PDF', errorText(error));
    } finally { setBusy(null); }
  }, [build, files, pages]);

  const splitSelected = useCallback(async () => {
    setSplitOpen(false);
    if (!selectedPages.length) return;
    await sheetClosed();
    const numbers = selectedPages.map(page => page.number);
    setBusy(`正在把 ${numbers.length} 頁存成新 PDF…`);
    try {
      const output = await build(selectedPages, splitPdfName(files, numbers));
      setOutputs(previous => [{ ...output, id: output.uri, pages: pdfPageRanges(numbers) }, ...previous]);
      setBusy(null);
      await sharePdf(output);
    } catch (error) {
      notify('無法分割', errorText(error));
    } finally { setBusy(null); }
  }, [build, files, selectedPages]);

  const splitEach = useCallback(async () => {
    setSplitOpen(false);
    if (!pages.length) return;
    await sheetClosed();
    if (pages.length > 30 && !(await confirm(`要做出 ${pages.length} 個 PDF 嗎？`, '頁數很多，可能要等一下。', '開始分割'))) return;
    const made: Output[] = [];
    try {
      for (const page of pages) {
        setBusy(`正在分割 ${page.number} / ${pages.length}…`);
        const output = await build([page], splitPdfName(files, [page.number]));
        made.push({ ...output, id: output.uri, pages: String(page.number) });
      }
    } catch (error) {
      notify('分割到一半失敗', errorText(error));
    } finally {
      setBusy(null);
      if (made.length) setOutputs(previous => [...made, ...previous]);
    }
    if (made.length === pages.length) {
      notify('分割完成', `做好 ${made.length} 個 PDF，列在頁面最下方「分割出來的檔案」，可以一個一個分享。`);
    }
  }, [build, files, pages]);

  /* ---------- 標註 ---------- */
  const annotate = useCallback(async (page: PdfToolPage) => {
    // 裁剪過的頁面：從裁好的那張繼續標註
    const saved = marks[page.id];
    if (saved?.source) {
      setEditing({ id: page.id, uri: saved.source, w: saved.base.w, h: saved.base.h, list: saved.list });
      return;
    }
    setBusy('正在準備頁面…');
    try {
      const result = await engine.current!.call<{ data: string; w: number; h: number }>('render', {
        key: page.key, page: page.page, max: 1600, quality: 0.9,
      });
      setEditing({ id: page.id, uri: savePageImage(result.data), w: result.w, h: result.h, list: saved?.list ?? [] });
    } catch (error) {
      notify('無法開啟標註', errorText(error));
    } finally { setBusy(null); }
  }, [marks]);
  const saveMarks = useCallback((id: string, result: PhotoEditorResult) => {
    setMarks(previous => {
      const next = { ...previous };
      const crop = composePdfCrop(previous[id]?.crop, result.crop);
      if (result.annotations.length || crop) {
        next[id] = {
          list: result.annotations, base: { w: result.width, h: result.height }, preview: result.uri,
          crop, source: crop ? result.baseUri : undefined,
        };
      } else delete next[id];
      return next;
    });
    previewCache.current.delete(id);
    setEditing(null);
  }, []);
  /** 拿掉這頁的標註和裁剪，回到原本的樣子 */
  const resetPage = useCallback(async (id: string) => {
    if (!(await confirm('還原這一頁？', '會拿掉這頁的標註和裁剪，回到原本的樣子。', '還原'))) return;
    setMarks(previous => {
      const next = { ...previous };
      delete next[id];
      return next;
    });
    previewCache.current.delete(id);
  }, []);
  const ratioOf = (page: PdfToolPage) => {
    const base = marks[page.id]?.base;
    return base ? base.w / Math.max(1, base.h) : page.w / Math.max(1, page.h);
  };

  /* ---------- 離開 ---------- */
  const leave = useCallback(async () => {
    if (busy) { notify('還在處理中', '請等目前的工作做完再離開。'); return; }
    if (filesRef.current.length && !(await confirm('離開 PDF 工具？',
      '離開後會清掉這次開啟的檔案、刪頁和標註（原本的檔案不會改變；已經分享出去的檔案不受影響）。', '離開'))) return;
    router.replace('/');
  }, [busy, router]);

  /* ---------- 畫面 ---------- */
  const fileName = (key: string) => files.find(file => file.key === key)?.name ?? '';
  const multipleFiles = files.length > 1;

  const header = <View style={styles.headerBlock}>
    <View style={styles.card}>
      <View style={styles.cardTitleRow}>
        <Text style={styles.cardTitle}>檔案（{files.length}）</Text>
        <Text style={styles.cardNote}>合併時照這個順序</Text>
      </View>
      {files.map((file, index) => {
        const remaining = file.sizes.length - file.removed.length;
        return <View key={file.key} style={styles.fileRow}>
          <View style={[styles.fileBadge, { backgroundColor: fileColors[index % fileColors.length] }]}>
            <Text style={styles.fileBadgeText}>{index + 1}</Text>
          </View>
          <View style={styles.fileText}>
            <Text style={styles.fileName} numberOfLines={1}>{file.name}</Text>
            <Text style={styles.fileMeta}>
              {remaining} 頁{file.removed.length ? `（刪了 ${file.removed.length} 頁）` : ''}・{formatPdfSize(file.size)}
            </Text>
          </View>
          {multipleFiles && <>
            <Pressable onPress={() => setFiles(previous => movePdfFile(previous, file.key, -1))} disabled={index === 0}
              accessibilityRole="button" accessibilityLabel={`把${file.name}往前移`} hitSlop={4} style={styles.iconButton}>
              <Ionicons name="arrow-up" size={18} color={index === 0 ? AppTheme.textDim : AppTheme.accentSoft} />
            </Pressable>
            <Pressable onPress={() => setFiles(previous => movePdfFile(previous, file.key, 1))} disabled={index === files.length - 1}
              accessibilityRole="button" accessibilityLabel={`把${file.name}往後移`} hitSlop={4} style={styles.iconButton}>
              <Ionicons name="arrow-down" size={18} color={index === files.length - 1 ? AppTheme.textDim : AppTheme.accentSoft} />
            </Pressable>
          </>}
          <Pressable onPress={() => void deletePages(listPdfPages([file]).map(page => page.id))}
            accessibilityRole="button" accessibilityLabel={`拿掉${file.name}`} hitSlop={4} style={styles.iconButton}>
            <Ionicons name="close-circle" size={20} color={AppTheme.textMuted} />
          </Pressable>
        </View>;
      })}
    </View>
    {undo && <View style={styles.undoBar}>
      <Text style={styles.undoText}>已刪除 {undo.count} 頁</Text>
      <Pressable onPress={() => { setFiles(undo.files); setUndo(null); }} accessibilityRole="button" accessibilityLabel="復原刪除" style={styles.undoButton}>
        <Ionicons name="arrow-undo" size={16} color={AppTheme.accentSoft} />
        <Text style={styles.undoButtonText}>復原</Text>
      </Pressable>
    </View>}
    <View style={styles.pagesTitleRow}>
      <Text style={styles.cardTitle}>頁面（共 {pages.length} 頁）</Text>
      <Pressable onPress={() => setSelected(allSelected ? new Set() : new Set(pages.map(page => page.id)))}
        accessibilityRole="button" style={styles.textButton}>
        <Text style={styles.textButtonLabel}>{allSelected ? '取消全選' : '全選'}</Text>
      </Pressable>
    </View>
    <Text style={styles.hint}>點頁面放大預覽、標註；點右上角圓圈（或長按頁面）可以選取。</Text>
  </View>;

  const footer = outputs.length ? <View style={[styles.card, styles.outputs]}>
    <View style={styles.cardTitleRow}>
      <Text style={styles.cardTitle}>分割出來的檔案（{outputs.length}）</Text>
      <Pressable onPress={() => setOutputs([])} accessibilityRole="button" style={styles.textButton}>
        <Text style={styles.textButtonLabel}>清除清單</Text>
      </Pressable>
    </View>
    {outputs.map(output => <View key={output.id} style={styles.fileRow}>
      <Ionicons name="document-text-outline" size={22} color={AppTheme.accentSoft} />
      <View style={styles.fileText}>
        <Text style={styles.fileName} numberOfLines={1}>{output.name}</Text>
        <Text style={styles.fileMeta}>第 {output.pages} 頁・{formatPdfSize(output.size)}</Text>
      </View>
      <Pressable onPress={() => sharePdf(output).catch(error => notify('無法分享', errorText(error)))}
        accessibilityRole="button" accessibilityLabel={`分享${output.name}`} style={styles.shareButton}>
        <Ionicons name="share-outline" size={16} color={AppTheme.textOnPrimary} />
        <Text style={styles.shareText}>分享</Text>
      </Pressable>
    </View>)}
  </View> : <View style={styles.footerSpace} />;

  return <IosScreen>
    <IosNavBar title="PDF 工具" onHome={() => void leave()} />
    <PdfEngine key={attempt} ref={engine} onRestart={onRestart} onFailure={onFailure} />
    {failure ? <View style={styles.center}>
      <Text style={styles.emptyText}>{failure}</Text>
      <Pressable onPress={() => { setFailure(''); setFiles([]); setAttempt(n => n + 1); }} style={styles.retry} accessibilityRole="button">
        <Text style={styles.textButtonLabel}>重新載入</Text>
      </Pressable>
    </View> : !files.length ? <><View style={styles.empty}>
      <Ionicons name="documents-outline" size={56} color={AppTheme.accentSoft} />
      <Text style={styles.emptyTitle}>開啟 PDF 開始使用</Text>
      <View style={styles.featureList}>
        {[
          ['eye-outline', '預覽每一頁，兩指放大看細節'],
          ['git-merge-outline', '合併：一次選好幾個 PDF，照順序合成一個'],
          ['cut-outline', '分割：把選取的頁另存新檔，或每頁各存一個'],
          ['trash-outline', '刪除不要的頁面'],
          ['brush-outline', '標註：筆刷、直線、尺寸、圖形、箭頭、文字、時間、裁剪（和「編輯相片」一樣）'],
        ].map(([icon, text]) => <View key={text} style={styles.featureRow}>
          <Ionicons name={icon as React.ComponentProps<typeof Ionicons>['name']} size={18} color={AppTheme.accentSoft} />
          <Text style={styles.featureText}>{text}</Text>
        </View>)}
      </View>
      <Text style={styles.emptyNote}>原本的 PDF 不會被修改，做好的是一份新的檔案。{"\n"}可以一次選好幾個；每個檔案 30 MB 以內。</Text>
    </View>
    {/* 主要按鈕和其他頁一樣：放在最下面、整排寬 */}
    <View style={[styles.emptyFooter, { paddingBottom: bottom }]}>
      <AppButton title="選擇 PDF" fullWidth onPress={() => void addFiles()}
        icon={<Ionicons name="folder-open-outline" size={20} color={AppTheme.textOnPrimary} />} />
    </View></> : <FlatList
      key={columns}
      data={pages}
      keyExtractor={page => page.id}
      numColumns={columns}
      columnWrapperStyle={styles.gridRow}
      contentContainerStyle={styles.list}
      ListHeaderComponent={header}
      ListFooterComponent={footer}
      initialNumToRender={18}
      windowSize={7}
      renderItem={({ item }) => <PageTile page={item} ratio={ratioOf(item)} width={tileWidth} image={marks[item.id]?.preview ?? thumbs[item.id]}
        failed={thumbFailed.current.has(item.id)} marked={!!marks[item.id]} selected={selected.has(item.id)}
        fileColor={multipleFiles ? fileColors[item.fileIndex % fileColors.length] : undefined}
        onOpen={() => setPreviewId(item.id)} onToggle={() => toggle(item.id)} />}
    />}
    {!failure && files.length > 0 && <View style={[styles.dockArea, { paddingBottom: bottom }]}>
      {selectedPages.length > 0 && <View style={styles.selectionBar}>
        <Text style={styles.selectionText} numberOfLines={1}>已選 {selectedPages.length} 頁（第 {pdfPageRanges(selectedPages.map(page => page.number))} 頁）</Text>
        <Pressable onPress={() => setSelected(new Set())} accessibilityRole="button" style={styles.textButton}>
          <Text style={styles.textButtonLabel}>取消選取</Text>
        </Pressable>
      </View>}
      <View style={styles.dock}>
        <PdfDockButton icon="add-circle-outline" label="加入 PDF" onPress={() => void addFiles()} />
        <PdfDockButton icon="trash-outline" label="刪除頁面" onPress={() => void deletePages(selectedPages.map(page => page.id))} />
        <PdfDockButton icon="cut-outline" label="分割" onPress={() => setSplitOpen(true)} />
        <PdfDockButton icon="share-outline" label={files.length > 1 ? '合併匯出' : '匯出'} onPress={() => void exportAll()} primary />
      </View>
    </View>}
    {previewPage && <PdfPagePreview page={previewPage} total={pages.length} fileName={fileName(previewPage.key)}
      image={previewImage?.id === previewPage.id ? previewImage.uri : thumbs[previewPage.id] ?? null}
      marked={!!marks[previewPage.id]?.list.length} cropped={!!marks[previewPage.id]?.crop}
      ratio={ratioOf(previewPage)} onReset={() => void resetPage(previewPage.id)}
      onClose={() => setPreviewId(null)}
      onPrev={() => { const page = pages[previewPage.number - 2]; if (page) setPreviewId(page.id); }}
      onNext={() => { const page = pages[previewPage.number]; if (page) setPreviewId(page.id); }}
      onAnnotate={() => void annotate(previewPage)}
      onDelete={() => void deletePages([previewPage.id])} />}
    <PdfSplitSheet visible={splitOpen} selectedCount={selectedPages.length}
      selectedLabel={pdfPageRanges(selectedPages.map(page => page.number))} total={pages.length}
      onSelected={() => void splitSelected()} onEach={() => void splitEach()} onClose={() => setSplitOpen(false)} />
    {editing && <PhotoEditorModal visible mode="document" uri={editing.uri} width={editing.w} height={editing.h}
      initialAnnotations={editing.list}
      onCancel={() => setEditing(null)}
      onSave={result => saveMarks(editing.id, result)} />}
    {busy && <View style={styles.busy} accessibilityLiveRegion="polite">
      <View style={styles.busyCard}>
        <ActivityIndicator size="large" color={AppTheme.accentSoft} />
        <Text style={styles.busyText}>{busy}</Text>
      </View>
    </View>}
  </IosScreen>;
}

function PageTile({ page, ratio, width, image, failed, marked, selected, fileColor, onOpen, onToggle }: {
  page: PdfToolPage; ratio: number; width: number; image?: string; failed: boolean; marked: boolean; selected: boolean;
  fileColor?: string; onOpen: () => void; onToggle: () => void;
}) {
  const height = Math.round(width * 1.3);
  const inner = ratio > width / height ? { width: width - 8, height: (width - 8) / ratio } : { width: (height - 8) * ratio, height: height - 8 };
  return <View style={{ width }}>
    <Pressable onPress={onOpen} onLongPress={onToggle} accessibilityRole="button"
      accessibilityLabel={`第 ${page.number} 頁${marked ? '，有標註' : ''}${selected ? '，已選取' : ''}`}
      accessibilityHint="點一下放大預覽，長按選取"
      style={[styles.tile, { height }, selected && styles.tileSelected]}>
      <View style={[styles.paper, inner]}>
        {image ? <Image source={{ uri: image }} style={inner} resizeMode="contain" />
          : failed ? <Ionicons name="alert-circle-outline" size={22} color={AppTheme.danger} />
            : <ActivityIndicator size="small" color={AppTheme.textDim} />}
      </View>
      {marked && <View style={styles.markBadge}><Ionicons name="brush" size={12} color={AppTheme.textOnPrimary} /></View>}
    </Pressable>
    <Pressable onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: selected }}
      accessibilityLabel={`選取第 ${page.number} 頁`} hitSlop={8} style={styles.check}>
      <Ionicons name={selected ? 'checkmark-circle' : 'ellipse-outline'} size={26}
        color={selected ? AppTheme.accent : AppTheme.textMuted} />
    </Pressable>
    <View style={styles.tileLabel}>
      {fileColor && <View style={[styles.fileDot, { backgroundColor: fileColor }]} />}
      <Text style={[styles.tileText, selected && styles.tileTextSelected]}>第 {page.number} 頁</Text>
    </View>
  </View>;
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20, gap: 10 },
  retry: { padding: 12 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 14 },
  emptyTitle: { color: AppTheme.text, fontSize: 20, fontWeight: '700' },
  emptyText: { color: AppTheme.text, fontSize: 15, textAlign: 'center' },
  emptyNote: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 20, textAlign: 'center' },
  featureList: { alignSelf: 'stretch', gap: 10, padding: 14, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card },
  featureRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  featureText: { color: AppTheme.textSecondary, fontSize: 15, flexShrink: 1 },
  emptyFooter: { paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 8, backgroundColor: AppTheme.bg },
  list: { paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 12, maxWidth: 900, width: '100%', alignSelf: 'center' },
  gridRow: { gap: GAP, marginBottom: 12 },
  headerBlock: { gap: 10, marginBottom: 10 },
  card: { gap: 8, padding: 12, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.card },
  cardTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardTitle: { color: AppTheme.text, fontSize: 16, fontWeight: '700' },
  cardNote: { color: AppTheme.textMuted, fontSize: 12 },
  fileRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44 },
  fileBadge: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  fileBadgeText: { color: AppTheme.text, fontSize: 12, fontWeight: '700' },
  fileText: { flex: 1, minWidth: 0 },
  fileName: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  fileMeta: { color: AppTheme.textMuted, fontSize: 12 },
  iconButton: { width: 36, height: 40, alignItems: 'center', justifyContent: 'center' },
  undoBar: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, height: 44,
    borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.accentMuted,
  },
  undoText: { color: AppTheme.text, fontSize: 15 },
  undoButton: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 44, paddingHorizontal: 8 },
  undoButtonText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  pagesTitleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 4 },
  textButton: { minHeight: 36, justifyContent: 'center', paddingHorizontal: 6 },
  textButtonLabel: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '600' },
  hint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18 },
  tile: {
    alignItems: 'center', justifyContent: 'center', borderRadius: AppTheme.radius.md, borderWidth: 2, borderColor: 'transparent',
    backgroundColor: AppTheme.inset,
  },
  tileSelected: { borderColor: AppTheme.accent, backgroundColor: AppTheme.accentMuted },
  paper: { backgroundColor: AppTheme.white, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  markBadge: {
    position: 'absolute', left: 6, bottom: 6, width: 22, height: 22, borderRadius: 11, alignItems: 'center',
    justifyContent: 'center', backgroundColor: AppTheme.primaryFill,
  },
  check: { position: 'absolute', right: 2, top: 2, width: 34, height: 34, alignItems: 'center', justifyContent: 'center' },
  tileLabel: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 4 },
  fileDot: { width: 8, height: 8, borderRadius: 4 },
  tileText: { color: AppTheme.textMuted, fontSize: 12 },
  tileTextSelected: { color: AppTheme.accentSoft, fontWeight: '700' },
  outputs: { marginTop: 4, marginBottom: 20 },
  shareButton: {
    flexDirection: 'row', alignItems: 'center', gap: 4, height: 36, paddingHorizontal: 12, borderRadius: 18,
    backgroundColor: AppTheme.primaryFill,
  },
  shareText: { color: AppTheme.textOnPrimary, fontSize: 13, fontWeight: '700' },
  footerSpace: { height: 16 },
  dockArea: {
    paddingHorizontal: AppTheme.layout.screenPadding, paddingTop: 8, gap: 8, backgroundColor: AppTheme.bg,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
  },
  selectionBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  selectionText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '600', flexShrink: 1 },
  dock: { flexDirection: 'row', gap: 8 },
  busy: { ...StyleSheet.absoluteFillObject, zIndex: 80, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.overlay },
  busyCard: { alignItems: 'center', gap: 12, padding: 22, borderRadius: AppTheme.radius.lg, backgroundColor: AppTheme.surface, maxWidth: 300 },
  busyText: { color: AppTheme.text, fontSize: 15, textAlign: 'center' },
});
