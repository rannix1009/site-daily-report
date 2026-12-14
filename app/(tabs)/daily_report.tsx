import { Ionicons } from '@expo/vector-icons';
import { usePreventRemove } from '@react-navigation/native';
import { useFocusEffect, useNavigation } from 'expo-router';
import type { ComponentProps } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BackHandler, Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppEmptyState } from '@/components/ui/app-empty-state';
import { AppButton } from '@/components/ui/app-button';
import { DynamicReportForm } from '@/components/daily-report/fill';
import { TemplateLayoutEditor } from '@/components/daily-report/layout-editor';
import { OutputEditor } from '@/components/daily-report/output-editor';
import { OutputActions, PreviewText, SectionOutputPreview, SimpleCardOutputPreview, withOutput } from '@/components/daily-report/preview';
import { SimpleTemplateImport } from '@/components/daily-report/simple-template-import';
import {
  SIMPLE_SETTING_TITLES, SimpleAutomaticCardPreview, SimpleDateSettings, SimpleDateTimeSettings, SimpleFieldSettings,
  SimpleHeadingSettings, SimpleItemNumberingSettings, SimpleListEditor, SimpleOutputSettings,
  SimpleTemplateEditor, SimpleWeekdaySettings, type SimpleSettingCard,
} from '@/components/daily-report/simple-template-editor';
import { FieldSettings, SectionSettings } from '@/components/daily-report/template-editor';
import {
  ConfirmationDialog, Heading, Hint, IconAction, MenuRow, Panel, ReportPage, styles, type Confirmation,
} from '@/components/daily-report/ui';
import { AppTheme as c } from '@/constants/app-theme';
import {
  createReport, createTemplate, duplicateTemplate, type DailyReport, type ReportDraft, type ReportField,
  type ReportSection, type ReportTemplate, type SavedReport,
} from '@/lib/daily-report/model';
import { formatReportDate, generateDailyReport, validateDailyReport } from '@/lib/daily-report/output';
import { createSimpleTemplate, type SimpleCardModule } from '@/lib/daily-report/simple-template';
import { dailyReportStorage as store } from '@/lib/daily-report/storage';
import { openTemplateWork, recordTemplateEdit, stepTemplateHistory, type TemplateWork } from '@/lib/daily-report/template-history';
import { BUILTIN_TEMPLATES } from '@/lib/daily-report/templates';

type Page =
  | { kind: 'home' | 'choose' | 'presets' | 'template' | 'fill' | 'history' | 'preview' }
  | { kind: 'section'; sectionId: string }
  | { kind: 'field'; sectionId: string; fieldId: string; groupId?: string }
  | { kind: 'simpleList'; sectionId: string }
  | { kind: 'simpleImport' }
  | { kind: 'simpleModules' | 'simpleModule' }
  | { kind: 'simpleField'; sectionId: string; fieldId: string }
  | { kind: 'simpleCardSetting'; card: SimpleSettingCard; ordinal?: number }
  | { kind: 'output'; source: 'template' | 'report' }
  | { kind: 'snapshot'; id: string };

type ReportWork = { value: DailyReport; baseline: string; baseRevision: number };
const HOME: Page = { kind: 'home' };

function showDate(report: DailyReport) {
  return formatReportDate(report.date, report.template.output) || '日期待填';
}

function orderedReports(items: SavedReport[], kind: 'draft' | 'snapshot') {
  return items.filter(item => item[kind]).sort((first, second) => (second[kind]?.savedAt ?? 0) - (first[kind]?.savedAt ?? 0));
}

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
  const [stack, setStack] = useState<Page[]>([HOME]);
  const page = stack[stack.length - 1];
  const [templates, setTemplates] = useState<ReportTemplate[] | null>(null);
  const [templateActionsId, setTemplateActionsId] = useState<string | null>(null);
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
  function openDraft(draft: ReportDraft) { openReport(draft.report, draft.baseRevision); }
  function changeReport(value: DailyReport) { setWork(current => current ? { ...current, value } : current); }
  function saveTemplate() {
    if (!template) return;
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

  function chooseTemplate(value: ReportTemplate) {
    if (value.simple?.text.trim() || value.sections.some(section => section.visible && (section.fields.length || section.crew
      || (section.layout?.kind === 'text' && section.layout.text.trim())))) {
      openReport(createReport(value));
    } else setNotice('請返回施工日報首頁，編輯這份模板並加入欄位或固定文字。');
  }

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

  function renderPage() {
    if (!templates) return <ReportPage title="施工日報" notice={notice}>
      {busy ? <Hint>正在讀取施工日報…</Hint> :
        <AppButton title="重新讀取" variant="secondary" onPress={() => void load()} />}
    </ReportPage>;

    if (page.kind === 'home') {
      const drafts = orderedReports(records, 'draft');
      const history = orderedReports(records, 'snapshot');
      return <ReportPage key="home" title="施工日報" notice={notice}
        footer={<AppButton title="＋ 新增今日施工日報" disabled={busy || !templates.length}
          onPress={() => push({ kind: 'choose' })} />}>
        <Heading>模板管理</Heading>
        <View style={homeStyles.creationRow}>
          <TemplateCreationCard title="內建模板" detail="套用現成格式" icon="layers-outline"
            onPress={() => push({ kind: 'presets' })} />
          <TemplateCreationCard title="空白模板" detail="自行組合區塊" icon="document-outline"
            onPress={() => openTemplate(createTemplate())} />
          <TemplateCreationCard title="簡易模板" detail="貼日報、插欄位" icon="create-outline"
            onPress={() => openTemplate(createSimpleTemplate())} />
        </View>
        <Heading>我的模板</Heading>
        {templates.length ? <Panel>{templates.map(item => {
          const expanded = templateActionsId === item.id;
          return <View key={item.id}>
            <MenuRow title={item.name} detail={item.simple ? '簡易模板' : item.sections.length + ' 個區塊'}
              accessibilityLabel={'編輯模板 ' + item.name} press={() => openTemplate(item)}
              right={<IconAction icon="ellipsis-horizontal" label={'管理模板 ' + item.name} expanded={expanded}
                disabled={busy} onPress={() => setTemplateActionsId(expanded ? null : item.id)} />} />
            {expanded && <View style={homeStyles.templateActions}>
              <AppButton title="建立副本" size="compact" variant="secondary" disabled={busy}
                onPress={() => openTemplate(duplicateTemplate(item))} />
              <AppButton title="刪除模板" size="compact" variant="destructive"
                disabled={busy} onPress={() => deleteTemplate(item)} />
            </View>}
          </View>;
        })}</Panel> : <Hint>從上方選擇一種方式建立模板，即可開始填報。</Hint>}
        <Panel><MenuRow title="歷史日報" detail={history.length + ' 份正式日報'} press={() => push({ kind: 'history' })} /></Panel>
        <Heading>草稿</Heading>
        {drafts.length ? <Panel>{drafts.map(item => item.draft && <MenuRow key={item.id}
          title={item.draft.report.template.name} detail={showDate(item.draft.report) + (item.snapshot ? ' · 更新草稿' : '')}
          press={() => { if (item.draft) openDraft(item.draft); }}
          right={<IconAction icon="trash-outline" label={'刪除草稿 ' + item.draft.report.template.name}
            danger disabled={busy} onPress={() => deleteDraft(item)} />} />)}</Panel>
          : <AppEmptyState title="目前沒有草稿" icon="document-text-outline" />}
      </ReportPage>;
    }
    if (page.kind === 'choose' || page.kind === 'presets') {
      const choosing = page.kind === 'choose';
      const source = choosing ? templates : BUILTIN_TEMPLATES;
      return <ReportPage key={page.kind} title={choosing ? '選擇填報模板' : '從內建模板建立'} back={back} notice={notice}>
        <Panel>{source.map(item => <MenuRow key={item.id} title={item.name}
          detail={item.simple ? '簡易模板' : item.sections.length + ' 個區塊'}
          press={() => choosing ? chooseTemplate(item) : openTemplate({ ...duplicateTemplate(item), name: item.name })} />)}</Panel>
      </ReportPage>;
    }
    if (page.kind === 'history') {
      const items = orderedReports(records, 'snapshot');
      return <ReportPage title="歷史日報" back={back} notice={notice}>
        {items.length ? <Panel>{items.map(item => item.snapshot && <MenuRow key={item.id}
          title={showDate(item.snapshot.report)} detail={item.snapshot.report.template.name}
          press={() => push({ kind: 'snapshot', id: item.id })} />)}</Panel>
          : <AppEmptyState title="目前沒有正式日報" />}
      </ReportPage>;
    }
    if (page.kind === 'snapshot') {
      const item = records.find(item => item.id === page.id);
      const snapshot = item?.snapshot;
      if (!item || !snapshot) return <ReportPage title="歷史日報" back={back}><Hint>找不到這份日報。</Hint></ReportPage>;
      return <ReportPage title="正式日報" subtitle={showDate(snapshot.report)} back={back} notice={notice}
        footer={<OutputActions text={snapshot.text} message={setNotice} />}>
        <Heading>{snapshot.report.template.name}</Heading>
        <PreviewText text={snapshot.text} />
        <View style={styles.actions}>
          <AppButton title={item.draft ? '繼續編輯草稿' : '編輯日報'} variant="secondary" size="compact"
            onPress={() => item.draft ? openDraft(item.draft) : openReport(snapshot.report, snapshot.revision)} />
          <AppButton title="刪除正式日報" variant="destructive" size="compact" disabled={busy} onPress={() => deleteSnapshot(item)} />
        </View>
      </ReportPage>;
    }
    if (page.kind === 'template' && template) {
      if (template.value.simple) return <ReportPage title="簡易模板編輯" back={back} notice={notice} sortable
        rightAction={{ title: '輸出格式', icon: 'options-outline', disabled: busy,
          onPress: () => push({ kind: 'output', source: 'template' }) }}
        footer={<AppButton title="儲存模板" loading={busy} onPress={saveTemplate} />}>
        <SimpleTemplateEditor key={template.value.id} template={template.value} change={changeTemplate} confirm={setConfirmation}
          history={simpleHistory()}
          importReport={() => push({ kind: 'simpleImport' })}
          modules={{ items: modules, create: () => openModule(), manage: () => push({ kind: 'simpleModules' }) }}
          editField={(sectionId, fieldId) => push({ kind: 'simpleField', sectionId, fieldId })}
          editList={sectionId => push({ kind: 'simpleList', sectionId })}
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
    if (page.kind === 'simpleModules') return <ReportPage title="管理卡片模組" back={back} notice={notice}>
      {modules.length ? <Panel>{modules.map(module => <MenuRow key={module.id} title={module.name}
        press={() => openModule(module)} right={<IconAction icon="trash-outline" label={'刪除模組 ' + module.name}
          danger disabled={busy} onPress={() => deleteModule(module)} />} />)}</Panel>
        : <AppEmptyState title="目前沒有卡片模組" />}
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
        <CardSettings value={simpleValue.output} showExample={false} change={changeOutput} />
        {(page.card === '日期' || page.card === '星期') && <SimpleDateTimeSettings value={simpleValue.output} change={changeOutput} />}
        <SimpleAutomaticCardPreview card={page.card} ordinal={page.ordinal} settings={simpleValue.output} />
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
          <SimpleFieldSettings key={field.id} field={field} settings={simpleValue.output}
            change={value => updateSection({ ...section, fields: section.fields.map(item => item.id === value.id ? value : item) })} />
          <SimpleCardOutputPreview template={simpleValue} section={section} field={field} />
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
        footer={<View style={styles.actions}>
          <AppButton title="儲存草稿" variant="secondary" size="compact" loading={busy} onPress={saveDraft} />
          <AppButton title="預覽及儲存" size="compact" disabled={busy}
            onPress={() => push({ kind: 'preview' })} />
        </View>}>
        <DynamicReportForm report={work.value} change={changeReport} />
        <MenuRow title="這份日報的輸出格式" press={() => push({ kind: 'output', source: 'report' })} />
      </ReportPage>;
    }
    if (page.kind === 'output') {
      const source = page.source === 'template' ? template?.value : work?.value.template;
      const Editor = source?.simple ? SimpleOutputSettings : OutputEditor;
      return <ReportPage title="輸出格式設定" back={back} scrollable={!!source?.simple}
        footer={page.source === 'template' ? <AppButton title="完成" onPress={back} />
          : <AppButton title="預覽文字" onPress={() => push({ kind: 'preview' })} />}>
        {source && <Editor value={source.output} change={output => page.source === 'template'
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
  creationCard: {
    flex: 1, minWidth: 0, minHeight: 86, paddingHorizontal: c.spacing.xxs, paddingVertical: c.spacing.xs,
    alignItems: 'center', justifyContent: 'center', gap: c.spacing.xxs, backgroundColor: c.card,
    borderRadius: c.radius.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: c.border,
  },
  creationTitle: { ...c.typography.subheadline, color: c.text, fontWeight: '600', textAlign: 'center' },
  creationDetail: { ...c.typography.caption, color: c.textMuted, textAlign: 'center' },
  pressed: { backgroundColor: c.accentMuted },
  templateActions: {
    flexDirection: 'row', flexWrap: 'wrap', gap: c.spacing.xs, justifyContent: 'flex-end', paddingVertical: c.spacing.xs,
  },
});
