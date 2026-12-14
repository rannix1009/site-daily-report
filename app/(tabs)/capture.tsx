import { useIsFocused } from '@react-navigation/native';
import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import WebView from 'react-native-webview';

import geometrySource from '@/assets/capture/geometry.txt';
import zlibSource from '@/assets/capture/fflate-0.8.2.txt';
import jpegSource from '@/assets/capture/jpeg-js-0.4.4.txt';
import tilesSource from '@/assets/capture/tiles.txt';
import batchSource from '@/assets/capture/batch.txt';
import renderSource from '@/assets/capture/render.txt';
import studioPage from '@/assets/capture/studio.html';
import studioSource from '@/assets/capture/studio.txt';
import writerSource from '@/assets/pdf-editor/pdf-lib-1.17.1.txt';
import rendererSource from '@/assets/pdf-editor/pdfjs-5.4.624.txt';
import resourcesSource from '@/assets/pdf-editor/pdfjs-resources.txt';
import workerSource from '@/assets/pdf-editor/pdfjs-worker-5.4.624.txt';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { createCaptureFiles } from '@/lib/captureFiles';

const baseUrl = 'https://localhost/drawing-capture/';
const assets = [studioPage, geometrySource, renderSource, studioSource,
  rendererSource, workerSource, writerSource, resourcesSource, zlibSource, jpegSource, tilesSource, batchSource];

async function readAsset(source: number) {
  const asset = Asset.fromModule(source);
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('載入圖面工具失敗');
    return response.text();
  }
  const { localUri } = await asset.downloadAsync();
  if (!localUri) throw new Error('找不到圖面工具');
  return new File(localUri).text();
}

async function buildPage() {
  const [html, geometry, render, studio, renderer, worker, writer, resources, zlib, jpeg, tiles, batch] = await Promise.all(assets.map(readAsset));
  const libraries = JSON.stringify({ renderer, worker, writer, resources }).replace(/</g, '\\u003c');
  const palette = ['bg', 'card', 'inset', 'surface', 'border', 'text', 'textMuted', 'accent', 'accentSoft',
    'accentMuted', 'danger', 'textOnPrimary', 'success'] as const;
  const theme = palette.map(key => '--' + key + ':' + AppTheme[key]).join(';');
  return html.replace('/* THEME */', theme).replace('<!-- SCRIPTS -->', () =>
    '<script>window.captureAssets=' + libraries + ';</script><script>' +
    [zlib, jpeg, geometry, render, tiles, batch, studio].join('\n;\n') + '</script>');
}

export default function CaptureScreen() {
  const focused = useIsFocused();
  return focused ? <CaptureWorkspace /> : null;
}

function CaptureWorkspace() {
  const router = useRouter();
  const bottom = useIosBottomInset();
  const web = useRef<WebView>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const dirty = useRef(false);
  const converting = useRef(false);
  const [page, setPage] = useState('');
  const [failure, setFailure] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const files = useRef<ReturnType<typeof createCaptureFiles> | null>(null);

  useEffect(() => {
    let active = true;
    files.current = createCaptureFiles();
    setFailure(false);
    setPage('');
    dirty.current = false;
    converting.current = false;
    buildPage().then(html => { if (active) setPage(html); }).catch(() => { if (active) setFailure(true); });
    function receive(event: MessageEvent) {
      if (event.source === frame.current?.contentWindow && typeof event.data?.captureDirty === 'boolean') {
        dirty.current = event.data.captureDirty;
      }
      if (event.source === frame.current?.contentWindow && typeof event.data?.converting === 'boolean') {
        converting.current = event.data.converting;
      }
    }
    if (Platform.OS === 'web') window.addEventListener('message', receive);
    return () => {
      active = false;
      files.current?.dispose();
      if (Platform.OS === 'web') window.removeEventListener('message', receive);
    };
  }, [attempt]);

  async function respond(raw: string) {
    if (raw.length > 530000) return;
    let data;
    try { data = JSON.parse(raw); } catch { return; }
    if (data?.action === 'dirty') { dirty.current = !!data.value; return; }
    if (data?.action === 'converting') { converting.current = !!data.value; return; }
    const bridge = files.current;
    if (!Number.isSafeInteger(data?.id) || !bridge) return;
    const result = await bridge.handle(data).then(value => ({ value })).catch(error => ({
      error: error instanceof Error ? error.message : '讀寫失敗，請再試一次。',
    }));
    if (bridge !== files.current) return;
    const reply = JSON.stringify({ id: data.id, ...result }).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
    web.current?.injectJavaScript('window.captureReply(' + reply + ');true;');
  }

  function leave() {
    if (converting.current) {
      const wait = '請先取消轉換或等待完成，再返回首頁。';
      if (Platform.OS === 'web') window.alert(wait);
      else Alert.alert('正在轉換 PDF', wait);
      return;
    }
    const home = () => router.replace('/');
    const message = '離開後會清除本次框選與標註，原始檔案會保留。';
    if (!dirty.current) return home();
    if (Platform.OS === 'web') {
      if (window.confirm(message)) home();
    } else Alert.alert('離開圖面？', message, [
      { text: '繼續編輯', style: 'cancel' }, { text: '離開', style: 'destructive', onPress: home },
    ]);
  }

  return <IosScreen style={{ paddingBottom: bottom }}>
    <IosNavBar title="高畫質圖片擷取" onHome={leave} />
    {failure ? <View style={styles.center}>
      <Text style={styles.text}>圖面工具未能載入，請重新開啟檔案。</Text>
      <Pressable style={styles.button} onPress={() => setAttempt(n => n + 1)}>
        <Text style={styles.retry}>重新載入</Text>
      </Pressable>
    </View> : !page ? <View style={styles.center}><ActivityIndicator color={AppTheme.accent} /></View>
      : Platform.OS === 'web' ? <View style={styles.fill}>{React.createElement('iframe', {
        title: '高畫質圖片擷取工具', ref: frame, srcDoc: page, sandbox: 'allow-scripts allow-downloads',
        style: { border: 0, flex: 1, width: '100%', minHeight: 0, backgroundColor: AppTheme.bg },
      })}</View> : <WebView ref={web} style={styles.fill} source={{ html: page, baseUrl }}
        originWhitelist={['about:blank', 'https://localhost']} scrollEnabled={false} bounces={false}
        onShouldStartLoadWithRequest={({ url }) => url === baseUrl || url === 'about:blank'}
        onMessage={event => void respond(event.nativeEvent.data)}
        onContentProcessDidTerminate={() => setFailure(true)} onError={() => setFailure(true)} />}
  </IosScreen>;
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: AppTheme.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 18, gap: 8 },
  button: { padding: 14 },
  text: { color: AppTheme.text },
  retry: { color: AppTheme.accentSoft, fontWeight: '600' },
});
