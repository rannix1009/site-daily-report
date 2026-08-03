import React, { useState, useRef } from 'react';
import { View, StyleSheet, TouchableOpacity, Alert } from 'react-native';
import WebView, { WebViewMessageEvent } from 'react-native-webview';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Ionicons } from '@expo/vector-icons';
import { IosNavBar, IosScreen } from '@/components/ios/IosNavBar';

// This script overrides window.print() to serialize the DOM with current input values
// and send it back to React Native for printing.
const INJECTED_JAVASCRIPT = [
  '(function() {',
  '  var originalPrint = window.print;',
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
  '        el.innerHTML = el.value;',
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
  /** Either a data:text/html;base64,... URI or a plain HTML string */
  htmlSource: string;
  onBack: () => void;
}) {
  const [printing, setPrinting] = useState(false);
  const webViewRef = useRef<WebView>(null);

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
        } catch (printError) {
          console.error('Print Error:', printError);
          Alert.alert('產生 PDF 失敗', String(printError));
        } finally {
          setPrinting(false);
        }
      }
    } catch (e) {
      console.error('WebView message parse error:', e);
    }
  };

  return (
    <IosScreen>
      <IosNavBar
        title={title}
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
        <WebView
          ref={webViewRef}
          source={htmlSource.startsWith('data:') ? { uri: htmlSource } : { html: htmlSource }}
          originWhitelist={['*']}
          injectedJavaScript={INJECTED_JAVASCRIPT}
          onMessage={handleMessage}
          style={styles.webview}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          scalesPageToFit={false}
          bounces={false}
          showsVerticalScrollIndicator={false}
          showsHorizontalScrollIndicator={false}
        />
      </View>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#120e0b',
  },
  webview: {
    flex: 1,
    backgroundColor: 'transparent',
  },
});
