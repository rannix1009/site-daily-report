import { Image } from 'expo-image';
import React, { useMemo, useRef, useState } from 'react';
import { PanResponder, Platform, StyleSheet, View, type ViewStyle } from 'react-native';
import { AppTheme } from '@/constants/app-theme';
import type { ImageRegion, ImageSource } from '@/lib/siteImageLibrary';

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const webTouch: ViewStyle & { touchAction?: 'none' } = Platform.OS === 'web' ? { touchAction: 'none' } : {};

export function SiteImageCrop({ source, selecting, region, onRegionChange }: {
  source: ImageSource;
  selecting: boolean;
  region: ImageRegion | null;
  onRegionChange: (region: ImageRegion | null) => void;
}) {
  const [size, setSize] = useState({ width: 0, height: 265 });
  const [dimensions, setDimensions] = useState({ width: source.width || 1, height: source.height || 1 });
  const scale = Math.min(size.width / dimensions.width, size.height / dimensions.height);
  const width = dimensions.width * scale, height = dimensions.height * scale;
  const start = useRef({ x: 0, y: 0 });
  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => selecting && width > 0 && height > 0,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (event) => {
      start.current = {
        x: clamp(event.nativeEvent.locationX / width),
        y: clamp(event.nativeEvent.locationY / height),
      };
      onRegionChange(null);
    },
    onPanResponderMove: (_, gesture) => {
      const x = clamp(start.current.x + gesture.dx / width);
      const y = clamp(start.current.y + gesture.dy / height);
      onRegionChange({
        x: Math.min(x, start.current.x), y: Math.min(y, start.current.y),
        width: Math.abs(x - start.current.x), height: Math.abs(y - start.current.y),
      });
    },
  }), [selecting, width, height, onRegionChange]);

  return (
    <View style={styles.frame} onLayout={({ nativeEvent }) => setSize(nativeEvent.layout)}>
      <View style={{ width, height }}>
        <Image
          accessibilityLabel="搜尋照片"
          source={{ uri: source.uri }}
          contentFit="contain"
          style={StyleSheet.absoluteFill}
          onLoad={({ source: loaded }) => {
            if (loaded.width && loaded.height) {
              setDimensions((current) => current.width === loaded.width && current.height === loaded.height
                ? current : { width: loaded.width, height: loaded.height });
            }
          }}
        />
        {selecting && (
          <View testID="image-crop-surface" accessibilityLabel="框選搜尋範圍"
            style={[StyleSheet.absoluteFill, webTouch]} {...responder.panHandlers}>
            {!!region && (
              <View pointerEvents="none" style={[styles.crop, {
                left: region.x * width, top: region.y * height,
                width: region.width * width, height: region.height * height,
              }]} />
            )}
          </View>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: {
    height: 265, backgroundColor: AppTheme.bg, borderRadius: AppTheme.radius.lg,
    overflow: 'hidden', alignItems: 'center', justifyContent: 'center',
  },
  crop: { position: 'absolute', borderWidth: 2, borderColor: AppTheme.accentSoft, backgroundColor: AppTheme.accentMuted },
});
