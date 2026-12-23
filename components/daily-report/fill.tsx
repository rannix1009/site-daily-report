import { TimeFields } from '@/components/site/TimeOptions';
import { floorSettings } from '@/lib/floorFormat';
import { timeSettings } from '@/lib/timeFormat';
import type { Ionicons } from '@expo/vector-icons';
import { useState, type ComponentProps } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c } from '@/constants/app-theme';
import { getLocalDateString } from '@/lib/dateUtils';
import {
  createCrewLine, createRow, localReportTime, moveReportItem, newReportId, numberFromInput, OTHER_OPTION_PREFIX, simpleReportShowsTime,
  type CrewLine, type DailyReport, type EntryValue, type InputField, type OutputSettings, type ReportEntry,
  type ReportField, type ReportRow, type ReportSection,
} from '@/lib/daily-report/model';
import { crewCount, crewTotals, formatReportPercent, ratioNumbers, ratioValue, rowsValue, sumValue } from '@/lib/daily-report/output';
import { isSimpleFloorField, isSimplePeopleField, simpleTokenBase, SIMPLE_FIELDS } from '@/lib/daily-report/simple-template';
import { FloorPicker } from './floor-picker';
import { useReportQuickFill, type OpenReportQuickFill } from './quick-fill';
import { Choices, Heading, Hint, IconAction, MenuRow, Panel, Reorder, ReportDateInput, ReportInput, ReportTimeInput, Toggle, styles } from './ui';

const weatherIcons = new Map<string, ComponentProps<typeof Ionicons>['name']>([
  ['晴', 'sunny-outline'], ['多雲', 'partly-sunny-outline'], ['陰', 'cloudy-outline'],
  ['雨', 'rainy-outline'], ['雷陣雨', 'thunderstorm-outline'], ['自訂', 'create-outline'],
]);

/** 人數：一列「名稱　−　數字　＋」，點數字可以直接打 */
function PeopleCountInput({ label, value, change, required, quickFill }: {
  label: string; value: string; change: (value: string) => void; required: boolean;
  quickFill?: () => void;
}) {
  const count = Math.round(numberFromInput(value) ?? 0);
  const step = (amount: number) => change(String(Math.min(Number.MAX_SAFE_INTEGER, Math.max(0, count + amount))));
  return <View style={peopleStyles.row}>
    <Text style={[styles.label, styles.grow]} numberOfLines={2}>{label}{required && <Text style={styles.required}> ＊</Text>}</Text>
    <Pressable accessibilityRole="button" accessibilityLabel={label + ' 減少 1'} disabled={count === 0}
      accessibilityState={{ disabled: count === 0 }} onPress={() => step(-1)} hitSlop={2}
      style={({ pressed }) => [peopleStyles.step, (count === 0 || pressed) && styles.dim]}>
      <Text style={peopleStyles.stepText}>−</Text>
    </Pressable>
    <TextInput accessibilityLabel={label} value={value} keyboardType="number-pad" inputMode="numeric" placeholder="0"
      placeholderTextColor={c.textDim} selectTextOnFocus maxLength={6} style={peopleStyles.count}
      onChangeText={input => {
        const normalized = input.normalize('NFKC').trim();
        if (normalized === '' || (/^\d+$/.test(normalized) && Number.isSafeInteger(Number(normalized)))) change(normalized);
      }} />
    <Pressable accessibilityRole="button" accessibilityLabel={label + ' 增加 1'} onPress={() => step(1)} hitSlop={2}
      style={({ pressed }) => [peopleStyles.step, pressed && styles.dim]}>
      <Text style={peopleStyles.stepText}>＋</Text>
    </Pressable>
    {quickFill && <IconAction icon="flash" label={'快速填入' + label} onPress={quickFill} />}
  </View>;
}

/** 填日報時哪些格子有閃電快速輸入：要打名稱、內容的文字格 */
const quickFillKind = (field: ReportField) => (field.kind === 'text' || field.kind === 'multiline') && !isSimpleFloorField(field);

export function ValueInput({ field, value, change, settings, label = field.label, quickFill }: {
  field: Exclude<InputField, { kind: 'sum' }>; value: EntryValue | undefined; change: (value: EntryValue) => void;
  settings: OutputSettings; label?: string; quickFill?: OpenReportQuickFill;
}) {
  const text = typeof value === 'string' ? value : '';
  if (isSimplePeopleField(field)) {
    return <PeopleCountInput label={label + (field.unit ? '（' + field.unit + '）' : '')} value={text}
      quickFill={quickFill && (() => quickFill({ label, value: text, number: 'numeric', apply: change }))}
      required={field.required} change={change} />;
  }
  // 時間可以填好幾段（例如上午、下午各一段）
  if (field.kind === 'time') return <TimeFields label={label + (field.required ? ' ＊' : '')} value={text} multiple
    format={timeSettings(field.timeFormat)} change={change} />;
  if (isSimpleFloorField(field)) return <FloorPicker label={label} required={field.required} value={text}
    format={floorSettings(field.floorFormat)} change={change} />;
  if (field.kind === 'checkbox') return <Toggle label={label} value={value === true} change={change} />;
  if (field.kind === 'date') return <ReportDateInput label={label} required={field.required} value={text} onChange={change} />;
  if (field.kind === 'ratio') {
    const ratio = ratioValue(value);
    const computed = ratioNumbers(value);
    return <View style={styles.field}>
      <Hint>{label}{field.required ? ' ＊' : ''}</Hint>
      <View style={styles.rowEnd}>
        <View style={styles.grow}><ReportInput label="已完成" keyboardType="decimal-pad" value={ratio.done}
          quickFill={quickFill && (() => quickFill({ label: '已完成', value: ratio.done, number: 'decimal',
            apply: done => change({ ...ratio, done }) }))}
          onChangeText={done => change({ ...ratio, done })} /></View>
        <View style={styles.grow}><ReportInput label="總數量" keyboardType="decimal-pad" value={ratio.total}
          quickFill={quickFill && (() => quickFill({ label: '總數量', value: ratio.total, number: 'decimal',
            apply: total => change({ ...ratio, total }) }))}
          onChangeText={total => change({ ...ratio, total })} /></View>
      </View>
      <ReportInput label="統計位置（選填，不列入日報文字）" placeholder="例如 C1 棟 29F，跨日請使用相同名稱"
        value={ratio.location ?? ''} onChangeText={location => change({ ...ratio, location })} />
      <Hint>{computed && computed.percent !== null ? '完成率 ' + formatReportPercent(computed.percent, settings)
        : computed?.planned === 0 ? '總數量為 0，完成率留空' : '完成率待計算'}</Hint>
    </View>;
  }
  if (field.kind === 'choice' || field.kind === 'multiple') {
    const selected = Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
    const other = selected.find(id => id.startsWith(OTHER_OPTION_PREFIX));
    const choices = field.allowOther ? [...field.options, { id: OTHER_OPTION_PREFIX, label: '自訂' }] : field.options;
    const weather = field.kind === 'choice' && field.simpleToken && simpleTokenBase(field.simpleToken) === SIMPLE_FIELDS.weather.label;
    const optionLabel = field.options.find(option => option.id === selected[0])?.label;
    return <View style={styles.field}>
      <Choices label={label + (field.required ? ' ＊' : '')}
        items={weather ? choices.map(choice => ({ ...choice, icon: weatherIcons.get(choice.label.trim()) })) : choices}
        quickFill={quickFill && field.kind === 'choice' ? () => quickFill({
          label, value: optionLabel ?? other?.slice(OTHER_OPTION_PREFIX.length) ?? '',
          suggestions: [...new Set(field.options.map(option => option.label))],
          validate: field.allowOther ? undefined : input => field.options.some(option => option.label === input.trim()),
          apply: input => {
            const name = input.trim();
            const option = field.options.find(option => option.label === name);
            change(option ? [option.id] : name && field.allowOther ? [OTHER_OPTION_PREFIX + name] : []);
          },
        }) : undefined}
        active={selected.map(id => id.startsWith(OTHER_OPTION_PREFIX) ? OTHER_OPTION_PREFIX : id)} multi={field.kind === 'multiple'}
        select={id => {
          const existing = id === OTHER_OPTION_PREFIX ? other : selected.find(item => item === id);
          if (existing !== undefined) change(selected.filter(item => item !== existing));
          else change(field.kind === 'multiple' ? [...selected, id] : [id]);
        }} />
      {other !== undefined && <ReportInput label={label + '（自訂）'} value={other.slice(OTHER_OPTION_PREFIX.length)}
        onChangeText={text => change(selected.map(id => id === other ? OTHER_OPTION_PREFIX + text : id))} />}
    </View>;
  }
  return <ReportInput label={label + (field.unit ? '（' + field.unit + '）' : '')}
    required={field.required} value={text} onChangeText={change} multiline={field.kind === 'multiline'}
    quickFill={quickFill && (() => quickFill({
      label, value: text, apply: change,
      number: field.kind === 'number' || field.kind === 'percent' ? 'decimal' : undefined,
      validate: field.kind === 'percent' ? input => (numberFromInput(input) ?? Infinity) <= 100 : undefined,
    }))}
    placeholder={field.placeholder || undefined}
    keyboardType={field.kind === 'number' || field.kind === 'percent' ? 'decimal-pad' : 'default'} />;
}

const peopleStyles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xs, minHeight: 48 },
  total: { borderTopWidth: StyleSheet.hairlineWidth, borderColor: c.borderSoft, paddingRight: c.spacing.xs },
  step: {
    width: c.control.minimumHitSize, height: c.control.minimumHitSize, alignItems: 'center', justifyContent: 'center',
    backgroundColor: c.inset, borderRadius: c.radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: c.borderMuted,
  },
  stepText: { ...c.typography.headline, color: c.accentSoft },
  count: {
    ...c.typography.headline, width: 58, height: c.control.minimumHitSize, textAlign: 'center', color: c.text,
    backgroundColor: c.inset, borderRadius: c.radius.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: c.controlBorder,
    fontVariant: ['tabular-nums'],
  },
});

function rowTitle(fields: ReportField[], row: ReportRow, index: number) {
  const name = fields.map(field => field.kind === 'text' ? row.values[field.id] : undefined)
    .find(value => typeof value === 'string' && value.trim());
  return (index + 1) + '. ' + (typeof name === 'string' ? name.trim().slice(0, 45) : '項目');
}

function RowFields({ fields, row, date, settings, change, quickFill }: {
  fields: ReportField[]; row: ReportRow; date: string; settings: OutputSettings; change: (row: ReportRow) => void;
  quickFill?: OpenReportQuickFill;
}) {
  function set(id: string, value: EntryValue) { change({ ...row, values: { ...row.values, [id]: value } }); }
  return <View style={styles.field}>
    {fields.map(field => {
      const value = row.values[field.id];
      if (field.kind === 'date' && field.reportDate) return null;
      if (field.kind === 'group') return <View key={field.id} style={styles.field}>
        <Heading>{field.label}{field.required ? ' ＊' : ''}</Heading>
        <RepeatedRows fields={field.fields} rows={rowsValue(value)} date={date} settings={settings} quickFill={quickFill}
          change={rows => set(field.id, rows)} />
      </View>;
      if (field.kind === 'sum') {
        const total = sumValue(field, fields, row);
        return <View key={field.id} style={[peopleStyles.row, peopleStyles.total]}>
          <Text style={[styles.label, styles.grow]}>{field.label}</Text>
          <Text style={styles.heading}>{total === null ? '待計算' : total.toLocaleString('zh-TW') + ' ' + field.unit}</Text>
        </View>;
      }
      return <ValueInput key={field.id} field={field} value={value} change={value => set(field.id, value)} settings={settings}
        quickFill={quickFillKind(field) ? quickFill : undefined} />;
    })}
  </View>;
}

function RepeatedRows({ fields, rows, date, settings, change, quickFill }: {
  fields: ReportField[]; rows: ReportRow[]; date: string; settings: OutputSettings; change: (rows: ReportRow[]) => void;
  quickFill?: OpenReportQuickFill;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return <View style={styles.field}>
    {rows.map((row, index) => {
      const title = rowTitle(fields, row, index);
      return <View key={row.id} style={styles.field}>
        <MenuRow title={title} detail={open === row.id ? '填寫中' : undefined}
          press={() => setOpen(open === row.id ? null : row.id)} />
        {open === row.id && <View style={styles.field}>
          <RowFields fields={fields} row={row} date={date} settings={settings} quickFill={quickFill}
            change={updated => change(rows.map(item => item.id === row.id ? updated : item))} />
          <View style={styles.actions}>
            <Reorder label={title} index={index} length={rows.length} move={step => change(moveReportItem(rows, index, step))} />
            <AppButton title="移除這筆" variant="destructive" size="compact"
              onPress={() => { change(rows.filter(item => item.id !== row.id)); setOpen(null); }} />
          </View>
        </View>}
      </View>;
    })}
    <AppButton title="＋ 新增項目" variant="secondary" size="compact" onPress={() => {
      const row = createRow(fields, date);
      change([...rows, row]);
      setOpen(row.id);
    }} />
  </View>;
}

export function CrewEditor({ lines, change, totals, quickFill }: {
  lines: CrewLine[]; change: (lines: CrewLine[]) => void; totals: boolean; quickFill?: OpenReportQuickFill;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return <View style={styles.field}>
    {lines.map((line, index) => {
      const title = line.label.trim() || '新工種';
      const count = crewCount(line);
      const patch = (value: Partial<CrewLine>) => change(lines.map(item => item.id === line.id ? { ...item, ...value } : item));
      return <View key={line.id} style={styles.field}>
        <MenuRow title={title} detail={count === null ? '未填數量' : String(count) + line.unit} press={() => setOpen(open === line.id ? null : line.id)} />
        {open === line.id && <View style={styles.field}>
          <View style={styles.rowEnd}>
            <View style={styles.grow}><ReportInput label="工種名稱" value={line.label} onChangeText={label => patch({ label })}
              quickFill={quickFill && (() => quickFill({ label: '工種名稱', value: line.label, apply: label => patch({ label }) }))} /></View>
            <View style={{ width: 96 }}><ReportInput label="單位" placeholder="人／工／台" value={line.unit} onChangeText={unit => patch({ unit })} /></View>
          </View>
          {line.children.length ? <Hint>子分類合計 {count === null ? '待計算' : count + line.unit}</Hint>
            : <ReportInput label="出工數量" keyboardType="decimal-pad" value={line.count} onChangeText={count => patch({ count })} />}
          {line.children.map((child, i) => <View key={child.id} style={styles.rowEnd}>
            <View style={styles.grow}><ReportInput label={'子分類 ' + (i + 1)} value={child.label}
              onChangeText={label => patch({ children: line.children.map(item => item.id === child.id ? { ...item, label } : item) })} /></View>
            <View style={{ width: 84 }}><ReportInput label="數量" keyboardType="decimal-pad" value={child.count}
              onChangeText={count => patch({ children: line.children.map(item => item.id === child.id ? { ...item, count } : item) })} /></View>
            <IconAction icon="trash-outline" label={'移除子分類 ' + (child.label || (i + 1))} danger
              onPress={() => patch({ children: line.children.filter(item => item.id !== child.id) })} />
          </View>)}
          <AppButton title="＋ 新增子分類" variant="secondary" size="compact"
            onPress={() => patch({ children: [...line.children, { id: newReportId(), label: '', count: '' }] })} />
          <ReportInput label="備註或人員姓名" value={line.note} onChangeText={note => patch({ note })} placeholder="例如 玄修/靜傑"
            quickFill={quickFill && (() => quickFill({ label: '備註或人員姓名', value: line.note, apply: note => patch({ note }) }))} />
          <View style={styles.actions}>
            <Reorder label={title} index={index} length={lines.length} move={step => change(moveReportItem(lines, index, step))} />
            <AppButton title="移除工種" variant="destructive" size="compact"
              onPress={() => { change(lines.filter(item => item.id !== line.id)); setOpen(null); }} />
          </View>
        </View>}
      </View>;
    })}
    {totals && [...crewTotals(lines)].map(([unit, value]) => <Hint key={unit}>合計 {value.toLocaleString('zh-TW')}{unit}</Hint>)}
    <AppButton title="＋ 新增工種" variant="secondary" size="compact" onPress={() => {
      const line = createCrewLine();
      change([...lines, line]);
      setOpen(line.id);
    }} />
  </View>;
}

function FillSection({ section, entry, date, settings, change, quickFill }: {
  section: ReportSection; entry: ReportEntry; date: string; settings: OutputSettings; change: (entry: ReportEntry) => void;
  quickFill: OpenReportQuickFill;
}) {
  return <Panel>
    {!!section.title.trim() && <Heading>{section.title}</Heading>}
    {section.mode === 'repeat' ? <RepeatedRows fields={section.fields} rows={entry.rows} date={date} settings={settings}
      quickFill={quickFill} change={rows => change({ ...entry, rows })} />
      : entry.rows[0] && <RowFields fields={section.fields} row={entry.rows[0]} date={date} settings={settings}
        quickFill={quickFill} change={row => change({ ...entry, rows: [row] })} />}
    {section.crew && <CrewEditor lines={entry.crew} totals={section.crew.showTotals} quickFill={quickFill}
      change={crew => change({ ...entry, crew })} />}
  </Panel>;
}

export function DynamicReportForm({ report, change }: { report: DailyReport; change: (next: DailyReport) => void }) {
  const quickFill = useReportQuickFill();
  const today = getLocalDateString(new Date());
  return <>
    <Panel>
      <ReportDateInput label="填報日期" required value={report.date} onChange={date => change({ ...report, date })}
        extra={report.date !== today && <AppButton title="今天" size="compact" variant="secondary"
          accessibilityLabel="改成今天的日期" onPress={() => change({ ...report, date: today })} />} />
      {simpleReportShowsTime(report.template) &&
        <ReportTimeInput label="填報時間" value={report.time ?? ''} onChange={time => change({ ...report, time })}
          extra={<AppButton title="現在" size="compact" variant="secondary" accessibilityLabel="改成現在的時間"
            onPress={() => change({ ...report, time: localReportTime() })} />} />}
    </Panel>
    {report.template.sections.filter(section => section.visible && !section.layout
      && (!report.template.simple || section.fields.length > 0)).map(section => {
      const entry = report.entries[section.id];
      return entry && <FillSection key={section.id} section={section} entry={entry} date={report.date} settings={report.template.output}
        quickFill={quickFill.open}
        change={value => change({ ...report, entries: { ...report.entries, [section.id]: value } })} />;
    })}
    {quickFill.sheet}
  </>;
}
