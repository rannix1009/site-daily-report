import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { Ionicons } from '@expo/vector-icons';
import * as ImageManipulator from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import React, { useState } from 'react';
import { formatRocDate } from '@/lib/dateUtils';
import { AppStyles } from '@/constants/app-styles';
import { AppTheme, colorWithAlpha } from '@/constants/app-theme';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  IosNavBackButton,
  IosNavBar,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';

type PhotoAsset = { uri: string; base64: string };

const escapeHtml = (str: string) =>
  (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

const buildInspectionHtml = (params: {
  location: string;
  date: string;
  pointPrefix: string;
  pointStart: number;
  photos: PhotoAsset[];
}) => {
  const { location, date, pointPrefix, pointStart, photos } = params;
  
  const PHOTOS_PER_PAGE = 6;
  let pagesHtml = '';

  for (let p = 0; p < photos.length; p += PHOTOS_PER_PAGE) {
    const pagePhotos = photos.slice(p, p + PHOTOS_PER_PAGE);
    let rowsHtml = '';

    for (let i = 0; i < pagePhotos.length; i += 2) {
      const left = pagePhotos[i];
      const right = pagePhotos[i + 1];
      const imgLeft = left
        ? `<img src="data:image/jpeg;base64,${left.base64}" />`
        : '<div class="empty-box">未加入照片</div>';
      const imgRight = right
        ? `<img src="data:image/jpeg;base64,${right.base64}" />`
        : '<div class="empty-box">未加入照片</div>';

      // 若需要補零效果（如 M081），請在輸入介面直接輸入 081，這裡會直接拼上
      // 由於 JavaScript 數字相加會吃掉前面的 0，我們加入補零邏輯判斷
      const offset = Math.floor((p + i) / 2);
      const startStr = String(pointStart);
      const isPadded = startStr.startsWith('0');
      let currentNumStr = String(Number(pointStart) + offset);
      if (isPadded) {
        currentNumStr = currentNumStr.padStart(startStr.length, '0');
      }
      
      const pointName = `${escapeHtml(pointPrefix)}${currentNumStr}`;
      const locationSafe = escapeHtml(location);
      const dateSafe = escapeHtml(date);

      rowsHtml += `
        <tr>
          <td class="header-cell">施工位置</td>
          <td class="content-cell">${locationSafe}</td>
          <td class="header-cell">施工位置</td>
          <td class="content-cell">${locationSafe}</td>
        </tr>
        <tr>
          <td class="header-cell">施工日期</td>
          <td class="content-cell">${dateSafe}</td>
          <td class="header-cell">施工日期</td>
          <td class="content-cell">${dateSafe}</td>
        </tr>
        <tr class="photo-row">
          <td colspan="2" class="img-container">${imgLeft}</td>
          <td colspan="2" class="img-container">${imgRight}</td>
        </tr>
        <tr>
          <td class="header-cell">施工說明</td>
          <td class="content-cell">${pointName}點A 座標 N 設計與實際差值:___</td>
          <td class="header-cell">施工說明</td>
          <td class="content-cell">${pointName}點A 座標 E 設計與實際差值:___</td>
        </tr>
      `;
    }

    pagesHtml += `
      <div class="page">
        <div class="report-header">
          <div class="title-main">臺北市西區門戶計畫臺北車站特定專用區 C1/D1</div>
          <div class="title-main">(東半街廓)土地開發案新建工程</div>
          <div class="title-sub">查驗/取樣照片</div>
        </div>
        <div class="project-info">
          <div>工程項目：帷幕牆工程</div>
          <div>廠商名稱：思源帷幕股份有限公司</div>
        </div>
        <table class="report-table">
          ${rowsHtml}
        </table>
      </div>
    `;
  }

  return `
    <html>
      <head>
        <meta charset="utf-8">
        <style>
          /* 恢復標準 Word 邊界：左右留白較多，上下適中 */
          @page { size: A4 portrait; margin: 15mm 20mm; }
          
          * { box-sizing: border-box; }
          
          html, body {
            margin: 0;
            padding: 0;
            /* 強制使用標楷體，還原工程文件標準字型 */
            font-family: "DFKai-sb", "BiauKai", "標楷體", "Noto Sans CJK TC", "PingFang TC", "Microsoft JhengHei", serif;
            color: #000;
            width: 100%;
          }
          
          .page {
            page-break-after: always;
            width: 100%;
          }
          .page:last-child {
            page-break-after: auto; 
          }
          
          /* 標題與副標題：置中、加粗、間距控制 */
          .report-header { text-align: center; margin-bottom: 12px; line-height: 1.4; }
          .title-main { font-size: 21px; font-weight: bold; letter-spacing: 1px; }
          .title-sub { font-size: 23px; font-weight: bold; margin-top: 4px; letter-spacing: 2px; }
          
          /* 工程資訊：靠左對齊 */
          .project-info {
            font-size: 14px;
            margin-bottom: 4px;
            line-height: 1.5;
            text-align: left;
            display: flex;
            flex-direction: column;
            gap: 2px;
          }

          /* 表格主體：加上紮實的框線 */
          .report-table {
            width: 100%;
            border-collapse: collapse;
            table-layout: fixed;
            border: 1.5px solid #000; 
          }
          
          td { 
            border: 1px solid #000; 
            padding: 5px 8px; 
            font-size: 13.5px; 
            vertical-align: middle;
          }
          
          /* 標題欄位置中，寬度佔 15% */
          .header-cell {
            text-align: center;
            width: 15%;
            white-space: nowrap;
          }
          
          /* 內容欄位強制靠左對齊，完全還原 Word 檔格式 */
          .content-cell { 
            text-align: left; 
            width: 35%; 
          }
          
          /* 照片列：鎖定 205px，這是能在標準邊界下塞滿 3 列的黃金高度 */
          .photo-row td { 
            padding: 0; 
            height: 205px; 
            text-align: center;
            vertical-align: middle;
          }
          .img-container { 
            height: 205px; 
            padding: 4px;
          }
          img { 
            max-width: 98%; 
            max-height: 195px; 
            object-fit: contain; 
          }
          .empty-box {
            width: 100%; 
            height: 195px; 
            line-height: 195px;
            color: #999; 
            border: 1px dashed #ccc; 
            text-align: center;
          }
        </style>
      </head>
      <body>
        ${pagesHtml}
      </body>
    </html>
  `;
};

export default function InspectionPhotoForm({ onBack }: { onBack: () => void }) {
  const bottomInset = useIosBottomInset(24);
  const formPadding = useInputBottomPadding(bottomInset);
  const [location, setLocation] = useState('');
  const [date, setDate] = useState(() => formatRocDate(new Date()));
  const [pointPrefix, setPointPrefix] = useState('M');
  const [pointStart, setPointStart] = useState('081');
  const [photos, setPhotos] = useState<PhotoAsset[]>([]);
  const [picking, setPicking] = useState(false);
  const [generating, setGenerating] = useState(false);

  const pickImages = async () => {
    const permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permissionResult.granted) {
      Alert.alert('需要相簿權限', '請到 iPhone「設定」允許這個 App 讀取照片。');
      return;
    }

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsMultipleSelection: true,
    });
    if (result.canceled || result.assets.length === 0) return;

    setPicking(true);
    try {
      const processed: PhotoAsset[] = [];
      for (const asset of result.assets) {
        const manipulated = await ImageManipulator.manipulateAsync(
          asset.uri,
          [{ resize: { width: 1000 } }],
          { compress: 0.65, format: ImageManipulator.SaveFormat.JPEG, base64: true }
        );
        if (manipulated.base64) {
          processed.push({ uri: manipulated.uri, base64: manipulated.base64 });
        }
      }
      setPhotos((prev) => [...prev, ...processed]);
    } catch (error) {
      console.log('照片處理失敗', error);
      Alert.alert('照片處理失敗', '請重新選取照片。');
    } finally {
      setPicking(false);
    }
  };

  const removePhoto = (index: number) => {
    setPhotos((prev) => prev.filter((_, i) => i !== index));
  };

  const clearPhotos = () => {
    if (photos.length === 0) return;
    Alert.alert('清除確認', '確定要清除全部照片嗎？', [
      { text: '取消', style: 'cancel' },
      { text: '清除', style: 'destructive', onPress: () => setPhotos([]) },
    ]);
  };

  const handleGeneratePdf = async () => {
    if (photos.length === 0) {
      Alert.alert('沒有照片', '請先從圖庫選擇照片');
      return;
    }
    if (!location.trim() || !date.trim()) {
      Alert.alert('請填寫施工位置與日期', '這兩項會套用到每一組照片的表格上');
      return;
    }

    setGenerating(true);
    try {
      const html = buildInspectionHtml({
        location,
        date,
        pointPrefix: pointPrefix || 'M',
        pointStart: pointStart as any, // 允許傳遞字串以便保留前面的 0
        photos,
      });
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(uri, {
          mimeType: 'application/pdf',
          dialogTitle: '預埋件查驗照片',
          UTI: 'com.adobe.pdf',
        });
      } else {
        Alert.alert('已產生 PDF', `檔案已儲存在：\n${uri}`);
      }
    } catch (error) {
      console.log('PDF 產生失敗', error);
      Alert.alert('PDF 產生失敗', '請再試一次。');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <IosScreen>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <IosNavBar
        title="預埋件查驗照片表"
        showHome={false}
        leftExtra={<IosNavBackButton accessibilityLabel="返回表單列表" onPress={onBack} />}
      />

      <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: formPadding }} keyboardShouldPersistTaps="handled" contentInsetAdjustmentBehavior="automatic">
        <Text style={styles.label}>施工位置</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：C1棟19F(X20-X21...)"
          placeholderTextColor={AppTheme.textMuted}
          value={location}
          onChangeText={setLocation}
        />

        <Text style={styles.label}>施工日期</Text>
        <TextInput
          style={styles.input}
          placeholder="例如：115.3.4"
          placeholderTextColor={AppTheme.textMuted}
          value={date}
          onChangeText={setDate}
        />

        <Text style={styles.label}>點位編號</Text>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ flex: 1 }}>
            <TextInput
              style={styles.input}
              placeholder="前綴，例如 M"
              placeholderTextColor={AppTheme.textMuted}
              value={pointPrefix}
              onChangeText={setPointPrefix}
            />
          </View>
          <View style={{ flex: 1 }}>
            <TextInput
              style={styles.input}
              placeholder="起始號碼，例如 081"
              placeholderTextColor={AppTheme.textMuted}
              value={pointStart}
              onChangeText={setPointStart}
              keyboardType="numeric"
            />
          </View>
        </View>
        <Text style={styles.hintText}>每張 A4 會固定產出 3組照片。支援補零設計，例如輸入 081，會自動產生 081, 082...</Text>

        <View style={styles.photoSectionHeader}>
          <Text style={[styles.label, { marginTop: 20 }]}>
            照片（{photos.length} 張，依左到右、上到下排入表格）
          </Text>
          {photos.length > 0 && (
            <TouchableOpacity onPress={clearPhotos}>
              <Text style={styles.clearLink}>清除全部</Text>
            </TouchableOpacity>
          )}
        </View>

        <TouchableOpacity style={styles.pickButton} onPress={pickImages} disabled={picking}>
          {picking ? (
            <ActivityIndicator color={AppTheme.accent} />
          ) : (
            <>
              <Ionicons name="images-outline" size={20} color={AppTheme.accent} />
              <Text style={styles.pickButtonText}>從圖庫選取照片</Text>
            </>
          )}
        </TouchableOpacity>

        {photos.length > 0 && (
          <View style={styles.photoGrid}>
            {photos.map((photo, index) => (
              <View key={photo.uri} style={styles.photoCell}>
                <View style={styles.photoBadge}>
                  <Text style={styles.photoBadgeText}>{index % 2 === 0 ? 'N座標照片' : 'E座標照片'}</Text>
                </View>
                <Image source={{ uri: photo.uri }} style={styles.photoThumbnail} />
                <TouchableOpacity
                  style={styles.photoDeleteButton}
                  onPress={() => removePhoto(index)}
                  accessibilityLabel={`刪除第 ${index + 1} 張照片`}
                  accessibilityRole="button"
                  hitSlop={10}
                >
                  <Ionicons name="close" size={14} color={AppTheme.white} />
                </TouchableOpacity>
              </View>
            ))}
          </View>
        )}

        <TouchableOpacity
          style={[styles.generateButton, generating && { opacity: 0.6 }]}
          onPress={handleGeneratePdf}
          disabled={generating}
        >
          <Ionicons name="document-text-outline" size={20} color={AppTheme.textOnPrimary} />
          <Text style={styles.generateButtonText}>{generating ? '產生中...' : '套用格式並匯出 PDF'}</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600', color: AppTheme.textSecondary, marginBottom: 8, marginTop: 16 },
  input: { backgroundColor: AppTheme.card, color: AppTheme.text, borderRadius: AppTheme.radius.md, padding: 14, fontSize: 17, minHeight: 48 },
  hintText: { color: AppTheme.textMuted, fontSize: 12, marginTop: 8, lineHeight: 18 },
  photoSectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end' },
  clearLink: { color: AppTheme.danger, fontSize: 13, fontWeight: '600' },
  pickButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    ...AppStyles.secondaryButton,
    paddingVertical: 13,
    borderRadius: AppTheme.radius.lg,
    marginTop: 10,
  },
  pickButtonText: { ...AppStyles.secondaryButtonText, fontSize: 15, fontWeight: '700' },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16 },
  photoCell: {
    width: '47%',
    backgroundColor: AppTheme.card,
    borderRadius: AppTheme.radius.lg,
    overflow: 'hidden',
  },
  photoThumbnail: { width: '100%', height: 110 },
  photoBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    backgroundColor: colorWithAlpha(AppTheme.panelDeep, 0.85),
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: AppTheme.radius.sm,
    zIndex: 2,
  },
  photoBadgeText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700' },
  photoDeleteButton: {
    position: 'absolute',
    top: 6,
    right: 6,
    backgroundColor: colorWithAlpha(AppTheme.dangerStrong, 0.9),
    width: 22,
    height: 22,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 2,
  },
  generateButton: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 8,
    ...AppStyles.primaryButton,
    borderWidth: 1,
    minHeight: AppTheme.control.buttonHeight,
    borderRadius: AppTheme.radius.lg,
    marginTop: 28,
  },
  generateButtonText: { ...AppStyles.primaryButtonText, fontSize: 17, fontWeight: '700' },
});
