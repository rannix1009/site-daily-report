// Original storage keys remain unchanged for a future verified migration.
export const PROGRESS_KEYS = ['dynamicWorkItemsProgress', 'dynamicCompletedWorkItemsProgress', 'reportTemplates', 'activeReportTemplate', 'reportGlobalData'] as const;

type StorageReader = { getItem(key: string): Promise<string | null> };

function validGuide(guide: any) {
  if (!guide || !['daily', 'toolbox'].includes(guide.kind) ||
    typeof guide.managerLabel !== 'string' || typeof guide.workerLabel !== 'string' ||
    typeof guide.showNames !== 'boolean' || (guide.meetingTitle !== undefined && typeof guide.meetingTitle !== 'string')) return false;
  if (guide.columnLabels !== undefined && (!guide.columnLabels || typeof guide.columnLabels !== 'object'
    || Array.isArray(guide.columnLabels) || Object.values(guide.columnLabels).some(value => typeof value !== 'string'))) return false;
  return Array.isArray(guide.columns) && guide.columns.every((key: string) => ['workers', 'percent', 'due'].includes(key))
    && Array.isArray(guide.sections) && guide.sections.every((s: any) => s && typeof s.id === 'string' && typeof s.title === 'string'
      && typeof s.enabled === 'boolean' && ['crew', 'work', 'completed', 'notes', 'todo', 'custom'].includes(s.kind));
}

export async function readProgressSnapshot(storage: StorageReader) {
  const snapshot = await Promise.all(PROGRESS_KEYS.map(key => storage.getItem(key)));
  const [work, completed, templates, , global] = snapshot;
  for (const raw of [work, completed]) {
    if (raw !== null) {
      const items: unknown = JSON.parse(raw);
      if (!Array.isArray(items) || items.some(item => !item || typeof item !== 'object' || !Array.isArray(item.fields) || item.fields.some((field: unknown) => !field || typeof field !== 'object'))) {
        throw new Error('工項資料格式不正確');
      }
    }
  }
  if (templates !== null) {
    const list: unknown = JSON.parse(templates);
    if (!Array.isArray(list) || list.some(item => !item || typeof item !== 'object' || typeof item.id !== 'string' || (item.guide !== undefined && !validGuide(item.guide)))) throw new Error('樣板資料格式不正確');
  }
  if (global !== null) {
    const data: unknown = JSON.parse(global);
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('回報資料格式不正確');
    if ('customAnswers' in data) {
      const answers = data.customAnswers;
      if (!answers || typeof answers !== 'object' || Array.isArray(answers) || Object.values(answers).some(x => typeof x !== 'string'))
        throw new Error('自訂段落資料格式不正確');
    }
  }
  return snapshot;
}
