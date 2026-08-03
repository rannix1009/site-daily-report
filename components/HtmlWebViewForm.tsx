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
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Asset } from 'expo-asset';
import { readAsStringAsync } from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';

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
  '  window.print = function() {',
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
  '    var html = "<!DOCTYPE html><html>" + document.documentElement.innerHTML + "</html>";',
  '    window.ReactNativeWebView.postMessage(JSON.stringify({ type: "print", html: html }));',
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
  onBack: () => void;
};

export default function HtmlWebViewForm({
  title,
  htmlSource,
  assetModule,
  onBack,
}: Props) {
  const [htmlString, setHtmlString] = useState<string | null>(htmlSource ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [printing, setPrinting] = useState(false);
  const webViewRef = useRef<WebView>(null);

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
        const html = await readAsStringAsync(uri, { encoding: 'utf8' as any });
        if (!cancelled) {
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
  }, [htmlSource, assetModule]);

  const handleMessage = async (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'print' && data.html) {
        setPrinting(true);
        try {
          const { uri } = await Print.printToFileAsync({
            html: data.html,
            base64: false,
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
          setPrinting(false);
        }
      }
    } catch {
      /* ignore non-print messages */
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
            <Ionicons name="chevron-back" size={28} color="#f7f0e8" />
          </TouchableOpacity>
        }
        right={
          printing ? (
            <ActivityIndicator color="#c9955a" style={{ marginRight: 8 }} />
          ) : null
        }
      />
      <View style={styles.container}>
        {loadError ? (
          <View style={styles.centerBox}>
            <Ionicons name="alert-circle-outline" size={48} color="#ff6b6b" />
            <Text style={styles.errorText}>載入失敗</Text>
            <Text style={styles.errorDetail}>{loadError}</Text>
          </View>
        ) : !htmlString ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#c9955a" />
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
            injectedJavaScript={INJECTED_JS}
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
  container: { flex: 1, backgroundColor: '#f5f5f5' },
  webview: { flex: 1 },
  centerBox: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 14,
    backgroundColor: '#120e0b',
    padding: 24,
  },
  hintText: { color: '#c4b0a0', fontSize: 15 },
  errorText: { color: '#ff6b6b', fontSize: 18, fontWeight: '700' },
  errorDetail: {
    color: '#c4b0a0',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
});
