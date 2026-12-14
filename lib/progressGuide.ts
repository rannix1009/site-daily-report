/** The guided editor and the plain-text report read the same ordered section list. */
export type SectionKind = 'crew' | 'work' | 'completed' | 'notes' | 'todo' | 'custom';
export type GuideSection = { id: string; kind: SectionKind; title: string; enabled: boolean };
export type WorkColumn = 'percent' | 'due' | 'workers';
export type Guide = {
  kind: 'daily' | 'toolbox';
  meetingTitle?: string;
  managerLabel: string;
  workerLabel: string;
  showNames: boolean;
  columns: WorkColumn[];
  columnLabels?: Partial<Record<WorkColumn, string>>;
  sections: GuideSection[];
};
export type GuideValues = {
  reportTitle: string; date: string; weather: string; managerCount: string; managerNames: string;
  actualWorkerCount: string; notes: string; todoItems: string;
};
export type ItemField = { id: string; label: string; type: 'text' | 'number' | 'date' | 'progress'; value: string };
export type GuideItem = { id: string; name: string; fields: ItemField[] };
export type GuideTemplate = { id: string; name: string; guide: Guide };

export function starter(kind: Guide['kind']): GuideTemplate {
  const daily = kind === 'daily';
  const sections: [SectionKind, string][] = [
    ['crew', daily ? '人數統計' : '出工人數'],
    ['work', daily ? '今日工作分配' : '工項'],
    ['completed', daily ? '前日已完成工作' : '目前已完成工作'],
    ['notes', '備註'], ['todo', '待辦事項'],
  ];
  return {
    id: 'guided_' + kind, name: daily ? '每日進度回報' : '工具箱會議',
    guide: {
      kind, managerLabel: '管理人員', workerLabel: daily ? '總出工數' : '實際出工數',
      showNames: daily, columns: daily ? ['percent', 'due'] : ['workers'],
      sections: sections.map(([id, title]) => ({ id, kind: id, title, enabled: daily || id !== 'notes' })),
    },
  };
}

export const workColumns: Record<WorkColumn, string> = {
  percent: '目前完成', due: '預計完成日期', workers: '施工人員',
};
const fieldAliases = {
  percent: ['目前完成', '完成百分比', '完成率'], due: ['預計完成日期', '預定進度'],
  workers: ['出工人數', '施工人員', '施工人數'], quantity: ['完成數量'],
};
export type ItemKey = keyof typeof fieldAliases;
function findField(item: GuideItem, key: ItemKey) {
  return item.fields.find(field => fieldAliases[key].includes(field.label) && (key !== 'percent' || field.type !== 'progress'))
    || (key === 'quantity' ? item.fields.find(field => field.type === 'progress') : undefined);
}
export function itemValue(item: GuideItem, key: ItemKey) { return findField(item, key)?.value ?? ''; }
export function editItemField(item: GuideItem, key: ItemKey, value: string): GuideItem {
  const existing = findField(item, key);
  if (existing) return { ...item, fields: item.fields.map(f => f === existing ? { ...f, value } : f) };
  const type = { quantity: 'progress', due: 'date', workers: 'number', percent: 'number' } as const;
  return { ...item, fields: [...item.fields, { id: item.id + '-' + key, label: fieldAliases[key][0], type: type[key], value }] };
}

function numbered(text: string) {
  return text.split(/\r?\n/).map(line => line.trim().replace(/^\d+[.、．)]\s*/, '')).filter(Boolean)
    .map((line, index) => (index + 1) + '. ' + line).join('\n');
}
function shortDue(text: string) {
  const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(text);
  return match ? Number(match[2]) + '/' + Number(match[3]) : text;
}
function quantityText(value: string) {
  const pair = /^(\d+)\s*\/\s*(\d+)$/.exec(value.trim());
  if (!pair || Number(pair[2]) === 0) return value === '/' ? '' : value.trim();
  return pair[1] + '/' + pair[2] + '（' + Math.round(Number(pair[1]) * 100 / Number(pair[2])) + '%）';
}
export function assignedWorkers(work: GuideItem[]): number | undefined {
  const counts = work.filter(i => i.name.trim()).map(i => itemValue(i, 'workers')).filter(n => /^\d+$/.test(n));
  return counts.length ? counts.reduce((total, n) => total + Number(n), 0) : undefined;
}
export function formatGuide(guide: Guide, v: GuideValues, work: GuideItem[], done: GuideItem[], extras: Record<string, string>, today?: string) {
  const [y, m, d] = v.date.split('-').map(Number);
  const day = new Date(y, m - 1, d);
  const date = (y - 1911) + '/' + m + '/' + d + '（' + '日一二三四五六'[day.getDay()] + '）';
  const title = v.reportTitle.trim().replace(/^【|】$/g, '');
  const header = guide.kind === 'daily' ? [date, v.weather, title].filter(Boolean).join(' ')
    : [title, guide.meetingTitle ?? '工具箱會議'].filter(Boolean).join('_') + '　日期：' + date + (v.weather ? '　天氣：' + v.weather : '');
  const parts = [header];
  let sectionNumber = 0;
  for (const s of guide.sections.filter(s => s.enabled)) {
    let body = '';
    if (s.kind === 'crew') {
      const rows = [];
      const names = guide.showNames && v.managerNames.trim();
      if (v.managerCount || names) rows.push(guide.managerLabel + '：' + (v.managerCount ? v.managerCount + '人' : '') + (names ? '（' + names + '）' : ''));
      const assigned = assignedWorkers(work);
      const count = v.actualWorkerCount || (assigned === undefined ? '' : String(assigned));
      if (count) rows.push(guide.workerLabel + '：' + count + '人');
      body = rows.join('\n');
    } else if (s.kind === 'work' || s.kind === 'completed') {
      const completed = s.kind === 'completed';
      body = (completed ? done : work).filter(i => i.name.trim()).map((item, i) => {
        const first = (i + 1) + '. ' + item.name.trim();
        if (completed) return [first, quantityText(itemValue(item, 'quantity'))].filter(Boolean).join(' ');
        const lines = [first];
        for (const key of guide.columns) {
          const val = itemValue(item, key).trim() || (key === 'due' ? today : '');
          if (val) lines.push((guide.columnLabels?.[key]?.trim() || workColumns[key]) + '：' + (key === 'due' ? shortDue(val) : key === 'percent' ? val.replace(/%$/, '') + '%' : val + '人'));
        }
        return lines.join('\n');
      }).join('\n');
    } else {
      body = numbered(s.kind === 'notes' ? v.notes : s.kind === 'todo' ? v.todoItems : extras[s.id] || '');
    }
    if (!body) continue;
    const needsNumber = guide.kind === 'toolbox' || ['crew', 'work', 'completed'].includes(s.kind);
    const number = needsNumber ? ++sectionNumber : 0;
    const marker = number ? '（' + (['', '一', '二', '三', '四', '五', '六', '七', '八', '九', '十'][number] || number) + '）' : '';
    parts.push(marker + s.title + '：\n' + body);
  }
  return parts.join('\n\n');
}

/** Read only layout metadata. Each generated custom section gets its own draft answer key. */
export function guideFromAi(data: unknown, id: string): GuideTemplate {
  if (!data || typeof data !== 'object' || !('sections' in data) || !Array.isArray(data.sections) || !data.sections.length)
    throw new Error('沒有辨識到回報段落，請貼上含有標題和工項的格式再試一次。');
  const raw = data as Record<string, unknown>;
  const text = (value: unknown) => typeof value === 'string' ? value.trim() : '';
  const base = starter(raw.kind === 'toolbox' ? 'toolbox' : 'daily');
  const seen = new Set<SectionKind>();
  const sections: GuideSection[] = data.sections.map((entry: unknown, index: number) => {
    if (!entry || typeof entry !== 'object' || !('title' in entry) || !text(entry.title))
      throw new Error('AI 回傳的段落缺少名稱，請重新產生。');
    const known = base.guide.sections.find(s => 'kind' in entry && s.kind === entry.kind);
    const kind = known && !seen.has(known.kind) ? known.kind : 'custom';
    seen.add(kind);
    return { id: kind === 'custom' ? id + '_' + index : kind, kind, title: text(entry.title), enabled: true };
  });
  const columns = Array.isArray(raw.columns) ? [...new Set(raw.columns.filter((k): k is WorkColumn =>
    k === 'workers' || k === 'due' || k === 'percent'))] : base.guide.columns;
  const labels = raw.columnLabels && typeof raw.columnLabels === 'object' ? raw.columnLabels as Record<string, unknown> : {};
  return { id, name: text(raw.name) || '我的回報範本', guide: {
    ...base.guide, columns, columnLabels: Object.fromEntries(columns.filter(k => text(labels[k])).map(k => [k, text(labels[k])])),
    managerLabel: text(raw.managerLabel) || base.guide.managerLabel, workerLabel: text(raw.workerLabel) || base.guide.workerLabel,
    showNames: typeof raw.showNames === 'boolean' ? raw.showNames : base.guide.showNames,
    meetingTitle: typeof raw.meetingTitle === 'string' ? raw.meetingTitle.trim() : base.guide.meetingTitle,
    sections: [...sections, ...base.guide.sections.filter(s => !seen.has(s.kind)).map(s => ({ ...s, enabled: false }))],
  } };
}
