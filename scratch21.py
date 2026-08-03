import os

path = 'c:/Users/USER/site-daily-report/components/site/ReportDateStrip.tsx'
with open(path, 'r', encoding='utf-8') as f:
    code = f.read()

# 1. Add PanResponder to react-native imports
if 'PanResponder' not in code:
    code = code.replace('  View,\n} from \\'react-native\\';', '  View,\n  PanResponder,\n} from \\'react-native\\';')

# 2. Add panResponder logic inside ReportDateStripInner
old_inner_start = '''  const shiftWeek = useCallback((dir: -1 | 1) => {
    setCurrentMonday((prev) => addDays(prev, dir * 7));
  }, []);

  const handleCalendarSelect = useCallback('''

new_inner_start = '''  const shiftWeek = useCallback((dir: -1 | 1) => {
    setCurrentMonday((prev) => addDays(prev, dir * 7));
  }, []);

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (evt, gestureState) => {
          return Math.abs(gestureState.dx) > 20;
        },
        onPanResponderRelease: (evt, gestureState) => {
          if (gestureState.dx > 50) {
            shiftWeek(-1);
          } else if (gestureState.dx < -50) {
            shiftWeek(1);
          }
        },
      }),
    [shiftWeek]
  );

  const handleCalendarSelect = useCallback('''
code = code.replace(old_inner_start, new_inner_start)

# 3. Attach panHandlers to weekRow
old_weekRow = '''<View style={styles.weekRow}>'''
new_weekRow = '''<View style={styles.weekRow} {...panResponder.panHandlers}>'''
code = code.replace(old_weekRow, new_weekRow)

with open(path, 'w', encoding='utf-8') as f:
    f.write(code)

