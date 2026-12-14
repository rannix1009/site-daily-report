import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRef, useState } from 'react';
import { Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IosNavBar } from '@/components/ios/IosNavBar';
import { AlbumPhotoActions } from '@/components/photo/album-photo-actions';
import { AppTheme } from '@/constants/app-theme';
import { currentMediaUri } from '@/lib/persistentFiles';

type Props = {
  uri?: string;
  photoUris?: readonly string[];
  onClose(): void;
  onEdit?(): void;
};

const originalView = { scale: 1, x: 0, y: 0 };
type Size = { width: number; height: number };

function limitOffset(view: typeof originalView, frame: Size, image: Size) {
  'worklet';
  if (!image.width || !image.height) return { ...view, x: 0, y: 0 };
  const fit = Math.min(frame.width / image.width, frame.height / image.height);
  const xLimit = Math.max(0, (image.width * fit * view.scale - frame.width) / 2);
  const yLimit = Math.max(0, (image.height * fit * view.scale - frame.height) / 2);
  return { scale: view.scale, x: Math.max(-xLimit, Math.min(xLimit, view.x)), y: Math.max(-yLimit, Math.min(yLimit, view.y)) };
}

function ZoomablePhoto({ uri }: { uri: string }) {
  const frame = useSharedValue<Size>({ width: 0, height: 0 });
  const image = useSharedValue<Size>({ width: 0, height: 0 });
  const view = useSharedValue(originalView);
  const start = useSharedValue({ ...originalView, focalX: 0, focalY: 0 });
  const pinching = useSharedValue(false);
  const [failed, setFailed] = useState(false);

  const pinch = Gesture.Pinch()
    .onStart((event) => {
      pinching.value = true;
      start.value = {
        ...view.value, focalX: event.focalX - frame.value.width / 2, focalY: event.focalY - frame.value.height / 2,
      };
    })
    .onUpdate((event) => {
      const initial = start.value;
      const viewport = frame.value;
      const scale = Math.max(1, Math.min(5, initial.scale * event.scale));
      const factor = scale / initial.scale;
      view.value = limitOffset({
        scale,
        x: event.focalX - viewport.width / 2 - (initial.focalX - initial.x) * factor,
        y: event.focalY - viewport.height / 2 - (initial.focalY - initial.y) * factor,
      }, viewport, image.value);
    })
    .onFinalize(() => { pinching.value = false; });

  const pan = Gesture.Pan().maxPointers(1).onChange((event) => {
    if (pinching.value || event.numberOfPointers !== 1 || view.value.scale === 1) return;
    const position = view.value;
    view.value = limitOffset({
      scale: position.scale, x: position.x + event.changeX, y: position.y + event.changeY,
    }, frame.value, image.value);
  });

  const transform = useAnimatedStyle(() => {
    const { x, y, scale } = limitOffset(view.value, frame.value, image.value);
    return { transform: [{ translateX: x }, { translateY: y }, { scale }] };
  });

  return (
    <GestureDetector gesture={Gesture.Simultaneous(pinch, pan)} touchAction="none">
      <View collapsable={false} style={styles.viewport}
        onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          frame.value = { width, height };
        }}>
        {failed ? <Text style={styles.hint}>無法讀取這張照片</Text> : (
          <Animated.View style={[StyleSheet.absoluteFill, transform]}>
            <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="contain"
              accessibilityLabel="預覽照片" onError={() => setFailed(true)}
              onLoad={({ source: { width, height } }) => { image.value = { width, height }; }} />
          </Animated.View>
        )}
      </View>
    </GestureDetector>
  );
}

function ToolbarButton({ label, icon, disabled, onPress }: {
  label: string;
  icon: 'close' | 'create-outline';
  disabled: boolean;
  onPress(): void;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
      onPress={onPress} style={({ pressed }) => [styles.toolbarButton, (pressed || disabled) && styles.dimmed]}>
      <Ionicons name={icon} size={19} color={AppTheme.accentSoft} />
      <Text style={styles.toolbarLabel}>{label}</Text>
    </Pressable>
  );
}

export function EditablePhotoPreviewModal({ uri, photoUris, onClose, onEdit }: Props) {
  const savingRef = useRef(false);
  const [saving, setSaving] = useState(false);
  const [closingForEdit, setClosingForEdit] = useState(false);
  const editAfterDismiss = useRef<(() => void) | null>(null);
  const close = () => {
    if (!savingRef.current && !editAfterDismiss.current) onClose();
  };
  const edit = () => {
    if (savingRef.current || !onEdit || editAfterDismiss.current) return;
    if (Platform.OS !== 'ios') { onEdit(); return; }
    editAfterDismiss.current = onEdit;
    setClosingForEdit(true);
  };

  return (
    <Modal visible={!!uri && !closingForEdit} presentationStyle="fullScreen" animationType="fade"
      onRequestClose={close} onDismiss={() => {
        const next = editAfterDismiss.current;
        if (!next) return;
        editAfterDismiss.current = null;
        next();
        setClosingForEdit(false);
      }}>
      {uri && (
        <GestureHandlerRootView style={styles.root} key={uri}>
          <SafeAreaView style={styles.root} edges={['left', 'right', 'bottom']} pointerEvents={closingForEdit ? 'none' : 'auto'}>
            <IosNavBar title="照片預覽" showHome={false}
              leftExtra={<ToolbarButton label="關閉" icon="close" disabled={saving} onPress={close} />}
              right={onEdit && <ToolbarButton label="編輯" icon="create-outline" disabled={saving} onPress={edit} />} />
            <ZoomablePhoto uri={currentMediaUri(uri)} />
            <View style={styles.footer}>
              <Text style={styles.hint}>雙指縮放 · 放大後可拖移</Text>
              <AlbumPhotoActions photos={photoUris} currentPhoto={uri}
                onSavingChange={(active) => { savingRef.current = active; setSaving(active); }} />
            </View>
          </SafeAreaView>
        </GestureHandlerRootView>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: AppTheme.surface },
  toolbarButton: {
    minHeight: AppTheme.control.minimumHitSize, paddingHorizontal: AppTheme.spacing.xs,
    flexDirection: 'row', alignItems: 'center', gap: AppTheme.spacing.xxs,
  },
  toolbarLabel: { ...AppTheme.typography.subheadline, color: AppTheme.accentSoft, fontWeight: '600' },
  dimmed: { opacity: 0.5 },
  viewport: { flex: 1, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.black },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
    gap: AppTheme.spacing.xs, paddingHorizontal: AppTheme.spacing.md, paddingVertical: AppTheme.spacing.sm,
  },
  hint: { ...AppTheme.typography.caption, color: AppTheme.textMuted, textAlign: 'center' },
});
