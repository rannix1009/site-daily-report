import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import * as DocumentPicker from 'expo-document-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Asset } from 'expo-asset';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { WEBVIEW_KEYBOARD_AWARE_JS } from '@/lib/webViewKeyboard';
import { readAsStringAsync, EncodingType } from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';

import { AppTheme } from '@/constants/app-theme';
/**
 * Disable double-tap / pinch zoom inside the WebView HTML page.
 * (viewport + touch-action + double-tap preventDefault)
 */
const DISABLE_ZOOM_JS = [
  '(function() {',
  '  try {',
  '    var meta = document.querySelector(\'meta[name="viewport"]\');',
  '    if (!meta) {',
  '      meta = document.createElement("meta");',
  '      meta.setAttribute("name", "viewport");',
  '      document.head.appendChild(meta);',
  '    }',
  '    meta.setAttribute("content", "width=device-width, initial-scale=1, maximum-scale=1, minimum-scale=1, user-scalable=no, viewport-fit=cover");',
  '    var style = document.createElement("style");',
  '    style.textContent = "html,body{-ms-touch-action:manipulation;touch-action:manipulation;}body.preview-fs-open #previewClip{-ms-touch-action:pan-x pan-y;touch-action:pan-x pan-y;}";',
  '    document.head.appendChild(style);',
  '    function inFsPreview(el) {',
  '      return !!(el && el.closest && el.closest("#previewClip") && document.body.classList.contains("preview-fs-open"));',
  '    }',
  '    var lastTouchEnd = 0;',
  '    document.addEventListener("touchend", function(e) {',
  '      // Fullscreen preview uses custom double-tap / pinch; do not block it',
  '      if (inFsPreview(e.target)) return;',
  '      var now = Date.now();',
  '      if (now - lastTouchEnd <= 300) { e.preventDefault(); }',
  '      lastTouchEnd = now;',
  '    }, { passive: false, capture: true });',
  '    document.addEventListener("gesturestart", function(e) {',
  '      if (inFsPreview(e.target)) return;',
  '      e.preventDefault();',
  '    }, { passive: false });',
  '    document.addEventListener("gesturechange", function(e) {',
  '      if (inFsPreview(e.target)) return;',
  '      e.preventDefault();',
  '    }, { passive: false });',
  '    document.addEventListener("gestureend", function(e) {',
  '      if (inFsPreview(e.target)) return;',
  '      e.preventDefault();',
  '    }, { passive: false });',
  '  } catch (err) {}',
  '})();',
].join('\n');

/**
 * Override window.print() so the HTML forms can hand the current DOM
 * (including filled inputs) back to React Native for PDF generation.
 */
const INJECTED_JS = [
  DISABLE_ZOOM_JS,
  '(function() {',
  '  function syncFormFields() {',
  '    var inputs = document.querySelectorAll("input, select, textarea");',
  '    for (var i = 0; i < inputs.length; i++) {',
  '      var el = inputs[i];',
  '      if (el.tagName === "INPUT") {',
  '        if (el.type === "checkbox" || el.type === "radio") {',
  '          if (el.checked) el.setAttribute("checked", "checked");',
  '          else el.removeAttribute("checked");',
  '        } else {',
  '          el.setAttribute("value", el.value);',
  '        }',
  '      } else if (el.tagName === "TEXTAREA") {',
  '        el.textContent = el.value;',
  '      } else if (el.tagName === "SELECT") {',
  '        for (var j = 0; j < el.options.length; j++) {',
  '          if (el.options[j].selected) el.options[j].setAttribute("selected", "selected");',
  '          else el.options[j].removeAttribute("selected");',
  '        }',
  '      }',
  '    }',
  '  }',
  '  /** 優先使用表單 exportCoordPdf / buildCleanPrintPayload */',
  '  window.print = function() {',
  '    try {',
  '      if (typeof window.exportCoordPdf === "function") {',
  '        window.exportCoordPdf();',
  '        return;',
  '      }',
  '      if (typeof window.buildCleanPrintPayload === "function" && typeof window.postPrintToNative === "function") {',
  '        var payload = window.buildCleanPrintPayload();',
  '        if (payload && payload.html) {',
  '          window.postPrintToNative(payload);',
  '          return;',
  '        }',
  '      }',
  '    } catch (e1) {',
  '      try {',
  '        window.ReactNativeWebView.postMessage(JSON.stringify({ type: "printError", message: String(e1 && e1.message ? e1.message : e1) }));',
  '      } catch (e2) {}',
  '    }',
  '    syncFormFields();',
  '    var printArea = document.getElementById("print-area");',
  '    var styles = "";',
  '    var styleNodes = document.querySelectorAll("style");',
  '    for (var s = 0; s < styleNodes.length; s++) styles += styleNodes[s].textContent + "\\n";',
  '    styles += "html,body{margin:0!important;padding:0!important;background:#fff!important;}" +',
  '      ".control-panel,.preview-dock-bar,.no-print,.screen-scroll-hint{display:none!important;}" +',
  '      ".preview-dock,.preview-clip,.preview-sizer,.preview-stage,.print-scroll,#print-area{" +',
  '      "display:block!important;position:static!important;transform:none!important;" +',
  '      "width:auto!important;height:auto!important;overflow:visible!important;margin:0!important;" +',
  '      "background:transparent!important;border:none!important;box-shadow:none!important;}" +',
  '      ".page{width:297mm!important;height:210mm!important;margin:0!important;padding:8mm 10mm!important;" +',
  '      "box-shadow:none!important;background:#fff!important;page-break-before:always;page-break-after:auto;transform:none!important;}" +',
  '      ".page:first-child{page-break-before:auto!important;}" +',
  '      "@page{size:A4 landscape;margin:0;}";',
  '    var html;',
  '    if (printArea && printArea.querySelector(".page")) {',
  '      html = "<!DOCTYPE html><html><head><meta charset=\\"UTF-8\\"/><style>" + styles +',
  '        "</style></head><body><div id=\\"print-area\\">" + printArea.innerHTML + "</div></body></html>";',
  '    } else {',
  '      html = "<!DOCTYPE html><html><head><meta charset=\\"UTF-8\\"/><style>" + styles +',
  '        "</style></head><body>" + document.body.innerHTML + "</body></html>";',
  '    }',
  '    var orient = "landscape";',
  '    try {',
  '      if (document.body && document.body.getAttribute("data-print-orientation")) {',
  '        orient = document.body.getAttribute("data-print-orientation");',
  '      }',
  '    } catch (e2) {}',
  '    window.ReactNativeWebView.postMessage(JSON.stringify({ type: "print", html: html, orientation: orient }));',
  '  };',
  '})();',
  'true;',
].join('\n');

type Props = {
  title: string;
  /** Preferred: already-decoded HTML string (e.g. from @/lib/htmlAssets). */
  htmlSource?: string;
  /** Fallback: result of require('../../assets/html/xxx.html'). */
  assetModule?: number;
  spreadsheetScript?: number;
  formDraftKey?: string;
  onBack: () => void;
};

export default function HtmlWebViewForm({
  title,
  htmlSource,
  assetModule,
  spreadsheetScript,
  formDraftKey,
  onBack,
}: Props) {
  const [htmlString, setHtmlString] = useState<string | null>(htmlSource ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const webViewRef = useRef<WebView>(null);
  // Earlier HTML templates used an unknown draft format. Keep their entries intact.
  const fieldsKey = formDraftKey && formDraftKey + '/fields-v1';
  const [savedFields, setSavedFields] = useState<string | null>(null);
  /** 大 HTML 分塊組裝（printChunk） */
  const printChunksRef = useRef<
    Record<
      string,
      {
        total: number;
        chunks: (string | undefined)[];
        meta?: {
          orientation?: string;
          pageWidth?: number;
          pageHeight?: number;
        };
      }
    >
  >({});
  const printWatchdogRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearPrintWatchdog = () => {
    if (printWatchdogRef.current) {
      clearTimeout(printWatchdogRef.current);
      printWatchdogRef.current = null;
    }
  };

  useEffect(() => {
    // Direct string source: no async asset pipeline needed.
    if (htmlSource) {
      setHtmlString(htmlSource);
      setLoadError(null);
      return;
    }

    if (assetModule == null) {
      setLoadError('未提供 htmlSource 或 assetModule');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const asset = Asset.fromModule(assetModule);
        // Ensures localUri is set for bundled assets on all platforms.
        if (!asset.localUri) {
          await asset.downloadAsync();
        }
        const uri = asset.localUri ?? asset.uri;
        if (!uri) throw new Error('Asset URI is null after downloadAsync');
        let html = await readAsStringAsync(uri, { encoding: EncodingType.UTF8 });
        if (spreadsheetScript !== undefined) {
          const script = Asset.fromModule(spreadsheetScript);
          await script.downloadAsync();
          const js = await readAsStringAsync(script.localUri ?? script.uri, { encoding: EncodingType.UTF8 });
          html = html.replace('<!-- BUNDLED_SHEETJS -->', () => '<script>' + js.replace(/<\/script/gi, '<\\/script') + '</script>');
        }
        const fields = fieldsKey ? await AsyncStorage.getItem(fieldsKey) : null;
        if (!cancelled) {
          setSavedFields(fields);
          setHtmlString(html);
          setLoadError(null);
        }
      } catch (e: unknown) {
        if (!cancelled) setLoadError(String(e));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [htmlSource, assetModule, spreadsheetScript, fieldsKey]);

  /** 座標總表：用原生選檔讀成 base64/text 再注入 WebView 解析 */
  const handlePickCoordExcel = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          'application/vnd.ms-excel',
          'text/csv',
          'text/comma-separated-values',
          'application/csv',
          '*/*',
        ],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;
      const asset = result.assets[0];
      const name = asset.name || '座標總表.xlsx';
      const lower = name.toLowerCase();
      const isCsv = lower.endsWith('.csv') || (asset.mimeType || '').includes('csv');

      let payload: { name: string; base64?: string; text?: string };
      if (isCsv) {
        const text = await readAsStringAsync(asset.uri, { encoding: EncodingType.UTF8 });
        payload = { name, text };
      } else {
        const base64 = await readAsStringAsync(asset.uri, { encoding: EncodingType.Base64 });
        payload = { name, base64 };
      }

      const js = `
        (function(){
          try {
            if (typeof window.onNativeCoordExcel === 'function') {
              window.onNativeCoordExcel(${JSON.stringify(payload)});
            }
          } catch (e) {
            console.error(e);
          }
        })();
        true;
      `;
      webViewRef.current?.injectJavaScript(js);
    } catch (e) {
      Alert.alert('選取檔案失敗', String(e));
    }
  };

  const runPrintJob = async (opts: {
    html: string;
    orientation?: string;
    pageWidth?: number;
    pageHeight?: number;
  }) => {
    clearPrintWatchdog();
    setPrinting(true);
    try {
      const orientation = opts.orientation === 'portrait' ? 'portrait' : 'landscape';
      // 後備：CSS 96dpi 下的 A4（與全螢幕預覽 mm 版面一致）
      const fallbackW =
        orientation === 'landscape'
          ? (297 * 96) / 25.4
          : (210 * 96) / 25.4;
      const fallbackH =
        orientation === 'landscape'
          ? (210 * 96) / 25.4
          : (297 * 96) / 25.4;
          
      // WebView 測量出來的或是 fallback 的單位皆為 CSS pixels (96dpi)
      const cssWidth =
        typeof opts.pageWidth === 'number' && opts.pageWidth > 100
          ? opts.pageWidth
          : fallbackW;
      const cssHeight =
        typeof opts.pageHeight === 'number' && opts.pageHeight > 100
          ? opts.pageHeight
          : fallbackH;

      // expo-print 的 width/height 參數單位為 Points (72dpi)
      // 轉換：Points = CSS Pixels * (72 / 96) = CSS Pixels * 0.75
      const pageWidth = Math.round(cssWidth * 0.75);
      const pageHeight = Math.round(cssHeight * 0.75);

      if (!opts.html || opts.html.length < 50) {
        Alert.alert(
          '產生 PDF 失敗',
          `沒有可列印的表格內容（html長度=${opts.html ? opts.html.length : 0}）。請先按「產生查驗表」。`
        );
        return;
      }

      const { uri } = await Print.printToFileAsync({
        html: opts.html,
        base64: false,
        width: pageWidth,
        height: pageHeight,
      });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: title,
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('已產生 PDF', `檔案已儲存於：\n${uri}`);
      }
    } catch (e) {
      Alert.alert('產生 PDF 失敗', String(e));
    } finally {
      clearPrintWatchdog();
      setPrinting(false);
    }
  };

  /** 由 RN 注入腳本：讀 WebView 內快照/DOM，再分塊回傳 print HTML */
  const injectPreparePrint = () => {
    const js = `
      (function(){
        try {
          if (typeof window.prepareAndSendPrintFromNative === 'function') {
            window.prepareAndSendPrintFromNative();
            return;
          }
          // 後備：直接讀 DOM / 快照
          var pages = (window.__lastCoordReportHtml || '');
          if (!pages || pages.length < 20) {
            var area = document.getElementById('print-area');
            if (area && area.innerHTML && area.innerHTML.indexOf('table') >= 0) {
              pages = area.innerHTML;
            }
          }
          if (!pages || pages.length < 20) {
            var ts = document.querySelectorAll('table.report-table');
            var parts = [];
            for (var i = 0; i < ts.length; i++) {
              var host = ts[i].parentElement;
              while (host && host !== document.body && !(host.classList && host.classList.contains('page'))) {
                host = host.parentElement;
              }
              parts.push((host || ts[i]).outerHTML);
            }
            pages = parts.join('');
          }
          if (!pages || pages.length < 20) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'printError',
              message: '找不到查驗表。tables=' + document.querySelectorAll('table').length +
                ' printArea=' + (document.getElementById('print-area') ? document.getElementById('print-area').innerHTML.length : 0) +
                ' snap=' + ((window.__lastCoordReportHtml||'').length)
            }));
            return;
          }
          var css = 'html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact}' +
            '.page{width:297mm;height:210mm;padding:8mm 10mm;box-sizing:border-box;overflow:hidden;page-break-before:always;page-break-after:auto}' +
            '.page:first-child{page-break-before:auto}' +
            '.report-table{width:100%;height:194mm;border-collapse:collapse;table-layout:fixed;border:2px solid #000}' +
            'th,td{border:1px solid #000;font-size:9pt;padding:0 2px;vertical-align:middle;overflow:hidden;white-space:nowrap}' +
            '.title-row th{background:#ffe100;font-size:15pt}' +
            '.diff-col{background:#fff2cc}.elev-bg{background:#fff8c5}' +
            '.actual-val{text-align:left;padding-left:4px}' +
            '@page{size:297mm 210mm;margin:0}';
          var html = '<!DOCTYPE html><html><head><meta charset="UTF-8"><style>' + css +
            '</style></head><body><div id="print-area">' + pages + '</div></body></html>';
          var meta = {
            orientation: 'landscape',
            pageWidth: Math.round(297 * 96 / 25.4),
            pageHeight: Math.round(210 * 96 / 25.4)
          };
          var CHUNK = 100000;
          if (html.length <= CHUNK) {
            window.ReactNativeWebView.postMessage(JSON.stringify({
              type: 'print', html: html,
              orientation: meta.orientation,
              pageWidth: meta.pageWidth,
              pageHeight: meta.pageHeight
            }));
          } else {
            var id = 'p' + Date.now();
            var total = Math.ceil(html.length / CHUNK);
            for (var c = 0; c < total; c++) {
              window.ReactNativeWebView.postMessage(JSON.stringify({
                type: 'printChunk', id: id, index: c, total: total,
                chunk: html.slice(c * CHUNK, (c + 1) * CHUNK),
                meta: c === 0 ? meta : null
              }));
            }
          }
        } catch (e) {
          window.ReactNativeWebView.postMessage(JSON.stringify({
            type: 'printError', message: String(e && e.message ? e.message : e)
          }));
        }
      })();
      true;
    `;
    webViewRef.current?.injectJavaScript(js);
  };

  const handleMessage = async (event: WebViewMessageEvent) => {
    try {
      const raw = event.nativeEvent.data;
      if (!raw) return;
      const data = JSON.parse(raw);
      if (data.type === 'saveNamedFields' && fieldsKey && Array.isArray(data.fields)) {
        await AsyncStorage.setItem(fieldsKey, JSON.stringify(data.fields));
        return;
      }

      if (data.type === 'pickCoordExcel') {
        await handlePickCoordExcel();
        return;
      }

      // 按鈕只送 requestPrint → RN 再 inject 收集 HTML（最穩）
      if (data.type === 'requestPrint') {
        setPrinting(true);
        clearPrintWatchdog();
        // 稍等一幀再 inject，確保 WebView bridge 就緒
        setTimeout(() => {
          try {
            injectPreparePrint();
          } catch (e) {
            clearPrintWatchdog();
            setPrinting(false);
            Alert.alert('匯出 PDF 失敗', String(e));
          }
        }, 50);
        // 若 20 秒內沒收到 print/printChunk/printError，解除 loading
        printWatchdogRef.current = setTimeout(() => {
          printWatchdogRef.current = null;
          setPrinting((p) => {
            if (p) {
              Alert.alert(
                '匯出逾時',
                '沒有收到表單內容。請再按一次「產生查驗表」後立刻按匯出。\n' +
                  (data.diag
                    ? `診斷: 快照=${data.diag.snapLen} DOM=${data.diag.domLen} 表=${data.diag.tableCount}`
                    : '')
              );
            }
            return false;
          });
        }, 20000);
        return;
      }

      // 分塊組裝大 HTML（避免 postMessage 過大靜默失敗）
      if (data.type === 'printChunk' && data.id != null) {
        clearPrintWatchdog();
        const id = String(data.id);
        const total = Number(data.total) || 0;
        const index = Number(data.index) || 0;
        if (total <= 0 || index < 0 || index >= total) return;

        let entry = printChunksRef.current[id];
        if (!entry) {
          entry = {
            total,
            chunks: new Array(total),
            meta: data.meta || undefined,
          };
          printChunksRef.current[id] = entry;
        }
        if (data.meta) entry.meta = data.meta;
        entry.chunks[index] = typeof data.chunk === 'string' ? data.chunk : '';

        const received = entry.chunks.filter((c) => typeof c === 'string').length;
        if (received >= total) {
          const html = entry.chunks.join('');
          const meta = entry.meta || {};
          delete printChunksRef.current[id];
          await runPrintJob({
            html,
            orientation: meta.orientation,
            pageWidth: meta.pageWidth,
            pageHeight: meta.pageHeight,
          });
        }
        return;
      }

      if (data.type === 'print' && data.html) {
        clearPrintWatchdog();
        await runPrintJob({
          html: data.html,
          orientation: data.orientation,
          pageWidth: data.pageWidth,
          pageHeight: data.pageHeight,
        });
        return;
      }

      // 前端主動回報錯誤
      if (data.type === 'printError') {
        clearPrintWatchdog();
        setPrinting(false);
        Alert.alert('匯出 PDF 失敗', String(data.message || '未知錯誤'));
      }
    } catch (e) {
      // 可能是超大訊息被截斷導致 JSON 壞掉
      console.log('WebView message error', e);
      setPrinting(false);
      Alert.alert(
        '匯出 PDF 失敗',
        '無法接收表單內容（訊息可能過大或格式錯誤）。請重試；若仍失敗，可先縮小查驗範圍再匯出。'
      );
    }
  };

  return (
    <IosScreen>
      <IosNavBar
        title={title}
        showHome={false}
        leftExtra={
          <TouchableOpacity
            accessibilityLabel="返回表單列表"
            onPress={onBack}
            style={{ padding: 8, marginLeft: -8 }}
          >
            <Ionicons name="chevron-back" size={28} color={AppTheme.text} />
          </TouchableOpacity>
        }
        right={
          printing ? (
            <ActivityIndicator color={AppTheme.accent} style={{ marginRight: 8 }} />
          ) : null
        }
      />
      <View style={styles.container}>
        {loadError ? (
          <View style={styles.centerBox}>
            <Ionicons name="alert-circle-outline" size={48} color={AppTheme.dangerBright} />
            <Text style={styles.errorText}>載入失敗</Text>
            <Text style={styles.errorDetail}>{loadError}</Text>
          </View>
        ) : !htmlString ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color={AppTheme.accent} />
            <Text style={styles.hintText}>正在載入表單…</Text>
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            // baseUrl is required so CDN scripts (xlsx / tailwind) can load.
            source={{ html: htmlString, baseUrl: 'https://localhost/' }}
            originWhitelist={['*']}
            mixedContentMode="always"
            allowFileAccess
            allowUniversalAccessFromFileURLs
            // Disable double-tap / pinch zoom (iOS + Android WebView)
            scalesPageToFit={false}
            setBuiltInZoomControls={false}
            setDisplayZoomControls={false}
            injectedJavaScriptBeforeContentLoaded={DISABLE_ZOOM_JS + '\ntrue;'}
            injectedJavaScript={INJECTED_JS + '\n' + WEBVIEW_KEYBOARD_AWARE_JS + (fieldsKey ? `
              (function () {
                var fields = function () {
                  return Array.from(document.querySelectorAll('input[id],textarea[id],select[id]'))
                    .filter(el => !['file','password','hidden','button','submit'].includes(el.type));
                };
                var saved = JSON.parse(${JSON.stringify(savedFields || '[]')});
                saved.forEach(function (row) {
                  var el = document.getElementById(row.id);
                  if (!el || !fields().includes(el)) return;
                  el.value = row.value;
                  if (typeof row.checked === 'boolean') el.checked = row.checked;
                  el.dispatchEvent(new Event('change', {bubbles:true}));
                });
                function save() {
                  var data = fields().map(el => ({id:el.id,value:el.value,checked:el.checked}));
                  window.ReactNativeWebView.postMessage(JSON.stringify({type:'saveNamedFields',fields:data}));
                }
                document.addEventListener('input', save);
                document.addEventListener('change', save);
              })(); true;
            ` : '')}
            onMessage={handleMessage}
            style={styles.webview}
            javaScriptEnabled
            domStorageEnabled
            bounces={false}
            showsVerticalScrollIndicator
            setSupportMultipleWindows={false}
            onError={(e) => setLoadError(e.nativeEvent.description)}
            onHttpError={(e) => {
              // CDN failures shouldn't blank the whole form; only log.
              console.log('WebView HTTP error', e.nativeEvent);
            }}
            {...({
              // iOS WKWebView zoom caps (not always in TS typings)
              maximumZoomScale: 1,
              minimumZoomScale: 1,
            } as object)}
          />
        )}
      </View>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: AppTheme.bg },
  webview: { flex: 1 },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    backgroundColor: AppTheme.bg,
    padding: 24,
  },
  hintText: { color: AppTheme.textSecondary, fontSize: 15 },
  errorText: { color: AppTheme.dangerBright, fontSize: 18, fontWeight: '700' },
  errorDetail: {
    color: AppTheme.textSecondary,
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
