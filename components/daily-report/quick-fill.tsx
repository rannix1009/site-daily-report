import { useEffect, useRef, useState } from 'react';
import { ScrollView } from 'react-native';
import { FastInputPanel } from '@/components/FastInputPanel';
import { useIosBottomInset } from '@/components/ios/IosNavBar';
import { EntryFastInputModal } from '@/components/site/EntryFastInputModal';
import { useQuickInputPrefs } from '@/hooks/use-quick-input-prefs';
import { numberFromInput } from '@/lib/daily-report/model';
import { categoryIsShown, loadSitePresets, saveSitePresets, type SitePresetCategory } from '@/lib/sitePresets';
import { Choices, Hint, styles } from './ui';

type QuickFillRequest = {
  label: string;
  value: string;
  apply: (value: string) => void;
  number?: 'numeric' | 'decimal';
  suggestions?: string[];
  separator?: string;
  validate?: (value: string) => boolean;
  /** 視窗關掉時呼叫（按「填入」之後也會，在 apply 之後） */
  closed?: () => void;
};

export type OpenReportQuickFill = (request: QuickFillRequest) => void;

export function useReportQuickFill() {
  const [request, open] = useState<QuickFillRequest | null>(null);
  return { open, sheet: request && <ReportQuickFill request={request} close={() => { request.closed?.(); open(null); }} /> };
}

const commonNumbers = ['0', '1', '2', '3', '5', '10', '15', '20', '30', '50', '100'];

function ReportQuickFill({ request, close }: { request: QuickFillRequest; close: () => void }) {
  const { label, number, suggestions, validate } = request;
  const bottomInset = useIosBottomInset(8);
  const [{ value, past }, setDraft] = useState({ value: request.value, past: [] as string[] });
  /** 最新的文字（連點好幾個選項時，不會用到還沒更新的舊文字） */
  const latest = useRef(request.value);
  // 選項之間加空格、日期符號、固定排列：和「快速輸入」頁的預設值設定一樣
  const prefs = useQuickInputPrefs(!number);
  const [categories, setCategories] = useState<SitePresetCategory[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  useEffect(() => {
    if (number) return;
    let active = true;
    loadSitePresets().then(items => { if (active) setCategories(items); })
      .catch(() => { if (active) setLoadFailed(true); });
    return () => { active = false; };
  }, [number]);

  function update(next: string) {
    if (next === latest.current) return;
    const before = latest.current;
    latest.current = next;
    setDraft(current => ({ value: next, past: [...current.past.slice(-49), before] }));
  }

  const prepared = number ? value.trim().normalize('NFKC') : value;
  const count = numberFromInput(prepared);
  const validNumber = !number || (count !== null && (number === 'decimal' || /^\d+$/.test(prepared)));
  const valid = !prepared.trim() || (validNumber && (validate?.(prepared) ?? true));
  const options = number ? commonNumbers : suggestions;
  /** 有指定分隔（例如選項清單一行一個）就照指定的接；其他照「快速輸入」頁的設定 */
  const append = (phrase: string, source?: string) => {
    const current = latest.current;
    if (request.separator !== undefined) update(current.trim() ? current + request.separator + phrase : phrase);
    else update(prefs.place(current, phrase, source));
  };
  return <EntryFastInputModal visible title={'快速填入 ' + label} value={value} onChange={update}
    bottomInset={bottomInset} canUndo={!!past.length} onClose={close} inputMode={number}
    onUndo={() => {
      if (!past.length) return;
      latest.current = past.at(-1)!;
      setDraft({ value: past.at(-1)!, past: past.slice(0, -1) });
    }}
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
        onAppend={append} onSelectProject={() => {}} projectWritesText {...prefs.panelProps}
        onToggleCategory={id => setCategories(items => {
          // 收起或展開的項目和「快速輸入」頁共用
          const next = items.map(item => item.id === id ? { ...item, visible: !categoryIsShown(item) } : item);
          void saveSitePresets(next).catch(() => {});
          return next;
        })} />
    </>}
  </EntryFastInputModal>;
}
