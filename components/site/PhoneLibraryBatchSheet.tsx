import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState } from 'react';
import {
  AppState, FlatList, Image, Keyboard, KeyboardAvoidingView, Linking, Modal, Pressable,
  StyleSheet, Text, TextInput, View,
} from 'react-native';
import { IosNavBackButton, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { DateStripCalendarModal } from '@/components/site/ReportDateStrip';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme } from '@/constants/app-theme';
import { useAppWindowDimensions } from '@/hooks/use-app-window-dimensions';
import { addDays, getLocalDateString } from '@/lib/dateUtils';
import { isSiteImageDate } from '@/lib/siteImageLibrary';
import {
  getPhonePhotoPermission, hasFullPhotoAccess, listPhoneLibraryPhotos, type PhoneImage, type PhoneLibraryRange,
} from '@/lib/sitePhoneAlbums';

type Props = {
  linkedCount: number;
  onClose: () => void;
  onCommit: (photos: PhoneImage[]) => Promise<void>;
  onClear: () => Promise<void>;
};

export function PhoneLibraryBatchSheet({ linkedCount, onClose, onCommit, onClear }: Props) {
  const bottom = useIosBottomInset(10);
  const { width } = useAppWindowDimensions();
  const panelWidth = Math.min(width, 680);
  const tileSize = (panelWidth - 48) / 3;
  const [mode, setMode] = useState<'dates' | 'all'>('dates');
  const [range, setRange] = useState<PhoneLibraryRange>(() => {
    const today = new Date();
    return { from: getLocalDateString(addDays(today, -29)), through: getLocalDateString(today) };
  });
  const [calendar, setCalendar] = useState<keyof PhoneLibraryRange | null>(null);
  const [permission, setPermission] = useState<Awaited<ReturnType<typeof getPhonePhotoPermission>>>();
  const [candidates, setCandidates] = useState<PhoneImage[] | null>(null);
  const [excluded, setExcluded] = useState(new Set<string>());
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [message, setMessage] = useState('');
  const scan = useRef<AbortController | null>(null);
  const mutation = useRef(false);
  const allowed = hasFullPhotoAccess(permission ?? null);
  const selectedCount = (candidates?.length ?? 0) - excluded.size;

  useEffect(() => {
    let active = true;
    let request = 0;
    const check = async () => {
      const current = ++request;
      try {
        const next = await getPhonePhotoPermission();
        if (!active || current !== request) return;
        setPermission(next);
        if (!hasFullPhotoAccess(next)) {
          scan.current?.abort();
          setCandidates(null);
          setExcluded(new Set());
        }
      } catch {
        if (active && current === request) {
          scan.current?.abort();
          setPermission(null);
          setCandidates(null);
          setExcluded(new Set());
          setMessage('無法確認相片權限，請重開批次加入畫面。');
        }
      }
    };
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => {
      active = false;
      scan.current?.abort();
      subscription.remove();
    };
  }, []);

  function resetPreview() {
    setCandidates(null);
    setExcluded(new Set());
    setMessage('');
  }

  function editDate(field: keyof PhoneLibraryRange, value: string) {
    setRange((current) => ({ ...current, [field]: value }));
    resetPreview();
  }

  async function preview() {
    if (scan.current || mutation.current) return;
    Keyboard.dismiss();
    resetPreview();
    const controller = new AbortController();
    scan.current = controller;
    setScanning(true);
    try {
      if (!allowed) {
        const next = await getPhonePhotoPermission(true);
        if (controller.signal.aborted) return;
        setPermission(next);
        if (!hasFullPhotoAccess(next)) return;
      }
      const photos = await listPhoneLibraryPhotos(mode === 'dates' ? range : null,
        (count, total) => setMessage(`正在讀取 ${count} / ${total} 張…`), controller.signal);
      if (controller.signal.aborted) return;
      setCandidates(photos);
      setMessage(photos.length ? '' : '這個範圍沒有可加入的照片。');
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof Error ? error.message : '無法讀取照片。');
    } finally {
      scan.current = null;
      setScanning(false);
    }
  }

  async function save(clear: boolean) {
    if (mutation.current) return;
    mutation.current = true;
    setSaving(true);
    setMessage('');
    try {
      if (clear) await onClear();
      else if (candidates) await onCommit(candidates.filter((photo) => !excluded.has(photo.phone.assetId)));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '無法儲存照片搜尋範圍。');
    } finally {
      mutation.current = false;
      setSaving(false);
    }
  }

  function toggle(assetId: string) {
    setExcluded((current) => {
      const next = new Set(current);
      if (next.has(assetId)) next.delete(assetId);
      else next.add(assetId);
      return next;
    });
  }

  const locked = scanning || saving;
  const close = () => { if (!mutation.current) onClose(); };
  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={close}>
      <IosScreen>
        <IosNavBar title="圖庫批次加入" showHome={false}
          leftExtra={<IosNavBackButton onPress={close} disabled={saving} />} />
        <KeyboardAvoidingView behavior="padding" style={styles.fill}>
          <FlatList data={candidates ?? []} numColumns={3} extraData={excluded}
            keyExtractor={(photo) => photo.id} keyboardShouldPersistTaps="handled"
            contentContainerStyle={[styles.list, { maxWidth: panelWidth }]} columnWrapperStyle={styles.columns}
            ListHeaderComponent={<View style={styles.controls}>
              <Text style={styles.hint}>將選取的照片加入本機搜尋範圍。原照留在 iPhone「照片」。</Text>
              <View style={styles.row}>
                {(['dates', 'all'] as const).map((item) => (
                  <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: item === mode }}
                    disabled={locked} onPress={() => { setMode(item); resetPreview(); }}
                    style={[styles.mode, item === mode && styles.modeSelected]}>
                    <Ionicons name={item === 'dates' ? 'calendar-outline' : 'images-outline'} size={18} color={AppTheme.accentSoft} />
                    <Text style={styles.label}>{item === 'dates' ? '依日期' : '全部照片'}</Text>
                  </Pressable>
                ))}
              </View>
              {mode === 'dates' ? <View style={styles.row}>
                {(['from', 'through'] as const).map((field) => (
                  <View key={field} style={styles.dateField}>
                    <Text style={styles.hint}>{field === 'from' ? '開始日期' : '結束日期'}</Text>
                    <View style={styles.dateInput}>
                      <TextInput value={range[field]} editable={!locked} onChangeText={(value) => editDate(field, value)}
                        accessibilityLabel={field === 'from' ? '開始日期' : '結束日期'} maxLength={10}
                        autoCorrect={false} autoCapitalize="none" placeholder="YYYY-MM-DD"
                        placeholderTextColor={AppTheme.textMuted} style={styles.dateText} />
                      <Pressable accessibilityRole="button" accessibilityLabel={field === 'from' ? '選擇開始日期' : '選擇結束日期'}
                        disabled={locked} onPress={() => { Keyboard.dismiss(); setCalendar(field); }} style={styles.calendarButton}>
                        <Ionicons name="calendar-outline" size={20} color={AppTheme.accentSoft} />
                      </Pressable>
                    </View>
                  </View>
                ))}
              </View> : <Text style={styles.hint}>全部照片可能包含私人影像。請先預覽，再取消不必加入的照片。</Text>}
              {permission !== undefined && !allowed && permission?.status !== 'undetermined' ? (
                <>
                  <Text style={styles.hint}>批次搜尋需要完整相片取用權限。</Text>
                  <AppButton title="開啟 iPhone 設定" variant="secondary"
                    onPress={() => void Linking.openSettings().catch(() => setMessage('無法開啟 iPhone 設定。'))} />
                </>
              ) : <AppButton title="預覽照片" variant="secondary" loading={scanning} disabled={saving || permission === undefined}
                onPress={() => void preview()} />}
              {!!message && <Text accessibilityLiveRegion="polite" style={styles.hint}>{message}</Text>}
              {!!linkedCount && !candidates && <View style={styles.row}>
                <Text style={[styles.hint, styles.fill]}>已加入 {linkedCount} 張</Text>
                <AppButton title={confirmClear ? '確認清除批次範圍' : '清除批次範圍'} size="compact"
                  variant={confirmClear ? 'destructive' : 'plain'} disabled={locked}
                  onPress={() => confirmClear ? void save(true) : setConfirmClear(true)} />
                {confirmClear && <AppButton title="取消" size="compact" variant="plain" disabled={locked}
                  onPress={() => setConfirmClear(false)} />}
              </View>}
              {confirmClear && !candidates && <Text style={styles.hint}>只清除批次搜尋範圍，iPhone 原照會保留。</Text>}
              {!!candidates?.length && <View style={styles.row}>
                <Text style={[styles.label, styles.fill]}>已選 {selectedCount} / {candidates.length} 張</Text>
                <AppButton title={excluded.size ? '全選' : '取消全選'} size="compact" variant="plain" disabled={saving}
                  onPress={() => setExcluded(new Set(excluded.size ? [] : candidates.map((photo) => photo.phone.assetId)))} />
              </View>}
            </View>}
            renderItem={({ item }) => {
              const checked = !excluded.has(item.phone.assetId);
              return <Pressable accessibilityRole="checkbox" accessibilityState={{ checked }}
                accessibilityLabel={`${item.name} ${item.date}`} disabled={saving} onPress={() => toggle(item.phone.assetId)}
                style={[styles.tile, { width: tileSize, height: tileSize }, !checked && styles.unchecked]}>
                <Image source={{ uri: item.phone.uri }} resizeMode="cover" style={StyleSheet.absoluteFill} />
                <View style={[styles.badge, checked && styles.badgeOn]}>
                  {checked && <Ionicons name="checkmark" color={AppTheme.textOnPrimary} size={17} />}
                </View>
              </Pressable>;
            }}
          />
          {!!candidates?.length && <View style={[styles.footer, { paddingBottom: bottom }]}>
            <AppButton title={`加入搜尋範圍（${selectedCount} 張）`} loading={saving}
              disabled={!selectedCount || !allowed} onPress={() => void save(false)} />
          </View>}
        </KeyboardAvoidingView>
        {calendar && <DateStripCalendarModal visible accentColor={AppTheme.accent}
          selectedDate={isSiteImageDate(range[calendar]) ? range[calendar] : null}
          onSelect={(date) => { editDate(calendar, date); setCalendar(null); }} onClose={() => setCalendar(null)} />}
      </IosScreen>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  list: { width: '100%', alignSelf: 'center', paddingHorizontal: 16, paddingVertical: 12 },
  controls: { gap: 10, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  columns: { gap: 8, marginBottom: 8 },
  hint: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19 },
  label: { color: AppTheme.text, fontSize: 15, fontWeight: '700' },
  mode: {
    flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 6,
    borderRadius: AppTheme.radius.md, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card,
  },
  modeSelected: { borderColor: AppTheme.accent, backgroundColor: AppTheme.accentMuted },
  dateField: { flex: 1, gap: 4, minWidth: 130 },
  dateInput: {
    flexDirection: 'row', alignItems: 'center', borderRadius: AppTheme.radius.md, borderWidth: 1,
    borderColor: AppTheme.border, backgroundColor: AppTheme.card, paddingLeft: 9,
  },
  dateText: { flex: 1, minHeight: 44, color: AppTheme.text, fontSize: 15 },
  calendarButton: { width: 42, height: 44, justifyContent: 'center', alignItems: 'center' },
  tile: {
    overflow: 'hidden', borderRadius: AppTheme.radius.md, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border,
  },
  unchecked: { opacity: 0.54 },
  badge: {
    position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, borderWidth: 1,
    borderColor: AppTheme.white, alignItems: 'center', justifyContent: 'center', backgroundColor: '#0008',
  },
  badgeOn: { backgroundColor: AppTheme.primaryFill, borderColor: AppTheme.primaryFill },
  footer: {
    paddingHorizontal: 16, paddingTop: 8, borderTopWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.surface,
  },
});
