/* global __dirname */
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { test } = require('node:test');
const { runInNewContext } = require('node:vm');
const ts = require('typescript');

const { outputText } = ts.transpileModule(
  readFileSync(join(__dirname, '../components/daily-report/drag-target.tsx'), 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
);

function gesture() {
  const options = {};
  const chain = { options };
  for (const name of ['maxPointers', 'shouldCancelWhenOutside', 'runOnJS', 'activateAfterLongPress',
    'blocksExternalGesture', 'activeOffsetY', 'maxDuration', 'maxDistance',
    'onStart', 'onUpdate', 'onEnd', 'onFinalize']) {
    chain[name] = (...args) => {
      options[name] = args;
      return chain;
    };
  }
  return chain;
}

function mountIosTarget() {
  const events = [];
  const scroll = { gesture: {}, setDragging: locked => events.push(['scroll', locked]) };
  const pan = gesture();
  const tap = gesture();
  const jsx = (type, props) => ({ type, props });
  let now = 0;
  let cleanup;
  const imports = {
    'expo-haptics': { selectionAsync: async () => { events.push('haptic'); } },
    react: {
      useContext: () => scroll,
      useRef: value => ({ current: value }),
      useMemo: create => create(),
      useLayoutEffect: effect => effect(),
      useEffect: effect => { cleanup = effect(); },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { OS: 'ios' }, View: 'View', Pressable: 'Pressable' },
    'react-native-gesture-handler': {
      Gesture: { Pan: () => pan, Tap: () => tap, Exclusive: (...members) => members },
      GestureDetector: 'GestureDetector',
    },
    './sortable-scroll': { SortableScrollGesture: {} },
  };
  const exports = {};
  runInNewContext(outputText, { exports, require: id => imports[id], Date: { now: () => now } });
  const props = {
    onPress: () => events.push('press'),
    drag: {
      start: point => events.push(['start', point.y]),
      update: point => events.push(['move', point.y]),
      drop: point => events.push(['drop', point.y]),
      cancel: () => events.push('finish'),
    },
  };
  return {
    pan: pan.options, tap: tap.options, scroll, events,
    mounted: exports.ReportDragTarget(props),
    grip: () => {
      const { type, props: gripProps } = exports.ReportDragGrip(props);
      return type(gripProps).props;
    },
    wait: milliseconds => { now += milliseconds; },
    unmount: () => cleanup?.(),
  };
}

test('iOS 區塊庫長按後能拖曳到預覽', () => {
  const { pan, tap, scroll, events, mounted } = mountIosTarget();
  assert.ok(pan.activateAfterLongPress[0] > 0);
  assert.equal(pan.activeOffsetY, undefined);
  assert.equal(pan.blocksExternalGesture[0], scroll.gesture);
  assert.equal(mounted.props.children.type, 'View');
  assert.equal(mounted.props.gesture.length, 2);

  tap.onEnd[0](null, true);
  pan.onStart[0]({ absoluteX: 80, absoluteY: 200 });
  pan.onUpdate[0]({ absoluteX: 85, absoluteY: 285 });
  pan.onEnd[0]({ absoluteX: 85, absoluteY: 285 }, true);
  pan.onFinalize[0]();
  assert.deepEqual(events, [
    'press', ['scroll', true], ['start', 200], 'haptic', ['move', 285], ['drop', 285], 'finish', ['scroll', false],
  ]);
});

test('iOS 日報拖曳被取消時恢復捲動且不提交排序', () => {
  const { pan, events } = mountIosTarget();
  pan.onStart[0]({ absoluteX: 80, absoluteY: 200 });
  pan.onEnd[0]({ absoluteX: 85, absoluteY: 285 }, false);
  pan.onFinalize[0]();
  assert.deepEqual(events, [['scroll', true], ['start', 200], 'haptic', 'finish', ['scroll', false]]);
});

function touch(pageY, numberOfFingers = 1) {
  return { nativeEvent: { pageX: 80, pageY, touches: Array(numberOfFingers).fill({}) } };
}

test('iOS 排序把手按下立即鎖住捲動，長按拖移後依放手座標排序', () => {
  const { grip, events, wait } = mountIosTarget();
  const props = grip();
  assert.equal(props.onStartShouldSetResponder(), true);
  assert.equal(props.onResponderTerminationRequest(), false);
  props.onResponderGrant(touch(200));
  props.onResponderMove(touch(203));
  assert.deepEqual(events, [['scroll', true], ['start', 200]]);
  wait(450);
  props.onResponderMove(touch(277));
  props.onResponderRelease(touch(284, 0));
  assert.deepEqual(events, [
    ['scroll', true], ['start', 200], 'haptic', ['move', 277], ['drop', 284], 'finish', ['scroll', false],
  ]);
});

test('排序把手輕點開啟移動選單，按住不動只恢復捲動', () => {
  const { grip, events, wait } = mountIosTarget();
  const props = grip();
  props.onResponderGrant(touch(200));
  wait(100);
  props.onResponderRelease(touch(201, 0));
  props.onResponderGrant(touch(200));
  wait(500);
  props.onResponderRelease(touch(200, 0));
  assert.deepEqual(events, [
    ['scroll', true], ['start', 200], 'finish', ['scroll', false], 'press',
    ['scroll', true], ['start', 200], 'finish', ['scroll', false],
  ]);
});

test('排序把手觸控中斷、多指或離開頁面皆解除捲動鎖定', () => {
  const { grip, events, unmount } = mountIosTarget();
  const props = grip();
  props.onResponderGrant(touch(200));
  props.onResponderTerminate();
  props.onResponderRelease(touch(285, 0));
  props.onResponderGrant(touch(200));
  props.onResponderMove(touch(201, 2));
  props.onResponderRelease(touch(285, 0));
  props.onResponderGrant(touch(200));
  unmount();
  assert.deepEqual(events, [
    ['scroll', true], ['start', 200], 'finish', ['scroll', false],
    ['scroll', true], ['start', 200], 'finish', ['scroll', false],
    ['scroll', true], ['start', 200], ['scroll', false],
  ]);
});
