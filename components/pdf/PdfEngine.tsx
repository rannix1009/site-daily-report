import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import React, { useCallback, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import WebView from 'react-native-webview';

import engineSource from '@/assets/pdf-tools/engine.txt';
import writerSource from '@/assets/pdf-editor/pdf-lib-1.17.1.txt';
import rendererSource from '@/assets/pdf-editor/pdfjs-5.4.624.txt';
import resourcesSource from '@/assets/pdf-editor/pdfjs-resources.txt';
import workerSource from '@/assets/pdf-editor/pdfjs-worker-5.4.624.txt';

/**
 * PDF 工具的背景引擎：一個看不見的 WebView，沿用「表單範本」「高畫質圖片擷取」已經內建的
 * pdf.js（顯示）和 pdf-lib（輸出），App 不用多裝東西。
 */
export type PdfEngineHandle = {
  call: <T>(action: string, payload?: Record<string, unknown>) => Promise<T>;
};

const chunkSize = 192 * 1024;
const baseUrl = 'https://localhost/pdf-tools/';
const sources = [engineSource, rendererSource, workerSource, writerSource, resourcesSource];

async function readAsset(source: number) {
  const asset = Asset.fromModule(source);
  if (Platform.OS === 'web') {
    const response = await fetch(asset.uri);
    if (!response.ok) throw new Error('載入 PDF 工具失敗');
    return response.text();
  }
  const { localUri } = await asset.downloadAsync();
  if (!localUri) throw new Error('找不到 PDF 工具');
  return new File(localUri).text();
}

let pagePromise: Promise<string> | null = null;
/** 引擎網頁只組一次（資源約 6 MB，重複讀很慢） */
function buildPage() {
  pagePromise ||= Promise.all(sources.map(readAsset)).then(([engine, renderer, worker, writer, resources]) => {
    const libraries = JSON.stringify({ renderer, worker, writer, resources }).replace(/</g, '\\u003c');
    return '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">' +
      '</head><body><script>window.pdfToolsAssets=' + libraries + ';</script><script>' + engine + '</script></body></html>';
  }).catch(error => {
    pagePromise = null;
    throw error;
  });
  return pagePromise;
}

type Waiting = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type Incoming = { count: number; parts: string[] };

export function PdfEngine({ ref, onRestart, onFailure }: {
  ref: Ref<PdfEngineHandle>;
  /** 手機把背景網頁關掉（記憶體不足）後又重新開好：要把檔案重新交給引擎 */
  onRestart: () => void;
  onFailure: (message: string) => void;
}) {
  const web = useRef<WebView>(null);
  const frame = useRef<HTMLIFrameElement>(null);
  const [page, setPage] = useState('');
  const [generation, setGeneration] = useState(0);
  const waiting = useRef(new Map<string, Waiting>());
  const incoming = useRef(new Map<string, Incoming>());
  const ready = useRef<{ promise: Promise<void>; resolve: () => void } | null>(null);
  const started = useRef(false);
  const counter = useRef(0);

  const resetReady = useCallback(() => {
    let resolve = () => {};
    const promise = new Promise<void>(done => { resolve = done; });
    ready.current = { promise, resolve };
  }, []);
  if (!ready.current) resetReady();

  useEffect(() => {
    let active = true;
    buildPage().then(html => { if (active) setPage(html); })
      .catch(() => { if (active) onFailure('PDF 工具載入失敗，請離開後再開一次。'); });
    return () => { active = false; };
  }, [onFailure]);

  const failAll = useCallback((message: string) => {
    for (const { reject } of waiting.current.values()) reject(new Error(message));
    waiting.current.clear();
    incoming.current.clear();
  }, []);

  const receive = useCallback((raw: string) => {
    let part: { ready?: boolean; id?: string; index?: number; total?: number; body?: string };
    try { part = JSON.parse(raw); } catch { return; }
    if (part.ready) {
      ready.current?.resolve();
      if (started.current) onRestart();
      started.current = true;
      return;
    }
    const { id, index, total, body } = part;
    if (typeof id !== 'string' || typeof body !== 'string' || !Number.isInteger(index) || !Number.isInteger(total)) return;
    if (!waiting.current.has(id) || total! < 1 || index! < 0 || index! >= total!) return;
    const transfer = incoming.current.get(id) ?? { count: 0, parts: new Array<string>(total!) };
    if (transfer.parts[index!] !== undefined) return;
    transfer.parts[index!] = body;
    transfer.count++;
    if (transfer.count < total!) { incoming.current.set(id, transfer); return; }
    incoming.current.delete(id);
    const handler = waiting.current.get(id)!;
    waiting.current.delete(id);
    try {
      const result = JSON.parse(transfer.parts.join('')) as { value?: unknown; error?: string };
      if (result.error) handler.reject(new Error(result.error));
      else handler.resolve(result.value);
    } catch {
      handler.reject(new Error('資料傳送失敗，請再試一次。'));
    }
  }, [onRestart]);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const listen = (event: MessageEvent) => {
      if (event.source === frame.current?.contentWindow && typeof event.data?.pdfToolsOut === 'string') receive(event.data.pdfToolsOut);
    };
    window.addEventListener('message', listen);
    return () => window.removeEventListener('message', listen);
  }, [receive]);

  useEffect(() => () => failAll('PDF 工具已關閉'), [failAll]);

  const sendPart = useCallback((part: { id: string; index: number; total: number; body: string }) => {
    if (Platform.OS === 'web') frame.current?.contentWindow?.postMessage({ pdfToolsIn: part }, '*');
    else web.current?.injectJavaScript('window.pdfToolsIn(' + JSON.stringify(part).replace(/[\u2028\u2029]/g,
      character => character === '\u2028' ? '\\u2028' : '\\u2029') + ');true;');
  }, []);

  useImperativeHandle(ref, () => ({
    call: async <T,>(action: string, payload: Record<string, unknown> = {}) => {
      await ready.current!.promise;
      const id = 'm' + (++counter.current) + '_' + Date.now().toString(36);
      const json = JSON.stringify({ action, payload });
      const total = Math.max(1, Math.ceil(json.length / chunkSize));
      const result = new Promise<T>((resolve, reject) => {
        waiting.current.set(id, { resolve: value => resolve(value as T), reject });
      });
      for (let index = 0; index < total; index++) {
        sendPart({ id, index, total, body: json.slice(index * chunkSize, (index + 1) * chunkSize) });
      }
      return result;
    },
  }), [sendPart]);

  /* 手機把背景網頁關掉了：重新開一個，開好之後 onRestart 會把檔案重新交給它 */
  const revive = useCallback(() => {
    failAll('手機記憶體不足，PDF 工具重新啟動了，請再試一次。');
    resetReady();
    setGeneration(value => value + 1);
  }, [failAll, resetReady]);

  if (!page) return null;
  return <View pointerEvents="none" style={styles.hidden} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    {Platform.OS === 'web' ? React.createElement('iframe', {
      title: 'PDF 引擎', ref: frame, srcDoc: page, sandbox: 'allow-scripts',
      style: { border: 0, width: 1, height: 1 },
    }) : <WebView key={generation} ref={web} source={{ html: page, baseUrl }} style={styles.web}
      originWhitelist={['about:blank', 'https://localhost']}
      onShouldStartLoadWithRequest={({ url }) => url === baseUrl || url === 'about:blank'}
      javaScriptEnabled onMessage={event => receive(event.nativeEvent.data)}
      onContentProcessDidTerminate={revive} onRenderProcessGone={revive} />}
  </View>;
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', left: 0, top: 0, width: 2, height: 2, opacity: 0.01, overflow: 'hidden' },
  web: { width: 2, height: 2, backgroundColor: 'transparent' },
});
