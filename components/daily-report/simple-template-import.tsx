import * as Clipboard from 'expo-clipboard';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Keyboard, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c } from '@/constants/app-theme';
import type { ReportTemplate } from '@/lib/daily-report/model';
import { requestSimpleImport } from '@/lib/daily-report/simple-import-ai';
import { buildSimpleImport, cleanSimpleImportSource, reviewSimpleImport, SIMPLE_IMPORT_MAX_LENGTH } from '@/lib/daily-report/simple-import';
import { simpleTemplateIssue } from '@/lib/daily-report/simple-template';
import { AutoGrowingTextInput } from './auto-growing-text-input';
import { SimpleTemplateCardPreview } from './simple-template-editor';
import { Heading, Hint, Panel, ReportPage, Toggle, styles, type Confirm } from './ui';

type Suggestions = ReturnType<typeof reviewSimpleImport>;
type Review = { source: string; suggestions: Suggestions };

export function SimpleTemplateImport({ template, back, apply, confirm }: {
  template: ReportTemplate; back: () => void; apply: (template: ReportTemplate, count: number) => void; confirm: Confirm;
}) {
  const [source, setSource] = useState('');
  const [review, setReview] = useState<Review>();
  const [excluded, setExcluded] = useState(new Set<number>());
  const [useDefaults, setUseDefaults] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  function abort() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
  }

  async function paste() {
    const text = await Clipboard.getStringAsync().catch(() => '');
    if (pending.current) return;
    if (text.trim()) {
      setSource(text);
      setNotice('');
    } else setNotice('未讀到剪貼簿文字，你可以在輸入框中長按貼上。');
  }

  async function recognize() {
    if (pending.current || !source.trim() || source.length > SIMPLE_IMPORT_MAX_LENGTH) return;
    const controller = new AbortController();
    pending.current = controller;
    Keyboard.dismiss();
    setNotice('');
    setBusy(true);
    // 先整理從 LINE 貼上時多出來的空白，擠在同一行的項目分成好幾行
    const text = cleanSimpleImportSource(source);
    if (text !== source) setSource(text);
    let suggestions: Suggestions;
    try {
      const result = await requestSimpleImport(text, controller.signal);
      if (controller.signal.aborted) return;
      suggestions = reviewSimpleImport(text, template.output, result);
    } catch {
      if (controller.signal.aborted) return;
      suggestions = reviewSimpleImport(text, template.output);
      setNotice('AI 暫時無法完成辨識，已改用基本格式辨識。');
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
    setExcluded(new Set());
    setUseDefaults(false);
    setReview({ source: text, suggestions });
  }

  const selected = useMemo(() => review?.suggestions.filter((_, index) => !excluded.has(index)) ?? [], [review, excluded]);
  const draft = useMemo(() => review ? buildSimpleImport(template, review.source, selected, useDefaults) : undefined,
    [review, selected, template, useDefaults]);
  const issue = draft ? simpleTemplateIssue(draft.template) : null;

  function useDraft() {
    if (!draft || issue) return;
    const accept = () => apply(draft.template, selected.length);
    if (template.simple?.text.trim()) confirm({
      title: '套用辨識內容到這份模板？',
      message: '這會取代編輯中的日報文字和卡片。套用後可再調整，按「儲存模板」才會保存。',
      action: '套用到模板',
      confirm: accept,
    });
    else accept();
  }

  function goBack() {
    if (busy) abort();
    if (review) {
      setReview(undefined);
      setNotice('');
    } else back();
  }

  return <ReportPage title={review ? '檢查辨識結果' : '辨識日報卡片'} back={goBack} notice={notice}
    stickyFooter={!review}
    footer={review ? <AppButton title="套用到模板" fullWidth disabled={!!issue} onPress={useDraft} />
      : <>
        {busy && <AppButton title="取消辨識" variant="plain" size="compact" onPress={abort} />}
        <AppButton title={busy ? '正在辨識…' : '開始 AI 辨識'} fullWidth loading={busy}
          disabled={!source.trim() || source.length > SIMPLE_IMPORT_MAX_LENGTH}
          onPress={() => void recognize()} />
      </>}>
    {!review ? <>
      <AppButton title="貼上剪貼簿" variant="secondary" disabled={busy} onPress={() => void paste()} />
      <View style={styles.field}>
        <Text style={styles.label}>貼上原始日報</Text>
        <AutoGrowingTextInput accessibilityLabel="貼上原始日報" value={source} onChangeText={setSource} editable={!busy}
          placeholder={'例如：日期：115/12/04（五）　天氣：晴\nC 棟管理人員：2人'} placeholderTextColor={c.textDim}
          lineHeight={24} minimumHeight={180} verticalInsets={2 * (c.spacing.xs + StyleSheet.hairlineWidth)}
          style={[styles.input, styles.multiline, { lineHeight: 24 }]} />
      </View>
      <Hint>{source.length > SIMPLE_IMPORT_MAX_LENGTH
        ? '這份日報超過 12,000 字，請分成較短的段落。'
        : '按下開始後，將送出貼上的文字供 AI 辨識。'}</Hint>
    </> : <>
      <Panel>
        <Heading>{'建議卡片（' + selected.length + '）'}</Heading>
        {review.suggestions.length ? <>
          <Hint>關閉某個建議，就會保留該處的原文。</Hint>
          {review.suggestions.map((item, index) => <View key={item.spans[0].start} style={styles.field}>
            <Toggle label={item.label} value={!excluded.has(index)} change={include => setExcluded(current => {
              const next = new Set(current);
              if (include) next.delete(index);
              else next.add(index);
              return next;
            })} />
            <Hint>{item.sample}</Hint>
          </View>)}
          {selected.some(item => item.kind === 'field') &&
            <Toggle label="將辨識值設為預設值" value={useDefaults} change={setUseDefaults} />}
        </> : <Hint>這份日報暫時沒有辨識到可套用的卡片。你可以用原文建立模板，再手動加入卡片。</Hint>}
      </Panel>
      <SimpleTemplateCardPreview title="套用結果預覽" template={draft?.template ?? template}
        text={draft?.template.simple?.text ?? review.source} />
      {issue && <Text accessibilityRole="alert" style={styles.notice}>{issue}</Text>}
    </>}
  </ReportPage>;
}
