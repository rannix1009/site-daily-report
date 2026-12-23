import { Ionicons } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { useFocusEffect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router';
import type { ComponentProps } from 'react';
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AppButton } from '@/components/ui/app-button';
import { DynamicReportForm } from '@/components/daily-report/fill';
import { TemplateLayoutEditor } from '@/components/daily-report/layout-editor';
import { OutputEditor } from '@/components/daily-report/output-editor';
import { OutputActions, PreviewText, SectionOutputPreview, SimpleCardOutputPreview, withOutput } from '@/components/daily-report/preview';
import { SimpleTemplateImport } from '@/components/daily-report/simple-template-import';
import {
  SIMPLE_SETTING_TITLES, SimpleAutomaticCardPreview, SimpleDateSettings, SimpleDateTimeSettings, SimpleFieldSettings,
  SimpleBlockEditor, SimpleHeadingSettings, SimpleItemNumberingSettings, SimpleListEditor, SimpleOutputSettings,
  SimpleTemplateEditor, SimpleWeekdaySettings, type SimpleSettingCard,
} from '@/components/daily-report/simple-template-editor';
import { FieldSettings, SectionSettings } from '@/components/daily-report/template-editor';
import { DateStripCalendarModal } from '@/components/site/ReportDateStrip';
import {
  ConfirmationDialog, Heading, Hint, IconAction, MenuRow, Panel, ReportPage, SectionTitle, styles, type Confirmation,
} from '@/components/daily-report/ui';
import { AppTheme as c } from '@/constants/app-theme';
import {
  createReport, duplicateTemplate, type DailyReport, type ReportDraft, type ReportField,
  type ReportSection, type ReportTemplate, type SavedReport,
} from '@/lib/daily-report/model';
import { formatReportDate, generateDailyReport, validateDailyReport } from '@/lib/daily-report/output';
import { createSimpleTemplate, type SimpleCardModule } from '@/lib/daily-report/simple-template';
import { dailyReportStorage as store } from '@/lib/daily-report/storage';
import { openTemplateWork, recordTemplateEdit, stepTemplateHistory, type TemplateWork } from '@/lib/daily-report/template-history';
import { createReportFromPrevious, latestReportsByTemplate, templatesToday } from '@/lib/daily-report/carry-over';
import { applyWeatherToReport } from '@/lib/daily-report/weather';
import { fillReportWithAi } from '@/lib/daily-report/ai-fill-request';
import { askAiConsent } from '@/lib/aiConsent';
import { getLocalDateString } from '@/lib/dateUtils';
import { canAddTemplate, isReportLockedByHistory } from '@/constants/pro-plan';
import { showProUpsell } from '@/lib/proUpsell';
import { useIsPro } from '@/lib/subscription';
import { HOME_WEATHER_CACHE_KEY, todayWeatherSymbol } from '@/lib/homeWeather';

type Page =
  | { kind: 'home' | 'template' | 'fill' | 'preview' }
  /** 歷史日報；有 date 就只列那一天的 */
  | { kind: 'history'; date?: string }
  | { kind: 'section'; sectionId: string }
  | { kind: 'field'; sectionId: string; fieldId: string; groupId?: string }
  | { kind: 'simpleList'; sectionId: string }
  | { kind: 'simpleBlock'; token: string }
  | { kind: 'simpleImport' }
  | { kind: 'simpleModules' | 'simpleModule' }
  | { kind: 'simpleField'; sectionId: string; fieldId: string }
  | { kind: 'simpleCardSetting'; card: SimpleSettingCard; ordinal?: number; inBlock?: boolean }
  | { kind: 'output'; source: 'template' | 'report' }
  | { kind: 'snapshot'; id: string }
  | { kind: 'aiFill'; templateName: string };

// aiSource：首頁 AI 總機帶來的原文，顯示在填寫頁上方方便對照。
type ReportWork = { value: DailyReport; baseline: string; baseRevision: number; aiSource?: string };
const HOME: Page = { kind: 'home' };
/** 首頁「歷史日報」收起時列出幾份 */
const HISTORY_PREVIEW = 3;

/** 2026-12-21 → 12月21日 */
function monthDay(date: string) {
  const [, month, day] = date.split('-').map(Number);
  return month + '月' + day + '日';
}

function showDate(report: DailyReport) {
  return formatReportDate(report.date, report.template.output) || '日期待填';
}

function orderedReports(items: SavedReport[], kind: 'draft' | 'snapshot') {
  return items.filter(item => item[kind]).sort((first, second) => (second[kind]?.savedAt ?? 0) - (first[kind]?.savedAt ?? 0));
}

/** 可以填寫的模板：至少有一個欄位、人力統計或固定文字。 */
function canFill(value: ReportTemplate) {
  return !!value.simple?.text.trim() || value.sections.some(section => section.visible && (section.fields.length || section.crew
    || (section.layout?.kind === 'text' && section.layout.text.trim())));
}

/** 新日報的日期是今天時，依首頁天氣預報勾選天氣欄位。 */
async function withTodayWeather(report: DailyReport) {
  const today = getLocalDateString(new Date());
  if (report.date !== today) return { report, changed: 0 };
  const symbol = todayWeatherSymbol(await AsyncStorage.getItem(HOME_WEATHER_CACHE_KEY).catch(() => null), today);
  return symbol ? applyWeatherToReport(report, symbol) : { report, changed: 0 };
}
const WEATHER_NOTICE = '已依首頁天氣預報帶入今天的天氣，請確認。';

function TemplateCreationCard({ title, detail, icon, onPress }: {
  title: string; detail: string; icon: ComponentProps<typeof Ionicons>['name']; onPress: () => void;
}) {
  return <Pressable accessibilityRole="button" accessibilityLabel={title} accessibilityHint={detail} onPress={onPress}
    style={({ pressed }) => [homeStyles.creationCard, pressed && homeStyles.pressed]}>
    <Ionicons name={icon} size={22} color={c.accent} />
    <Text style={homeStyles.creationTitle}>{title}</Text>
    <Text style={homeStyles.creationDetail}>{detail}</Text>
  </Pressable>;
}

export default function DailyReportScreen() {
  const navigation = useNavigation();
  const router = useRouter();
  const pro = useIsPro();
  const { aiAutoFill, reportId, draftId } = useLocalSearchParams<{ aiAutoFill?: string; reportId?: string; draftId?: string }>();
  const starting = useRef(false);
  const aiFillAbort = useRef<AbortController | null>(null);
  useEffect(() => () => aiFillAbort.current?.abort(), []);
  const [stack, setStack] = useState<Page[]>([HOME]);
  const page = stack[stack.length - 1];
  const [templates, setTemplates] = useState<ReportTemplate[] | null>(null);
  const [templateActionsId, setTemplateActionsId] = useState<string | null>(null);
  /** 首頁的歷史日報：展開列出全部、收起只列最近幾份 */
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyCalendar, setHistoryCalendar] = useState(false);
  /** 月曆上點到沒有日報的日子時，改成這段說明 */
  const [calendarHint, setCalendarHint] = useState('');
  const [records, setRecords] = useState<SavedReport[]>([]);
  const [template, setTemplate] = useState<TemplateWork | null>(null);
  const [modules, setModules] = useState<SimpleCardModule[]>([]);
  const [moduleWork, setModuleWork] = useState<TemplateWork<SimpleCardModule> | null>(null);
  const [work, setWork] = useState<ReportWork | null>(null);
  const [confirmation, setConfirmation] = useState<Confirmation | null>(null);
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const templateDirty = !!template && JSON.stringify(template.value) !== template.baseline;
  const moduleDirty = !!moduleWork && JSON.stringify(moduleWork.value) !== moduleWork.baseline;
  const reportDirty = !!work && JSON.stringify(work.value) !== work.baseline;

  const perform = useCallback(async (action: () => Promise<void>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setNotice('');
    try { await action(); }
    catch (error) {
      const message = error instanceof Error ? error.message : '';
      setNotice(message && /[\u3400-\u9fff]/u.test(message) ? message : '施工日報的儲存或讀取失敗，請再試一次。');
    } finally {
      running.current = false;
      setBusy(false);
    }
  }, []);

  const load = useCallback(() => perform(async () => {
    const [allTemplates, allReports] = await Promise.all([store.loadTemplates(), store.loadReports()]);
    setTemplates(allTemplates);
    setRecords(allReports);
  }), [perform]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let mounted = true;
    void store.loadSimpleModules().then(items => { if (mounted) setModules(items); }).catch(() => {
      if (mounted) setNotice('無法讀取卡片模組，請重新開啟施工日報。');
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!templates || busy || (!reportId && !draftId)) return;
    router.setParams({ reportId: '', draftId: '' });
    if (reportDirty || moduleDirty || templateDirty) {
      setNotice('請先儲存正在編輯的內容，再開啟搜尋結果。');
      return;
    }
    const item = records.find(r => r.id === (reportId || draftId));
    if (reportId && item?.snapshot) setStack([HOME, { kind: 'snapshot', id: reportId }]);
    else if (draftId && item?.draft) {
      const { report, baseRevision } = item.draft;
      setWork({ value: report, baseline: JSON.stringify(report), baseRevision });
      setStack([HOME, { kind: 'fill' }]);
    } else setNotice('找不到這份日報。');
  }, [busy, draftId, moduleDirty, records, reportDirty, reportId, router, templateDirty, templates]);

  function updateRecord(id: string, item: SavedReport | null) {
    setRecords(items => item ? [...items.filter(record => record.id !== id), item] : items.filter(record => record.id !== id));
  }
  function push(next: Page) {
    if (running.current) return;
    Keyboard.dismiss();
    setTemplateActionsId(null);
    setNotice('');
    setStack(current => [...current, next]);
  }
  const pop = useCallback(() => {
    Keyboard.dismiss();
    setNotice('');
    setStack(current => current.length > 1 ? current.slice(0, -1) : current);
  }, []);
  const discard = useCallback((confirm: () => void) => {
    setConfirmation({
      title: '要放棄未儲存的變更嗎？', message: '上次儲存的資料仍可從清單開啟。',
      action: '放棄變更', confirm,
    });
  }, []);
  const back = useCallback(() => {
    if (running.current) return;
    if (page.kind === 'aiFill') {
      aiFillAbort.current?.abort();
      return;
    }
    const leave = () => {
      if (page.kind === 'template') setTemplate(null);
      if (page.kind === 'simpleModule') setModuleWork(null);
      if (page.kind === 'fill') setWork(null);
      pop();
    };
    if ((page.kind === 'template' && templateDirty) || (page.kind === 'simpleModule' && moduleDirty)
      || (page.kind === 'fill' && reportDirty)) discard(leave);
    else leave();
  }, [page.kind, templateDirty, moduleDirty, reportDirty, pop, discard]);

  usePreventRemove(templateDirty || moduleDirty || reportDirty || busy, ({ data }) => {
    if (running.current) return;
    discard(() => {
      setTemplate(null);
      setModuleWork(null);
      setWork(null);
      setStack([HOME]);
      navigation.dispatch(data.action);
    });
  });
  useFocusEffect(useCallback(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (stack.length < 2) return running.current;
      back();
      return true;
    });
    return () => subscription.remove();
  }, [back, stack.length]));
  useEffect(() => {
    if (Platform.OS !== 'web' || (!templateDirty && !moduleDirty && !reportDirty) || typeof window === 'undefined') return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [reportDirty, templateDirty, moduleDirty]);

  function openTemplate(value: ReportTemplate) {
    if (running.current) return;
    setTemplate(openTemplateWork(value));
    push({ kind: 'template' });
  }
  /** 免費版只能有 1 個模板；已經有的模板都能繼續用 */
  function templateAllowed() {
    if (canAddTemplate(templates?.length ?? 0, pro)) return true;
    showProUpsell('templates');
    return false;
  }
  function newTemplate(value: ReportTemplate) {
    if (templateAllowed()) openTemplate(value);
  }
  /** 免費版可查看、複製和分享全部正式日報，超過 30 天只限制重新編輯 */
  function historyLocked(report: DailyReport) {
    return isReportLockedByHistory(report.date, pro, Date.now());
  }
  function changeTemplate(value: ReportTemplate) {
    if (running.current) return;
    setTemplate(current => current?.value.id === value.id ? recordTemplateEdit(current, value) : current);
  }
  function openModule(value: SimpleCardModule = { ...createSimpleTemplate(), name: '' }) {
    if (running.current) return;
    setModuleWork(openTemplateWork(value));
    push({ kind: 'simpleModule' });
  }
  const simpleWork = moduleWork ?? template;
  const simpleValue = simpleWork?.value;
  function changeSimpleValue(value: ReportTemplate) {
    if (moduleWork && value.simple && !running.current) {
      const edited = { ...value, simple: value.simple };
      setModuleWork(current => current?.value.id === value.id ? recordTemplateEdit(current, edited) : current);
    } else if (!moduleWork) changeTemplate(value);
  }
  function stepSimpleEdit(direction: 'undo' | 'redo') {
    if (running.current) return;
    if (moduleWork) setModuleWork(current => current && stepTemplateHistory(current, direction));
    else setTemplate(current => current && stepTemplateHistory(current, direction));
  }
  function simpleHistory(sectionId?: string) {
    const valid = (value?: ReportTemplate) => value && (!sectionId || value.sections.some(section => section.id === sectionId));
    return {
      undo: valid(simpleWork?.past.at(-1)) ? () => stepSimpleEdit('undo') : undefined,
      redo: valid(simpleWork?.future[0]) ? () => stepSimpleEdit('redo') : undefined,
    };
  }
  function saveModule() {
    if (!moduleWork) return;
    void perform(async () => {
      setModules(await store.saveSimpleModule(moduleWork.value));
      setModuleWork(null);
      pop();
      setNotice('已儲存卡片模組。');
    });
  }
  function deleteModule(module: SimpleCardModule) {
    setConfirmation({ title: '要刪除「' + module.name + '」嗎？',
      message: '已插入其他模板的卡片會保留。', action: '刪除模組',
      confirm: () => void perform(async () => { setModules(await store.deleteSimpleModule(module.id)); }),
    });
  }
  function openReport(value: DailyReport, baseRevision = 0) {
    setWork({ value, baseline: JSON.stringify(value), baseRevision });
    push({ kind: 'fill' });
  }
  /** 新日報：先帶入今天的天氣再打開填寫頁。 */
  async function startNewReport(value: DailyReport) {
    if (starting.current || running.current) return;
    starting.current = true;
    try {
      const { report, changed } = await withTodayWeather(value);
      openReport(report);
      if (changed) setNotice(WEATHER_NOTICE);
    } finally {
      starting.current = false;
    }
  }
  function openDraft(draft: ReportDraft) { openReport(draft.report, draft.baseRevision); }
  function changeReport(value: DailyReport) { setWork(current => current ? { ...current, value } : current); }
  function saveTemplate() {
    if (!template) return;
    if (!templates?.some(item => item.id === template.value.id) && !templateAllowed()) return;
    void perform(async () => {
      const saved = await store.saveTemplate(template.value);
      setTemplates(current => current?.some(item => item.id === saved.id)
        ? current.map(item => item.id === saved.id ? saved : item) : [...(current ?? []), saved]);
      setTemplate(null);
      setStack([HOME]);
      setNotice('模板已儲存。');
    });
  }
  function saveDraft() {
    if (!work) return;
    Keyboard.dismiss();
    void perform(async () => {
      const saved = await store.saveDraft(work.value, work.baseRevision);
      updateRecord(saved.id, saved);
      setWork(current => current?.value.id === saved.id ? { ...current, baseline: JSON.stringify(work.value) } : current);
      setNotice('草稿已儲存。');
    });
  }
  function publish() {
    if (!work) return;
    const save = () => void perform(async () => {
      const saved = await store.publish(work.value, work.baseRevision);
      updateRecord(saved.id, saved);
      setWork(null);
      setStack([HOME, { kind: 'history' }, { kind: 'snapshot', id: saved.id }]);
      setNotice(work.baseRevision ? '正式日報已更新。' : '正式日報已儲存。');
    });
    if (work.baseRevision) setConfirmation({
      title: '要更新這份正式日報嗎？', message: '確認後，歷史日報會顯示這次儲存的內容。', action: '儲存更新', confirm: save,
    });
    else save();
  }
  const previewText = useMemo(() => {
    if (page.kind === 'preview' && work) return generateDailyReport(work.value);
    return '';
  }, [page.kind, work]);
  // 填寫頁最下方的即時預覽：打字時延後一點再更新，輸入才不會卡
  const fillingReport = useDeferredValue(page.kind === 'fill' ? work?.value : undefined);
  const fillPreview = useMemo(() => fillingReport ? generateDailyReport(fillingReport) : '', [fillingReport]);

  function chooseTemplate(value: ReportTemplate, previous?: DailyReport) {
    if (canFill(value)) void startNewReport(previous ? createReportFromPrevious(value, previous) : createReport(value));
    else setNotice('這份模板還沒有內容，請按模板右邊的「編輯」加入欄位或固定文字。');
  }

  // 首頁 AI 總機或整篇備忘錄帶來的日報內容：用最近使用的模板建立日報（備忘錄會帶它的日期，沒帶就是今天），
  // 交給 AI 填入欄位，再讓使用者檢查。
  const handledAutoFill = useRef<string | null>(null);
  useEffect(() => {
    // 參數清空後重設，同一句話再送一次也會處理。
    if (typeof aiAutoFill !== 'string' || !aiAutoFill) { handledAutoFill.current = null; return; }
    if (!templates || handledAutoFill.current === aiAutoFill) return;
    handledAutoFill.current = aiAutoFill;
    router.setParams({ aiAutoFill: '' });
    let spoken = '';
    let reportDate: string | undefined;
    try {
      const data: unknown = JSON.parse(aiAutoFill);
      const text = data && typeof data === 'object' ? (data as { reportText?: unknown }).reportText : '';
      spoken = typeof text === 'string' ? text.trim() : '';
      const date = data && typeof data === 'object' ? (data as { date?: unknown }).date : undefined;
      if (typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)) reportDate = date;
    } catch {
      // 格式不對就只開啟施工日報。
    }
    if (!spoken) return;
    const keepText = (message: string) => {
      void Clipboard.setStringAsync(spoken).catch(() => {});
      setNotice(message + '你說的內容已複製，可以貼到日報中。');
    };
    if (work || starting.current) {
      keepText('目前有正在填寫的日報，');
      return;
    }
    const latest = latestReportsByTemplate(records);
    const usable = templates.filter(canFill);
    const recent = usable
      .map(item => ({ item, savedAt: latest.get(item.id)?.savedAt ?? -1 }))
      .sort((first, second) => second.savedAt - first.savedAt)[0]?.item;
    if (!recent) {
      keepText('請先建立一份施工日報模板。');
      return;
    }
    starting.current = true;
    const controller = new AbortController();
    aiFillAbort.current = controller;
    setNotice('');
    setStack([HOME, { kind: 'aiFill', templateName: recent.name }]);
    void (async () => {
      const blank = createReport(recent, reportDate);
      const { report: withWeather, changed: weather } = await withTodayWeather(blank);
      let value = withWeather;
      let message = '';
      try {
        if (!(await askAiConsent())) throw new Error('沒有同意使用 AI，請照著上方的原文手動填寫。');
        const { report, filled } = await fillReportWithAi(withWeather, spoken, controller.signal);
        value = report;
        message = filled ? `AI 已填入 ${filled} 個項目，請對照上方原文檢查後再儲存。`
          : 'AI 找不到可以填入的欄位，請照著上方的原文手動填寫。';
      } catch (error) {
        message = controller.signal.aborted ? '已停止 AI 填寫，請照著上方的原文手動填寫。'
          : (error instanceof Error && /[\u3400-\u9fff]/u.test(error.message) ? error.message : 'AI 填寫失敗。')
            + (/原文/.test(error instanceof Error ? error.message : '') ? '' : '請照著上方的原文手動填寫。');
      } finally {
        starting.current = false;
        if (aiFillAbort.current === controller) aiFillAbort.current = null;
      }
      // 基準是空白日報：AI 填好的內容還沒儲存，離開前會詢問。
      setWork({ value, baseline: JSON.stringify(blank), baseRevision: 0, aiSource: spoken });
      setStack([HOME, { kind: 'fill' }]);
      setNotice(weather ? message + WEATHER_NOTICE : message);
    })();
    // 只在收到新的 AI 內容且模板讀取完成時執行一次。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiAutoFill, templates]);

  function deleteTemplate(value: ReportTemplate) {
    setConfirmation({
      title: '刪除「' + value.name + '」？', message: '已儲存的草稿與正式日報仍可開啟。', action: '刪除模板',
      confirm: () => void perform(async () => {
        await store.deleteTemplate(value.id);
        setTemplates(list => list?.filter(item => item.id !== value.id) ?? []);
        setTemplateActionsId(null);
        setNotice('模板已刪除。');
      }),
    });
  }
  function deleteDraft(item: SavedReport) {
    setConfirmation({
      title: '刪除這份草稿？', action: '刪除草稿', confirm: () => void perform(async () => {
        updateRecord(item.id, await store.deleteDraft(item.id));
      }),
    });
  }
  function deleteSnapshot(item: SavedReport) {
    if (!item.snapshot) return;
    const revision = item.snapshot.revision;
    setConfirmation({
      title: '刪除這份正式日報？', message: '這個動作無法復原。', action: '刪除正式日報',
      confirm: () => void perform(async () => {
        updateRecord(item.id, await store.deleteReport(item.id, revision));
        setStack([HOME, { kind: 'history' }]);
      }),
    });
  }

  function historyRow(item: SavedReport, last: boolean) {
    if (!item.snapshot) return null;
    const report = item.snapshot.report;
    const locked = historyLocked(report);
    const lockText = '唯讀，可複製與分享';
    return <MenuRow key={item.id} icon="document-text-outline" tone="muted" last={last}
      title={showDate(report)} detail={report.template.name + (locked ? ' · ' + lockText : '')}
      accessibilityLabel={locked ? showDate(report) + '，' + lockText : undefined}
      press={() => push({ kind: 'snapshot', id: item.id })} />;
  }
  /** 月曆點了某一天：只有一份就直接打開，好幾份就列出那天的，沒有就留在月曆上說明 */
  function openHistoryDate(date: string, history: SavedReport[]) {
    const items = history.filter(item => item.snapshot?.report.date === date);
    if (!items.length) {
      setCalendarHint(monthDay(date) + '沒有正式日報，請點有圓點的日子。');
      return;
    }
    setHistoryCalendar(false);
    const only = items.length === 1 ? items[0] : null;
    if (only) push({ kind: 'snapshot', id: only.id });
    else push({ kind: 'history', date });
  }

  function renderPage() {
    if (!templates) return <ReportPage title="施工日報" notice={notice}>
      {busy ? <Hint>正在讀取施工日報…</Hint> :
        <AppButton title="重新讀取" variant="secondary" onPress={() => void load()} />}
    </ReportPage>;

    if (page.kind === 'home') {
      const drafts = orderedReports(records, 'draft');
      const history = orderedReports(records, 'snapshot');
      const now = new Date();
      const today = templatesToday(records, getLocalDateString(now));
      // 今天的草稿已經放在模板那一列，下面「其他草稿」就不再重複列
      const todayDrafts = new Set([...today.values()].map(item => item.draft));
      const otherDrafts = drafts.filter(item => item.draft && !todayDrafts.has(item.draft));
      const reusable = templates.some(item => today.get(item.id)?.previous && !today.get(item.id)?.draft);
      const todayLabel = (now.getMonth() + 1) + '月' + now.getDate() + '日（' + '日一二三四五六'[now.getDay()] + '）';
      const historyDates = new Set(history.map(item => item.snapshot?.report.date ?? '').filter(Boolean));
      const shownHistory = historyOpen ? history : history.slice(0, HISTORY_PREVIEW);
      return <ReportPage key="home" title="施工日報" notice={notice}>
        <SectionTitle>今天 {todayLabel}</SectionTitle>
        {templates.length ? <>
          {/* 每份模板一列：點名稱填今天的日報，右邊「編輯」改模板，「⋯」有沿用上次、副本、刪除 */}
          <Panel>{templates.map((item, index) => {
            const status = today.get(item.id);
            const draft = status?.draft;
            const draftRecord = draft && drafts.find(record => record.draft === draft);
            const previous = !draft && canFill(item) ? status?.previous : undefined;
            const expanded = templateActionsId === item.id;
            const detail = draft ? '草稿還沒完成，點一下繼續填寫'
              : status?.saved ? '今天已完成，點一下可以再填一份'
              : status?.previous ? '點一下開始填寫 · 上次 ' + showDate(status.previous) : '點一下開始填寫';
            const closeActions = () => setTemplateActionsId(null);
            return <View key={item.id}>
              <MenuRow title={item.name} detail={detail} last={index === templates.length - 1 && !expanded}
                icon={draft ? 'create-outline' : status?.saved ? 'checkmark' : 'add'}
                tone={status?.saved && !draft ? 'success' : 'accent'}
                accessibilityLabel={(draft ? '繼續填寫今天的日報 ' : '新增今天的日報 ') + item.name}
                press={() => draft ? openDraft(draft) : chooseTemplate(item)}
                right={<View style={homeStyles.rowActions}>
                  <AppButton title="編輯" size="compact" variant="secondary" disabled={busy}
                    accessibilityLabel={'編輯模板 ' + item.name} onPress={() => openTemplate(item)} />
                  <IconAction icon="ellipsis-horizontal" label={'更多動作 ' + item.name} expanded={expanded}
                    disabled={busy} onPress={() => setTemplateActionsId(expanded ? null : item.id)} />
                </View>} />
              {expanded && <View style={homeStyles.templateActions}>
                {previous && <AppButton title="沿用上次" size="compact" variant="secondary" disabled={busy}
                  accessibilityLabel={'沿用上次 ' + item.name} onPress={() => { closeActions(); chooseTemplate(item, previous); }} />}
                <AppButton title="建立副本" size="compact" variant="secondary" disabled={busy}
                  onPress={() => { closeActions(); newTemplate(duplicateTemplate(item)); }} />
                {draftRecord && <AppButton title="刪除今天的草稿" size="compact" variant="destructive" disabled={busy}
                  onPress={() => { closeActions(); deleteDraft(draftRecord); }} />}
                <AppButton title="刪除模板" size="compact" variant="destructive"
                  disabled={busy} onPress={() => { closeActions(); deleteTemplate(item); }} />
              </View>}
            </View>;
          })}</Panel>
          <Hint>{'點模板開始填寫今天的日報，按「編輯」修改模板。'
            + (reusable ? '按「⋯」可以「沿用上次」：複製上一份日報、日期改成今天，只改有變的地方。' : '')}</Hint>
        </> : <AppEmptyState title="還沒有模板" icon="document-text-outline" message="按最下面的「建立簡易模板」，就能開始填日報" />}
        {!!otherDrafts.length && <>
          <SectionTitle>其他沒寫完的草稿</SectionTitle>
          <Panel>{otherDrafts.map((item, index) => item.draft && <MenuRow key={item.id} icon="document-outline" tone="muted"
            last={index === otherDrafts.length - 1}
            title={item.draft.report.template.name} detail={showDate(item.draft.report) + (item.snapshot ? ' · 更新草稿' : '')}
            press={() => { if (item.draft) openDraft(item.draft); }}
            right={<IconAction icon="trash-outline" label={'刪除草稿 ' + item.draft.report.template.name}
              danger disabled={busy} onPress={() => deleteDraft(item)} />} />)}</Panel>
        </>}
        <View style={homeStyles.sectionHead}>
          <SectionTitle>{'歷史日報' + (history.length ? '（' + history.length + ' 份）' : '')}</SectionTitle>
          {!!history.length && <View style={homeStyles.sectionTools}>
            <AppButton title="月曆" size="compact" variant="plain" accessibilityLabel="用月曆找某一天的日報"
              icon={<Ionicons name="calendar-outline" size={16} color={c.accent} />}
              onPress={() => { setCalendarHint(''); setHistoryCalendar(true); }} />
            {history.length > HISTORY_PREVIEW && <AppButton title={historyOpen ? '收起' : '展開'} size="compact" variant="plain"
              accessibilityLabel={historyOpen ? '收起歷史日報' : '展開全部 ' + history.length + ' 份歷史日報'}
              icon={<Ionicons name={historyOpen ? 'chevron-up' : 'chevron-down'} size={16} color={c.accent} />}
              onPress={() => setHistoryOpen(open => !open)} />}
          </View>}
        </View>
        {history.length ? <>
          <Panel>{shownHistory.map((item, index) => historyRow(item, index === shownHistory.length - 1))}</Panel>
          {!historyOpen && history.length > HISTORY_PREVIEW && <Hint>{'只列出最近 ' + HISTORY_PREVIEW + ' 份，按「展開」看全部，或按「月曆」跳到某一天。'}</Hint>}
        </> : <Hint>還沒有正式日報。填好日報後按「儲存正式日報」，就會出現在這裡。</Hint>}
        <View style={[homeStyles.creationRow, homeStyles.bottomCards]}>
          <TemplateCreationCard title="建立簡易模板" detail="貼上日報、插入欄位" icon="add-circle-outline"
            onPress={() => newTemplate(createSimpleTemplate())} />
          <TemplateCreationCard title="出工與進度統計" detail="每月人日、數量、金額" icon="bar-chart-outline"
            onPress={() => router.push('/report_stats')} />
        </View>
        <DateStripCalendarModal visible={historyCalendar} selectedDate={null} accentColor={c.accent}
          title="跳到哪一天的日報" hint={calendarHint || '有圓點的日子有正式日報，點一下就打開。'}
          markedDates={historyDates} markedLabel="有正式日報" onSelect={date => openHistoryDate(date, history)}
          onClose={() => setHistoryCalendar(false)} />
      </ReportPage>;
    }
    if (page.kind === 'aiFill') {
      return <ReportPage key="aiFill" title="AI 填寫施工日報" subtitle={page.templateName} back={back}
        footer={<AppButton title="停止，改成手動填寫" variant="secondary" onPress={back} />}>
        <Panel>
          <View style={homeStyles.aiWorking}>
            <ActivityIndicator color={c.accent} />
            <Text style={homeStyles.aiWorkingText}>AI 正在把你說的內容填進「{page.templateName}」…</Text>
          </View>
        </Panel>
      </ReportPage>;
    }
    if (page.kind === 'history') {
      const date = page.date;
      const items = orderedReports(records, 'snapshot').filter(item => !date || item.snapshot?.report.date === date);
      return <ReportPage title={date ? monthDay(date) + '的日報' : '歷史日報'} back={back} notice={notice}>
        {items.length ? <Panel>{items.map((item, index) => historyRow(item, index === items.length - 1))}</Panel>
          : <AppEmptyState title="還沒有正式日報" icon="document-text-outline" message="填好日報後按「儲存正式日報」，就會出現在這裡" />}
      </ReportPage>;
    }
    if (page.kind === 'snapshot') {
      const item = records.find(item => item.id === page.id);
      const snapshot = item?.snapshot;
      if (!item || !snapshot) return <ReportPage title="歷史日報" back={back}><Hint>找不到這份日報。</Hint></ReportPage>;
      const readOnly = historyLocked(snapshot.report) && !item.draft;
      return <ReportPage title="正式日報" subtitle={showDate(snapshot.report)} back={back} notice={notice}
        footer={<OutputActions text={snapshot.text} message={setNotice} />}>
        <Heading>{snapshot.report.template.name}</Heading>
        <PreviewText text={snapshot.text} />
        <View style={styles.actions}>
          <AppButton title={item.draft ? '繼續編輯草稿' : readOnly ? '專業版可重新編輯' : '編輯日報'} variant="secondary" size="compact"
            onPress={() => readOnly ? showProUpsell('history') : item.draft ? openDraft(item.draft) : openReport(snapshot.report, snapshot.revision)} />
          <AppButton title="刪除正式日報" variant="destructive" size="compact" disabled={busy} onPress={() => deleteSnapshot(item)} />
        </View>
      </ReportPage>;
    }
    if (page.kind === 'template' && template) {
      // 「儲存」放在右上角；「輸出格式」在編輯內容的最下面
      if (template.value.simple) return <ReportPage title="簡易模板編輯" back={back} notice={notice} sortable
        rightAction={{ title: '儲存', accessibilityLabel: '儲存模板', icon: 'checkmark', primary: true, loading: busy, disabled: busy,
          onPress: () => void saveTemplate() }}>
        <SimpleTemplateEditor key={template.value.id} template={template.value} change={changeTemplate} confirm={setConfirmation}
          history={simpleHistory()} outputSettings={() => push({ kind: 'output', source: 'template' })}
          importReport={() => push({ kind: 'simpleImport' })}
          modules={{ items: modules, create: () => openModule(), manage: () => push({ kind: 'simpleModules' }) }}
          editField={(sectionId, fieldId) => push({ kind: 'simpleField', sectionId, fieldId })}
          editList={sectionId => push({ kind: 'simpleList', sectionId })}
          editBlock={token => push({ kind: 'simpleBlock', token })}
          editAutomatic={(card, ordinal) => push({ kind: 'simpleCardSetting', card, ordinal })} />
      </ReportPage>;
      return <ReportPage title="模板編輯" back={back} notice={notice} scrollable={false}
        rightAction={{ title: '輸出格式', icon: 'options-outline', disabled: busy,
          onPress: () => push({ kind: 'output', source: 'template' }) }}
        footer={<AppButton title="儲存模板" loading={busy} onPress={saveTemplate} />}>
        <TemplateLayoutEditor template={template.value} change={changeTemplate} confirm={setConfirmation}
          open={sectionId => push({ kind: 'section', sectionId })} />
      </ReportPage>;
    }
    if (page.kind === 'simpleBlock' && template) return <ReportPage title="編輯單筆格式" back={back} sortable
      footer={<AppButton title="完成" onPress={back} />}>
      <SimpleBlockEditor template={template.value} token={page.token} change={changeTemplate} history={simpleHistory()}
        editField={(sectionId, fieldId) => push({ kind: 'simpleField', sectionId, fieldId })}
        editList={sectionId => push({ kind: 'simpleList', sectionId })}
        editAutomatic={(card, ordinal, inBlock) => push({ kind: 'simpleCardSetting', card, ordinal, inBlock })} />
    </ReportPage>;
    if (page.kind === 'simpleModules') return <ReportPage title="管理卡片模組" back={back} notice={notice}>
      {modules.length ? <Panel>{modules.map(module => <MenuRow key={module.id} title={module.name}
        press={() => openModule(module)} right={<IconAction icon="trash-outline" label={'刪除模組 ' + module.name}
          danger disabled={busy} onPress={() => deleteModule(module)} />} />)}</Panel>
        : <AppEmptyState title="還沒有卡片模組" icon="albums-outline" message="在簡易模板編輯的「卡片模組」按「建立模組」新增" />}
    </ReportPage>;
    if (page.kind === 'simpleModule' && moduleWork) return <ReportPage title={moduleWork.value.version ? '編輯卡片模組' : '建立卡片模組'}
      back={back} notice={notice} sortable footer={<AppButton title="儲存模組" fullWidth loading={busy} onPress={saveModule} />}>
      <SimpleTemplateEditor key={moduleWork.value.id} template={moduleWork.value} change={changeSimpleValue} confirm={setConfirmation}
        history={simpleHistory()}
        editField={(sectionId, fieldId) => push({ kind: 'simpleField', sectionId, fieldId })}
        editList={sectionId => push({ kind: 'simpleList', sectionId })} />
    </ReportPage>;
    if (page.kind === 'simpleImport' && template) {
      return <SimpleTemplateImport template={template.value} back={back} confirm={setConfirmation}
        apply={(value, count) => {
          changeTemplate(value);
          pop();
          setNotice(count ? `已套用 ${count} 組卡片。確認後請儲存模板。` : '已匯入原文。確認後請儲存模板。');
        }} />;
    }
    if (page.kind === 'simpleCardSetting' && simpleValue) {
      const CardSettings = {
        日期: SimpleDateSettings, 星期: SimpleWeekdaySettings, 標題: SimpleHeadingSettings, 項次: SimpleItemNumberingSettings,
      }[page.card];
      const changeOutput = (output: ReportTemplate['output']) => changeSimpleValue({ ...simpleValue, output });
      return <ReportPage title={SIMPLE_SETTING_TITLES[page.card]} back={back} footer={<AppButton title="完成" onPress={back} />}>
        <CardSettings value={simpleValue.output} showExample={false} change={changeOutput}
          inBlock={page.inBlock} hasBlocks={!!simpleValue.simple?.blocks?.length} />
        {(page.card === '日期' || page.card === '星期') && <SimpleDateTimeSettings value={simpleValue.output} change={changeOutput} />}
        <SimpleAutomaticCardPreview card={page.card} ordinal={page.ordinal} settings={simpleValue.output} inBlock={page.inBlock} />
      </ReportPage>;
    }
    if ((page.kind === 'simpleList' || page.kind === 'simpleField') && simpleValue) {
      const section = simpleValue.sections.find(item => item.id === page.sectionId);
      const updateSection = (value: ReportSection) => changeSimpleValue({
        ...simpleValue, sections: simpleValue.sections.map(item => item.id === value.id ? value : item),
      });
      if (!section) return <ReportPage title="欄位設定" back={back}><Hint>找不到這個欄位。</Hint></ReportPage>;
      if (page.kind === 'simpleList') return <ReportPage title="編輯單筆格式" back={back} sortable
        footer={<AppButton title="完成" onPress={back} />}>
        <SimpleListEditor section={section} change={updateSection}
          history={simpleHistory(section.id)}
          editAutomatic={moduleWork ? undefined : card => push({ kind: 'simpleCardSetting', card })}
          editField={(sectionId, fieldId) => push({ kind: 'simpleField', sectionId, fieldId })} />
        <SimpleCardOutputPreview template={simpleValue} section={section} />
      </ReportPage>;
      const field = section.fields.find(item => item.id === page.fieldId);
      return <ReportPage title="欄位設定" back={back} footer={<AppButton title="完成" onPress={back} />}>
        {field && field.kind !== 'group' ? <>
          <SimpleFieldSettings key={field.id} repeated={section.mode === 'repeat'} field={field} settings={simpleValue.output} fields={section.fields}
            change={value => updateSection({ ...section, fields: section.fields.map(item => item.id === value.id ? value : item) })} />
          {field.kind !== 'sum' && <SimpleCardOutputPreview template={simpleValue} section={section} field={field} />}
        </> : <Hint>找不到這個欄位。</Hint>}
      </ReportPage>;
    }
    if ((page.kind === 'section' || page.kind === 'field') && template) {
      const section = template.value.sections.find(item => item.id === page.sectionId);
      if (!section) return <ReportPage title="區塊設定" back={back}><Hint>找不到這個區塊。</Hint></ReportPage>;
      const changeSection = (value: ReportSection) => changeTemplate({
        ...template.value, sections: template.value.sections.map(item => item.id === value.id ? value : item),
      });
      if (page.kind === 'section') return <ReportPage key={section.id} title="區塊設定" back={back} sortable
        pinned={<SectionOutputPreview template={template.value} section={section} />}>
        <SectionSettings section={section} change={changeSection} confirm={setConfirmation}
          openField={fieldId => push({ kind: 'field', sectionId: section.id, fieldId })} />
      </ReportPage>;
      const group = section.fields.find(item => item.id === page.groupId);
      const siblings = group?.kind === 'group' ? group.fields : section.fields;
      const field = siblings.find(item => item.id === page.fieldId);
      if (!field) return <ReportPage title="欄位設定" back={back}><Hint>找不到這個欄位。</Hint></ReportPage>;
      function changeField(value: ReportField) {
        if (!section) return;
        const fields = section.fields.map(item => {
          if (group?.kind === 'group' && item.id === group.id && value.kind !== 'group')
            return { ...group, fields: group.fields.map(child => child.id === value.id ? value : child) };
          return item.id === value.id ? value : item;
        });
        changeSection({ ...section, fields });
      }
      return <ReportPage key={field.id} title="欄位設定" back={back} sortable
        pinned={<SectionOutputPreview template={template.value} section={section} field={field} />}>
        <FieldSettings field={field} template={template.value} siblings={siblings} insideGroup={!!group}
          change={changeField} confirm={setConfirmation}
          openChild={fieldId => push({ kind: 'field', sectionId: section.id, fieldId, groupId: field.id })} />
      </ReportPage>;
    }
    if (page.kind === 'fill' && work) {
      return <ReportPage title="填寫施工日報" subtitle={work.value.template.name} back={back} notice={notice}
        rightAction={{ title: '格式設定', icon: 'options-outline', disabled: busy,
          onPress: () => push({ kind: 'output', source: 'report' }) }}
        footer={<View style={homeStyles.footerRow}>
          <View style={styles.grow}><AppButton title="儲存草稿" variant="secondary" fullWidth loading={busy} onPress={saveDraft} /></View>
          <View style={styles.grow}><AppButton title="預覽及儲存" fullWidth disabled={busy}
            onPress={() => push({ kind: 'preview' })} /></View>
        </View>}>
        {!!work.aiSource && <Panel>
          <Heading>交給 AI 的原文</Heading>
          <Text selectable style={homeStyles.aiSource}>{work.aiSource}</Text>
          <View style={styles.actions}>
            <AppButton title="複製原文" variant="secondary" size="compact" onPress={() => {
              void Clipboard.setStringAsync(work.aiSource ?? '').then(() => setNotice('原文已複製。'), () => {});
            }} />
          </View>
        </Panel>}
        <DynamicReportForm report={work.value} change={changeReport} />
        <PreviewText title="日報預覽" text={fillPreview} empty="填寫上面的內容後，這裡會顯示日報文字。"
          hint="會跟著上面填的內容即時更新。日期、標題、編號的樣式可以按右上角「格式設定」調整；按下方「預覽及儲存」可以複製、分享或存成正式日報。" />
      </ReportPage>;
    }
    if (page.kind === 'output') {
      const source = page.source === 'template' ? template?.value : work?.value.template;
      const Editor = source?.simple ? SimpleOutputSettings : OutputEditor;
      return <ReportPage title="輸出格式設定" back={back} scrollable={!!source?.simple}
        footer={page.source === 'template' ? <AppButton title="完成" onPress={back} />
          : <AppButton title="完成，回到填寫" onPress={back} />}>
        {source && <Editor value={source.output} hasBlocks={!!source.simple?.blocks?.length} change={output => page.source === 'template'
          ? template && changeTemplate({ ...template.value, output })
          : work && changeReport(withOutput(work.value, output))} />}
      </ReportPage>;
    }
    if (page.kind === 'preview') {
      const issues = work ? validateDailyReport(work.value) : [];
      return <ReportPage title="日報預覽" back={back} notice={notice}
        footer={<>
          <OutputActions text={previewText} message={setNotice} />
          <AppButton title={work?.baseRevision ? '儲存更新' : '儲存正式日報'} onPress={publish} loading={busy}
            disabled={!previewText || !!issues.length} />
        </>}>
        {!!issues.length && <Panel>
          <Heading>儲存前請檢查</Heading>
          {issues.map((issue, index) => <Text key={index} style={styles.hint}>{issue.message}</Text>)}
        </Panel>}
        <PreviewText text={previewText} />
      </ReportPage>;
    }
    return <ReportPage title="施工日報" back={back}><Hint>請返回上一頁重新開啟。</Hint></ReportPage>;
  }

  return <>
    {renderPage()}
    <ConfirmationDialog value={confirmation} close={() => setConfirmation(null)} />
  </>;
}

const homeStyles = StyleSheet.create({
  creationRow: { flexDirection: 'row', gap: c.spacing.xs },
  /** 最下面的「建立簡易模板」「出工與進度統計」：和上面的內容隔開一點 */
  bottomCards: { marginTop: c.spacing.sm },
  rowActions: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xxs },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: c.spacing.xs },
  sectionTools: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xxs },
  footerRow: { flexDirection: 'row', gap: c.spacing.xs },
  creationCard: {
    flex: 1, minWidth: 0, minHeight: 86, paddingHorizontal: c.spacing.xxs, paddingVertical: c.spacing.xs,
    alignItems: 'center', justifyContent: 'center', gap: c.spacing.xxs, backgroundColor: c.card,
    borderRadius: c.radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  creationTitle: { ...c.typography.subheadline, color: c.text, fontWeight: '600', textAlign: 'center' },
  creationDetail: { ...c.typography.caption, color: c.textMuted, textAlign: 'center' },
  pressed: { backgroundColor: c.accentMuted },
  aiWorking: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.sm, paddingVertical: c.spacing.md },
  aiWorkingText: { ...c.typography.subheadline, color: c.text, flex: 1 },
  aiSource: { ...c.typography.subheadline, color: c.textSecondary, paddingVertical: c.spacing.xs },
  templateActions: {
    flexDirection: 'row', flexWrap: 'wrap', gap: c.spacing.xs, justifyContent: 'flex-end', paddingVertical: c.spacing.xs,
  },
});
