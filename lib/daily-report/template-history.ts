import type { ReportTemplate } from './model';

export type TemplateWork<T extends ReportTemplate = ReportTemplate> = {
  value: T;
  baseline: string;
  past: T[];
  future: T[];
};

export function openTemplateWork<T extends ReportTemplate>(value: T): TemplateWork<T> {
  return { value, baseline: JSON.stringify(value), past: [], future: [] };
}

export function recordTemplateEdit<T extends ReportTemplate>(work: TemplateWork<T>, value: T): TemplateWork<T> {
  if (!work.value.simple) return { ...work, value };
  if (JSON.stringify(work.value) === JSON.stringify(value)) return work;
  return { ...work, value, past: [...work.past.slice(-79), work.value], future: [] };
}

export function stepTemplateHistory<T extends ReportTemplate>(work: TemplateWork<T>, direction: 'undo' | 'redo'): TemplateWork<T> {
  if (direction === 'undo') {
    const value = work.past.at(-1);
    return value ? { ...work, value, past: work.past.slice(0, -1), future: [work.value, ...work.future] } : work;
  }
  const [value, ...future] = work.future;
  return value ? { ...work, value, past: [...work.past, work.value], future } : work;
}
