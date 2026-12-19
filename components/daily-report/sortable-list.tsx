import { Ionicons } from '@expo/vector-icons';
import { useCallback, useRef, useState, type ReactNode } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { AppButton } from '@/components/ui/app-button';
import { AppTheme as c } from '@/constants/app-theme';
import { moveReportItem } from '@/lib/daily-report/model';
import { findPresetDropPosition, type DragRowPosition } from '@/lib/sitePresetOrder';
import { DRAG_HOLD_MS, ReportDragGrip, type ReportDrag } from './drag-target';
import { Heading, Hint, styles } from './ui';

type Item = { id: string };
type Drag = { id: string; index: number; target: number; startY: number; delta: number };

export function SortableList<T extends Item>({ items, change, render, label, itemType }: {
  items: T[]; change: (items: T[]) => void;
  render: (item: T, index: number, handle: ReactNode, drag: ReportDrag | undefined) => ReactNode; label: (item: T) => string;
  itemType: '區塊' | '欄位';
}) {
  const [active, setActive] = useState<Drag | null>(null);
  const [movingId, setMovingId] = useState<string>();
  const drag = useRef<Drag | null>(null);
  const positions = useRef(new Map<string, DragRowPosition>());
  const drop = useCallback((index: number, delta: number) => {
    const layouts = items.map(item => positions.current.get(item.id));
    return findPresetDropPosition(index, items.length, delta, 65, layouts.every(layout => layout !== undefined) ? layouts : undefined).index;
  }, [items]);
  const start = useCallback((id: string, startY: number) => {
    const index = items.findIndex(item => item.id === id);
    if (index < 0 || drag.current) return;
    drag.current = { id, index, target: index, startY, delta: 0 };
    setActive(drag.current);
  }, [items]);
  const update = useCallback((id: string, y: number) => {
    if (drag.current?.id !== id) return;
    const delta = y - drag.current.startY;
    drag.current = { ...drag.current, delta, target: drop(drag.current.index, delta) };
    setActive(drag.current);
  }, [drop]);
  const cancel = useCallback((id: string) => {
    if (drag.current?.id !== id) return;
    drag.current = null;
    setActive(null);
  }, []);
  const end = useCallback((id: string, y: number) => {
    if (drag.current?.id !== id) return;
    const { index, startY } = drag.current;
    const target = drop(index, y - startY);
    cancel(id);
    if (items[index]?.id === id && target !== index) change(moveReportItem(items, index, target - index));
  }, [cancel, change, drop, items]);

  const movingIndex = items.findIndex(item => item.id === movingId);
  const moving = items[movingIndex];
  const close = () => setMovingId(undefined);
  const selectPosition = (position: number) => {
    close();
    const reordered = moveReportItem(items, movingIndex, position - movingIndex);
    if (reordered !== items) change(reordered);
  };

  return <View>{items.map((item, index) => {
    const dragActions: ReportDrag | undefined = items.length > 1 ? {
      start: point => start(item.id, point.y),
      update: point => update(item.id, point.y),
      drop: point => end(item.id, point.y),
      cancel: () => cancel(item.id),
    } : undefined;
    const handle = dragActions && <ReportDragGrip drag={dragActions} holdDuration={DRAG_HOLD_MS} style={local.handle}
      accessibilityLabel={'移動' + label(item)} accessibilityHint="點一下選位置，或按住拖曳排序"
      onPress={() => setMovingId(item.id)}
      accessibilityActions={[{ name: 'decrement', label: '上移' }, { name: 'increment', label: '下移' }]}
      onAccessibilityAction={event => {
        const action = event.nativeEvent.actionName;
        if (action !== 'decrement' && action !== 'increment') return;
        const reordered = moveReportItem(items, index, action === 'decrement' ? -1 : 1);
        if (reordered !== items) change(reordered);
      }}>
      <Ionicons name="reorder-three-outline" size={24} color={c.textMuted} />
    </ReportDragGrip>;
    return <View key={item.id} onLayout={event => {
      const { y, height } = event.nativeEvent.layout;
      positions.current.set(item.id, { y, height });
    }} style={[
      local.row,
      active?.target === index && active.id !== item.id && local.target,
      active?.id === item.id && [local.drag, { transform: [{ translateY: active.delta }] }],
    ]}>
      {render(item, index, handle, dragActions)}
    </View>;
  })}
    <Modal visible={!!moving} transparent animationType="fade" onRequestClose={close}>
      {moving && <View style={styles.scrim}>
        <View accessibilityViewIsModal style={styles.dialog}>
          <Heading>移動{itemType}</Heading>
          <Hint>{label(moving)}</Hint>
          <AppButton title="移到最上方" variant="secondary" disabled={movingIndex <= 0} onPress={() => selectPosition(0)} />
          <AppButton title="往上移一格" variant="secondary" disabled={movingIndex <= 0} onPress={() => selectPosition(movingIndex - 1)} />
          <AppButton title="往下移一格" variant="secondary" disabled={movingIndex >= items.length - 1} onPress={() => selectPosition(movingIndex + 1)} />
          <AppButton title="移到最下方" variant="secondary" disabled={movingIndex >= items.length - 1} onPress={() => selectPosition(items.length - 1)} />
          <AppButton title="取消" variant="plain" onPress={close} />
        </View>
      </View>}
    </Modal>
  </View>;
}

const local = StyleSheet.create({
  row: { backgroundColor: c.card, borderRadius: c.radius.sm },
  target: { backgroundColor: c.accentMuted },
  drag: { zIndex: 3, elevation: 3, opacity: 0.93, backgroundColor: c.elevated },
  handle: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
});
