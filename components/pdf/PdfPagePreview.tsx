import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppTheme } from '@/constants/app-theme';
import type { PdfToolPage } from '@/lib/pdfTools';
import { PdfDockButton } from './PdfDockButton';

/** 點縮圖後的全螢幕預覽：可以兩指放大，下方有上一頁、標註、刪除、下一頁 */
export function PdfPagePreview({
  page, total, fileName, image, marked, cropped, ratio, onReset, onClose, onPrev, onNext, onAnnotate, onDelete,
}: {
  page: PdfToolPage;
  total: number;
  fileName: string;
  /** 已經畫好的頁面圖片；還在畫時是 null */
  image: string | null;
  marked: boolean;
  cropped: boolean;
  /** 頁面寬÷高（裁剪過就是裁好的比例） */
  ratio: number;
  /** 拿掉標註和裁剪 */
  onReset: () => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
  onAnnotate: () => void;
  onDelete: () => void;
}) {
  const insets = useSafeAreaInsets();
  const [box, setBox] = useState({ w: 0, h: 0 });
  const fit = box.w && box.h ? (box.w / box.h > ratio
    ? { width: box.h * ratio, height: box.h } : { width: box.w, height: box.w / ratio }) : null;

  return <View style={[styles.screen, { paddingTop: insets.top }]} accessibilityViewIsModal>
    <View style={styles.top}>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="關閉預覽" hitSlop={8} style={styles.close}>
        <Ionicons name="close" size={26} color={AppTheme.text} />
      </Pressable>
      <View style={styles.titleBox}>
        <Text style={styles.title}>第 {page.number} / {total} 頁</Text>
        <Text style={styles.subtitle} numberOfLines={1}>{fileName}・原檔第 {page.page} 頁</Text>
      </View>
      <View style={styles.close} />
    </View>
    {(marked || cropped) && <View style={styles.markedBar}>
      <Ionicons name={cropped ? 'crop' : 'brush'} size={14} color={AppTheme.accentSoft} />
      <Text style={styles.markedText}>
        {marked && cropped ? '這頁有標註和裁剪' : cropped ? '這頁有裁剪' : '這頁有標註'}，匯出時才會套用（原本的內容不會被改）
      </Text>
      <Pressable onPress={onReset} accessibilityRole="button" accessibilityLabel="還原這一頁" hitSlop={8}>
        <Text style={styles.resetText}>還原</Text>
      </Pressable>
    </View>}
    <View style={styles.stage} onLayout={({ nativeEvent: { layout } }) => setBox({ w: layout.width - 24, h: layout.height - 24 })}>
      {fit && <ScrollView style={styles.fill} contentContainerStyle={styles.center} maximumZoomScale={4} minimumZoomScale={1}
        centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false} bouncesZoom>
        <View style={[styles.paper, fit]}>
          {image ? <Image source={{ uri: image }} style={fit} resizeMode="contain" accessibilityLabel={`第 ${page.number} 頁`} />
            : <ActivityIndicator color={AppTheme.textOnPrimary} />}
        </View>
      </ScrollView>}
    </View>
    <Text style={styles.hint}>兩指可以放大查看</Text>
    <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <PdfDockButton icon="chevron-back" label="上一頁" onPress={onPrev} disabled={page.number <= 1} />
      <PdfDockButton icon="brush-outline" label="標註" onPress={onAnnotate} />
      <PdfDockButton icon="trash-outline" label="刪除這頁" onPress={onDelete} danger />
      <PdfDockButton icon="chevron-forward" label="下一頁" onPress={onNext} disabled={page.number >= total} />
    </View>
  </View>;
}

const styles = StyleSheet.create({
  screen: { ...StyleSheet.absoluteFillObject, zIndex: 50, backgroundColor: AppTheme.bg },
  top: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, height: 52 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleBox: { flex: 1, alignItems: 'center' },
  title: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  subtitle: { color: AppTheme.textMuted, fontSize: 12 },
  markedBar: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginHorizontal: 16, paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: AppTheme.radius.sm, backgroundColor: AppTheme.accentMuted,
  },
  markedText: { color: AppTheme.accentSoft, fontSize: 12, flex: 1 },
  resetText: { color: AppTheme.text, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' },
  stage: { flex: 1, padding: 12 },
  fill: { flex: 1 },
  center: { flexGrow: 1, alignItems: 'center', justifyContent: 'center' },
  paper: { backgroundColor: AppTheme.white, alignItems: 'center', justifyContent: 'center', boxShadow: AppTheme.shadow.floating },
  hint: { color: AppTheme.textDim, fontSize: 12, textAlign: 'center', marginBottom: 6 },
  dock: {
    flexDirection: 'row', gap: 8, paddingHorizontal: 16, paddingTop: 8,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
  },
});
