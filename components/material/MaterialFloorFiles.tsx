/**
 * 材料管控 → 樓層 →「檔案儲存」：這層樓的照片和檔案（PDF、CAD、Excel、Word…）。
 * 檔案複製進 App 自己的資料夾（Documents/materialFiles），刪掉手機相簿或原檔也不會不見，備份時一起帶走。
 */
import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as Sharing from 'expo-sharing';
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator, Alert, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '@/components/ui/app-button';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AppTheme } from '@/constants/app-theme';
import {
  fileExtension, floorFiles, formatFileSize, loadMaterialFiles, MATERIAL_FILE_KIND_LABEL, MATERIAL_FILES_FOLDER,
  materialFileKind, renamedFileName, saveMaterialFiles, shareTypeOf, withFloorFiles,
  type MaterialFile, type MaterialFileKind, type MaterialFilesStore,
} from '@/lib/materialFiles';
import { currentMediaUri } from '@/lib/persistentFiles';

const KIND_ICON: Record<MaterialFileKind, ComponentProps<typeof Ionicons>['name']> = {
  image: 'image-outline', pdf: 'document-text-outline', cad: 'git-network-outline', excel: 'grid-outline',
  word: 'document-outline', other: 'document-outline',
};
/** 網頁版沒有手機資料夾，檔案直接存在瀏覽器裡，太大會塞不下 */
const WEB_LIMIT = 3 * 1024 * 1024;

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(title + '\n' + message);
  else Alert.alert(title, message);
}
function confirmDelete(title: string, message: string) {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(title + '\n' + message));
  return new Promise<boolean>(resolve => Alert.alert(title, message, [
    { text: '取消', style: 'cancel', onPress: () => resolve(false) },
    { text: '刪除', style: 'destructive', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}
function stamp(time: number) {
  const date = new Date(time);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getMonth() + 1}/${date.getDate()} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}
function newId() {
  return 'file-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
}

async function webDataUrl(uri: string) {
  const blob = await (await fetch(uri)).blob();
  if (blob.size > WEB_LIMIT) throw new Error('網頁版只能放 3 MB 以下的檔案，請在手機 App 裡加入。');
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('讀取檔案失敗'));
    reader.readAsDataURL(blob);
  });
}

/** 把選到的照片或檔案複製進 App 的資料夾，回傳新的位置 */
async function keepFile(uri: string, name: string): Promise<{ uri: string; size?: number }> {
  if (Platform.OS === 'web') return { uri: await webDataUrl(uri) };
  const directory = new Directory(Paths.document, MATERIAL_FILES_FOLDER);
  directory.create({ idempotent: true, intermediates: true });
  const extension = fileExtension(name) || fileExtension(uri.split(/[?#]/)[0]);
  const destination = new File(directory, newId() + (extension ? '.' + extension : ''));
  new File(uri).copy(destination);
  return { uri: destination.uri, size: destination.size || undefined };
}

/** 從手機刪掉 App 資料夾裡的這個檔案（網頁版沒有實體檔案） */
export function deleteStoredMaterialFile(file: Pick<MaterialFile, 'uri'>) {
  if (Platform.OS === 'web' || !file.uri.startsWith('file://')) return;
  try {
    const stored = new File(currentMediaUri(file.uri));
    if (stored.exists) stored.delete();
  } catch (error) {
    console.log('刪除材料檔案失敗', error);
  }
}

export function MaterialFloorFiles({ categoryId, categoryLabel, floorKey, bottomInset }: {
  categoryId: string;
  categoryLabel: string;
  floorKey: string;
  bottomInset: number;
}) {
  const insets = useSafeAreaInsets();
  const [store, setStore] = useState<MaterialFilesStore | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [busy, setBusy] = useState('');
  const [preview, setPreview] = useState<MaterialFile | null>(null);
  const [menu, setMenu] = useState<MaterialFile | null>(null);
  const [newName, setNewName] = useState('');
  const storeRef = useRef<MaterialFilesStore | null>(null);

  const load = useCallback(() => {
    setLoadFailed(false);
    loadMaterialFiles().then(next => { storeRef.current = next; setStore(next); })
      .catch(error => { console.log('讀取材料檔案失敗', error); setLoadFailed(true); });
  }, []);
  useEffect(load, [load]);

  const files = useMemo(() => store ? [...floorFiles(store, categoryId, floorKey)].sort((a, b) => b.addedAt - a.addedAt) : [],
    [store, categoryId, floorKey]);

  /** 改這層樓的檔案清單並存起來 */
  const commit = async (change: (current: MaterialFile[]) => MaterialFile[]) => {
    const current = storeRef.current ?? {};
    const next = withFloorFiles(current, categoryId, floorKey, change(floorFiles(current, categoryId, floorKey)));
    storeRef.current = next;
    setStore(next);
    await saveMaterialFiles(next);
  };

  const addItems = async (items: { uri: string; name: string; mimeType?: string; size?: number }[]) => {
    const added: MaterialFile[] = [];
    let failed = '';
    for (const [index, item] of items.entries()) {
      setBusy(items.length > 1 ? `正在加入第 ${index + 1} / ${items.length} 個…` : '正在加入…');
      try {
        const kept = await keepFile(item.uri, item.name);
        added.push({
          id: newId(), name: item.name, uri: kept.uri, kind: materialFileKind(item.name, item.mimeType),
          mimeType: item.mimeType, size: item.size ?? kept.size, addedAt: Date.now() + index,
        });
      } catch (error) {
        failed = String((error as Error)?.message || error);
      }
    }
    if (added.length) await commit(current => [...current, ...added]);
    if (failed) notify(added.length ? '有檔案沒有加入' : '加入失敗', failed || '請再試一次。');
  };

  const run = async (task: () => Promise<void>) => {
    if (busy) return;
    setBusy('請稍候…');
    try { await task(); }
    catch (error) { notify('加入失敗', String((error as Error)?.message || error) || '請再試一次。'); }
    finally { setBusy(''); }
  };

  const addPhotos = (camera: boolean) => void run(async () => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) {
      throw new Error('請在手機的「設定」打開這個 App 的相機權限。');
    }
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.85 };
    const result = camera ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: 30 });
    if (result.canceled) return;
    await addItems(result.assets.map((asset, index) => ({
      uri: asset.uri,
      name: asset.fileName || `${floorKey} 照片 ${stamp(Date.now()).replace(/[/:]/g, '-')}${index ? '-' + (index + 1) : ''}.jpg`,
      mimeType: asset.mimeType ?? 'image/jpeg',
      size: asset.fileSize,
    })));
  });

  const addDocuments = () => void run(async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: '*/*', multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return;
    await addItems(result.assets.map(asset => ({
      uri: asset.uri, name: asset.name || '檔案', mimeType: asset.mimeType, size: asset.size,
    })));
  });

  const share = async (file: MaterialFile) => {
    try {
      if (Platform.OS === 'web') {
        const link = document.createElement('a');
        link.href = file.uri;
        link.download = file.name;
        link.click();
        return;
      }
      if (!(await Sharing.isAvailableAsync())) throw new Error('這支手機不能分享檔案。');
      await Sharing.shareAsync(currentMediaUri(file.uri), { ...shareTypeOf(file), dialogTitle: file.name });
    } catch (error) {
      notify('打不開這個檔案', String((error as Error)?.message || error) || '請再試一次。');
    }
  };
  /** 照片在 App 裡直接看；其他檔案交給 iPhone 的分享選單（可以用其他 App 打開、存到「檔案」） */
  const open = (file: MaterialFile) => {
    if (file.kind === 'image') setPreview(file);
    else void share(file);
  };

  const remove = async (file: MaterialFile) => {
    if (!(await confirmDelete(`刪除「${file.name}」？`, '檔案會從這層樓和手機裡刪除，刪除後無法復原。'))) return;
    setMenu(null);
    setPreview(current => current?.id === file.id ? null : current);
    try {
      await commit(current => current.filter(item => item.id !== file.id));
      deleteStoredMaterialFile(file);
    } catch (error) {
      notify('刪除失敗', String((error as Error)?.message || error) || '請再試一次。');
    }
  };

  const saveName = async () => {
    if (!menu) return;
    const name = renamedFileName(menu.name, newName);
    if (!name) {
      notify('請輸入檔名', '檔名不能是空白。');
      return;
    }
    Keyboard.dismiss();
    try {
      await commit(current => current.map(item => item.id === menu.id ? { ...item, name } : item));
      setMenu(null);
    } catch (error) {
      notify('改名失敗', String((error as Error)?.message || error) || '請再試一次。');
    }
  };
  const openMenu = (file: MaterialFile) => {
    const extension = fileExtension(file.name);
    setNewName(extension ? file.name.slice(0, -(extension.length + 1)) : file.name);
    setMenu(file);
  };

  if (loadFailed) return <View style={styles.center}>
    <AppEmptyState icon="alert-circle-outline" title="無法讀取檔案清單" message="請重新讀取。" />
    <AppButton title="重新讀取" variant="secondary" onPress={load} />
  </View>;
  if (!store) return <ActivityIndicator color={AppTheme.accentSoft} style={styles.loading} />;

  return <View style={styles.screen}>
    <ScrollView style={styles.screen} contentContainerStyle={styles.list} showsVerticalScrollIndicator={false}>
      <Text style={styles.intro}>
        {`${categoryLabel} · ${floorKey} 的照片和檔案（${files.length}）。可以放 PDF、CAD、Excel、Word 等，存在手機裡，備份時一起備份。`}
      </Text>
      {!files.length && <AppEmptyState icon="folder-open-outline" title="還沒有檔案"
        message="按下方「拍照」「相簿」或「檔案」加入這層樓的照片、圖面和文件。" />}
      {files.map(file => <View key={file.id} style={styles.row}>
        <Pressable onPress={() => open(file)} accessibilityRole="button"
          accessibilityLabel={`${file.kind === 'image' ? '查看' : '打開'} ${file.name}`}
          style={({ pressed }) => [styles.rowMain, pressed && styles.pressed]}>
          {file.kind === 'image'
            ? <Image source={{ uri: currentMediaUri(file.uri) }} style={styles.thumb} contentFit="cover" />
            : <View style={styles.kindIcon}><Ionicons name={KIND_ICON[file.kind]} size={22} color={AppTheme.accentSoft} /></View>}
          <View style={styles.rowText}>
            <Text style={styles.name} numberOfLines={2}>{file.name}</Text>
            <Text style={styles.meta} numberOfLines={1}>
              {[MATERIAL_FILE_KIND_LABEL[file.kind], formatFileSize(file.size), stamp(file.addedAt)].filter(Boolean).join(' · ')}
            </Text>
          </View>
        </Pressable>
        <Pressable onPress={() => openMenu(file)} accessibilityRole="button" accessibilityLabel={`${file.name} 的更多動作`}
          hitSlop={4} style={({ pressed }) => [styles.more, pressed && styles.pressed]}>
          <Ionicons name="ellipsis-horizontal" size={20} color={AppTheme.accentSoft} />
        </Pressable>
      </View>)}
    </ScrollView>

    <View style={[styles.footer, { paddingBottom: bottomInset }]}>
      {busy ? <View style={styles.busy}>
        <ActivityIndicator color={AppTheme.accentSoft} />
        <Text style={styles.busyText}>{busy}</Text>
      </View> : <View style={styles.addRow}>
        {Platform.OS !== 'web' && <View style={styles.addButton}>
          <AppButton title="拍照" variant="secondary" size="compact" fullWidth onPress={() => addPhotos(true)}
            icon={<Ionicons name="camera-outline" size={18} color={AppTheme.accent} />} />
        </View>}
        <View style={styles.addButton}>
          <AppButton title="相簿" variant="secondary" size="compact" fullWidth onPress={() => addPhotos(false)}
            icon={<Ionicons name="images-outline" size={18} color={AppTheme.accent} />} />
        </View>
        <View style={styles.addButton}>
          <AppButton title="檔案" variant="secondary" size="compact" fullWidth onPress={addDocuments}
            icon={<Ionicons name="document-text-outline" size={18} color={AppTheme.accent} />} />
        </View>
      </View>}
    </View>

    <Modal visible={!!preview} animationType="fade" onRequestClose={() => setPreview(null)}>
      {preview && <View style={[styles.preview, { paddingTop: insets.top, paddingBottom: Math.max(insets.bottom, 12) }]}>
        <View style={styles.previewBar}>
          <Pressable onPress={() => setPreview(null)} accessibilityRole="button" accessibilityLabel="關閉照片" hitSlop={8}
            style={styles.previewButton}>
            <Ionicons name="close" size={26} color={AppTheme.white} />
          </Pressable>
          <Text style={styles.previewTitle} numberOfLines={1}>{preview.name}</Text>
          <Pressable onPress={() => void share(preview)} accessibilityRole="button" accessibilityLabel="分享照片" hitSlop={8}
            style={styles.previewButton}>
            <Ionicons name="share-outline" size={24} color={AppTheme.white} />
          </Pressable>
        </View>
        <Image source={{ uri: currentMediaUri(preview.uri) }} style={styles.previewImage} contentFit="contain" />
      </View>}
    </Modal>

    <Modal visible={!!menu} transparent animationType="slide" onRequestClose={() => setMenu(null)}>
      <KeyboardAvoidingView style={styles.overlay} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => setMenu(null)} accessible={false} />
        {menu && <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 14) }]} accessibilityViewIsModal>
          <Text style={styles.sheetTitle} numberOfLines={2} accessibilityRole="header">{menu.name}</Text>
          <Text style={styles.label}>檔名</Text>
          <View style={styles.renameRow}>
            <TextInput value={newName} onChangeText={setNewName} accessibilityLabel="新的檔名" maxLength={80}
              style={styles.input} placeholder="輸入新的檔名" placeholderTextColor={AppTheme.textDim}
              returnKeyType="done" onSubmitEditing={() => void saveName()} />
            <AppButton title="改名" size="compact" onPress={() => void saveName()} />
          </View>
          <AppButton title={menu.kind === 'image' ? '分享照片' : '打開或分享'} variant="secondary"
            icon={<Ionicons name="share-outline" size={18} color={AppTheme.accent} />}
            onPress={() => { const file = menu; setMenu(null); setTimeout(() => void share(file), 350); }} />
          <AppButton title="刪除這個檔案" variant="destructive" onPress={() => void remove(menu)} />
          <AppButton title="關閉" variant="plain" onPress={() => setMenu(null)} />
        </View>}
      </KeyboardAvoidingView>
    </Modal>
  </View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  center: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
  loading: { marginTop: 40 },
  list: { paddingHorizontal: 16, paddingTop: 8, paddingBottom: 16, gap: 8 },
  intro: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 19, marginBottom: 4 },
  row: {
    flexDirection: 'row', alignItems: 'center', borderRadius: 12, backgroundColor: AppTheme.card,
    borderWidth: StyleSheet.hairlineWidth, borderColor: AppTheme.border,
  },
  rowMain: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10 },
  thumb: { width: 48, height: 48, borderRadius: 8, backgroundColor: AppTheme.inset },
  kindIcon: {
    width: 48, height: 48, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted,
  },
  rowText: { flex: 1, minWidth: 0, gap: 3 },
  name: { color: AppTheme.text, fontSize: 15, fontWeight: '600' },
  meta: { color: AppTheme.textMuted, fontSize: 12 },
  more: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.7 },
  footer: {
    paddingHorizontal: 16, paddingTop: 10, backgroundColor: AppTheme.surface,
    borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.border,
  },
  addRow: { flexDirection: 'row', gap: 8 },
  addButton: { flex: 1 },
  busy: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  busyText: { color: AppTheme.text, fontSize: 15 },
  preview: { flex: 1, backgroundColor: AppTheme.black },
  previewBar: { minHeight: 52, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, gap: 8 },
  previewButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  previewTitle: { flex: 1, color: AppTheme.white, fontSize: 15, fontWeight: '600', textAlign: 'center' },
  previewImage: { flex: 1 },
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: AppTheme.overlay },
  sheet: {
    paddingHorizontal: 16, paddingTop: 16, gap: 10, backgroundColor: AppTheme.surface,
    borderTopLeftRadius: 16, borderTopRightRadius: 16,
  },
  sheetTitle: { color: AppTheme.text, fontSize: 17, fontWeight: '700' },
  label: { color: AppTheme.textSecondary, fontSize: 13, fontWeight: '600' },
  renameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: {
    flex: 1, minHeight: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: AppTheme.border,
    backgroundColor: AppTheme.bg, color: AppTheme.text, fontSize: 16,
  },
});
