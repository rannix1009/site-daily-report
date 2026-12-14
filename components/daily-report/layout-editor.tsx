import { Ionicons } from '@expo/vector-icons';
import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, TextInput, useWindowDimensions, View } from 'react-native';
import { AppTheme as c, colorWithAlpha } from '@/constants/app-theme';
import { findLayoutInsertSlot, type LayoutInsertSlot, type LayoutPoint, type LayoutRect } from '@/lib/daily-report/layout';
import { createSection, type ReportSection, type ReportTemplate } from '@/lib/daily-report/model';
import { generateDailyReportBlocks } from '@/lib/daily-report/output';
import { BUILTIN_TEMPLATES, createPresetSection, SECTION_PRESETS } from '@/lib/daily-report/templates';
import { measureDragView, ReportDragTarget, type ReportDrag } from './drag-target';
import { previewFromTemplate } from './preview';
import { SortableList } from './sortable-list';
import { SortableScrollView } from './sortable-scroll';
import { Heading, IconAction, styles, type Confirm } from './ui';

const PALETTE_LABELS = { ...SECTION_PRESETS, fixedText: '固定文字', lineBreak: '空行' };
type PaletteItem = keyof typeof PALETTE_LABELS;
const COLORS: Record<PaletteItem, string> = {
  project: c.tagPalette[7], weather: c.tagPalette[2], management: c.tagPalette[8],
  crew: c.tagPalette[5], work: c.tagPalette[1], progress: c.tagPalette[6],
  schedule: c.tagPalette[11], completed: c.tagPalette[4], equipment: c.tagPalette[10],
  materials: c.tagPalette[3], tasks: c.tagPalette[9], issues: c.tagPalette[0],
  notes: c.textDim, blank: c.text,
  fixedText: c.accentSoft, lineBreak: c.tagPalette[10],
};

const PALETTE = Object.entries(PALETTE_LABELS).map(([id, label]) => ({ id: id as PaletteItem, label }));
const PRESETS = PALETTE.filter(item => item.id !== 'fixedText' && item.id !== 'lineBreak');
const BUILTIN_PRESETS = new Map(BUILTIN_TEMPLATES.flatMap(template =>
  template.sections.map(section => [section.id, section.preset] as const)));

function sectionColor(section: ReportSection) {
  const preset = section.preset ?? BUILTIN_PRESETS.get(section.id) ?? PRESETS.find(item => item.label === section.title)?.id;
  return preset && Object.hasOwn(COLORS, preset) ? COLORS[preset as PaletteItem] : c.accent;
}

type Hover = { preset: PaletteItem; point: LayoutPoint; frame?: LayoutRect; target?: LayoutInsertSlot };
type DropGeometry = { frame?: LayoutRect; viewport?: LayoutRect; canvas?: LayoutRect; slots: LayoutInsertSlot[] };
type DragSession = { preset: PaletteItem; point: LayoutPoint; geometry: Promise<DropGeometry>; measured?: DropGeometry; dropping: boolean };

function dropSlot(point: LayoutPoint, geometry: DropGeometry | undefined) {
  if (geometry?.canvas && geometry.viewport) return findLayoutInsertSlot(point, geometry.canvas, geometry.viewport, geometry.slots);
}

type DragActions = {
  start: (preset: PaletteItem, point: LayoutPoint) => void;
  update: (preset: PaletteItem, point: LayoutPoint) => void;
  end: (preset: PaletteItem, point: LayoutPoint) => void;
  cancel: (preset: PaletteItem) => void;
};

function PaletteOption({ preset, label, add, drag }: {
  preset: PaletteItem; label: string; add: (preset: PaletteItem) => void; drag: DragActions;
}) {
  const color = COLORS[preset];
  return <ReportDragTarget accessibilityLabel={'加入' + label} accessibilityHint="長按可拖到預覽"
    onPress={() => add(preset)} webTouchAction="pan-y"
    drag={{ start: point => drag.start(preset, point), update: point => drag.update(preset, point),
      drop: point => drag.end(preset, point), cancel: () => drag.cancel(preset) }}
    style={[local.chip, { borderColor: color, backgroundColor: colorWithAlpha(color, .17) }]}>
    <View style={[local.dot, { backgroundColor: color }]} />
    <Text style={[local.chipLabel, local.paletteLabel]} numberOfLines={2}>{label}</Text>
  </ReportDragTarget>;
}

export function TemplateLayoutEditor({ template, change, open, confirm }: {
  template: ReportTemplate; change: (template: ReportTemplate) => void; open: (id: string) => void; confirm: Confirm;
}) {
  const [paletteOpen, setPaletteOpen] = useState(true);
  const [nameOpen, setNameOpen] = useState(false);
  const [focusTextId, setFocusTextId] = useState<string>();
  const [hover, setHover] = useState<Hover>();
  const { height } = useWindowDimensions();
  const frame = useRef<View>(null);
  const viewport = useRef<View>(null);
  const canvas = useRef<View>(null);
  const slots = useRef(new Map<string | null, View>());
  const currentDrag = useRef<DragSession | null>(null);
  const sample = useMemo(() => new Map(generateDailyReportBlocks(previewFromTemplate(template)).map(block => [block.id, block])), [template]);

  const insert = useCallback((preset: PaletteItem, beforeId: string | null) => {
    const section: ReportSection = preset === 'fixedText'
      ? { ...createSection(PALETTE_LABELS.fixedText), layout: { kind: 'text', text: '' } }
      : preset === 'lineBreak'
        ? { ...createSection(PALETTE_LABELS.lineBreak), layout: { kind: 'lineBreak' } }
        : createPresetSection(preset);
    const at = beforeId === null ? -1 : template.sections.findIndex(item => item.id === beforeId);
    const sections = [...template.sections];
    sections.splice(at < 0 ? sections.length : at, 0, section);
    if (preset === 'fixedText') setFocusTextId(section.id);
    change({ ...template, sections });
  }, [template, change]);

  const refresh = useCallback((session: DragSession) => {
    setHover({
      preset: session.preset, point: session.point, frame: session.measured?.frame,
      target: dropSlot(session.point, session.measured),
    });
  }, []);
  const start = useCallback((preset: PaletteItem, point: LayoutPoint) => {
    if (currentDrag.current) return;
    const geometry = Promise.all([
      measureDragView(frame.current), measureDragView(viewport.current), measureDragView(canvas.current),
      Promise.all([...slots.current].map(async ([beforeId, view]) => {
        const rect = await measureDragView(view);
        return rect && { ...rect, beforeId };
      })),
    ]).then(([frame, viewport, canvas, positions]) => ({ frame, viewport, canvas, slots: positions.filter(position => position !== undefined) }));
    const session = { preset, point, geometry, dropping: false };
    currentDrag.current = session;
    refresh(session);
    void geometry.then(measured => {
      if (currentDrag.current !== session) return;
      currentDrag.current.measured = measured;
      refresh(currentDrag.current);
    });
  }, [refresh]);
  const update = useCallback((preset: PaletteItem, point: LayoutPoint) => {
    const session = currentDrag.current;
    if (session?.preset !== preset) return;
    session.point = point;
    refresh(session);
  }, [refresh]);
  const cancel = useCallback((preset: PaletteItem) => {
    if (currentDrag.current?.preset !== preset || currentDrag.current.dropping) return;
    currentDrag.current = null;
    setHover(undefined);
  }, []);
  const end = useCallback((preset: PaletteItem, point: LayoutPoint) => {
    const session = currentDrag.current;
    if (session?.preset !== preset) return;
    session.dropping = true;
    void session.geometry.then(geometry => {
      if (currentDrag.current !== session) return;
      const target = dropSlot(point, geometry);
      currentDrag.current = null;
      setHover(undefined);
      if (target) insert(preset, target.beforeId);
    });
  }, [insert]);
  const add = (preset: PaletteItem) => {
    if (currentDrag.current) return;
    insert(preset, null);
  };

  function insertionGap(beforeId: string | null) {
    const targetColor = hover?.target?.beforeId === beforeId && hover ? COLORS[hover.preset] : undefined;
    return <View ref={view => { if (view) slots.current.set(beforeId, view); else slots.current.delete(beforeId); }}
      collapsable={false} pointerEvents="none"
      style={[local.slot, !template.sections.length && local.emptySlot]}>
      {targetColor && <View style={[local.dropLine, { backgroundColor: targetColor }]} />}
    </View>;
  }

  function renderSection(section: ReportSection, _index: number, handle: ReactNode, drag: ReportDrag | undefined) {
    const layout = section.layout;
    const label = section.title || '未命名區塊';
    const color = layout ? COLORS[layout.kind === 'text' ? 'fixedText' : 'lineBreak'] : sectionColor(section);
    const block = sample.get(section.id);
    const tools = <>
      {handle}
      <IconAction icon="trash-outline" label={'刪除' + label} danger onPress={() => confirm({
        title: '刪除「' + label + '」？', action: '刪除',
        confirm: () => change({ ...template, sections: template.sections.filter(item => item.id !== section.id) }),
      })} />
    </>;
    return <>
      {insertionGap(section.id)}
      <View style={[local.block, { borderColor: color }]}>
        {layout?.kind === 'text'
          ? <TextInput accessibilityLabel="固定文字" value={layout.text}
            autoFocus={focusTextId === section.id} onFocus={() => setFocusTextId(undefined)}
            onChangeText={text => change({ ...template, sections: template.sections.map(item => item.id === section.id
              ? { ...item, layout: { kind: 'text', text } } : item) })}
            placeholder="輸入固定文字" placeholderTextColor={c.textDim}
            multiline style={local.textEditor} />
          : layout?.kind === 'lineBreak' ? <View style={local.blockContent}>
            <Text style={local.output}>空行</Text>
          </View> : <ReportDragTarget accessibilityLabel={'編輯區塊 ' + label}
          accessibilityHint={drag ? '點一下編輯，或長按拖曳排序' : undefined}
          onPress={() => open(section.id)} style={local.blockContent} drag={drag} webTouchAction="pan-y">
          {block
            ? <Text style={local.output}>{block.text}</Text>
            : <Text style={styles.hint}>{section.visible ? '還沒有可輸出的欄位，點一下編輯。' : '此區塊已隱藏，點一下編輯。'}</Text>}
        </ReportDragTarget>}
        <View pointerEvents="box-none" style={local.blockTools}>{tools}</View>
      </View>
    </>;
  }

  const ghostFrame = hover?.frame;
  return <View ref={frame} collapsable={false} style={styles.scroll}>
    <View style={local.nameBar}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: nameOpen }}
        accessibilityLabel={nameOpen ? '收起模板名稱' : '展開模板名稱'}
        onPress={() => setNameOpen(opened => !opened)} style={local.paletteHeading}>
        <Heading>模板名稱</Heading>
        {!nameOpen && <Text numberOfLines={1} style={local.nameValue}>{template.name || '未命名模板'}</Text>}
        <Ionicons name={nameOpen ? 'chevron-up' : 'chevron-down'} color={c.textSecondary} size={17} />
      </Pressable>
      {nameOpen && <TextInput accessibilityLabel="模板名稱" value={template.name}
        placeholder="輸入模板名稱" placeholderTextColor={c.textDim}
        onChangeText={name => change({ ...template, name })} style={styles.input} />}
    </View>
    <View style={local.palette}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: paletteOpen }}
        onPress={() => setPaletteOpen(!paletteOpen)} style={local.paletteHeading}>
        <Heading>區塊庫</Heading>
        <Ionicons name={paletteOpen ? 'chevron-up' : 'chevron-down'} color={c.textSecondary} size={17} />
      </Pressable>
      {paletteOpen &&
        <SortableScrollView coordinateNativePan nestedScrollEnabled keyboardShouldPersistTaps="handled"
          style={[local.paletteScroll, { maxHeight: Math.min(244, Math.round(height * .34)) }]}
          contentContainerStyle={local.paletteItems}>
          {PALETTE.map(({ id, label }) => <PaletteOption key={id} preset={id} label={label} add={add}
            drag={{ start, update, end, cancel }} />)}
        </SortableScrollView>
      }
    </View>
    <View ref={viewport} collapsable={false} style={styles.scroll}>
      <SortableScrollView bottomOffset={60} style={styles.scroll} contentContainerStyle={local.previewContent}>
        <Heading>文字預覽</Heading>
        <View ref={canvas} collapsable={false} style={local.canvas}>
          <SortableList items={template.sections} itemType="區塊" label={section => section.title}
            change={sections => change({ ...template, sections })} render={renderSection} />
          {insertionGap(null)}
        </View>
      </SortableScrollView>
    </View>
    {hover && ghostFrame && <View pointerEvents="none" style={[
      local.ghost, { borderColor: COLORS[hover.preset], left: Math.max(4, Math.min(ghostFrame.width - 138, hover.point.x - ghostFrame.x - 64)),
        top: Math.max(0, hover.point.y - ghostFrame.y - 40) },
    ]}>
      <View style={[local.dot, { backgroundColor: COLORS[hover.preset] }]} />
      <Text style={local.chipLabel}>{PALETTE_LABELS[hover.preset]}</Text>
    </View>}
  </View>;
}

const local = StyleSheet.create({
  nameBar: { paddingHorizontal: c.spacing.sm, paddingBottom: c.spacing.xxs,
    backgroundColor: c.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  nameValue: { ...c.typography.subheadline, color: c.textSecondary, flex: 1, minWidth: 0 },
  palette: { paddingHorizontal: c.spacing.sm, paddingBottom: c.spacing.xs, gap: c.spacing.xxs,
    backgroundColor: c.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.border },
  paletteHeading: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: c.spacing.xs },
  paletteScroll: { flexGrow: 0 },
  paletteItems: { flexDirection: 'row', flexWrap: 'wrap', gap: c.spacing.xxs, paddingVertical: c.spacing.xxs },
  chip: { width: '23.8%', minHeight: 44, paddingHorizontal: c.spacing.xxs, flexDirection: 'row', gap: 5, alignItems: 'center',
    borderRadius: c.radius.sm, borderWidth: 1 },
  chipLabel: { ...c.typography.footnote, color: c.text, fontWeight: '600' },
  paletteLabel: { flexShrink: 1 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  previewContent: { flexGrow: 1, padding: c.spacing.sm },
  canvas: { flexGrow: 1, paddingBottom: c.spacing.xs },
  slot: { minHeight: c.spacing.xs, justifyContent: 'center' },
  emptySlot: { flexGrow: 1, minHeight: 64 },
  dropLine: { height: 3, borderRadius: 2 },
  block: { flexDirection: 'row', alignItems: 'flex-start',
    backgroundColor: c.card, borderWidth: 1, borderRadius: c.radius.sm },
  blockContent: { flex: 1, minWidth: 0, minHeight: 44, justifyContent: 'center',
    paddingHorizontal: c.spacing.sm, paddingVertical: c.spacing.xs, borderRadius: c.radius.sm },
  blockTools: { flexDirection: 'row', flexShrink: 0 },
  output: { ...c.typography.body, color: c.textSecondary, fontVariant: ['tabular-nums'] },
  textEditor: { ...c.typography.body, color: c.text, flex: 1, minWidth: 0, minHeight: 44,
    paddingHorizontal: c.spacing.sm, paddingVertical: c.spacing.xs, textAlignVertical: 'center' },
  ghost: { position: 'absolute', zIndex: 10, elevation: 8, flexDirection: 'row', alignItems: 'center',
    gap: 6, padding: c.spacing.xs, borderWidth: 1, borderRadius: c.radius.sm, backgroundColor: c.elevated },
});
