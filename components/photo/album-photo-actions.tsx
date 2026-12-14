import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme } from '@/constants/app-theme';
import { currentMediaUri } from '@/lib/persistentFiles';
import { requestPhotoLibraryWritePermissionAsync, savePhotoCopyToLibraryAsync } from '@/lib/photoLibrary';

type Props = {
  photos?: readonly string[];
  currentPhoto?: string;
  onSavingChange?(saving: boolean): void;
};

export function AlbumPhotoActions({ photos, currentPhoto, onSavingChange }: Props) {
  const [operation, setOperation] = useState<'current' | 'all' | null>(null);
  const [message, setMessage] = useState('');
  const inFlight = useRef(false);
  const saved = useRef(new Set<string>());
  const { width, fontScale } = useWindowDimensions();
  if (Platform.OS === 'web') return null;

  const current = currentPhoto ? currentMediaUri(currentPhoto) : undefined;
  const all = [...new Set([...(photos ?? []).filter(Boolean).map(currentMediaUri), ...(current ? [current] : [])])];
  if (!all.length) return null;

  const save = async (kind: 'current' | 'all') => {
    if (inFlight.current) return;
    const requested = kind === 'current' && current ? [current] : all;
    const remaining = requested.filter((uri) => !saved.current.has(uri));
    if (!remaining.length) {
      setMessage(requested.length === 1 ? '這張照片已存入相簿。' : '這批照片已全部存入相簿。');
      return;
    }

    inFlight.current = true;
    onSavingChange?.(true);
    setOperation(kind);
    setMessage('正在確認相簿權限…');
    try {
      if (!(await requestPhotoLibraryWritePermissionAsync())) {
        setMessage('請在手機設定中允許此 App 加入照片。');
        return;
      }
      for (const [index, uri] of remaining.entries()) {
        setMessage(`正在儲存 ${index + 1}／${remaining.length} 張…`);
        try {
          await savePhotoCopyToLibraryAsync(uri);
          saved.current.add(uri);
        } catch {
          // Continue exporting the rest when an older attachment is unreadable.
        }
      }
      const count = requested.filter((uri) => saved.current.has(uri)).length;
      setMessage(count === requested.length
        ? `已將 ${count} 張照片存入相簿。`
        : `已存入 ${count}／${requested.length} 張。可再按一次重試剩餘照片。`);
    } catch {
      setMessage('無法取得相簿權限，請稍後再試。');
    } finally {
      inFlight.current = false;
      onSavingChange?.(false);
      setOperation(null);
    }
  };

  const showCurrent = !!current && all.length > 1;
  const sideBySide = showCurrent && width / fontScale >= 360;
  return (
    <View style={current ? styles.viewerActions : styles.inlineActions}>
      <View style={current ? [styles.viewerRow, sideBySide && styles.horizontal] : styles.inlineRow}>
        {showCurrent && (
          <View style={sideBySide && styles.buttonSlot}>
            <AppButton title="儲存這張" accessibilityLabel="將這張照片存入相簿"
              variant="secondary" disabled={operation === 'all'} loading={operation === 'current'}
              onPress={() => void save('current')} />
          </View>
        )}
        <View style={sideBySide && styles.buttonSlot}>
          <AppButton
            title={all.length > 1 ? '儲存全部照片' : '儲存照片'}
            accessibilityLabel={`將這筆項目的 ${all.length} 張照片存入相簿`}
            variant={current ? 'primary' : 'secondary'} size={current ? 'regular' : 'compact'}
            icon={<Ionicons name="download-outline" size={16} color={current ? AppTheme.white : AppTheme.accentSoft} />}
            disabled={operation === 'current'} loading={operation === 'all'}
            onPress={() => void save('all')}
          />
        </View>
      </View>
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.message}>{message}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  viewerActions: { gap: AppTheme.spacing.xs },
  viewerRow: { gap: AppTheme.spacing.xs },
  horizontal: { flexDirection: 'row' },
  inlineActions: { alignItems: 'flex-end', gap: AppTheme.spacing.xxs },
  inlineRow: { alignSelf: 'flex-end' },
  buttonSlot: { flex: 1, minWidth: 0 },
  message: { ...AppTheme.typography.footnote, color: AppTheme.textSecondary, textAlign: 'right' },
});
