import { useEffect, useState } from 'react';
import { ScrollView } from 'react-native';
import { FastInputPanel } from '@/components/FastInputPanel';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { EntryFastInputModal } from '@/components/site/EntryFastInputModal';
import { numberFromInput } from '@/lib/daily-report/model';
import { loadSitePresets, type SitePresetCategory } from '@/lib/sitePresets';
import { Choices, Hint, styles } from './ui';

type QuickFillRequest = {
  label: string;
  value: string;
  apply: (value: string) => void;
  number?: 'numeric' | 'decimal';
  suggestions?: string[];
  separator?: string;
  validate?: (value: string) => boolean;
};

export type OpenReportQuickFill = (request: QuickFillRequest) => void;

export function useReportQuickFill() {
  const [request, open] = useState<QuickFillRequest | null>(null);
  return { open, sheet: request && <ReportQuickFill request={request} close={() => open(null)} /> };
}

const commonNumbers = ['0', '1', '2', '3', '5', '10', '15', '20', '30', '50', '100'];

function ReportQuickFill({ request, close }: { request: QuickFillRequest; close: () => void }) {
  const { label, number, suggestions, validate } = request;
  const bottomInset = useIosBottomInset(8);
  const [{ value, past }, setDraft] = useState({ value: request.value, past: [] as string[] });
  const [categories, setCategories] = useState<SitePresetCategory[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (number) return;
    let active = true;
    loadSitePresets().then(items => { if (active) setCategories(items); })
      .catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [number]);

  function update(next: string | ((current: string) => string)) {
    setDraft(current => {
      const value = typeof next === 'function' ? next(current.value) : next;
      return value === current.value ? current : { value, past: [...current.past.slice(-49), current.value] };
    });
  }

  const prepared = number ? value.trim().normalize('NFKC') : value;
  const count = numberFromInput(prepared);
  const validNumber = !number || (count !== null && (number === 'decimal' || /^\d+$/.test(prepared)));
  const valid = !prepared.trim() || (validNumber && (validate?.(prepared) ?? true));
  const options = number ? commonNumbers : suggestions;
  const append = (phrase: string) => update(current => current.trim() ? current + (request.separator ?? ' ') + phrase : phrase);
  return <EntryFastInputModal visible title={'快速填入 ' + label} value={value} onChange={update}
    bottomInset={bottomInset} canUndo={!!past.length} onClose={close} inputMode={number}
    onUndo={() => setDraft(current => current.past.length
      ? { value: current.past.at(-1)!, past: current.past.slice(0, -1) } : current)}
    confirm={{ disabled: !valid, apply: () => { if (valid) { request.apply(prepared); close(); } } }}>
    {number ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
      {options && <Choices label="常用數字" items={options.map(id => ({ id, label: id }))} active={[prepared]} select={id => update(id)} />}
      {!valid && <Hint>{number === 'numeric' ? '請輸入有效的非負整數。' : '請輸入欄位允許的數值。'}</Hint>}
    </ScrollView> : <>
      {options?.length ? <ScrollView keyboardShouldPersistTaps="handled" style={{ flexGrow: 0, maxHeight: 145 }}
        contentContainerStyle={styles.content}>
        <Choices label="常用選項" items={options.map(id => ({ id, label: id }))} active={[value]} select={id => update(id)} />
      </ScrollView> : null}
      {!valid && <Hint>請輸入這個欄位可使用的值。</Hint>}
      {loadFailed && <Hint>無法載入工地詞庫，仍可直接輸入。</Hint>}
      <FastInputPanel siteCategories={categories} projectName="" currentText={value}
        onAppend={append} onSelectProject={append}
        onToggleCategory={id => setCategories(items => items.map(item => item.id === id ? { ...item, visible: !item.visible } : item))} />
    </>}
  </EntryFastInputModal>;
}
