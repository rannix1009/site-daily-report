import { getLocalDateString } from './dateUtils';

export type HomeScheduleItem = {
  id: string;
  kind: 'todo' | 'memo';
  title: string;
  date: string;
  deadline: boolean;
  completed: boolean;
  priority: number;
};

export function parseScheduleRows(raw: string | null): unknown[] {
  const rows: unknown = raw === null ? [] : JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('無法讀取日曆事項');
  return rows;
}

function dateOnly(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return;
  const date = new Date(value + 'T12:00:00');
  if (Number.isFinite(date.getTime()) && getLocalDateString(date) === value) return value;
}

function timestampDate(value: unknown) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return;
  const date = new Date(value);
  if (Number.isFinite(date.getTime())) return dateOnly(getLocalDateString(date));
}

function displayText(...values: unknown[]) {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value.trim().replace(/\s+/g, ' ');
  }
  return '';
}

export function buildHomeSchedule(todos: readonly unknown[], memos: readonly unknown[], today: string) {
  const byDate = new Map<string, HomeScheduleItem[]>();
  let upcoming: HomeScheduleItem | undefined;

  function add(rows: readonly unknown[], kind: HomeScheduleItem['kind']) {
    for (const value of rows) {
      if (!value || typeof value !== 'object') continue;
      const row = value as Record<string, unknown>;
      if (typeof row.id !== 'string' || !row.id.trim()) continue;
      const title = kind === 'todo' ? displayText(row.text) : displayText(row.summaryText, row.polishedText, row.originalText);
      if (!title) continue;
      const date = timestampDate(kind === 'todo' ? row.createdAt : row.timestamp);
      // A memo records the day something happened; deadlines and priority belong to to-dos only.
      // Older memos may still carry them, but they are no longer shown anywhere.
      const due = kind === 'todo' ? dateOnly(row.dueDate) : undefined;
      const completed = kind === 'todo' && row.completed === true;
      const priority = kind !== 'todo' ? 1 : row.priority === 'high' ? 0 : row.priority === 'low' ? 2 : 1;

      for (const day of new Set([date, due])) {
        if (!day) continue;
        const item: HomeScheduleItem = { id: row.id, kind, title, date: day, deadline: day === due, completed, priority };
        const items = byDate.get(day) ?? [];
        items.push(item);
        byDate.set(day, items);
        if (kind !== 'todo' || !item.deadline || completed || day < today) continue;
        if (!upcoming || day < upcoming.date || (day === upcoming.date && priority < upcoming.priority)) upcoming = item;
      }
    }
  }

  add(todos, 'todo');
  add(memos, 'memo');
  for (const items of byDate.values()) {
    items.sort((a, b) => Number(a.completed) - Number(b.completed) || Number(b.deadline) - Number(a.deadline)
      || Number(a.kind === 'memo') - Number(b.kind === 'memo') || a.priority - b.priority);
  }
  return { byDate, upcoming };
}
