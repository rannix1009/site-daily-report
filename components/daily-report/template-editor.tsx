import { useState } from 'react';
import { View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import {
  createField, FIELD_TYPES, isNumericSource, newReportId, NUMBERING,
  type FieldKind, type GroupField, type ReportField, type ReportSection, type ReportTemplate,
} from '@/lib/daily-report/model';
import { CrewEditor, ValueInput } from './fill';
import { SortableList } from './sortable-list';
import {
  Choices, Heading, Hint, IconAction, MenuRow, Panel, ReportInput, Toggle, styles, type Confirm,
} from './ui';

const FIELD_CHOICES = Object.entries(FIELD_TYPES).map(([id, label]) => ({ id: id as FieldKind, label }));
export const NUMBER_CHOICES = Object.entries(NUMBERING).map(([id, label]) => ({ id: id as keyof typeof NUMBERING, label }));

function FieldList<T extends ReportField>({ fields, change, open, confirm }: {
  fields: T[]; change: (fields: T[]) => void; open: (id: string) => void; confirm: Confirm;
}) {
  return <SortableList items={fields} change={change} itemType="欄位" label={field => field.label || '未命名欄位'} render={(field, _index, handle) => (
    <MenuRow title={field.label || '未命名欄位'} detail={FIELD_TYPES[field.kind]} press={() => open(field.id)}
      right={<>
        {handle}
        <IconAction icon="trash-outline" label={'刪除' + field.label} danger onPress={() => confirm({
          title: '刪除「' + field.label + '」？', action: '刪除欄位',
          confirm: () => change(fields.filter(item => item.id !== field.id)),
        })} />
      </>} />
  )} />;
}

export function SectionSettings({ section, change, openField, confirm }: {
  section: ReportSection; change: (section: ReportSection) => void; openField: (id: string) => void; confirm: Confirm;
}) {
  const patch = (data: Partial<ReportSection>) => change({ ...section, ...data });
  const crew = section.crew;
  return <>
    <Panel>
      <ReportInput label="區塊名稱" required value={section.title} onChangeText={title => patch({ title })} />
      <Choices label="填寫方式" active={[section.mode]} items={[
        { id: 'fixed', label: '固定欄位' }, { id: 'repeat', label: '可新增多筆' },
      ] as const} select={mode => patch({ mode })} />
      <Hint>固定欄位：每份日報填一組，例如案名、日期、天氣。</Hint>
      <Hint>可新增多筆：同一組欄位可重複填寫，例如每個工項各填一筆。</Hint>
      <Toggle label="在填報中啟用區塊" value={section.visible} change={visible => patch({ visible })} />
      <Toggle label="輸出區塊標題" value={section.showTitle !== false} change={showTitle => patch({ showTitle })} />
      {section.showTitle !== false && <>
        <Choices label="區塊編號" items={[{ id: 'inherit', label: '依輸出設定' }, ...NUMBER_CHOICES]}
          active={[section.numbering ?? 'inherit']} select={numbering => patch({ numbering: numbering === 'inherit' ? undefined : numbering })} />
        <Toggle label="標題後加冒號" value={section.colon !== false} change={colon => patch({ colon })} />
        <Toggle label="標題下空一行" value={!!section.gapAfterTitle} change={gapAfterTitle => patch({ gapAfterTitle })} />
      </>}
    </Panel>
    {crew && <Panel>
      <Heading>預設工種</Heading>
      <Toggle label="依單位顯示合計" value={crew.showTotals} change={showTotals => patch({ crew: { ...crew, showTotals } })} />
      <Hint>將工種及子分類先放進模板。子分類會自動加總為該工種的人數。</Hint>
      <CrewEditor lines={crew.defaults} totals={crew.showTotals} change={defaults => patch({ crew: { ...crew, defaults } })} />
    </Panel>}
    <Panel>
      <Heading>欄位</Heading>
      <FieldList fields={section.fields} change={fields => patch({ fields })} open={openField} confirm={confirm} />
      <AppButton title="＋ 新增欄位" variant="secondary" size="compact" onPress={() => {
        const field = createField('text');
        patch({ fields: [...section.fields, field] });
        openField(field.id);
      }} />
    </Panel>
  </>;
}

function FieldsInGroup({ field, change, open, confirm }: {
  field: GroupField; change: (field: GroupField) => void; open: (id: string) => void; confirm: Confirm;
}) {
  return <Panel>
    <Heading>群組子欄位</Heading>
    <FieldList fields={field.fields} change={fields => change({ ...field, fields })} open={open} confirm={confirm} />
    <AppButton title="＋ 新增子欄位" variant="secondary" onPress={() => {
      const child = createField('text');
      if (child.kind === 'group') return;
      change({ ...field, fields: [...field.fields, child] });
      open(child.id);
    }} />
  </Panel>;
}

export function FieldSettings({ field, template, siblings, change, insideGroup, openChild, confirm }: {
  field: ReportField; template: ReportTemplate; siblings: ReportField[]; change: (next: ReportField) => void;
  insideGroup: boolean; openChild: (id: string) => void; confirm: Confirm;
}) {
  const [typeList, setTypeList] = useState(false);
  const patch = (options: Partial<Pick<ReportField, 'label' | 'unit' | 'placeholder' | 'required' | 'output' | 'hideEmpty' | 'hideZero' | 'labelMode' | 'placement' | 'separator'>>) => change({ ...field, ...options });
  function updateKind(kind: FieldKind) {
    const { id, label, unit, placeholder, required, output, hideEmpty, hideZero, labelMode, placement, separator } = field;
    if (kind !== field.kind) change({
      ...createField(kind, label, id), unit, placeholder, required, output, hideEmpty, hideZero, labelMode, placement, separator,
    });
    setTypeList(false);
  }
  function chooseKind(kind: FieldKind) {
    if (field.kind === 'group' && field.fields.length && kind !== 'group') confirm({
      title: '變更欄位類型？', message: '群組的子欄位將從此模板移除。', action: '變更類型',
      confirm: () => updateKind(kind),
    });
    else updateKind(kind);
  }

  function defaultEditor() {
    if (field.kind === 'group' || field.kind === 'sum' || (field.kind === 'date' && (field.reportDate || field.defaultValue === 'today'))) return null;
    return <ValueInput field={field} value={field.defaultValue} settings={template.output} label="預設值"
      change={value => {
        if (field.kind === 'choice' || field.kind === 'multiple') {
          if (Array.isArray(value) && value.every((entry): entry is string => typeof entry === 'string')) change({ ...field, defaultValue: value });
        } else if (field.kind === 'checkbox') {
          if (typeof value === 'boolean') change({ ...field, defaultValue: value });
        } else if (field.kind === 'ratio') {
          if (typeof value === 'object' && !Array.isArray(value)) change({ ...field, defaultValue: value });
        } else if (typeof value === 'string') {
          switch (field.kind) {
            case 'text':
            case 'multiline':
            case 'number':
            case 'percent':
            case 'time':
            case 'date': change({ ...field, defaultValue: value }); break;
          }
        }
      }} />;
  }
  return <>
    <Panel>
      <ReportInput label="欄位名稱" required value={field.label} onChangeText={label => patch({ label })} />
      <MenuRow title="欄位類型" detail={FIELD_TYPES[field.kind]} press={() => setTypeList(!typeList)} />
      {typeList && <Choices label="選擇類型" items={FIELD_CHOICES.filter(choice => !insideGroup || choice.id !== 'group')}
        active={[field.kind]} select={chooseKind} />}
      {field.kind !== 'group' && field.kind !== 'checkbox' && <ReportInput label="單位" value={field.unit} onChangeText={unit => patch({ unit })} />}
      {(['text', 'multiline', 'number', 'percent', 'time'] as FieldKind[]).includes(field.kind) &&
        <ReportInput label="輸入提示" value={field.placeholder} onChangeText={placeholder => patch({ placeholder })} />}
      <Toggle label="必填" value={field.required} change={required => patch({ required })} />
    </Panel>
    {field.kind === 'group' && <FieldsInGroup field={field} change={change} open={openChild} confirm={confirm} />}
    {(field.kind === 'choice' || field.kind === 'multiple') && <Panel>
      <Heading>選單選項</Heading>
      {field.options.map((option, index) => <View key={option.id} style={styles.rowEnd}>
        <View style={styles.grow}><ReportInput label={'選項 ' + (index + 1)} value={option.label}
          onChangeText={label => change({ ...field, options: field.options.map(item => item.id === option.id ? { ...item, label } : item) })} /></View>
        <IconAction icon="trash-outline" label={'刪除選項 ' + option.label} danger onPress={() => change({
          ...field, options: field.options.filter(item => item.id !== option.id),
          defaultValue: field.defaultValue.filter(id => id !== option.id),
        })} />
      </View>)}
      <AppButton title="＋ 新增選項" variant="secondary" size="compact"
        onPress={() => change({ ...field, options: [...field.options, { id: newReportId(), label: '' }] })} />
      <Toggle label="允許手動輸入其他選項" value={!!field.allowOther} change={allowOther => change({
        ...field, allowOther, defaultValue: allowOther ? field.defaultValue : field.defaultValue.filter(id => field.options.some(option => option.id === id)),
      })} />
    </Panel>}
    {field.kind === 'sum' && <Panel>
      <Heading>加總來源</Heading>
      <Hint>加總同一筆內的數字，請選擇使用相同單位的欄位。</Hint>
      <Choices label="參與加總的欄位" multi items={siblings.filter(isNumericSource).map(item => ({ id: item.id, label: item.label }))}
        active={field.sourceIds} select={id => change({
          ...field, sourceIds: field.sourceIds.includes(id) ? field.sourceIds.filter(item => item !== id) : [...field.sourceIds, id],
        })} />
    </Panel>}
    {field.kind !== 'group' && field.kind !== 'sum' && <Panel>
      {field.kind === 'date' && <>
        <Toggle label="連動填報日期" value={!!field.reportDate} change={reportDate => change({ ...field, reportDate })} />
        {!field.reportDate && <Toggle label="預設填報當天" value={field.defaultValue === 'today'}
          change={today => change({ ...field, defaultValue: today ? 'today' : '' })} />}
        <Toggle label="輸出只顯示月／日" value={field.format === 'short'} change={short => change({ ...field, format: short ? 'short' : undefined })} />
      </>}
      {defaultEditor()}
      {field.kind === 'ratio' && <Toggle label="只輸出完成率" value={field.ratioMode === 'percent'}
        change={percent => change({ ...field, ratioMode: percent ? 'percent' : undefined })} />}
    </Panel>}
    <Panel>
      <Heading>輸出</Heading>
      <Toggle label="顯示於輸出日報" value={field.output} change={output => patch({ output })} />
      <Toggle label="空白時隱藏" value={field.hideEmpty} change={hideEmpty => patch({ hideEmpty })} />
      {(['number', 'percent', 'ratio', 'sum'] as FieldKind[]).includes(field.kind) &&
        <Toggle label="數值為零時隱藏" value={field.hideZero} change={hideZero => patch({ hideZero })} />}
      <Choices label="欄位名稱" items={[
        { id: 'inherit', label: '依輸出設定' }, { id: 'show', label: '顯示' }, { id: 'hide', label: '隱藏' },
      ] as const} active={[field.labelMode ?? 'inherit']}
      select={mode => patch({ labelMode: mode === 'inherit' ? undefined : mode })} />
      {field.kind !== 'group' && <Choices label="欄位排列" items={[
        { id: 'inherit', label: '依輸出設定' }, { id: 'line', label: '換行' }, { id: 'inline', label: '接續前欄' }, { id: 'detail', label: '縮排換行' },
      ] as const} active={[field.placement ?? 'inherit']}
      select={mode => patch({ placement: mode === 'inherit' ? undefined : mode })} />}
      {field.placement === 'inline' && <Toggle label="欄位間留空格" value={field.separator !== 'none'}
        change={space => patch({ separator: space ? 'space' : 'none' })} />}
    </Panel>
  </>;
}
