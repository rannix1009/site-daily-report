import { Ionicons } from '@expo/vector-icons';
import { useEffect, useRef, useState, type ComponentProps } from 'react';
import { Animated, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c, colorWithAlpha } from '@/constants/app-theme';
import { useLocalToday } from '@/hooks/use-local-today';
import { findPatternInsertion, type LayoutPoint, type LayoutRect, type PatternDropPart, type PatternDropRow,
  type PatternInsertion } from '@/lib/daily-report/layout';
import { isNumericSource, localReportTime, newReportId, NUMBERING, OTHER_OPTION_PREFIX, SIMPLE_HEADING_FORMATS, SIMPLE_WEEKDAY_FORMATS, type InputField, type OutputSettings,
  type ReportField, type ReportSection, type ReportTemplate, type SimpleBlock, type SimpleHeadingFormat, type SimpleWeekdayFormat } from '@/lib/daily-report/model';
import { formatReportNumber, formatReportPercent, formatSimpleDate, formatSimpleHeading, formatSimpleWeekday } from '@/lib/daily-report/output';
import {
  createSimpleField, createSimpleList, createToolboxExample, insertSimpleCard, insertSimpleModule, isSimplePeopleField,
  isSimplePeopleRange, moveSimpleCard,
  simpleCardNumbers, simpleFlatPositions, simpleMarker, simplePatternParts, simplePeopleRange, simpleRemarksBlock, simpleTokenBase,
  simpleTokens, uniqueSimpleToken, usedSimpleTokens,
  MAX_SIMPLE_PEOPLE_SLIDER, SIMPLE_FIELDS, SIMPLE_ITEM_TOKENS, SIMPLE_LISTS,
  type SimpleCardModule, type SimpleFieldKind, type SimpleListKind, type SimpleSelection,
} from '@/lib/daily-report/simple-template';
import { DRAG_HOLD_MS, measureDragView, ReportDragGrip, type DragView, type ReportDrag } from './drag-target';
import { ValueInput } from './fill';
import { PreviewText, SimpleTemplateOutputPreview } from './preview';
import { useReportQuickFill } from './quick-fill';
import { patternCardLabel, SimplePatternDocument, SimplePatternPreview,
  type PatternCard, type RegisterPatternDropPart } from './simple-pattern-document';
import { Choices, Heading, Hint, Panel, ReportInput, ReportTimeInput, Toggle, styles, type Confirm } from './ui';

type ChipAppearance = { color: string; icon: ComponentProps<typeof Ionicons>['name'] };
// block：插入時自成一段（前後自動換行），例如「備註事項」
type Chip = ChipAppearance & { label: string; value: string; kind: 'automatic' | 'field' | 'list'; block?: boolean };
type ModuleChip = ChipAppearance & { label: string; kind: 'module'; module: SimpleCardModule };
type DragGeometry = { surface?: LayoutRect; target?: LayoutRect; parts: PatternDropPart[]; rows: PatternDropRow[] };
type DragItem<T> = { kind: 'insert'; chip: T } | { kind: 'move'; chip: PatternCard; range: SimpleSelection };
type ChipDrag<T> = {
  item: DragItem<T>; point: LayoutPoint; moving: boolean; geometry?: DragGeometry; releasedAt?: LayoutPoint;
};
const floatingWidth = 150;

const automatic = (label: string, appearance: ChipAppearance, value = label): Chip =>
  ({ label, value, ...appearance, kind: 'automatic' });
const fieldChip = (value: SimpleFieldKind, appearance: ChipAppearance, block = false): Chip =>
  ({ label: SIMPLE_FIELDS[value].label, value, ...appearance, kind: 'field', ...(block && { block }) });
const listChip = (value: SimpleListKind, appearance: ChipAppearance): Chip =>
  ({ label: SIMPLE_LISTS[value], value, ...appearance, kind: 'list' });

const commonFields = [
  fieldChip('people', { color: '#81D7AD', icon: 'people-outline' }),
  fieldChip('name', { color: '#E5B8F2', icon: 'id-card-outline' }),
  fieldChip('text', { color: '#C6CFDF', icon: 'text-outline' }),
  fieldChip('number', { color: '#EA9EC7', icon: 'calculator-outline' }),
];
const calendarChips = [
  automatic('日期', { color: '#73CBEF', icon: 'calendar-outline' }),
  automatic('星期', { color: '#C8A7EF', icon: 'today-outline' }),
];
const headerChips = [
  fieldChip('project', { color: '#99ABF4', icon: 'business-outline' }),
  ...calendarChips,
  fieldChip('weather', { color: '#F3D18A', icon: 'partly-sunny-outline' }),
  automatic('標題編號', { color: '#EDA99B', icon: 'list-outline' }, '標題'),
  ...commonFields,
  listChip('work', { color: '#F2AA70', icon: 'hammer-outline' }),
  listChip('completed', { color: '#BCD88B', icon: 'checkmark-done-outline' }),
  listChip('tasks', { color: '#77D4D3', icon: 'checkbox-outline' }),
  fieldChip('remarks', { color: '#F4A7A7', icon: 'chatbox-ellipses-outline' }, true),
];
const rowChips = [
  automatic('自動項次', { color: '#C8A7EF', icon: 'list-outline' }, '項次'),
  ...calendarChips,
  fieldChip('work', { color: '#F2AA70', icon: 'hammer-outline' }),
  fieldChip('workers', { color: '#73CBEF', icon: 'person-outline' }),
  fieldChip('quantity', { color: '#F3D18A', icon: 'stats-chart-outline' }),
  ...commonFields,
];

type HistoryActions = { undo?: () => void; redo?: () => void };

function ChipContent({ chip }: { chip: PatternCard }) {
  return <>
    <View style={[local.chipIcon, { backgroundColor: colorWithAlpha(chip.color, 0.14) }]}>
      <Ionicons name={chip.icon} size={15} color={chip.color} />
    </View>
    <Text style={local.chipLabel} numberOfLines={1}>{patternCardLabel(chip)}</Text>
  </>;
}

function PatternInput<T extends Chip | ModuleChip>({ text, onChange, chips, cards, onInsert, label, placeholder, cardNumbers,
  modules, history }: {
  text: string; onChange: (text: string) => void; chips: T[];
  cards: ReadonlyMap<string, PatternCard>;
  onInsert: (chip: T, insert: (replacement: string) => string) => void;
  label: string; placeholder: string;
  cardNumbers: ReadonlyMap<number, number>;
  history: HistoryActions;
  modules?: { create: () => void; manage: () => void };
}) {
  const selected = useRef<SimpleSelection | null>(null);
  const focused = useRef(false);
  const [inputOpen, setInputOpen] = useState(true);
  const [placement, setPlacement] = useState<{ revision: number; caret?: SimpleSelection; focus: boolean }>();
  const surface = useRef<View>(null);
  const target = useRef<View>(null);
  const parts = useRef(new Map<string, {
    range: SimpleSelection; view: DragView; characters?: ReadonlyMap<number, PatternDropPart>; row?: boolean;
  }>());
  const active = useRef<ChipDrag<T> | null>(null);
  const [position] = useState(() => new Animated.ValueXY());
  const [held, setHeld] = useState<DragItem<T>>();
  const [floating, setFloating] = useState(false);
  const [landing, setLanding] = useState<PatternInsertion>();
  const [inserted, setInserted] = useState<string>();

  useEffect(() => () => { active.current = null; }, []);

  const registerDropPart: RegisterPatternDropPart = (range, view, options) => {
    const key = options?.key ?? range.start + ':' + range.end;
    if (view) parts.current.set(key, { range, view, characters: options?.characters, row: options?.row });
    else parts.current.delete(key);
  };

  function placeCaret(caret: SimpleSelection) {
    selected.current = caret;
    const focus = focused.current;
    setPlacement(previous => ({ revision: (previous?.revision ?? 0) + 1, caret, focus }));
  }

  function insert(chip: T, selection = selected.current, ownLine = false) {
    setInputOpen(true);
    // 自成一段的卡片（備註事項）：一定另起一行；還沒選位置時放在最後面
    const block = 'block' in chip && chip.block === true;
    const at = selection ?? (block ? { start: text.length, end: text.length } : selection);
    onInsert(chip, replacement => {
      const result = insertSimpleCard(text, replacement, at, ownLine || block);
      placeCaret(result.selection);
      return result.text;
    });
    setInserted('已插入 ' + chip.label);
  }

  function paintDrag(drag: ChipDrag<T>) {
    const geometry = drag.geometry;
    if (!drag.moving || !geometry?.surface) return;
    const frame = geometry.surface;
    position.setValue({
      x: Math.max(0, Math.min(frame.width - floatingWidth, drag.point.x - frame.x - floatingWidth / 2)),
      y: Math.max(0, drag.point.y - frame.y - 52),
    });
    setFloating(true);
    const insertion = findPatternInsertion(drag.point, geometry.target, geometry.parts, geometry.rows);
    const next = insertion && {
      offset: insertion.offset, ownLine: insertion.ownLine,
      line: { ...insertion.line, x: insertion.line.x - frame.x, y: insertion.line.y - frame.y },
    };
    setLanding(current => current?.offset === next?.offset && current?.ownLine === next?.ownLine
      && current?.line.x === next?.line.x && current?.line.y === next?.line.y
      ? current : next);
  }

  function clearDrag() {
    active.current = null;
    setHeld(undefined);
    setFloating(false);
    setLanding(undefined);
  }

  function toggleInput() {
    if (inputOpen) {
      Keyboard.dismiss();
      focused.current = false;
      const caret = selected.current;
      setPlacement(previous => caret ? { revision: (previous?.revision ?? 0) + 1, caret, focus: false } : undefined);
      clearDrag();
    }
    setInputOpen(!inputOpen);
  }

  function restore(action?: () => void) {
    if (!action) return;
    Keyboard.dismiss();
    focused.current = false;
    selected.current = null;
    clearDrag();
    setInserted(undefined);
    setPlacement(previous => ({ revision: (previous?.revision ?? 0) + 1, focus: false }));
    setInputOpen(true);
    action();
  }

  function finishDrag(drag: ChipDrag<T>, point: LayoutPoint) {
    const geometry = drag.geometry;
    const insertion = geometry && findPatternInsertion(point, geometry.target, geometry.parts, geometry.rows);
    clearDrag();
    if (!insertion) return;
    const { offset, ownLine } = insertion;
    const item = drag.item;
    if (item.kind === 'insert') {
      insert(item.chip, { start: offset, end: offset }, ownLine);
      return;
    }
    const moved = moveSimpleCard(text, item.range, offset, ownLine);
    if (moved && moved.text !== text) {
      placeCaret(moved.selection);
      onChange(moved.text);
      setInserted('已移動 ' + patternCardLabel(item.chip));
    }
  }

  function startDrag(item: DragItem<T>, point: LayoutPoint) {
    const drag: ChipDrag<T> = { item, point, moving: false };
    active.current = drag;
    setHeld(item);
    setInserted(undefined);
    const measuredParts = Promise.all([...parts.current.values()].map(async ({ range, view, characters, row }) => {
      const rect = await measureDragView(view);
      if (!rect) return { parts: [] };
      const position = { ...rect, ...range };
      const parts = characters?.size
        ? [...characters.values()].map(character => ({ ...character, x: rect.x + character.x, y: rect.y + character.y }))
        : !row || range.start === range.end ? [position] : [];
      return { parts, row: row ? position : undefined };
    }));
    void Promise.all([measureDragView(surface.current), measureDragView(target.current), measuredParts]).then(([surfaceRect, targetRect, positions]) => {
      if (active.current !== drag) return;
      drag.geometry = { surface: surfaceRect, target: targetRect, parts: positions.flatMap(item => item.parts),
        rows: positions.flatMap(item => item.row ? [item.row] : []).sort((a, b) => a.y - b.y) };
      if (drag.releasedAt) finishDrag(drag, drag.releasedAt);
      else paintDrag(drag);
    });
    return drag;
  }

  function dragFor(item: DragItem<T>): ReportDrag {
    let gesture: ChipDrag<T> | undefined;
    return {
      start: point => { gesture = startDrag(item, point); },
      update: point => {
        if (!gesture || active.current !== gesture) return;
        gesture.moving = true;
        gesture.point = point;
        paintDrag(gesture);
      },
      drop: point => {
        if (!gesture || active.current !== gesture) return;
        if (gesture.geometry) finishDrag(gesture, point);
        else gesture.releasedAt = point;
      },
      cancel: () => { if (gesture && active.current === gesture && !gesture.releasedAt) clearDrag(); },
    };
  }

  const heldChip = held?.chip;
  const status = landing ? (landing.ownLine ? '放開後另起一行' : '放開後放在標線處') : held ? '拖到文字中的位置' : inserted ?? '';
  function renderChip(chip: T) {
    return <ReportDragGrip key={chip.kind === 'module' ? chip.module.id : chip.kind + chip.value} onPress={() => insert(chip)}
      accessibilityLabel={'插入' + chip.label} accessibilityHint="也可按住拖入文字框"
      pressedStyle={[local.chipPressed, { borderColor: chip.color }]}
      style={[local.chip, { borderColor: colorWithAlpha(chip.color, 0.46) },
        held?.kind === 'insert' && held.chip === chip && [local.chipPressed, { borderColor: chip.color }]]}
      drag={dragFor({ kind: 'insert', chip })} holdDuration={DRAG_HOLD_MS}>
      <ChipContent chip={chip} />
    </ReportDragGrip>;
  }
  return <View ref={surface} collapsable={false} style={styles.field}>
    <Heading>插入欄位</Heading>
    <Hint>點文字可輸入，點圖示可編輯欄位，長按圖示可移動。</Hint>
    <View style={styles.actions}>{chips.filter(chip => chip.kind !== 'module').map(renderChip)}</View>
    {modules && <View style={local.moduleShelf}>
      <View style={styles.row}>
        <Text style={[styles.label, styles.grow]}>卡片模組</Text>
        {chips.some(chip => chip.kind === 'module') &&
          <AppButton title="管理" accessibilityLabel="管理卡片模組" variant="plain" size="compact" onPress={modules.manage} />}
        <AppButton title="建立模組" variant="plain" size="compact" onPress={modules.create}
          icon={<Ionicons name="add" size={16} color={c.accent} />} />
      </View>
      <View style={styles.actions}>{chips.filter(chip => chip.kind === 'module').map(renderChip)}</View>
    </View>}
    <View style={styles.actions}>
      <AppButton title="上一動" variant="secondary" size="compact" disabled={!history.undo} onPress={() => restore(history.undo)}
        icon={<Ionicons name="arrow-undo-outline" size={16} color={c.accent} />} />
      <AppButton title="下一動" variant="secondary" size="compact" disabled={!history.redo} onPress={() => restore(history.redo)}
        icon={<Ionicons name="arrow-redo-outline" size={16} color={c.accent} />} />
    </View>
    <View style={local.inputHeader}>
      <Text style={styles.label}>{label}</Text>
      <Text accessibilityLiveRegion="polite" numberOfLines={1}
        style={[local.status, styles.grow, landing && local.readyStatus, inserted && local.insertedStatus]}>
        {status}
      </Text>
      <Pressable accessibilityRole="button" accessibilityLabel={inputOpen ? '收起' + label : '展開' + label}
        accessibilityState={{ expanded: inputOpen }} onPress={toggleInput}
        style={({ pressed }) => [local.inputToggle, pressed && local.inputTogglePressed]}>
        <Text style={local.toggleText}>{inputOpen ? '收起' : '展開'}</Text>
        <Ionicons name={inputOpen ? 'chevron-up' : 'chevron-down'} color={c.accent} size={16} />
      </Pressable>
    </View>
    {inputOpen && <View ref={target} collapsable={false} style={[local.target, held && local.targetAvailable,
      landing && heldChip && { borderColor: heldChip.color }]}>
      <SimplePatternDocument key={placement?.revision ?? 0} text={text} cards={cards} initialCaret={placement?.caret}
        initialFocus={placement?.focus} onFocusChange={value => { focused.current = value; }}
        label={label} placeholder={placeholder} registerDropPart={registerDropPart} cardNumbers={cardNumbers}
        dragCard={(chip, range) => dragFor({ kind: 'move', chip, range })} movingCard={held?.kind === 'move' ? held.range : undefined}
        onSelect={selection => { selected.current = selection; }}
        onChange={value => { setInserted(undefined); onChange(value); }} />
    </View>}
    {landing && heldChip && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[local.insertionLine, { backgroundColor: heldChip.color, left: landing.line.x,
        top: landing.line.y, width: landing.line.width, height: landing.line.height }]}>
      {!landing.ownLine && <>
        <View style={[local.insertionCap, local.insertionTop, { backgroundColor: heldChip.color }]} />
        <View style={[local.insertionCap, local.insertionBottom, { backgroundColor: heldChip.color }]} />
      </>}
    </View>}
    {floating && heldChip && <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
      style={[local.chip, local.floatingChip, { borderColor: heldChip.color, transform: position.getTranslateTransform() }]}>
      <ChipContent chip={heldChip} />
      {landing && <Ionicons name="checkmark-circle" color={heldChip.color} size={16} />}
    </Animated.View>}
  </View>;
}

type CardSetting = { title: string; example?: string; open: (ordinal?: number) => void };
/** isList：清單；isBlock：卡片模組。兩種裡面都還能再加卡片，點了進「編輯單筆格式」 */
type PlacedCard = PatternCard & { group: string; setting?: CardSetting; isList: boolean; isBlock?: boolean };
/** 卡片編號要連模組裡的卡片一起算（和輸出的順序一樣）：flat 是展開後的文字，at 把這段文字的位置換成展開後的位置 */
type CardNumbering = { flat: string; at: (start: number) => number | undefined };

function patternCards(text: string, chips: Chip[], section: ReportSection | undefined, {
  editField, editList, lists = [], automaticSettings, blocks = [], editBlock, numbering,
}: {
  editField?: (sectionId: string, fieldId: string) => void; editList?: (sectionId: string) => void;
  lists?: ReportSection[]; automaticSettings?: ReadonlyMap<string, CardSetting>;
  blocks?: readonly SimpleBlock[]; editBlock?: (token: string) => void; numbering?: CardNumbering;
}) {
  function cardFor(token: string): PlacedCard {
    const block = blocks.find(item => item.token === token);
    if (block) return {
      label: block.name || '卡片模組', color: c.accent, icon: 'layers-outline', group: 'block:' + simpleTokenBase(token),
      isList: false, isBlock: true, edit: editBlock && (() => editBlock(token)),
    };
    const base = simpleTokenBase(token);
    const field = section?.fields.find(item => item.simpleToken === token);
    const list = lists.find(item => item.simpleList?.token === token);
    // 自動加總的「合計」卡片
    if (field?.kind === 'sum') return {
      label: field.label || base, color: '#9ED0B5', icon: 'calculator-outline', group: 'sum', isList: false,
      edit: section && editField ? () => editField(section.id, field.id) : undefined,
    };
    const fallback = field?.kind === 'number' ? (isSimplePeopleField(field) ? 'people' : 'number')
      : field?.kind === 'choice' ? 'weather' : field?.kind === 'ratio' ? 'quantity' : 'text';
    const preset = chips.find(item => item.label === base || item.value === base);
    const chip = preset ?? (field && chips.find(item => item.kind === 'field' && item.value === fallback));
    const setting = automaticSettings?.get(token);
    const edit = setting?.open ?? (field && section && editField ? () => editField(section.id, field.id)
      : list && editList ? () => editList(list.id) : undefined);
    return {
      label: field?.label || list?.title || preset?.label || base,
      color: chip?.color ?? c.textDim, icon: chip?.icon ?? 'text-outline',
      group: chip?.value ?? base, setting, isList: !!list, edit,
    };
  }
  const cards = new Map(simpleTokens(text).map(token => [token, cardFor(token)] as const));
  const groups = new Map<string, string>();
  const groupFor = (token: string) => {
    let group = groups.get(token);
    if (group === undefined) groups.set(token, group = cards.get(token)?.group ?? cardFor(token).group);
    return group;
  };
  const own = simpleCardNumbers(text, groupFor);
  const flat = numbering ? simpleCardNumbers(numbering.flat, groupFor) : own;
  const numbers = new Map<number, number>();
  for (const part of simplePatternParts(text)) {
    if (part.kind !== 'card') continue;
    const card = cards.get(part.token);
    const at = numbering && !card?.isBlock ? numbering.at(part.start) : part.start;
    const number = numbering && !card?.isBlock && at !== undefined ? flat.get(at) : own.get(part.start);
    if (number !== undefined) numbers.set(part.start, number);
    if (card && !card.setting) card.number ??= number;
  }
  return { cards, numbers };
}

/** 插入一張卡片：欄位、清單要先建好，回傳新的模板和要放進文字的〔卡片〕 */
function addChipCard(template: ReportTemplate, chip: Chip): { template: ReportTemplate; marker: string } {
  if (chip.kind === 'automatic') return { template, marker: simpleMarker(chip.value) };
  const [header, ...lists] = template.sections;
  const token = uniqueSimpleToken(chip.label, usedSimpleTokens(template));
  const sections = chip.kind === 'field' ? [
    { ...header, fields: [...header.fields, createSimpleField(chip.value as SimpleFieldKind, token)] }, ...lists,
  ] : [...template.sections, createSimpleList(chip.value as SimpleListKind, token)];
  return { template: { ...template, sections }, marker: chip.value === 'remarks' ? simpleRemarksBlock(token) : simpleMarker(token) };
}

/** 日期、星期、標題編號的設定按鈕 */
function automaticCardSettings(template: ReportTemplate, today: string,
  editAutomatic?: (card: SimpleSettingCard, ordinal?: number) => void): ReadonlyMap<string, CardSetting> | undefined {
  if (!editAutomatic) return undefined;
  const date = today;
  const examples = {
    日期: formatSimpleDate(date, template.output, template.output.simpleDefaultTime ?? localReportTime()),
    星期: formatSimpleWeekday(date, template.output) || '不顯示',
    標題: headingExample(template.output),
  };
  return new Map((Object.keys(examples) as (keyof typeof examples)[]).map(card => [card, {
    title: SIMPLE_SETTING_TITLES[card], example: examples[card], open: (ordinal?: number) => editAutomatic(card, ordinal),
  }]));
}

export function SimpleTemplateCardPreview({ template, text = template.simple?.text ?? '', title }: {
  template: ReportTemplate; text?: string; title?: string;
}) {
  const [header, ...lists] = template.sections;
  const { cards, numbers } = patternCards(text, headerChips, header, { lists, blocks: template.simple?.blocks });
  return <Panel>
    {title && <Heading>{title}</Heading>}
    <SimplePatternPreview text={text} cards={cards} numbers={numbers} />
  </Panel>;
}

export type SimpleSettingCard = '日期' | '星期' | '標題' | '項次';
export const SIMPLE_SETTING_TITLES = { 日期: '日期設定', 星期: '星期設定', 標題: '標題編號設定', 項次: '清單項次設定' };

export function SimpleAutomaticCardPreview({ card, settings, ordinal }: {
  card: SimpleSettingCard; settings: OutputSettings; ordinal?: number;
}) {
  const date = useLocalToday();
  const text = {
    日期: formatSimpleDate(date, settings, settings.simpleDefaultTime ?? localReportTime()),
    星期: formatSimpleWeekday(date, settings),
    標題: formatSimpleHeading(ordinal ?? 1, settings).trim(),
    項次: [1, 2].map(index => formatReportNumber(index, settings.itemNumbering).trim()).filter(Boolean).join('  '),
  }[card];
  const empty = card === '日期' || card === '星期'
    ? card === '星期' && !settings.weekday ? '目前已隱藏星期。' : '請先選擇有效的日期。'
    : '目前設定為不編號。';
  return <PreviewText title="卡片文字預覽" text={text}
    empty={empty} />;
}

function PlacedSettings({ cards }: { cards: ReadonlyMap<string, PlacedCard> }) {
  const settings = [...cards].flatMap(([token, card]) => {
    if (!card.edit) return [];
    const title = card.setting?.title ?? patternCardLabel(card);
    return [<Pressable key={token} accessibilityRole="button"
      accessibilityLabel={card.setting ? title : (card.isList || card.isBlock ? '編輯單筆格式 ' : '設定欄位 ') + title}
      style={({ pressed }) => [local.settingCard, { borderColor: card.color,
        backgroundColor: colorWithAlpha(card.color, pressed ? 0.22 : 0.10) }]}
      onPress={() => card.edit?.()}>
      <ChipContent chip={card.setting ? { ...card, label: title } : card} />
      <View style={styles.grow} />
      {card.setting?.example && <Text style={local.dateExample} numberOfLines={1}>{card.setting.example}</Text>}
      <Ionicons name="chevron-forward" color={card.color} size={16} />
    </Pressable>];
  });
  return settings.length ? <View style={styles.field}>{settings}</View> : null;
}

export function SimpleTemplateEditor({ template, change, confirm, importReport, editField, editList, editBlock, editAutomatic, modules, history }: {
  template: ReportTemplate; change: (value: ReportTemplate) => void; confirm: Confirm;
  importReport?: () => void;
  editField: (sectionId: string, fieldId: string) => void; editList: (sectionId: string) => void;
  /** 點模組卡片：進「編輯單筆格式」改模組裡的內容 */
  editBlock?: (token: string) => void;
  editAutomatic?: (card: SimpleSettingCard, ordinal?: number) => void;
  history: HistoryActions;
  modules?: { items: readonly SimpleCardModule[]; create: () => void; manage: () => void };
}) {
  const [header, ...lists] = template.sections;
  const text = template.simple?.text ?? '';
  const [exampleRevision, setExampleRevision] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const today = useLocalToday();
  const quickFill = useReportQuickFill();
  if (!header) return null;
  function insert(chip: Chip | ModuleChip, put: (replacement: string) => string) {
    if (chip.kind === 'module') {
      change(insertSimpleModule(template, chip.module, put));
      return;
    }
    const added = addChipCard(template, chip);
    change({ ...added.template, simple: { ...template.simple, text: put(added.marker) } });
  }
  function applyExample() {
    change(createToolboxExample(template));
    setExampleRevision(value => value + 1);
    setExpanded(true);
  }
  function loadExample() {
    if (!text.trim()) applyExample();
    else confirm({ title: '要套用工具箱會議範例嗎？', message: '目前編輯的日報文字及欄位會換成範例。',
      action: '套用範例', confirm: applyExample });
  }
  const automaticSettings = automaticCardSettings(template, today, editAutomatic);
  const positions = simpleFlatPositions(template.simple ?? { text });
  const { cards, numbers } = patternCards(text, headerChips, header, {
    lists, editField, editList, automaticSettings, blocks: template.simple?.blocks, editBlock,
    numbering: { flat: positions.flat, at: start => positions.top.get(start) },
  });
  const moduleChips: ModuleChip[] = modules?.items.map(module => ({
    kind: 'module', module, label: module.name, color: c.accent, icon: 'layers-outline',
  })) ?? [];
  const nameLabel = modules ? '模板名稱' : '模組名稱';
  const changeName = (name: string) => change({ ...template, name });
  return <>
    <ReportInput label={nameLabel} value={template.name} required onChangeText={changeName}
      quickFill={() => quickFill.open({ label: nameLabel, value: template.name, apply: changeName })} />
    {importReport ? <View style={styles.actions}>
      <AppButton title="貼上日報，辨識卡片" variant="secondary" size="compact" onPress={importReport}
        icon={<Ionicons name="sparkles-outline" size={16} color={c.accent} />} />
      <AppButton title="套用工具箱會議範例" variant="plain" size="compact" onPress={loadExample} />
    </View> : <Hint>組合常用的卡片、固定文字和換行。日期、星期與編號會沿用插入後的模板設定。</Hint>}
    <PatternInput key={exampleRevision} text={text} label={modules ? '日報文字' : '模組內容'}
      placeholder={modules ? '貼上你的回報格式，或直接輸入固定文字' : '加入卡片，或輸入要一併帶入的文字'}
      onChange={value => change({ ...template, simple: { ...template.simple, text: value } })} chips={[...headerChips, ...moduleChips]} cards={cards}
      cardNumbers={numbers} onInsert={insert} modules={modules} history={history} />
    <PlacedSettings cards={cards} />
    {modules && <AppButton title={expanded ? '收起預覽' : '顯示預覽'} variant="plain" size="compact"
      onPress={() => setExpanded(value => !value)} />}
    {modules && expanded && <SimpleTemplateOutputPreview title="日報預覽" template={template} />}
    {quickFill.sheet}
  </>;
}

/** 模組卡片的「編輯單筆格式」：改這張模組卡片裡的卡片和文字 */
export function SimpleBlockEditor({ template, token, change, editField, editList, editAutomatic, history }: {
  template: ReportTemplate; token: string; change: (value: ReportTemplate) => void;
  editField: (sectionId: string, fieldId: string) => void; editList: (sectionId: string) => void;
  editAutomatic?: (card: SimpleSettingCard, ordinal?: number) => void; history: HistoryActions;
}) {
  const quickFill = useReportQuickFill();
  const today = useLocalToday();
  const [header, ...lists] = template.sections;
  const simple = template.simple;
  const block = simple?.blocks?.find(item => item.token === token);
  if (!header || !simple || !block) return <Hint>找不到這個模組，可能已經從日報文字移除。</Hint>;
  const current = simple;
  function withBlock(base: ReportTemplate, next: Partial<SimpleBlock>): ReportTemplate {
    const source = base.simple ?? current;
    return { ...base, simple: { ...source, blocks: (source.blocks ?? []).map(item => item.token === token ? { ...item, ...next } : item) } };
  }
  function insert(chip: Chip, put: (replacement: string) => string) {
    const added = addChipCard(template, chip);
    change(withBlock(added.template, { text: put(added.marker) }));
  }
  const positions = simpleFlatPositions(current);
  const start = positions.blockStart.get(token);
  const { cards, numbers } = patternCards(block.text, headerChips, header, {
    lists, editField, editList, automaticSettings: automaticCardSettings(template, today, editAutomatic),
    numbering: start === undefined ? undefined : { flat: positions.flat, at: offset => start + offset },
  });
  const changeName = (name: string) => change(withBlock(template, { name }));
  const preview = { ...template, simple: { ...current, text: simpleMarker(token) } };
  return <>
    <ReportInput label="模組名稱" required value={block.name} onChangeText={changeName}
      quickFill={() => quickFill.open({ label: '模組名稱', value: block.name, apply: changeName })} />
    <Hint>這張模組卡片裡面的內容：可以加入卡片、輸入固定文字。日報輸出時，會放在「{block.name || '卡片模組'}」卡片的位置。</Hint>
    <PatternInput text={block.text} onChange={text => change(withBlock(template, { text }))}
      label="模組內容" placeholder="加入卡片，或輸入要一併帶入的文字" chips={headerChips} cards={cards} cardNumbers={numbers}
      onInsert={insert} history={history} />
    <PlacedSettings cards={cards} />
    <SimpleTemplateOutputPreview title="卡片文字預覽" template={preview} />
    {quickFill.sheet}
  </>;
}

export function SimpleListEditor({ section, change, editField, editAutomatic, history }: {
  section: ReportSection; change: (value: ReportSection) => void; editField: (sectionId: string, fieldId: string) => void;
  editAutomatic?: (card: SimpleSettingCard) => void; history: HistoryActions;
}) {
  const quickFill = useReportQuickFill();
  const list = section.simpleList;
  if (!list) return null;
  const { pattern, token: listToken } = list;
  const automaticSettings = editAutomatic && new Map(SIMPLE_ITEM_TOKENS.map(card =>
    [card, { title: SIMPLE_SETTING_TITLES[card], open: () => editAutomatic(card) }]));
  const { cards, numbers } = patternCards(pattern, rowChips, section, { editField, automaticSettings });
  function insert(chip: Chip, put: (replacement: string) => string) {
    const token = chip.kind === 'automatic'
      ? chip.value : uniqueSimpleToken(chip.label, section.fields.map(field => field.simpleToken ?? ''));
    const fields = chip.kind === 'automatic' ? section.fields
      : [...section.fields, createSimpleField(chip.value as SimpleFieldKind, token)];
    change({ ...section, fields, simpleList: { token: listToken, pattern: put(simpleMarker(token)) } });
  }
  const changeName = (title: string) => change({ ...section, title });
  return <>
    <ReportInput label="清單名稱" required value={section.title} onChangeText={changeName}
      quickFill={() => quickFill.open({ label: '清單名稱', value: section.title, apply: changeName })} />
    <Hint>只要設定一筆的樣子。每天填寫時，新增幾筆就會照同一個格式輸出幾筆。</Hint>
    <PatternInput text={pattern} onChange={pattern => change({ ...section, simpleList: { ...list, pattern } })}
      label="單筆格式" placeholder="輸入一筆工項要顯示的文字" chips={rowChips} cards={cards} cardNumbers={numbers}
      onInsert={insert} history={history} />
    <PlacedSettings cards={cards} />
    {quickFill.sheet}
  </>;
}

export function SimpleFieldSettings({ field, settings, change, fields = [] }: {
  field: InputField; settings: OutputSettings; change: (value: InputField) => void; fields?: readonly ReportField[];
}) {
  const hasOptions = field.kind === 'choice' || field.kind === 'multiple';
  const [choices, setChoices] = useState(() => hasOptions ? field.options.map(option => option.label).join('\n') : '');
  const quickFill = useReportQuickFill();
  const changeName = (label: string) => change({ ...field, label });
  const changeUnit = (unit: string) => change({ ...field, unit });
  if (field.kind === 'sum') {
    const sources = fields.filter(item => item.id !== field.id && isNumericSource(item));
    return <>
      <ReportInput label="填寫時的名稱" required value={field.label} onChangeText={changeName}
        quickFill={() => quickFill.open({ label: '填寫時的名稱', value: field.label, apply: changeName })} />
      <ReportInput label="單位" value={field.unit} placeholder="例如 人" onChangeText={changeUnit}
        quickFill={() => quickFill.open({ label: '單位', value: field.unit, suggestions: ['人', '工', '組'], apply: changeUnit })} />
      <Panel>
        <Heading>自動加總</Heading>
        <Hint>填日報時不用自己算，會把下面選到的數字加起來。單位是「工」的也會算進人數。</Hint>
        {sources.length ? <Choices label="要加總的卡片" multi items={sources.map(item => ({ id: item.id, label: item.label }))}
          active={field.sourceIds} select={id => change({
            ...field, sourceIds: field.sourceIds.includes(id) ? field.sourceIds.filter(item => item !== id) : [...field.sourceIds, id],
          })} /> : <Hint>日報文字裡還沒有數字卡片。</Hint>}
      </Panel>
      {quickFill.sheet}
    </>;
  }
  const people = isSimplePeopleField(field);
  const names = !!field.simpleToken && simpleTokenBase(field.simpleToken) === SIMPLE_FIELDS.name.label;
  const choicesLabel = names ? '常用人名（每行一個）' : '選項（每行一項）';
  function changeChoices(text: string) {
    if (field.kind !== 'choice' && field.kind !== 'multiple') return;
    setChoices(text);
    const options = [...new Set(text.split('\n').map(label => label.trim()).filter(Boolean))]
      .map(label => field.options.find(option => option.label === label) ?? { id: newReportId(), label });
    change({ ...field, options, defaultValue: field.defaultValue.filter(id => options.some(option => option.id === id)
      || (field.allowOther && id.startsWith(OTHER_OPTION_PREFIX))) });
  }
  return <>
    <ReportInput label="填寫時的名稱" required value={field.label}
      placeholder={people ? '例如 C 棟管理人員' : names ? '例如 參加人員、工地負責人' : undefined}
      onChangeText={changeName}
      quickFill={() => quickFill.open({ label: '填寫時的名稱', value: field.label, apply: changeName })} />
    {field.kind === 'number' &&
      <ReportInput label="單位" value={field.unit} placeholder="例如 人、組" onChangeText={changeUnit}
        quickFill={() => quickFill.open({ label: '單位', value: field.unit, suggestions: ['人', '組', '台', '件', '工'], apply: changeUnit })} />}
    {hasOptions && <ReportInput multiline label={choicesLabel} value={choices}
      placeholder={names ? '王小明\n李大華' : undefined}
      onChangeText={changeChoices}
      quickFill={() => quickFill.open({ label: choicesLabel, value: choices, separator: '\n', apply: changeChoices })} />}
    {names && <Hint>每天填報時點人名就能選，可以選好幾個，會用「、」連在一起；名單裡沒有的人，點「自訂」直接輸入。</Hint>}
    <Panel>
      <Heading>預設值</Heading>
      <ValueInput field={{ ...field, required: false }} value={field.defaultValue} label="每日填報預設值" settings={settings}
        quickFill={quickFill.open}
        change={value => change({ ...field, defaultValue: value } as InputField)} />
    </Panel>
    <Toggle label="填報時必填" value={field.required} change={required => change({ ...field, required })} />
    {quickFill.sheet}
  </>;
}

const NUMBER_OPTIONS = (Object.keys(NUMBERING) as (keyof typeof NUMBERING)[]).map(id => ({ id, label: NUMBERING[id] }));
const HEADING_OPTIONS = (Object.keys(SIMPLE_HEADING_FORMATS) as SimpleHeadingFormat[])
  .map(id => ({ id, label: SIMPLE_HEADING_FORMATS[id] }));

type AutomaticSettingsProps = { value: OutputSettings; change: (settings: OutputSettings) => void; showExample?: boolean };

export function SimpleDateTimeSettings({ value, change }: AutomaticSettingsProps) {
  const fixedTime = value.simpleDefaultTime !== undefined;
  return <Panel>
    <Heading>填報日期與時間</Heading>
    <Hint>填寫日報時，日期一律帶入當天。要補報其他天，可以在填報畫面改日期。</Hint>
    <Toggle label="日期附上時間" value={!!value.simpleShowTime} change={simpleShowTime => change({ ...value, simpleShowTime })} />
    {value.simpleShowTime && <>
      <Choices label="預設時間" items={[{ id: 'now', label: '帶入填報當下時間' }, { id: 'fixed', label: '指定時間' }]}
        active={[fixedTime ? 'fixed' : 'now']}
        select={source => change({ ...value, simpleDefaultTime: source === 'fixed' ? value.simpleDefaultTime ?? localReportTime() : undefined })} />
      {fixedTime && <ReportTimeInput label="指定時間" value={value.simpleDefaultTime ?? ''}
        onChange={simpleDefaultTime => change({ ...value, simpleDefaultTime })} />}
    </>}
    <Hint>日期和星期會一起更新。</Hint>
  </Panel>;
}

export function SimpleItemNumberingSettings({ value, change }: AutomaticSettingsProps) {
  return <Panel>
    <Choices label="清單項次" items={NUMBER_OPTIONS} active={[value.itemNumbering]}
      select={itemNumbering => change({ ...value, itemNumbering })} />
    <Hint>同類清單依日報順序接續編號。例如第一張工項清單有 2 筆，下一張工項清單就從第 3 筆開始。</Hint>
  </Panel>;
}

function headingExample(value: OutputSettings) {
  const first = formatSimpleHeading(1, value).trim();
  return first ? `${first}  →  ${formatSimpleHeading(2, value).trim()}` : '不編號';
}

export function SimpleHeadingSettings({ value, change, showExample = true }: AutomaticSettingsProps) {
  return <Panel>
    <Heading>標題編號</Heading>
    {showExample && <Hint>{headingExample(value)}</Hint>}
    <Choices label="編號格式" items={HEADING_OPTIONS} active={[value.simpleHeadingFormat ?? value.sectionNumbering]}
      select={simpleHeadingFormat => change({ ...value, simpleHeadingFormat })} />
    <Hint>同一份模板的標題會依文字中的順序接續編號。</Hint>
  </Panel>;
}

export function SimpleDateSettings({ value, change, showExample = true }: AutomaticSettingsProps) {
  const today = useLocalToday();
  const showYear = value.simpleShowYear !== false;
  return <Panel>
    <Heading>日期顯示</Heading>
    {showExample && <Hint>{formatSimpleDate(today, value, value.simpleDefaultTime ?? localReportTime())}</Hint>}
    <Toggle label="顯示年份" value={showYear} change={simpleShowYear => change({ ...value, simpleShowYear })} />
    {showYear && <Choices label="紀年方式" items={[{ id: 'roc', label: '民國' }, { id: 'western', label: '西元' }]}
      active={[value.calendar]} select={calendar => change({ ...value, calendar })} />}
    <Choices label="日期格式" items={[
      { id: 'slash', label: '斜線 /' }, { id: 'dash', label: '連字號 -' }, { id: 'dot', label: '圓點 .' },
      { id: 'chinese', label: showYear ? '年月日' : '月日' },
    ]} active={[value.dateFormat]} select={dateFormat => change({ ...value, dateFormat })} />
  </Panel>;
}

const WEEKDAY_OPTIONS = (Object.keys(SIMPLE_WEEKDAY_FORMATS) as SimpleWeekdayFormat[])
  .map(id => ({ id, label: SIMPLE_WEEKDAY_FORMATS[id] }));

export function SimpleWeekdaySettings({ value, change, showExample = true }: AutomaticSettingsProps) {
  const today = useLocalToday();
  return <Panel>
    <Heading>星期顯示</Heading>
    {showExample && <Hint>{formatSimpleWeekday(today, value) || '不顯示'}</Hint>}
    <Toggle label="顯示星期" value={value.weekday} change={weekday => change({ ...value, weekday })} />
    {value.weekday && <Choices label="星期格式" items={WEEKDAY_OPTIONS}
      active={[value.simpleWeekdayFormat ?? 'full']} select={simpleWeekdayFormat => change({ ...value, simpleWeekdayFormat })} />}
  </Panel>;
}

function SimplePeopleRangeSettings({ value, change }: {
  value: OutputSettings; change: (settings: OutputSettings) => void;
}) {
  const range = simplePeopleRange(value);
  const [minimum, setMinimum] = useState(String(range.min));
  const [maximum, setMaximum] = useState(String(range.max));
  const valid = (min: string, max: string) => min !== '' && max !== ''
    && isSimplePeopleRange({ min: Number(min), max: Number(max) });
  function setBound(bound: 'min' | 'max', input: string) {
    const text = input.normalize('NFKC').trim();
    if (!/^\d*$/.test(text)) return;
    if (bound === 'min') setMinimum(text);
    else setMaximum(text);
    const nextMin = bound === 'min' ? text : minimum;
    const nextMax = bound === 'max' ? text : maximum;
    if (valid(nextMin, nextMax)) change({ ...value, simplePeopleRange: { min: Number(nextMin), max: Number(nextMax) } });
  }
  return <Panel>
    <Heading>人數滑桿範圍</Heading>
    <View style={styles.rowEnd}>
      <View style={styles.grow}><ReportInput label="最小人數" keyboardType="number-pad" inputMode="numeric"
        value={minimum} onChangeText={text => setBound('min', text)} /></View>
      <View style={styles.grow}><ReportInput label="最大人數" keyboardType="number-pad" inputMode="numeric"
        value={maximum} onChangeText={text => setBound('max', text)} /></View>
    </View>
    <Hint>{valid(minimum, maximum) ? '套用至這份模板的人數欄位及每日填報。' :
      `請輸入有效的範圍，上限需大於下限且不超過 ${MAX_SIMPLE_PEOPLE_SLIDER.toLocaleString('zh-TW')}。目前使用 ${range.min}～${range.max}。`}</Hint>
  </Panel>;
}

export function SimpleOutputSettings({ value, change }: {
  value: OutputSettings; change: (settings: OutputSettings) => void;
}) {
  return <>
    <SimpleDateSettings value={value} change={change} />
    <SimpleWeekdaySettings value={value} change={change} />
    <SimpleHeadingSettings value={value} change={change} />
    <SimpleItemNumberingSettings value={value} change={change} />
    <SimplePeopleRangeSettings value={value} change={change} />
    <Panel>
      <Heading>完成率</Heading>
      <Hint>135 / 144 → {formatReportPercent(135 / 144 * 100, value)}</Hint>
      <Choices label="小數位數" items={['0', '1', '2', '3', '4'].map(id => ({ id, label: id }))}
        active={[String(value.percentDigits)]} select={digits => change({ ...value, percentDigits: Number(digits) })} />
      <Choices label="取位方式" items={[{ id: 'round', label: '四捨五入' }, { id: 'truncate', label: '無條件捨去' }]}
        active={[value.percentRounding]} select={percentRounding => change({ ...value, percentRounding })} />
    </Panel>
  </>;
}

const local = StyleSheet.create({
  moduleShelf: { gap: c.spacing.xxs, marginTop: c.spacing.xxs },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 44, maxWidth: '100%', paddingHorizontal: 8,
    borderRadius: c.radius.sm, borderWidth: 1, backgroundColor: c.card,
  },
  chipLabel: { ...c.typography.footnote, color: c.text, fontWeight: '600', flexShrink: 1 },
  chipIcon: { height: 22, width: 22, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  chipPressed: { backgroundColor: c.elevated, transform: [{ scale: 0.97 }] },
  floatingChip: {
    position: 'absolute', top: 0, left: 0, width: floatingWidth, justifyContent: 'center',
    zIndex: 3, elevation: 6, backgroundColor: c.elevated,
    shadowColor: c.black, shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.34, shadowRadius: 7,
  },
  inputHeader: { minHeight: 23, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: c.spacing.xs },
  inputToggle: { minHeight: 44, flexDirection: 'row', gap: 4, alignItems: 'center', paddingHorizontal: c.spacing.xs,
    borderRadius: c.radius.sm },
  inputTogglePressed: { backgroundColor: c.elevated },
  toggleText: { ...c.typography.footnote, color: c.accent, fontWeight: '600' },
  insertionLine: { position: 'absolute', zIndex: 4, borderRadius: 2 },
  insertionCap: { position: 'absolute', left: -2, width: 7, height: 5, borderRadius: 2 },
  insertionTop: { top: -1 },
  insertionBottom: { bottom: -1 },
  settingCard: { minHeight: 46, paddingHorizontal: c.spacing.sm, flexDirection: 'row', alignItems: 'center',
    gap: c.spacing.xs, borderRadius: c.radius.md, borderWidth: 1 },
  dateExample: { ...c.typography.footnote, color: c.textSecondary, fontVariant: ['tabular-nums'], flexShrink: 1 },
  status: { ...c.typography.caption, color: c.textMuted, flexShrink: 1 },
  readyStatus: { color: c.accentSoft, fontWeight: '600' },
  insertedStatus: { color: c.success },
  target: { borderColor: 'transparent', borderWidth: 2, borderRadius: c.radius.md },
  targetAvailable: { borderColor: c.borderMuted },
});
