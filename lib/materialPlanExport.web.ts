import html2canvas from 'html2canvas';
import type { View } from 'react-native';
import { materialPlanDocument, materialPlanFilename, type PlanLegendItem } from './materialPlan';

export async function exportMaterialPlan(
  view: View, size: { width: number; height: number }, title: string, legend: PlanLegendItem[], format: 'pdf' | 'image',
) {
  if (!(view instanceof HTMLElement)) throw new Error('圖面尚未載入。');
  const canvas = await html2canvas(view, {
    width: size.width, height: size.height,
    scale: 2240 / Math.max(size.width, size.height), logging: false,
    onclone: (document, plan) => {
      document.body.appendChild(plan);
      Object.assign(plan.style, { position: 'absolute', top: '0', left: '0', margin: '0', transform: 'none' });
    },
  });
  const image = canvas.toDataURL('image/png');
  if (format === 'image') {
    const link = document.createElement('a');
    link.download = materialPlanFilename(title) + '.png';
    link.href = image;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return '已下載完整圖面圖片。';
  }
  const frame = document.createElement('iframe');
  frame.title = title;
  Object.assign(frame.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0', pointerEvents: 'none' });
  frame.srcdoc = materialPlanDocument(title, image, legend);
  frame.onload = () => {
    const printWindow = frame.contentWindow;
    printWindow?.addEventListener('afterprint', () => frame.remove(), { once: true });
    printWindow?.focus();
    printWindow?.print();
  };
  document.body.appendChild(frame);
  return '請在列印視窗選擇「另存為 PDF」。';
}
