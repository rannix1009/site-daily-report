import html2canvas from 'html2canvas';
import type { View } from 'react-native';

export async function captureWebReportPhoto(view: View | null) {
  if (!(view instanceof HTMLElement)) throw new Error('照片版面尚未載入。');
  const canvas = await html2canvas(view, {
    scale: 1,
    logging: false,
    onclone: (_document, element) => {
      if (element.parentElement) element.parentElement.style.opacity = '1';
    },
  });
  return canvas.toDataURL('image/jpeg', 0.8);
}
