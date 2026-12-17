/**
 * 材料缺失「複製文字資訊」：第一行「樓層 材料名稱 編號」用空格隔開，
 * 之後才是問題類型、備註與照片說明；沒有填的欄位不出現。
 */
export function materialIssueHeadline(floor: string, material: string, code: string) {
  return [floor, material, code].map((part) => String(part || '').trim()).filter(Boolean).join(' ');
}

export function materialIssueCopyText(input: {
  floor: string;
  material: string;
  code: string;
  tags: readonly string[];
  note: string;
  /** 依照片順序；沒有說明的照片給空字串，編號才會對上第幾張。 */
  photoDescriptions: readonly string[];
}) {
  const lines = [materialIssueHeadline(input.floor, input.material, input.code)];
  if (input.tags.length) lines.push(`問題類型：${input.tags.join('、')}`);
  if (input.note.trim()) lines.push(`備註說明：${input.note.trim()}`);
  input.photoDescriptions.forEach((description, index) => {
    if (description.trim()) lines.push(`照片${index + 1}說明：${description.trim()}`);
  });
  return lines.join('\n');
}

/** 材料名稱：去頭尾空白、最多 32 字，不能和其他材料同名（不分大小寫、全半形）。 */
export function checkMaterialName(name: string, others: readonly string[]) {
  const label = String(name || '').normalize('NFKC').replace(/\s+/g, ' ').trim().slice(0, 32);
  if (!label) return { label, error: '請輸入材料名稱。' };
  const key = label.toLocaleLowerCase();
  if (others.some((other) => other.normalize('NFKC').trim().toLocaleLowerCase() === key)) {
    return { label, error: '這個材料名稱已存在。' };
  }
  return { label };
}
