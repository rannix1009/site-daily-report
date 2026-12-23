import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { useMemo, useState } from 'react';
import { Platform, Pressable, ScrollView, Share, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c } from '@/constants/app-theme';
import {
  createReport, createRow, type InputField, type DailyReport, type OutputSettings, type ReportField, type ReportSection, type ReportTemplate,
} from '@/lib/daily-report/model';
import { generateDailyReportBlocks, generateSimpleReportParts, type SimpleReportPart } from '@/lib/daily-report/output';
import { placedSimpleSections, simpleMarker, simpleTokenBase } from '@/lib/daily-report/simple-template';
import { Heading, Hint, Panel, styles } from './ui';

export function previewFromTemplate(template: ReportTemplate, examples?: Set<string>) {
  const sample = createReport({ ...template, sections: placedSimpleSections(template) });
  function example(field: InputField) {
    switch (field.kind) {
      case 'text':
      case 'multiline': {
        if (field.floorFormat) return field.defaultValue || '3,5-7';
        if (!template.simple) return field.defaultValue || field.label + '範例';
        if (field.defaultValue.trim()) return field.defaultValue;
        if (field.simpleToken && simpleTokenBase(field.simpleToken) === field.label) examples?.add(field.id);
        return field.label;
      }
      case 'date': return field.defaultValue === 'today' ? sample.date : field.defaultValue || sample.date;
      case 'time': return field.defaultValue || (field.timeFormat?.range ? '17:00-19:00' : '17:00');
      case 'number': return field.defaultValue || '2';
      case 'percent': return field.defaultValue || '75';
      case 'ratio': return field.defaultValue.done || field.defaultValue.total ? field.defaultValue : { done: '135', total: '144' };
      case 'checkbox': return field.defaultValue;
      case 'choice':
      case 'multiple': return field.defaultValue.length ? field.defaultValue : field.options.length ? [field.options[0].id] : [];
      case 'sum': return '';
    }
  }
  for (const section of sample.template.sections) {
    if (section.layout) continue;
    const entry = sample.entries[section.id];
    const row = entry.rows[0] ?? createRow(section.fields, sample.date);
    for (const field of section.fields) {
      if (field.kind === 'group') {
        const item = createRow(field.fields, sample.date);
        for (const child of field.fields) item.values[child.id] = example(child);
        row.values[field.id] = [item];
      } else row.values[field.id] = example(field);
    }
    entry.rows = [row];
    entry.crew = entry.crew.map(line => ({
      ...line, count: line.count || '2', children: line.children.map(child => ({ ...child, count: child.count || '1' })),
    }));
  }
  return sample;
}

export function PreviewText({ text, parts, title, hint, empty = '還沒有可輸出的文字。' }: {
  text: string; parts?: SimpleReportPart[]; title?: string; hint?: string; empty?: string;
}) {
  return <Panel>
    {title && <Heading>{title}</Heading>}
    {text ? <Text selectable style={localStyles.output}>{parts ? parts.map((part, index) =>
      <Text key={index} style={part.example && localStyles.exampleText}>{part.text}</Text>) : text}</Text> : <Hint>{empty}</Hint>}
    {hint && <Hint>{hint}</Hint>}
  </Panel>;
}

export function SimpleTemplateOutputPreview({ template, title }: { template: ReportTemplate; title: string }) {
  const parts = useMemo(() => {
    const examples = new Set<string>();
    const raw = generateSimpleReportParts(previewFromTemplate(template, examples), examples);
    const first = raw.findIndex(part => part.text.trim());
    if (first === -1) return [];
    let last = raw.length - 1;
    while (!raw[last].text.trim()) last -= 1;
    return raw.slice(first, last + 1).map((part, index) => {
      let text = part.text;
      if (index === 0) text = text.trimStart();
      if (index === last - first) text = text.trimEnd();
      return { ...part, text };
    });
  }, [template]);
  return <PreviewText title={title} text={parts.map(part => part.text).join('')} parts={parts}
    hint={parts.some(part => part.example) ? '淺色文字是卡片原本的名稱。' : undefined}
    empty="目前的設定沒有可輸出的文字。" />;
}

export function SimpleCardOutputPreview({ template, section, field }: {
  template: ReportTemplate; section: ReportSection; field?: InputField;
}) {
  const cardTemplate = useMemo(() => {
    const token = field ? field.simpleToken : section.simpleList?.token;
    const sections: ReportSection[] = field
      ? [{ ...section, mode: 'fixed', fields: [field] }]
      : [{ ...template.sections[0], fields: [] }, section];
    return { ...template, sections, simple: { text: token ? simpleMarker(token) : '' } };
  }, [template, section, field]);

  return <SimpleTemplateOutputPreview title="卡片文字預覽" template={cardTemplate} />;
}

export function SectionOutputPreview({ template, section, field }: {
  template: ReportTemplate; section: ReportSection; field?: ReportField;
}) {
  const [expanded, setExpanded] = useState(true);
  const { height } = useWindowDimensions();
  const title = field ? '欄位輸出預覽' : '區塊輸出預覽';
  const text = useMemo(() => generateDailyReportBlocks(previewFromTemplate(template))
    .find(block => block.id === section.id)?.text ?? '', [template, section.id]);
  return <View style={localStyles.pinned}>
    <View style={localStyles.previewCard}>
      <Pressable accessibilityRole="button" accessibilityLabel={(expanded ? '收起' : '展開') + title}
        accessibilityState={{ expanded }} onPress={() => setExpanded(open => !open)}
        style={localStyles.previewHeader}>
        <Heading>{title}</Heading>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={c.accent} />
      </Pressable>
      {expanded && <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled"
        style={{ maxHeight: Math.min(168, Math.round(height * .24)) }}
        contentContainerStyle={localStyles.previewText}>
        {text ? <Text selectable style={localStyles.output}>{text}</Text> :
          <Hint>{section.visible ? '還沒有可輸出的文字。' : '此區塊目前已隱藏。'}</Hint>}
        {field && !field.output && <Hint>此欄位未列入輸出。</Hint>}
      </ScrollView>}
    </View>
  </View>;
}

export function OutputActions({ text, message }: { text: string; message: (text: string) => void }) {
  async function copy() {
    try {
      if (!await Clipboard.setStringAsync(text)) throw new Error();
      message('已複製全文，可以貼到 LINE。');
    } catch { message('無法寫入剪貼簿，長按預覽文字可手動複製。'); }
  }
  async function share() {
    try {
      if (Platform.OS !== 'web') await Share.share({ message: text });
      else if (navigator.share) await navigator.share({ text });
      else message('這個瀏覽器可使用「複製全部文字」分享。');
    } catch (error) {
      if (!(error instanceof Error) || error.name !== 'AbortError') message('分享無法完成，請再試一次。');
    }
  }
  return <View style={styles.actions}>
    <AppButton title="複製全部文字" size="compact" onPress={() => void copy()} disabled={!text} />
    <AppButton title="分享" size="compact" variant="secondary" onPress={() => void share()} disabled={!text} />
  </View>;
}

export function withOutput(report: DailyReport, output: OutputSettings): DailyReport {
  return { ...report, template: { ...report.template, output } };
}

const localStyles = StyleSheet.create({
  output: { ...c.typography.body, color: c.text, lineHeight: 24, fontVariant: ['tabular-nums'] },
  exampleText: { color: c.textDim },
  pinned: { paddingHorizontal: c.spacing.sm, paddingTop: c.spacing.xs, backgroundColor: c.bg },
  previewCard: { backgroundColor: c.card, borderWidth: StyleSheet.hairlineWidth,
    borderColor: c.border, borderRadius: c.radius.lg },
  previewHeader: { minHeight: 44, paddingHorizontal: c.spacing.sm, gap: c.spacing.xs,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  previewText: { gap: c.spacing.xxs, paddingHorizontal: c.spacing.sm, paddingBottom: c.spacing.sm },
});
