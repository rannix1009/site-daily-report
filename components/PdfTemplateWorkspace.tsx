import { Asset } from 'expo-asset';
import * as DocumentPicker from 'expo-document-picker';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, Platform, StyleSheet, Text, View } from 'react-native';
import WebView from 'react-native-webview';
import { useReportQuickFill } from '@/components/daily-report/quick-fill';
import { IosNavBackButton, IosNavBar, IosScreen } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { persistGeneratedPdf } from '@/lib/generatedExports';
import { recognizePdfFields } from '@/lib/pdfFieldRecognition';
import { loadPdfTemplate, savePdfTemplate } from '@/lib/pdfTemplateStorage';

const chunkSize = 192 * 1024;
const sizeLimit = 20 * 1024 * 1024;
const editorBaseUrl = 'https://localhost/pdf-template/';
// Metro needs statically analyzable asset references.
const markup = require('@/assets/pdf-editor/editor.html');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const editorCode = require('@/assets/pdf-editor/editor.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdfjs = require('@/assets/pdf-editor/pdfjs-5.4.624.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const worker = require('@/assets/pdf-editor/pdfjs-worker-5.4.624.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pdflib = require('@/assets/pdf-editor/pdf-lib-1.17.1.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const resources = require('@/assets/pdf-editor/pdfjs-resources.txt');
/* The bundled Office readers run in the same offline WebView as the PDF editor. */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const officeCode = require('@/assets/pdf-editor/office.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const sheetReader = require('@/assets/html/sheetjs-0.20.3.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const wordReader = require('@/assets/pdf-editor/docx-preview-0.3.7.txt');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const zipReader = require('@/assets/pdf-editor/jszip-3.10.1.txt');

const documentTypes = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
];

const workspaceColors = `--bg:${AppTheme.bg};--card:${AppTheme.card};--surface:${AppTheme.surface};
  --inset:${AppTheme.inset};--line:${AppTheme.border};--text:${AppTheme.text};--muted:${AppTheme.textMuted};
  --accent:${AppTheme.accent};--primary:${AppTheme.primaryFill};--primary-ink:${AppTheme.textOnPrimary};--selected:${AppTheme.accentMuted};
  --danger:${AppTheme.danger};--success:${AppTheme.success};--success-bg:${AppTheme.successSoft};--overlay:${AppTheme.overlay};`;

const discardTitle = '還沒儲存範本';
const discardMessage = '這份表單的修改還沒儲存，離開後會全部消失。';

/** Asks before unsaved template edits are thrown away. Resolves true when the user chooses to leave. */
function confirmDiscard() {
  if (Platform.OS === 'web') {
    return Promise.resolve(window.confirm(discardTitle + '\n' + discardMessage + '\n\n確定要放棄修改並離開嗎？'));
  }
  return new Promise<boolean>(resolve => {
    Alert.alert(discardTitle, discardMessage, [
      { text: '繼續編輯', style: 'cancel', onPress: () => resolve(false) },
      { text: '放棄修改並離開', style: 'destructive', onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

async function assetText(source: number) {
  const asset = Asset.fromModule(source);
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('無法載入 PDF 編輯器');
    return response.text();
  }
  const downloaded = await asset.downloadAsync();
  if (!downloaded.localUri) throw new Error('無法載入 PDF 編輯器');
  return new File(downloaded.localUri).text();
}

type BridgePart = { id: string; action: string; index: number; total: number; body: string };
type BridgePayload = {
  id?: string; kind?: string; source?: string; template?: unknown; name?: string; dirty?: boolean; focused?: boolean;
  mode?: string; persisted?: boolean; [key: string]: unknown;
};
export type PdfTemplateSelection = { id: string; mode: 'editor' | 'filler' };

export default function PdfTemplateWorkspace({ onBack, selection }: {
  onBack: () => void; selection?: PdfTemplateSelection;
}) {
  const webview = useRef<WebView>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const pending = useRef(new Map<string, { action: string; count: number; parts: string[] }>());
  const [html, setHtml] = useState('');
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  // Mirrors the editor page: unsaved edits, and whether the form is in full-screen edit mode (not the preview).
  const editorState = useRef({ dirty: false, focused: false });
  /* iOS can close the editor page while the app is in the background (to free memory), leaving only the title bar.
     The page keeps a copy of the open form here; when its page is closed, it is reopened from that copy. */
  const recovery = useRef<{ state: Record<string, unknown>; source?: string } | null>(null);
  const [revived, setRevived] = useState<{ html: string; generation: number } | null>(null);
  /* 表單裡的 ⚡：打開和施工日報一樣的快速輸入視窗，按「填入」把文字交回表單（關掉視窗交回 null）。 */
  const { open: openQuickFill, sheet: quickFillSheet } = useReportQuickFill();
  const quickFillAnswer = useRef<((value: string | null) => void) | null>(null);
  const askQuickFill = useCallback((data: BridgePayload) => new Promise<string | null>(resolve => {
    quickFillAnswer.current?.(null);
    let answered = false;
    const answer = (value: string | null) => {
      if (answered) return;
      answered = true;
      if (quickFillAnswer.current === answer) quickFillAnswer.current = null;
      resolve(value);
    };
    quickFillAnswer.current = answer;
    const type = data.type;
    const suggestions = Array.isArray(data.suggestions)
      ? [...new Set(data.suggestions.filter((item): item is string => typeof item === 'string' && item.length > 0 && item.length <= 120))].slice(0, 30)
      : [];
    openQuickFill({
      label: typeof data.label === 'string' && data.label.trim() ? data.label.trim().slice(0, 60) : '欄位',
      value: typeof data.value === 'string' ? data.value.slice(0, 5000) : '',
      number: type === 'number' || type === 'percent' ? 'decimal' : undefined,
      suggestions: type === 'text' && suggestions.length ? suggestions : undefined,
      apply: value => answer(value),
      closed: () => answer(null),
    });
  }), [openQuickFill]);
  useEffect(() => {
    let active = true;
    setError('');
    editorState.current = { dirty: false, focused: false };
    recovery.current = null;
    setRevived(null);
    Promise.all([markup, editorCode, pdfjs, worker, pdflib, resources, officeCode, sheetReader, wordReader,
      zipReader].map(assetText))
      .then(([page, code, renderer, rendererWorker, writer, binaryResources, office, sheets, word, zip]) => {
        if (!active) return;
        const libraries = JSON.stringify({ renderer, rendererWorker, writer, binaryResources, sheets, word, zip }).replace(/</g, '\\u003c');
        const initial = JSON.stringify(selection ?? null).replace(/</g, '\\u003c');
        setHtml(page.replace('/* APP_THEME */', workspaceColors).replace('<!--EDITOR_SCRIPTS-->', () =>
          '<script>window.pdfEditorAssets=' + libraries +
          ';window.pdfEditorSelection=' + initial +
          ';</script><script>' + office + '</script><script>' + code + '</script>'));
      })
      .catch(e => { if (active) setError(e instanceof Error ? e.message : '無法載入 PDF 編輯器'); });
    return () => { active = false; };
  }, [retry, selection]);

  const reply = useCallback((id: string, value: unknown) => {
    const json = JSON.stringify(value);
    const total = Math.max(1, Math.ceil(json.length / chunkSize));
    for (let index = 0; index < total; index++) {
      const part = { id, index, total, body: json.slice(index * chunkSize, (index + 1) * chunkSize) };
      if (Platform.OS === 'web') frame.current?.contentWindow?.postMessage({ sitePdfReply: part }, '*');
      else webview.current?.injectJavaScript('window.sitePdfReply(' + JSON.stringify(part).replace(/[\u2028\u2029]/g,
        character => character === '\u2028' ? '\\u2028' : '\\u2029') + ');true;');
    }
  }, []);

  const handle = useCallback(async (action: string, data: BridgePayload) => {
    if (action === 'exit') { onBack(); return null; }
    if (action === 'state') {
      editorState.current = { dirty: data.dirty === true, focused: data.focused === true };
      return null;
    }
    if (action === 'recovery') {
      // The form list, or nothing open: nothing to bring back. A saved form's PDF is reloaded by id, so it is not kept.
      if (data.mode !== 'editor' && data.mode !== 'filler') { recovery.current = null; return null; }
      const { source, ...state } = data;
      recovery.current = { state, source: typeof source === 'string' ? source
        : state.persisted ? undefined : recovery.current?.source };
      return null;
    }
    if (action === 'confirmDiscard') return confirmDiscard();
    if (action === 'quickFill') return askQuickFill(data);
    if (action === 'load' && data.id) return loadPdfTemplate(data.id);
    if (action === 'recognize' && typeof data.source === 'string') return recognizePdfFields(data.source);
    if (action === 'save') {
      await savePdfTemplate(data.template, data.source);
      return null;
    }
    if ((action === 'pickFormPhoto' || action === 'pickFieldPhoto') && Platform.OS !== 'web') {
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'], quality: 0.8, base64: true, allowsEditing: false,
      };
      const camera = action === 'pickFormPhoto' && data.kind === 'camera';
      if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
        throw new Error('請在手機設定開啟相機權限，或改從相簿選擇照片。');
      }
      const result = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return null;
      const asset = result.assets[0];
      if (!asset?.base64) throw new Error('無法讀取照片，請重新拍攝或選擇其他照片。');
      if (asset.base64.length > 14_000_000) throw new Error('照片超過 10 MB，請選擇較小的照片。');
      return { name: asset.fileName ?? (action === 'pickFieldPhoto' ? '表單圖片.jpg' : '紙本表單.jpg'),
        mime: 'image/jpeg', source: asset.base64 };
    }
    if (action === 'pick' && Platform.OS !== 'web') {
      const result = await DocumentPicker.getDocumentAsync({
        type: documentTypes,
        copyToCacheDirectory: true,
      });
      const asset = result.assets?.[0];
      if (result.canceled || !asset) return null;
      const file = new File(asset.uri);
      if ((asset.size || file.size) > sizeLimit) throw new Error('請選擇 20 MB 以內的文件');
      return { name: asset.name, mime: asset.mimeType, source: await file.base64() };
    }
    if ((action === 'share' || action === 'print') && Platform.OS !== 'web' && data.source?.startsWith('JVBERi')) {
      const cleanName = (data.name || '自訂表單').replace(/[\\/:*?"<>|\r\n]/g, '_').slice(0, 60);
      const temporary = new File(Paths.cache, 'custom-form-' + Date.now() + '.pdf');
      temporary.write(data.source, { encoding: 'base64' });
      try {
        if (action === 'print') await Print.printAsync({ uri: temporary.uri });
        else {
          const output = persistGeneratedPdf(temporary.uri, cleanName + '.pdf');
          await Sharing.shareAsync(output.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf' });
        }
      } finally {
        if (temporary.exists) temporary.delete();
      }
      return null;
    }
    throw new Error('無法執行此表單操作');
  }, [askQuickFill, onBack]);

  const onPart = useCallback((raw: string) => {
    let part: BridgePart;
    try { part = JSON.parse(raw); } catch { return; }
    if (!part || typeof part.id !== 'string' || !Number.isInteger(part.total) || part.total < 1 ||
        part.total > 450 || !Number.isInteger(part.index) || part.index < 0 || part.index >= part.total ||
        typeof part.body !== 'string' || part.body.length > chunkSize) return;
    const transfer = pending.current.get(part.id) ?? { action: part.action, count: 0, parts: new Array<string>(part.total) };
    if (transfer.parts.length !== part.total || transfer.parts[part.index] !== undefined) return;
    transfer.parts[part.index] = part.body;
    transfer.count++;
    if (transfer.count < part.total) { pending.current.set(part.id, transfer); return; }
    pending.current.delete(part.id);
    Promise.resolve().then(() => handle(transfer.action, JSON.parse(transfer.parts.join(''))))
      .then(value => reply(part.id, { value }))
      .catch(e => reply(part.id, { error: e instanceof Error ? e.message : '操作失敗，請重試' }));
  }, [handle, reply]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const receive = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && typeof event.data?.sitePdf === 'string') onPart(event.data.sitePdf);
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [onPart]);

  const sendCommand = useCallback((command: string) => {
    if (Platform.OS === 'web') frame.current?.contentWindow?.postMessage({ siteCommand: command }, '*');
    else webview.current?.injectJavaScript('window.siteCommand && window.siteCommand(' + JSON.stringify(command) + ');true;');
  }, []);

  // The back button first leaves edit mode for the preview, then asks before throwing away unsaved edits.
  const goBack = useCallback(() => {
    if (!html || error) { onBack(); return; }
    if (editorState.current.focused) {
      editorState.current = { ...editorState.current, focused: false };
      sendCommand('closeZoom');
      return;
    }
    if (!editorState.current.dirty) { onBack(); return; }
    void confirmDiscard().then(leave => { if (leave) onBack(); });
  }, [error, html, onBack, sendCommand]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => { goBack(); return true; });
    return () => subscription.remove();
  }, [goBack]);

  /* The page was closed by the system (iOS while in the background, or Android when memory ran low): open a new one,
     handing it the copy of the form so it continues where the user left off. */
  const revive = useCallback(() => {
    if (!html) return;
    pending.current.clear();
    editorState.current = { ...editorState.current, focused: false };
    const saved = recovery.current;
    const restored = saved ? html.replace('<script>window.pdfEditorAssets=', () => '<script>window.pdfEditorRecovery=' +
      JSON.stringify({ ...saved.state, source: saved.source }).replace(/</g, '\\u003c') + ';window.pdfEditorAssets=') : html;
    setRevived(current => ({ html: restored, generation: (current?.generation ?? 0) + 1 }));
  }, [html]);
  const page = revived?.html ?? html;

  return <IosScreen>
    <IosNavBar title="表單範本" showHome={false}
      leftExtra={<IosNavBackButton accessibilityLabel="返回自訂表單" onPress={goBack} />} />
    {error ? <View style={styles.center}>
      <Text style={styles.text}>{error}</Text>
      <Text accessibilityRole="button" style={styles.retry} onPress={() => setRetry(n => n + 1)}>重新載入</Text>
    </View> : !html ? <View style={styles.center}><ActivityIndicator color={AppTheme.accentSoft} /></View>
      : Platform.OS === 'web' ? <View style={styles.fill}>{React.createElement('iframe', {
        title: 'PDF 範本編輯器', ref: frame, sandbox: 'allow-scripts allow-downloads allow-modals allow-popups allow-popups-to-escape-sandbox',
        srcDoc: html, style: { border: 0, flex: 1, width: '100%', minHeight: 0, backgroundColor: AppTheme.bg },
      })}</View> : <WebView key={revived?.generation ?? 0} ref={webview} source={{ html: page, baseUrl: editorBaseUrl }}
        style={styles.fill}
        originWhitelist={['about:blank', 'https://localhost']} onShouldStartLoadWithRequest={request =>
          request.url === editorBaseUrl || request.url === 'about:blank'}
        onContentProcessDidTerminate={revive} onRenderProcessGone={revive}
        javaScriptEnabled onMessage={event => onPart(event.nativeEvent.data)} />}
    {quickFillSheet}
  </IosScreen>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: AppTheme.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20, gap: 10 },
  text: { color: AppTheme.text },
  retry: { color: AppTheme.accentSoft, padding: 10 },
});
