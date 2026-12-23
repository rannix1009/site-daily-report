import { ORIGINAL } from '../projects';
import AsyncStorage, { currentSite } from '@/lib/projectStorage';
import {
  cloneData, NUMBERING, SIMPLE_HEADING_FORMATS, SIMPLE_WEEKDAY_FORMATS, type DailyReport, type ReportSnapshot, type ReportTemplate,
  type SavedReport,
} from './model';
import { generateDailyReport, templateIssue, validateDailyReport } from './output';
import { isSimplePeopleRange, placedSimpleBlocks, placedSimpleSections, simpleTokens, type SimpleCardModule } from './simple-template';
import { BUILTIN_TEMPLATES, templatesForSite } from './templates';

export const TEMPLATES_KEY = '@site_daily_report/templates/v1';
export const SIMPLE_MODULES_KEY = '@site_daily_report/simple-modules/v1';
export const REPORT_PREFIX = '@site_daily_report/report/v1/';
/** 改成只用簡易模板：舊的區塊模板移除、加入三份簡易模板範本（只做一次） */
export const SIMPLE_ONLY_KEY = '@site_daily_report/templates-simple-only/v1';

type Storage = {
  getItem(key: string): Promise<string | null>;
  getAllKeys(): Promise<readonly string[]>;
  multiGet(keys: string[]): Promise<readonly (readonly [string, string | null])[]>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

type Envelope<T> = { schema: 1; data: T };

function record(data: unknown): data is Record<string, unknown> {
  return !!data && typeof data === 'object' && !Array.isArray(data);
}

const isString = (value: unknown) => typeof value === 'string';
const isBool = (value: unknown) => typeof value === 'boolean';
const rowsOf = (value: unknown, check: (item: unknown) => boolean) => Array.isArray(value) && value.every(check);
const stringKeys = (data: Record<string, unknown>, keys: string[]) => keys.every(key => isString(data[key]));
const bounded = (value: unknown, max: number) => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

function formatRecord(data: unknown) {
  return record(data) && ['roc', 'western'].includes(String(data.calendar))
    && ['slash', 'dash', 'dot', 'chinese'].includes(String(data.dateFormat))
    && (data.simpleShowYear === undefined || isBool(data.simpleShowYear))
    && (data.simpleDefaultDate === undefined || isString(data.simpleDefaultDate))
    && (data.simpleShowTime === undefined || isBool(data.simpleShowTime))
    && (data.simpleDefaultTime === undefined || isString(data.simpleDefaultTime))
    && (data.simpleWeekdayFormat === undefined || Object.hasOwn(SIMPLE_WEEKDAY_FORMATS, String(data.simpleWeekdayFormat)))
    && (data.simpleHeadingFormat === undefined || Object.hasOwn(SIMPLE_HEADING_FORMATS, String(data.simpleHeadingFormat)))
    && (data.simpleBlockHeadingFormat === undefined || data.simpleBlockHeadingFormat === 'continue'
      || Object.hasOwn(SIMPLE_HEADING_FORMATS, String(data.simpleBlockHeadingFormat)))
    && (data.simplePeopleRange === undefined || isSimplePeopleRange(data.simplePeopleRange))
    && ['lines', 'inline'].includes(String(data.fieldLayout)) && ['before', 'after'].includes(String(data.unitPosition))
    && ['truncate', 'round'].includes(String(data.percentRounding))
    && Object.hasOwn(NUMBERING, String(data.sectionNumbering)) && Object.hasOwn(NUMBERING, String(data.itemNumbering))
    && bounded(data.blankLines, 3) && bounded(data.percentDigits, 4)
    && ['weekday', 'sectionTitles', 'fieldNames', 'unitSpace', 'divider', 'hideEmptySections', 'hideZero'].every(key => isBool(data[key]));
}

function fieldRecord(field: unknown, allowGroup = true): boolean {
  if (!record(field) || !stringKeys(field, ['id', 'label', 'unit', 'placeholder'])
    || (field.simpleToken !== undefined && !isString(field.simpleToken))
    || !['required', 'output', 'hideEmpty', 'hideZero'].every(key => isBool(field[key]))) return false;
  switch (field.kind) {
    case 'group': return allowGroup && rowsOf(field.fields, item => fieldRecord(item, false));
    case 'sum': return rowsOf(field.sourceIds, isString);
    case 'choice':
    case 'multiple': return rowsOf(field.options, item => record(item) && stringKeys(item, ['id', 'label'])) && rowsOf(field.defaultValue, isString);
    case 'checkbox': return isBool(field.defaultValue);
    case 'ratio': return record(field.defaultValue) && stringKeys(field.defaultValue, ['done', 'total']);
    case 'text':
    case 'multiline':
    case 'number':
    case 'percent':
    case 'time':
    case 'date': return isString(field.defaultValue);
    default: return false;
  }
}

function crewRecord(line: unknown) {
  return record(line) && stringKeys(line, ['id', 'label', 'count', 'unit', 'note'])
    && rowsOf(line.children, child => record(child) && stringKeys(child, ['id', 'label', 'count']));
}

function formRow(row: unknown, allowGroup = true): boolean {
  return record(row) && isString(row.id) && record(row.values) && Object.values(row.values).every(value =>
    isString(value) || isBool(value) || (record(value) && stringKeys(value, ['done', 'total']))
    || rowsOf(value, child => isString(child) || (allowGroup && formRow(child, false))));
}

function templateRecord(value: unknown): value is ReportTemplate {
  return record(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && (value.simple === undefined || (record(value.simple) && isString(value.simple.text)
      && (value.simple.blocks === undefined || rowsOf(value.simple.blocks, block => record(block) && stringKeys(block, ['token', 'name', 'text'])))))
    && Number.isInteger(value.version) && formatRecord(value.output) && Array.isArray(value.sections)
    && value.sections.every(section => record(section) && typeof section.id === 'string'
      && typeof section.title === 'string' && (section.mode === 'fixed' || section.mode === 'repeat') && isBool(section.visible)
      && (section.preset === undefined || isString(section.preset))
      && (section.simpleList === undefined || (record(section.simpleList) && stringKeys(section.simpleList, ['token', 'pattern'])))
      && (section.layout === undefined || (record(section.layout) && (section.layout.kind === 'lineBreak'
        || (section.layout.kind === 'text' && isString(section.layout.text)))))
      && rowsOf(section.fields, field => fieldRecord(field))
      && (section.crew === undefined || (record(section.crew) && isBool(section.crew.showTotals) && rowsOf(section.crew.defaults, crewRecord))));
}

function reportRecord(value: unknown): value is DailyReport {
  return record(value) && typeof value.id === 'string' && typeof value.date === 'string'
    && (value.time === undefined || isString(value.time))
    && templateRecord(value.template) && record(value.entries)
    && Object.values(value.entries).every(entry => record(entry) && rowsOf(entry.rows, row => formRow(row)) && rowsOf(entry.crew, crewRecord))
    && value.template.sections.every(section => Object.hasOwn(value.entries as object, section.id));
}

function savedRecord(value: unknown): value is SavedReport {
  return record(value) && typeof value.id === 'string' && (!!value.draft || !!value.snapshot)
    && (value.draft === undefined || (record(value.draft) && typeof value.draft.savedAt === 'number'
      && Number.isInteger(value.draft.baseRevision) && reportRecord(value.draft.report) && value.draft.report.id === value.id))
    && (value.snapshot === undefined || (record(value.snapshot) && typeof value.snapshot.savedAt === 'number'
      && Number.isInteger(value.snapshot.revision) && typeof value.snapshot.text === 'string'
      && reportRecord(value.snapshot.report) && value.snapshot.report.id === value.id));
}

function readEnvelope<T>(raw: string, isValid: (value: unknown) => value is T): T {
  const value: unknown = JSON.parse(raw);
  if (!record(value) || value.schema !== 1 || !isValid(value.data)) throw new Error('施工日報資料格式不正確。');
  return value.data;
}

export function createDailyReportStorage(storage: Storage, clock = Date.now, initial = () => BUILTIN_TEMPLATES) {
  let writes: Promise<unknown> = Promise.resolve();
  function write<T>(operation: () => Promise<T>) {
    const task = writes.then(operation);
    writes = task.catch(() => undefined);
    return task;
  }
  function put<T>(key: string, data: T) {
    const value: Envelope<T> = { schema: 1, data };
    return storage.setItem(key, JSON.stringify(value));
  }
  const isTemplates = (data: unknown): data is ReportTemplate[] => Array.isArray(data) && data.every(templateRecord);
  // 只用簡易模板：舊的區塊模板（例如以前的內建模板）從「我的模板」移除，並放入三份簡易模板範本。
  // 以前存的日報和草稿各自帶著當時的模板，不受影響。只做一次，之後刪掉範本也不會再出現。
  let migration: Promise<void> | undefined;
  function migrateToSimpleOnly() {
    migration ??= (async () => {
      if (await storage.getItem(SIMPLE_ONLY_KEY) !== null) return;
      const raw = await storage.getItem(TEMPLATES_KEY);
      const current = raw === null ? [] : readEnvelope(raw, isTemplates);
      const kept = current.filter(item => item.simple);
      const examples = initial().filter(example => !kept.some(item => item.id === example.id));
      if (raw === null || kept.length !== current.length || examples.length) await put(TEMPLATES_KEY, [...kept, ...cloneData(examples)]);
      await put(SIMPLE_ONLY_KEY, true);
    })().catch(error => {
      migration = undefined;
      throw error;
    });
    return migration;
  }
  async function readTemplates() {
    await migrateToSimpleOnly();
    const raw = await storage.getItem(TEMPLATES_KEY);
    if (raw === null) return cloneData(initial());
    return readEnvelope(raw, isTemplates);
  }
  async function readSimpleModules() {
    const raw = await storage.getItem(SIMPLE_MODULES_KEY);
    if (raw === null) return [];
    return readEnvelope(raw, (data): data is SimpleCardModule[] => Array.isArray(data)
      && data.every(item => templateRecord(item) && item.simple !== undefined));
  }
  function itemKey(id: string) { return REPORT_PREFIX + id; }
  async function readReport(id: string): Promise<SavedReport> {
    const raw = await storage.getItem(itemKey(id));
    if (raw === null) return { id };
    const item = readEnvelope(raw, savedRecord);
    if (item.id !== id) throw new Error('日報識別碼不一致。');
    return item;
  }
  function checkRevision(item: SavedReport, baseRevision: number) {
    if ((item.snapshot?.revision ?? 0) !== baseRevision) throw new Error('正式日報已變更，請回到歷史日報重新開啟。');
  }
  return {
    async loadSimpleModules() {
      await writes;
      return readSimpleModules();
    },
    saveSimpleModule(module: SimpleCardModule) {
      const current = cloneData(module);
      return write(async () => {
        const name = current.name.trim();
        if (!name) throw new Error('請填寫模組名稱。');
        if (!simpleTokens(current.simple.text).length) throw new Error('請至少加入一張卡片。');
        const issue = templateIssue(current);
        if (issue) throw new Error(issue);
        const modules = await readSimpleModules();
        const index = modules.findIndex(item => item.id === current.id);
        if ((modules[index]?.version ?? 0) !== current.version) throw new Error('卡片模組已變更，請重新開啟。');
        const saved = { ...current, name, sections: placedSimpleSections(current), version: current.version + 1 };
        if (index === -1) modules.push(saved);
        else modules[index] = saved;
        await put(SIMPLE_MODULES_KEY, modules);
        return modules;
      });
    },
    deleteSimpleModule(id: string) {
      return write(async () => {
        const modules = (await readSimpleModules()).filter(item => item.id !== id);
        await put(SIMPLE_MODULES_KEY, modules);
        return modules;
      });
    },
    async loadTemplates() {
      await writes;
      return readTemplates();
    },
    async loadReports(onInvalid?: (key: string) => void) {
      await writes;
      const keys = (await storage.getAllKeys()).filter(key => key.startsWith(REPORT_PREFIX));
      if (!keys.length) return [];
      return (await storage.multiGet(keys)).flatMap(([key, raw]) => {
        if (raw === null) return [];
        try {
          const item = readEnvelope(raw, savedRecord);
          if (itemKey(item.id) !== key) throw new Error('日報識別碼不一致。');
          return [item];
        } catch (error) {
          if (!onInvalid) throw error;
          onInvalid(key);
          return [];
        }
      });
    },
    saveTemplate(template: ReportTemplate) {
      const current = cloneData(template);
      return write(async () => {
        const error = templateIssue(current);
        if (error) throw new Error(error);
        const templates = await readTemplates();
        const index = templates.findIndex(item => item.id === current.id);
        if ((templates[index]?.version ?? 0) !== current.version) throw new Error('模板已變更，請重新開啟。');
        const { simpleDefaultDate: _unusedDate, ...output } = current.output;
        const saved = { ...current, output, sections: placedSimpleSections(current), name: current.name.trim(), version: current.version + 1,
          ...(current.simple && { simple: placedSimpleBlocks(current.simple) }) };
        if (index === -1) templates.push(saved);
        else templates[index] = saved;
        await put(TEMPLATES_KEY, templates);
        return saved;
      });
    },
    deleteTemplate(id: string) {
      return write(async () => {
        const templates = await readTemplates();
        await put(TEMPLATES_KEY, templates.filter(item => item.id !== id));
      });
    },
    saveDraft(report: DailyReport, baseRevision: number) {
      const captured = cloneData(report);
      return write(async () => {
        const item = await readReport(captured.id);
        checkRevision(item, baseRevision);
        const saved: SavedReport = { ...item, draft: { report: captured, baseRevision, savedAt: clock() } };
        await put(itemKey(item.id), saved);
        return saved;
      });
    },
    publish(report: DailyReport, baseRevision: number) {
      const captured = cloneData(report);
      return write(async () => {
        const item = await readReport(captured.id);
        checkRevision(item, baseRevision);
        const problems = validateDailyReport(captured);
        if (problems.length) throw new Error(problems[0].message);
        const text = generateDailyReport(captured);
        if (!text) throw new Error('請填寫至少一筆可輸出的內容。');
        const snapshot: ReportSnapshot = { revision: baseRevision + 1, savedAt: clock(), report: captured, text };
        const saved: SavedReport = { id: item.id, snapshot };
        await put(itemKey(item.id), saved);
        return saved;
      });
    },
    deleteDraft(id: string) {
      return write(async () => {
        const item = await readReport(id);
        if (item.snapshot) {
          const next: SavedReport = { id, snapshot: item.snapshot };
          await put(itemKey(id), next);
          return next;
        }
        await storage.removeItem(itemKey(id));
        return null;
      });
    },
    deleteReport(id: string, revision: number) {
      return write(async () => {
        const item = await readReport(id);
        checkRevision(item, revision);
        if (item.draft) {
          const draft = { ...item.draft, baseRevision: 0 };
          const next: SavedReport = { id, draft };
          await put(itemKey(id), next);
          return next;
        }
        await storage.removeItem(itemKey(id));
        return null;
      });
    },
  };
}

export const dailyReportStorage = createDailyReportStorage(AsyncStorage, Date.now, () => {
  const site = currentSite();
  return site.id === ORIGINAL ? BUILTIN_TEMPLATES : templatesForSite(site.name);
});
