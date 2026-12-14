export type PlanPoint = { x: number; y: number };
export type PlanLegendItem = { label: string; color: string };

export function pointOnMaterialPlan(
  touch: PlanPoint, viewport: { width: number; height: number },
  plan: { width: number; height: number }, scale: number, offset: PlanPoint,
): PlanPoint | null {
  if (scale <= 0 || viewport.width <= 0 || viewport.height <= 0 || plan.width <= 0 || plan.height <= 0) return null;
  const x = 50 + (touch.x - viewport.width / 2 - offset.x) * 100 / (scale * plan.width);
  const y = 50 + (touch.y - viewport.height / 2 - offset.y) * 100 / (scale * plan.height);
  return x >= 0 && x <= 100 && y >= 0 && y <= 100 ? { x, y } : null;
}

export function restoreMaterialPlanPositions<T extends { id: string; x?: number; y?: number }>(rows: T[], previous: T[]): T[] {
  const positions = new Map(previous.map(({ id, x, y }) => [id, { x, y }]));
  return rows.map((row) => ({ ...row, ...(positions.get(row.id) ?? { x: undefined, y: undefined }) }));
}

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]!));

export function materialPlanDocument(title: string, image: string, legend: PlanLegendItem[]) {
  const labels = legend.map(({ label, color }) => {
    const ink = /^#[0-9a-f]{6}$/i.test(color) ? color : '#665b51';
    return `<span class="key"><i style="background:${ink}"></i>${escapeHtml(label)}</span>`;
  }).join('');
  return `<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escapeHtml(title)}</title><style>
    @page { size: A3 landscape; margin: 0; }
    * { box-sizing: border-box; }
    body { margin: 0; padding: 16px 22px; color: #241a14; font-family: -apple-system, sans-serif; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
    h1 { margin: 0 0 6px; font-size: 24px; }
    img { display: block; width: 100%; height: 680px; object-fit: contain; }
    footer { padding-top: 6px; border-top: 1px solid #d6c8bb; }
    .key { display: inline-block; margin: 3px 12px 3px 0; font-size: 13px; white-space: nowrap; }
    i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 5px; }
    </style></head><body><h1>${escapeHtml(title)}</h1>
    <img alt="含點位的完整圖面" src="${escapeHtml(image)}">
    ${labels ? `<footer aria-label="進度標籤圖例">${labels}</footer>` : ''}</body></html>`;
}

export const materialPlanFilename = (title: string) =>
  title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().slice(0, 85) || '材料圖面';
