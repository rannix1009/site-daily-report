import { File } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { Platform, type View } from 'react-native';
import { captureRef, releaseCapture } from 'react-native-view-shot';
import { persistGeneratedPdf } from './generatedExports';
import { materialPlanDocument, materialPlanFilename, type PlanLegendItem } from './materialPlan';
import { requestPhotoLibraryWritePermissionAsync, savePhotoToLibraryAsync } from './photoLibrary';

export async function exportMaterialPlan(
  view: View, size: { width: number; height: number }, title: string, legend: PlanLegendItem[], format: 'pdf' | 'image',
) {
  if (format === 'image' && !(await requestPhotoLibraryWritePermissionAsync())) {
    throw new Error('請在手機設定中允許此 App 加入照片。');
  }
  const scale = 2240 / Math.max(size.width, size.height);
  const uri = await captureRef(view, {
    format: 'png',
    // The iOS layer renderer draws at the View's point size. Custom output
    // dimensions change the bitmap bounds without scaling the drawn layer.
    ...(Platform.OS === 'ios' ? { useRenderInContext: true } : {
      width: Math.round(size.width * scale), height: Math.round(size.height * scale),
    }),
  });
  try {
    if (format === 'image') {
      await savePhotoToLibraryAsync(uri);
      return '已將完整圖面儲存到手機相簿。';
    }
    const image = 'data:image/png;base64,' + await new File(uri).base64();
    const result = await Print.printToFileAsync({
      html: materialPlanDocument(title, image, legend),
      width: 1191, height: 842,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    });
    const pdf = persistGeneratedPdf(result.uri, materialPlanFilename(title) + '.pdf');
    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(pdf.uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: title });
    }
    return `已產生 ${pdf.filename}`;
  } finally {
    releaseCapture(uri);
  }
}
