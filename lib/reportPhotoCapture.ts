import type { View } from 'react-native';

export async function captureWebReportPhoto(_view: View | null): Promise<string> {
  throw new Error('這個平台使用原生照片合成。');
}
