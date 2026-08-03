import React, { useState, useRef, useEffect } from 'react';
import { View, StyleSheet, TouchableOpacity, Alert, ActivityIndicator, Text } from 'react-native';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import {
  cacheDirectory,
  writeAsStringAsync,
  EncodingType,
} from 'expo-file-system/legacy';
import { Ionicons } from '@expo/vector-icons';
import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';

// Override window.print() to capture the current DOM state and send it to RN for PDF generation
const INJECTED_JS = [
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

export default function HtmlWebViewForm({
  title,
  htmlSource,
  onBack,
}: {
  title: string;
  htmlSource: string;
  onBack: () => void;
}) {
  const [printing, setPrinting] = useState(false);
  const [fileUri, setFileUri] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const webViewRef = useRef<WebView>(null);

  // Write HTML to device temp file, then load via file:// URI (most reliable cross-platform)
  useEffect(() => {
    let cancelled = false;
    const safeTitle = title.replace(/[^a-zA-Z0-9]/g, '_');
    const tmpPath = (cacheDirectory ?? '') + `webform_${safeTitle}.html`;
    writeAsStringAsync(tmpPath, htmlSource, { encoding: EncodingType.UTF8 })
      .then(() => {
        if (!cancelled) setFileUri(tmpPath);
      })
      .catch((e: unknown) => {
        if (!cancelled) setLoadError(String(e));
      });
    return () => {
      cancelled = true;
    };
  }, [htmlSource, title]);

  const handleMessage = async (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'print' && data.html) {
        setPrinting(true);
        try {
          const { uri } = await Print.printToFileAsync({ html: data.html, base64: false });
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
        } catch (printError) {
          Alert.alert('產生 PDF 失敗', String(printError));
        } finally {
          setPrinting(false);
        }
      }
    } catch (_) {
      // ignore non-print messages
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
      />
      <View style={styles.container}>
        {loadError ? (
          <View style={styles.centerBox}>
            <Ionicons name="alert-circle-outline" size={48} color="#ff6b6b" />
            <Text style={styles.errorText}>載入失敗</Text>
            <Text style={styles.errorDetail}>{loadError}</Text>
          </View>
        ) : !fileUri ? (
          <View style={styles.centerBox}>
            <ActivityIndicator size="large" color="#c9955a" />
            <Text style={styles.hintText}>正在載入表單…</Text>
          </View>
        ) : (
          <WebView
            ref={webViewRef}
            source={{ uri: fileUri }}
            originWhitelist={['*', 'file://*']}
            allowFileAccess={true}
            allowFileAccessFromFileURLs={true}
            allowUniversalAccessFromFileURLs={true}
            injectedJavaScript={INJECTED_JS}
            onMessage={handleMessage}
            style={styles.webview}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            bounces={false}
            showsVerticalScrollIndicator={true}
            onError={(syntheticEvent) => {
              const { description } = syntheticEvent.nativeEvent;
              setLoadError(description);
            }}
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
  errorDetail: { color: '#c4b0a0', fontSize: 12, textAlign: 'center' },
});
