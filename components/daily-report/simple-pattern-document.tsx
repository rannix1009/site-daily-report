import { Ionicons } from '@expo/vector-icons';
import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from 'react';
import { Platform, Pressable, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { AppTheme as c, colorWithAlpha } from '@/constants/app-theme';
import type { PatternDropPart } from '@/lib/daily-report/layout';
import {
  estimateSimpleTextWidth, replaceSimpleSelection, simpleCardCaretStops, simpleEditLine, simpleMarker, simplePatternParts, simpleTextCharacters, simpleTextLines,
  type SimplePatternPart, type SimpleSelection,
} from '@/lib/daily-report/simple-template';
import { ReportDragTarget, type DragView, type ReportDrag } from './drag-target';
import { AutoGrowingTextInput } from './auto-growing-text-input';
import { styles } from './ui';

export type PatternCard = {
  label: string; color: string; icon: ComponentProps<typeof Ionicons>['name']; number?: number; edit?: (ordinal?: number) => void;
};

export function patternCardLabel(card: PatternCard) {
  return card.label + (card.number === undefined ? '' : ' ' + card.number);
}

type DisplayPart = SimplePatternPart | (SimpleSelection & { kind: 'editing' });
type CharacterBounds = Map<number, PatternDropPart>;
type TextPart = Extract<SimplePatternPart, { kind: 'text' }>;
type EditText = (range: SimpleSelection, caret: number, width: number) => void;
type DropRegistration = { characters: CharacterBounds; key: string; row: boolean };
export type RegisterPatternDropPart = (range: SimpleSelection, view: DragView | null, options?: DropRegistration) => void;

const patternLineHeight = 24;
const plainBottomPadding = 32;
const plainVerticalInsets = c.spacing.xs + plainBottomPadding + 2 * StyleSheet.hairlineWidth;
const patternFontSize = c.typography.body.fontSize;
// 輸入框比文字多留的空間：放游標，也讓注音組字、下一個字打出來前不會先被擠到下一行
const caretRoom = 2 * patternFontSize;
const cardGap = 3;
// iPhone 的多行輸入框：游標在最前面時按刪除鍵，系統不會通知 App。
// 所以在每行輸入框最前面放一個看不見的字（零寬空白），刪到它就知道「在行首按了刪除」，
// 再接到上一行或刪掉前面的卡片。這個字只存在輸入框裡，不會存進日報文字。
const lineStartMark = Platform.OS === 'ios' ? '\u200b' : '';

function measureText(value: string) {
  return value.replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0').replace(/ /g, '\u00a0') || '\u00a0';
}

function CaretJump({ icon, text, label, target, jump, trailing = false }: {
  icon: ComponentProps<typeof Ionicons>['name']; text: string; label: string;
  target?: number; jump: (offset: number) => void; trailing?: boolean;
}) {
  const disabled = target === undefined;
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }}
    disabled={disabled} hitSlop={4} onPress={() => { if (target !== undefined) jump(target); }}
    style={({ pressed }) => [local.jump, pressed && local.jumpPressed, disabled && styles.dim]}>
    {!trailing && <Ionicons name={icon} size={16} color={c.accent} />}
    <Text style={local.jumpText}>{text}</Text>
    {trailing && <Ionicons name={icon} size={16} color={c.accent} />}
  </Pressable>;
}

function PatternLine({ range, literals, register, children, guide = false, row = true }: {
  range: SimpleSelection; literals: TextPart[]; register: RegisterPatternDropPart;
  children: (bounds: CharacterBounds) => ReactNode; guide?: boolean; row?: boolean;
}) {
  const { start, end } = range;
  const bounds = useRef<CharacterBounds>(new Map());
  useLayoutEffect(() => {
    for (const offset of bounds.current.keys()) {
      if (!literals.some(part => offset >= part.start && offset < part.end)) bounds.current.delete(offset);
    }
  }, [literals]);
  const key = (guide ? 'guide:' : 'line:') + start;
  return <View style={local.line} collapsable={false}
    ref={view => register({ start, end }, view, { characters: bounds.current, key, row })}>
    {children(bounds.current)}
  </View>;
}

function PatternLiteral({ part, bounds, edit }: { part: TextPart; bounds: CharacterBounds; edit?: EditText }) {
  const characters = useMemo(() => simpleTextCharacters(part.text, part.start), [part.text, part.start]);
  return <>{characters.map((character, index) => {
    const first = index === 0 && !!edit;
    return <Text key={character.start + ':' + character.text} style={local.glyph}
      accessible={first} accessibilityRole={first ? 'button' : undefined}
      accessibilityLabel={first ? '編輯文字 ' + part.text : undefined}
      onLayout={({ nativeEvent: { layout } }) => {
        bounds.set(character.start, { ...layout, start: character.start, end: character.end, character: true });
      }}
      onPress={edit ? ({ nativeEvent: { locationX } }) => {
        const width = bounds.get(character.start)?.width ?? 0;
        const caret = locationX < width / 2 ? character.start : character.end;
        const totalWidth = characters.reduce((sum, item) => sum + (bounds.get(item.start)?.width ?? 0), 0);
        edit(part, caret, totalWidth);
      } : undefined}>
      {character.text === ' ' ? '\u00a0' : character.text === '\t' ? '\u00a0\u00a0\u00a0\u00a0' : character.text}
    </Text>;
  })}</>;
}

// 看不見的「文字位置參考」：拖動卡片時用來算出要放在哪個字前後。
// 一直保持隱形，拖動時也不去改正在輸入的文字框（不隱藏游標、不把字變透明）：
// iPhone 上鍵盤開著時，改動輸入框會讓整頁自動捲去找游標，畫面就會漂走。
function PatternTextGuide({ text, offset, style, register, rows = false }: {
  text: string; offset: number; style?: StyleProp<ViewStyle>; register: RegisterPatternDropPart; rows?: boolean;
}) {
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    style={[StyleSheet.absoluteFillObject, style, local.hidden]}>
    {simpleTextLines(text, offset).map(line => {
      const part = { ...line, kind: 'text' } as const;
      return <PatternLine key={line.start} range={line} literals={[part]} register={register} guide row={rows}>
        {bounds => <PatternLiteral part={part} bounds={bounds} />}
      </PatternLine>;
    })}
  </View>;
}

function documentLines(text: string, editing: SimpleSelection | null) {
  const parts: DisplayPart[] = editing ? [
    ...simplePatternParts(text.slice(0, editing.start)),
    { ...editing, kind: 'editing' },
    ...simplePatternParts(text.slice(editing.end), editing.end),
  ] : simplePatternParts(text);
  const lines: { start: number; parts: DisplayPart[] }[] = [{ start: 0, parts: [] }];
  for (const part of parts) {
    if (part.kind !== 'text') {
      lines[lines.length - 1].parts.push(part);
      continue;
    }
    simpleTextLines(part.text, part.start).forEach((fragment, index) => {
      if (index > 0) lines.push({ start: fragment.start, parts: [] });
      if (fragment.text) lines[lines.length - 1].parts.push({ ...fragment, kind: 'text' });
    });
  }
  return lines;
}

function textRangeAt(text: string, offset: number): SimpleSelection {
  const literal = simplePatternParts(text).find(part => part.kind === 'text' && part.start <= offset && offset <= part.end);
  if (literal?.kind === 'text') {
    const line = simpleTextLines(literal.text, literal.start).find(line => line.start <= offset && offset <= line.end);
    if (line) return { start: line.start, end: line.end };
  }
  return { start: offset, end: offset };
}

export function SimplePatternPreview({ text, cards, numbers }: {
  text: string; cards: ReadonlyMap<string, PatternCard>; numbers: ReadonlyMap<number, number>;
}) {
  return <View style={local.document}>
    {simpleTextLines(text).map(line => <View key={line.start} style={[local.line, local.previewLine]}>
      {simplePatternParts(line.text, line.start).map(part => {
        const card = part.kind === 'card' ? cards.get(part.token) : undefined;
        if (!card) return <Text key={part.start} style={[local.text, local.previewText]}>
          {part.kind === 'text' ? part.text.replace(/\t/g, '\u00a0\u00a0\u00a0\u00a0').replace(/ /g, '\u00a0') : simpleMarker(part.token)}
        </Text>;
        const label = patternCardLabel({ ...card, number: numbers.get(part.start) });
        return <View key={part.start} style={[local.card, local.previewCard,
          { borderColor: card.color, backgroundColor: colorWithAlpha(card.color, 0.12) }]}>
          <Ionicons accessible={false} name={card.icon} size={15} color={card.color} />
          <Text style={[local.cardNumber, local.previewText, { color: card.color }]}>{label}</Text>
        </View>;
      })}
    </View>)}
  </View>;
}

export function SimplePatternDocument({ text, cards, initialCaret, initialFocus, label, placeholder, onChange, onSelect, onFocusChange,
  registerDropPart, dragCard, movingCard, cardNumbers }: {
  text: string; cards: ReadonlyMap<string, PatternCard>; initialCaret?: SimpleSelection;
  initialFocus?: boolean; onFocusChange: (focused: boolean) => void;
  label: string; placeholder: string; onChange: (value: string) => void; onSelect: (value: SimpleSelection) => void;
  registerDropPart: RegisterPatternDropPart;
  dragCard: (card: PatternCard, range: SimpleSelection) => ReportDrag;
  movingCard?: SimpleSelection;
  cardNumbers: ReadonlyMap<number, number>;
}) {
  const [rawCaret, setRawCaret] = useState(initialCaret);
  const [anchor, setAnchor] = useState(initialCaret?.end ?? text.length);
  const [editing, setEditing] = useState<(SimpleSelection & { width?: number; session: number }) | null>(() => initialFocus && cards.size
    ? { ...textRangeAt(text, anchor), session: 0 } : null);
  const [editCaret, setEditCaret] = useState<SimpleSelection | undefined>(() => editing
    ? { start: anchor - editing.start, end: anchor - editing.start } : undefined);
  const activeSelection = useRef<SimpleSelection>(editCaret ?? { start: 0, end: 0 });
  const editSession = useRef(0);
  const parts = useMemo(() => simplePatternParts(text), [text]);
  const { fontScale } = useWindowDimensions();

  function select(selection: SimpleSelection) {
    setAnchor(selection.end);
    onSelect(selection);
  }

  // keepInput：沿用目前的輸入框（不重建），鍵盤不會被打斷，按住刪除鍵時才能一路連續刪下去
  function beginText({ start, end }: SimpleSelection, caret = end, width?: number, keepInput = false) {
    const session = keepInput && editing ? editing.session
      : editing?.start === start && editing.end === end ? editing.session : ++editSession.current;
    setEditing({ start, end, width, session });
    activeSelection.current = { start: caret - start, end: caret - start };
    setEditCaret(activeSelection.current);
    select({ start: caret, end: caret });
  }

  function focusAt(offset: number) {
    beginText(textRangeAt(text, offset), offset);
  }

  // 在一段文字的最前面按刪除：前面是換行就接到上一行，前面是卡片就刪掉那張卡片（可用「上一動」復原）。
  function deleteBefore(range: SimpleSelection) {
    const separator = text.slice(Math.max(0, range.start - 2), range.start).match(/(?:\r\n|[\r\n])$/)?.[0];
    const removed = separator ? { start: range.start - separator.length, end: range.start }
      : parts.find(part => part.kind === 'card' && part.end === range.start);
    if (!removed) return false;
    const next = replaceSimpleSelection(text, '', removed);
    beginText(textRangeAt(next.text, removed.start), removed.start, undefined, true);
    onChange(next.text);
    return true;
  }

  function remove(range: SimpleSelection) {
    const next = replaceSimpleSelection(text, '', range);
    setEditing(null);
    setRawCaret(next.selection);
    select(next.selection);
    onChange(next.text);
  }

  if (!cards.size) return <View>
    <AutoGrowingTextInput autoFocus={initialFocus} accessibilityLabel={label} value={text}
      lineHeight={patternLineHeight} verticalInsets={plainVerticalInsets}
      placeholder={placeholder} placeholderTextColor={c.textDim} autoCorrect={false} smartInsertDelete={false}
      selection={rawCaret}
      style={[styles.input, styles.multiline, local.plain]}
      onFocus={() => onFocusChange(true)} onBlur={() => onFocusChange(false)}
      onPressIn={() => setRawCaret(undefined)} onChangeText={value => { setRawCaret(undefined); onChange(value); }}
      onSelectionChange={({ nativeEvent: { selection } }) => {
        if (rawCaret && (rawCaret.start !== selection.start || rawCaret.end !== selection.end)) return;
        select(selection);
        if (rawCaret) setRawCaret(undefined);
      }} />
    <PatternTextGuide text={text} offset={0} style={local.plainDropLines} register={registerDropPart} rows />
  </View>;

  const { before, after } = simpleCardCaretStops(parts, anchor, token => cards.has(token));
  return <View style={local.document} accessibilityLabel={label}>
    <View style={local.caretActions}>
      <Text style={[styles.hint, styles.grow]} numberOfLines={1}>游標跳到：</Text>
      <CaretJump icon="arrow-back" text="卡片前" label="游標跳到前一張卡片的前面" target={before} jump={focusAt} />
      <CaretJump icon="arrow-forward" text="卡片後" label="游標跳到下一張卡片的後面" target={after} jump={focusAt} trailing />
    </View>
    {/* 正在輸入的那一行固定用同一個 key：刪到上一行時輸入框跟著移過去，不會重建 */}
    {documentLines(text, editing).map(line => <PatternLine key={line.parts.some(part => part.kind === 'editing') ? 'editing' : line.start}
      range={{ start: line.start, end: line.parts.at(-1)?.end ?? line.start }}
      literals={line.parts.filter(part => part.kind === 'text')} register={registerDropPart}>
      {bounds => <>
      <Pressable accessibilityRole="button" accessibilityLabel={line.parts.length ? '在這行末尾輸入' : '在空白行輸入文字'}
        accessible={!line.parts.length} style={[StyleSheet.absoluteFillObject, local.emptyLine]}
        onPress={() => focusAt(line.parts.at(-1)?.end ?? line.start)}>
        {anchor === line.start && !editing && <View pointerEvents="none" style={local.blankCaret} />}
      </Pressable>
      {line.parts.map((part, index) => {
        if (part.kind === 'editing') {
          const value = text.slice(part.start, part.end);
          const session = editing?.session;
          const scale = Math.max(1, fontScale);
          // 寬度取「畫面量到的寬度」和「估算寬度」比較大的那個：iPhone 有時量到 0，估算可以保底，不會擠成一字一行。
          // 後面沒有卡片時，輸入框直接用滿這一行剩下的空間；放不下時整格換到下一行。
          const width = Math.max(editing?.width ?? 0, estimateSimpleTextWidth(value, patternFontSize * scale)) + caretRoom * scale;
          const lastOnLine = index === line.parts.length - 1;
          return <View key="editing" style={[local.inlineSlot, lastOnLine && local.inlineSlotFill, { flexBasis: width }]}>
            <View pointerEvents="none" style={local.measureBox} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              <View style={local.measureRow}>
                <Text style={local.text} onLayout={({ nativeEvent: { layout } }) => {
                  const width = Math.ceil(layout.width);
                  setEditing(current => current && current.session === session && current.width !== width
                    ? { ...current, width } : current);
                }}>{measureText(value)}</Text>
              </View>
            </View>
            <AutoGrowingTextInput key={session} autoFocus accessibilityLabel={label} value={lineStartMark + value}
              lineHeight={patternLineHeight} autoCorrect={false} smartInsertDelete={false}
              selection={editCaret && { start: editCaret.start + lineStartMark.length, end: editCaret.end + lineStartMark.length }}
              style={[local.text, local.inlineInput]}
              onFocus={() => onFocusChange(true)} onBlur={() => {
                if (editSession.current !== session) return;
                onFocusChange(false);
                setEditing(current => current?.session === session ? null : current);
              }}
              onKeyPress={event => {
                // iPhone 改用最前面那個看不見的字來判斷（見 onChangeText），這裡只給網頁版和 Android 用
                if (lineStartMark || event.nativeEvent.key !== 'Backspace' || editSession.current !== session ||
                  activeSelection.current.start !== 0 || activeSelection.current.end !== 0) return;
                if (deleteBefore(part) && Platform.OS === 'web') event.preventDefault();
              }}
              onPressIn={() => setEditCaret(undefined)} onChangeText={input => {
                if (editSession.current !== session) return;
                let nextValue = input;
                if (lineStartMark) {
                  if (input.startsWith(lineStartMark)) nextValue = input.slice(lineStartMark.length);
                  // 只少了最前面那個看不見的字：代表在這行最前面按了刪除
                  else if (input === value) { deleteBefore(part); return; }
                  else nextValue = input.replace(lineStartMark, '');
                }
                const next = replaceSimpleSelection(text, nextValue, part);
                if (/[\r\n]/.test(nextValue)) {
                  const { start, end, caret } = simpleEditLine(value, nextValue, part.start, activeSelection.current);
                  beginText({ start, end }, caret);
                } else {
                  setEditCaret(undefined);
                  setEditing(current => current && { ...current, end: part.start + nextValue.length });
                }
                onChange(next.text);
              }}
              onSelectionChange={({ nativeEvent: { selection: native } }) => {
                if (editSession.current !== session) return;
                const mark = lineStartMark.length;
                if (editCaret && (editCaret.start + mark !== native.start || editCaret.end + mark !== native.end)) return;
                const selection = { start: Math.max(0, native.start - mark), end: Math.max(0, native.end - mark) };
                activeSelection.current = selection;
                // 游標跑到看不見的字前面時，把它移回後面，在行首按刪除才偵測得到
                setEditCaret(native.start < mark ? selection : undefined);
                select({ start: part.start + selection.start, end: part.start + selection.end });
              }} />
            <PatternTextGuide text={value} offset={part.start} register={registerDropPart} />
          </View>;
        }
        if (part.kind === 'text') return <PatternLiteral key={part.start} part={part} bounds={bounds} edit={beginText} />;
        const base = cards.get(part.token);
        if (!base) return null;
        const card = { ...base, number: cardNumbers.get(part.start) };
        const beforeFirst = anchor === 0 && part.start === 0;
        const selected = !editing && (anchor === part.end || beforeFirst);
        const cardLabel = patternCardLabel(card);
        const moving = movingCard?.start === part.start && movingCard.end === part.end;
        return <View key={part.start} collapsable={false} ref={view => registerDropPart(part, view)} style={[local.card, local.documentCard,
          { borderColor: card.color, backgroundColor: colorWithAlpha(card.color, selected ? 0.24 : 0.12) },
          moving && local.movingCard]}>
          <ReportDragTarget accessibilityLabel={cardLabel + ' 卡片'} drag={dragCard(card, part)} webDragAxis="both"
            accessibilityHint={card.edit ? '點一下編輯，長按可移動卡片' : '點一下可在卡片後方輸入，長按可移動卡片'}
            accessibilityState={{ selected }}
            accessibilityActions={[{ name: 'typeBefore', label: '在卡片前輸入' }, { name: 'typeAfter', label: '在卡片後輸入' }]}
            onAccessibilityAction={event => {
              if (event.nativeEvent.actionName === 'typeBefore') focusAt(part.start);
              if (event.nativeEvent.actionName === 'typeAfter') focusAt(part.end);
            }}
            style={local.cardBody} onPress={() => card.edit ? card.edit(card.number) : focusAt(part.end)}>
            <Ionicons name={card.icon} size={16} color={card.color} />
            {card.number !== undefined && <Text style={[local.cardNumber, { color: card.color }]}>{card.number}</Text>}
          </ReportDragTarget>
          <Pressable accessibilityRole="button" accessibilityLabel={'移除 ' + cardLabel + ' 卡片'}
            hitSlop={3} style={local.remove} onPress={() => remove(part)}>
            <Ionicons name="close" size={15} color={card.color} />
          </Pressable>
          {selected && <View pointerEvents="none" style={[local.caret,
            beforeFirst ? local.leadingCaret : local.trailingCaret, { backgroundColor: card.color }]} />}
        </View>;
      })}
      </>}
    </PatternLine>)}
    <Pressable accessibilityRole="button" accessibilityLabel="在日報文字末尾輸入" style={local.tail}
      onPress={() => focusAt(text.length)} />
  </View>;
}

const local = StyleSheet.create({
  plain: { lineHeight: patternLineHeight, paddingBottom: plainBottomPadding },
  hidden: { opacity: 0 },
  plainDropLines: {
    paddingHorizontal: c.spacing.sm + StyleSheet.hairlineWidth,
    paddingTop: c.spacing.xs + StyleSheet.hairlineWidth,
  },
  document: {
    padding: c.spacing.xs, backgroundColor: c.inset, borderColor: c.controlBorder,
    borderWidth: StyleSheet.hairlineWidth, borderRadius: c.radius.sm,
  },
  caretActions: { flexDirection: 'row', alignItems: 'center', gap: c.spacing.xs, paddingLeft: c.spacing.xs, paddingVertical: 6,
    borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.borderMuted, marginBottom: c.spacing.xs },
  jump: { minHeight: 36, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 4,
    borderRadius: c.radius.sm, borderWidth: 1, borderColor: c.accentBorder, backgroundColor: c.accentMuted },
  jumpPressed: { backgroundColor: c.accentPressed },
  jumpText: { ...c.typography.footnote, color: c.accent, fontWeight: '700' },
  line: { width: '100%', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', rowGap: 3, minHeight: patternLineHeight },
  emptyLine: { justifyContent: 'center' },
  blankCaret: { width: 2, height: 18, borderRadius: 1, backgroundColor: c.accent },
  text: { ...c.typography.body, color: c.text, lineHeight: patternLineHeight },
  glyph: { ...c.typography.body, color: c.text, lineHeight: patternLineHeight, flexShrink: 0 },
  inlineSlot: { maxWidth: '100%', flexGrow: 0, flexShrink: 1 },
  inlineSlotFill: { flexGrow: 1 },
  measureBox: { position: 'absolute', top: 0, left: 0, width: 0, height: 0, overflow: 'hidden' },
  measureRow: { width: 4000, flexDirection: 'row', alignItems: 'flex-start' },
  inlineInput: { alignSelf: 'stretch', padding: 0, paddingTop: 0, margin: 0, borderWidth: 0,
    textAlignVertical: 'top', backgroundColor: 'transparent' },
  card: {
    minHeight: 34, maxWidth: '100%', flexShrink: 0, flexDirection: 'row', alignItems: 'center', marginVertical: 2,
    borderRadius: c.radius.sm, borderWidth: 1,
  },
  // 卡片左右留一點空隙，前後的文字不會跟卡片黏在一起、看起來像被卡片蓋住
  documentCard: { marginHorizontal: cardGap },
  cardBody: { minHeight: 34, paddingHorizontal: 7, flexDirection: 'row', gap: 3, alignItems: 'center' },
  previewLine: { columnGap: 3 },
  previewCard: { minHeight: 28, paddingHorizontal: 6, gap: 4 },
  previewText: { flexShrink: 1, maxWidth: '100%' },
  movingCard: { opacity: 0.48 },
  cardNumber: { ...c.typography.caption, fontWeight: '700', fontVariant: ['tabular-nums'] },
  remove: { width: 22, minHeight: 34, alignItems: 'center', justifyContent: 'center' },
  caret: { position: 'absolute', top: 4, bottom: 4, width: 2, borderRadius: 1 },
  // 游標畫在卡片和文字之間的空隙裡，不壓到旁邊的字
  leadingCaret: { left: -cardGap },
  trailingCaret: { right: -cardGap },
  tail: { minHeight: 34, flexGrow: 1 },
});
