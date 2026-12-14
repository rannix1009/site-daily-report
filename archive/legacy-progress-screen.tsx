import { useLocalToday } from '@/hooks/use-local-today';
import { useInputBottomPadding } from '@/hooks/use-input-bottom-padding';
import { ProgressTemplatePicker } from '@/components/ProgressTemplatePicker';
import { GuidedProgressReport, ReportAction, ReportFooter, ReportPreview, ReportBackBar, ReportOptions, type ReportPage } from '@/components/GuidedProgressReport';
import { starter, formatGuide, guideFromAi, type Guide, type GuideTemplate, type GuideValues } from '@/lib/progressGuide';
import { readProgressSnapshot } from '@/lib/progressStorage';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import { useGlobalContext } from '@/app/context/GlobalContext';
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { FastInputPanel } from '@/components/FastInputPanel';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import { ReportDateStrip } from '@/components/site/ReportDateStrip';
import {
  IosNavBar,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppTheme, AppThemeHex, colorWithAlpha } from '@/constants/app-theme';
import { AppSwitch } from '@/components/ui/app-switch';
import { WHISPER_PROMPT_VOCABULARY } from '@/constants/vocabulary';
import { ensureAiConfigured, isAiConfigured, fetchAiChat } from '@/lib/aiProxy';
import { transcribeAiAudioFile } from '@/lib/aiTranscription';
import { getLocalDateString } from '@/lib/dateUtils';
import { SitePresetCategory, loadSitePresets, saveSitePresets } from '@/lib/sitePresets';
import Slider from '@react-native-community/slider';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  ActionSheetIOS,
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  LayoutAnimation,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import { WebView } from 'react-native-webview';

export type FieldType = 'text' | 'number' | 'date' | 'progress';

export type DynamicField = {
  id: string;
  label: string;
  type: FieldType;
  value: string;
};

export type WorkItem = {
  id: string;
  name: string;
  fields: DynamicField[];
};

export type ReportBuilderSectionKind =
  | 'basic'
  | 'manpower'
  | 'workItems'
  | 'completed'
  | 'todo'
  | 'notes'
  | 'custom';

export type ReportBuilderLayout = 'multiline' | 'singleLine';

export type ReportBuilderSection = {
  id: string;
  kind: ReportBuilderSectionKind;
  title: string;
  enabled: boolean;
  fields: string[];
  layout: ReportBuilderLayout;
  customText?: string;
};

export type ReportTemplate = {
  id: string;
  name: string;
  content: string;
  itemFormat: string;
  guide?: Guide;
  builderSections?: ReportBuilderSection[];
  formatMode?: 'builder' | 'advanced';
};

type ReportMode = 'company' | 'site';

type AiReportField = {
  label?: unknown;
  type?: unknown;
  value?: unknown;
};

type AiReportItem = {
  name?: unknown;
  fields?: unknown;
};

type AiReportResult = {
  reportTitle?: unknown;
  weather?: unknown;
  managerCount?: unknown;
  managerNames?: unknown;
  actualWorkerCount?: unknown;
  extraAttendees?: unknown;
  notes?: unknown;
  todoItems?: unknown;
  workItems?: unknown;
  completedWorkItems?: unknown;
};

type AiFormatSection = {
  kind?: unknown;
  title?: unknown;
  fields?: unknown;
  layout?: unknown;
};

type AiFormatResult = {
  mode?: unknown;
  sections?: unknown;
};

const BUILDER_SECTION_KINDS: ReportBuilderSectionKind[] = [
  'basic',
  'manpower',
  'workItems',
  'completed',
  'todo',
  'notes',
  'custom',
];

const SITE_BUILDER_SECTIONS: ReportBuilderSection[] = [
  {
    id: 'basic',
    kind: 'basic',
    title: '基本資料',
    enabled: true,
    fields: ['reportTitle', 'date', 'weather'],
    layout: 'singleLine',
  },
  {
    id: 'manpower',
    kind: 'manpower',
    title: '出工人數',
    enabled: true,
    fields: ['managerCount', 'actualWorkerCount'],
    layout: 'multiline',
  },
  {
    id: 'workItems',
    kind: 'workItems',
    title: '工項',
    enabled: true,
    fields: ['sequence', 'name', 'field:出工人數'],
    layout: 'multiline',
  },
  {
    id: 'completed',
    kind: 'completed',
    title: '目前已完成工作',
    enabled: true,
    fields: ['sequence', 'name'],
    layout: 'multiline',
  },
  {
    id: 'todo',
    kind: 'todo',
    title: '待辦事項',
    enabled: true,
    fields: [],
    layout: 'multiline',
  },
  {
    id: 'notes',
    kind: 'notes',
    title: '備註',
    enabled: false,
    fields: [],
    layout: 'multiline',
  },
];

const COMPANY_BUILDER_SECTIONS: ReportBuilderSection[] = [
  {
    id: 'basic',
    kind: 'basic',
    title: '基本資料',
    enabled: true,
    fields: ['date', 'weather', 'reportTitle'],
    layout: 'singleLine',
  },
  {
    id: 'manpower',
    kind: 'manpower',
    title: '人數統計',
    enabled: true,
    fields: ['managerCount', 'managerNames', 'actualWorkerCount', 'extraAttendees'],
    layout: 'multiline',
  },
  {
    id: 'workItems',
    kind: 'workItems',
    title: '今日工作分配',
    enabled: true,
    fields: ['sequence', 'name'],
    layout: 'multiline',
  },
  {
    id: 'completed',
    kind: 'completed',
    title: '前日已完成工作',
    enabled: true,
    fields: ['sequence', 'name'],
    layout: 'multiline',
  },
  {
    id: 'notes',
    kind: 'notes',
    title: '備註',
    enabled: true,
    fields: [],
    layout: 'multiline',
  },
  {
    id: 'todo',
    kind: 'todo',
    title: '待辦事項',
    enabled: true,
    fields: [],
    layout: 'multiline',
  },
];

const cloneBuilderSections = (sections: ReportBuilderSection[]) =>
  sections.map((section) => ({ ...section, fields: [...section.fields] }));

const createBuilderSectionsForMode = (mode: ReportMode) =>
  cloneBuilderSections(mode === 'company' ? COMPANY_BUILDER_SECTIONS : SITE_BUILDER_SECTIONS);

const getReportModeFromTemplate = (template: Pick<ReportTemplate, 'id'> | null): ReportMode =>
  template?.id === 'company_group' || template?.id === 'legacy_company_group' ? 'company' : 'site';

const formatRocReportDate = (date: Date, padded: boolean) => {
  const year = date.getFullYear() - 1911;
  const month = padded ? String(date.getMonth() + 1).padStart(2, '0') : String(date.getMonth() + 1);
  const day = padded ? String(date.getDate()).padStart(2, '0') : String(date.getDate());
  const weekday = ['日', '一', '二', '三', '四', '五', '六'][date.getDay()];
  return `${year}/${month}/${day}（${weekday}）`;
};

const normalizeBuilderSections = (value: unknown): ReportBuilderSection[] | undefined => {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  const normalized = value
    .filter((section: any) => section && BUILDER_SECTION_KINDS.includes(section.kind))
    .map((section: any, index) => ({
      id: String(section.id || `section_${index}_${Date.now().toString(36)}`),
      kind: section.kind as ReportBuilderSectionKind,
      title: String(section.title || '未命名區塊'),
      enabled: section.enabled !== false,
      fields: Array.isArray(section.fields) ? section.fields.map(String) : [],
      layout: section.layout === 'singleLine' ? 'singleLine' as const : 'multiline' as const,
      customText: section.customText != null ? String(section.customText) : undefined,
    }));
  return normalized.length > 0 ? normalized : undefined;
};

const GUIDED_TEMPLATES = [starter('daily'), starter('toolbox')].map(t => ({ ...t, content: '', itemFormat: '' }));
const STORAGE_KEY = 'dynamicWorkItemsProgress';
const STORAGE_KEY_COMPLETED = 'dynamicCompletedWorkItemsProgress';
const TEMPLATES_KEY = 'reportTemplates';
const TEMPLATE_RESET_BACKUP_KEY = 'reportTemplatesBeforeBuiltInReset';
const ACTIVE_TEMPLATE_KEY = 'activeReportTemplate';
const GLOBAL_DATA_KEY = 'reportGlobalData';

const EDITOR_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
  <style>
    body {
      background-color: ${AppTheme.inset};
      color: ${AppTheme.text};
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      margin: 0;
      padding: 16px;
      font-size: 16px;
      line-height: 1.5;
    }
    #editor {
      min-height: 200px;
      outline: none;
      word-wrap: break-word;
    }
    .var-chip {
      display: inline-block;
      background-color: ${colorWithAlpha(AppTheme.accent, 0.16)};
      color: ${AppTheme.accent};
      border: 1px solid ${colorWithAlpha(AppTheme.accent, 0.4)};
      border-radius: 6px;
      padding: 2px 8px;
      margin: 0 4px;
      font-size: 14px;
      user-select: all;
      -webkit-user-select: all;
      cursor: pointer;
      font-weight: bold;
      vertical-align: middle;
    }
    [contenteditable="false"] {
      user-modify: read-only;
      -webkit-user-modify: read-only;
    }
  </style>
</head>
<body>
  <div id="editor" contenteditable="true" autocorrect="off" autocapitalize="none"></div>
  <script>
    const editor = document.getElementById('editor');

    function sendContent() {
      let result = '';
      const childNodes = editor.childNodes;
      for (let i = 0; i < childNodes.length; i++) {
        const node = childNodes[i];
        if (node.nodeType === Node.TEXT_NODE) {
          result += node.textContent;
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          if (node.classList.contains('var-chip')) {
            result += '{{' + node.getAttribute('data-var') + '}}';
          } else if (node.tagName === 'BR') {
            result += '\\n';
          } else if (node.tagName === 'DIV' || node.tagName === 'P') {
            if (i > 0) result += '\\n';
            result += node.innerText || node.textContent;
          }
        }
      }
      window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'update', content: result }));
    }

    editor.addEventListener('input', sendContent);
    editor.addEventListener('blur', sendContent);

    document.addEventListener('message', function(event) {
      handleMessage(event.data);
    });
    window.addEventListener('message', function(event) {
      handleMessage(event.data);
    });

    function handleMessage(dataStr) {
      try {
        const data = JSON.parse(dataStr);
        if (data.type === 'init') {
          const text = data.content;
          const parts = text.split(/(\\{\\{.*?\\}\\})/g);
          editor.innerHTML = '';
          parts.forEach(part => {
            if (part.startsWith('{{') && part.endsWith('}}')) {
              const varName = part.substring(2, part.length - 2);
              const chip = document.createElement('span');
              chip.className = 'var-chip';
              chip.setAttribute('contenteditable', 'false');
              chip.setAttribute('data-var', varName);
              chip.textContent = varName;
              editor.appendChild(chip);
            } else {
              const lines = part.split('\\n');
              lines.forEach((line, i) => {
                if (i > 0) editor.appendChild(document.createElement('br'));
                if (line) editor.appendChild(document.createTextNode(line));
              });
            }
          });
        } else if (data.type === 'insert') {
          const varName = data.variable;
          const chipHTML = '<span class="var-chip" contenteditable="false" data-var="' + varName + '">' + varName + '</span>&nbsp;';
          
          editor.focus();
          let sel = window.getSelection();
          if (sel.getRangeAt && sel.rangeCount) {
            let range = sel.getRangeAt(0);
            let el = document.createElement('div');
            el.innerHTML = chipHTML;
            let frag = document.createDocumentFragment(), node, lastNode;
            while ( (node = el.firstChild) ) {
              lastNode = frag.appendChild(node);
            }
            range.insertNode(frag);
            if (lastNode) {
              range = range.cloneRange();
              range.setStartAfter(lastNode);
              range.collapse(true);
              sel.removeAllRanges();
              sel.addRange(range);
            }
          }
          sendContent();
        }
      } catch(e) {}
    }
  </script>
</body>
</html>
`;

const DEFAULT_DYNAMIC_FIELDS: Omit<DynamicField, 'id' | 'value'>[] = [
  { label: '出工人數', type: 'number' },
  { label: '預定進度', type: 'date' },
  { label: '實際進度', type: 'date' },
];

const toOptionalText = (value: unknown) => {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const text = String(value).trim();
  return text || undefined;
};

const parseAiJson = (raw: string): AiReportResult => {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  try {
    return JSON.parse(cleaned) as AiReportResult;
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) throw new Error('AI 回傳格式不完整，請再試一次。');
    return JSON.parse(cleaned.slice(start, end + 1)) as AiReportResult;
  }
};

const makeFieldId = () =>
  `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

const moveArrayItem = <T,>(items: T[], from: number, to: number) => {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = [...items];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
};

function DraggableBuilderSectionRow({
  index,
  count,
  onMove,
  onDragActiveChange,
  children,
}: {
  index: number;
  count: number;
  onMove: (from: number, to: number) => void;
  onDragActiveChange: (active: boolean) => void;
  children: React.ReactNode;
}) {
  const translateY = useSharedValue(0);
  const scale = useSharedValue(1);
  const zIndex = useSharedValue(0);
  const dragging = useSharedValue(false);
  const estimatedRowHeight = 76;

  const notifyDrag = useCallback((active: boolean) => {
    onDragActiveChange(active);
    if (active) {
      Keyboard.dismiss();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    }
  }, [onDragActiveChange]);

  const commitMove = useCallback((from: number, to: number) => {
    if (from === to) return;
    Haptics.selectionAsync().catch(() => {});
    onMove(from, to);
  }, [onMove]);

  const gesture = useMemo(
    () => Gesture.Pan()
      .enabled(count > 1)
      .maxPointers(1)
      .activateAfterLongPress(200)
      .onStart(() => {
        dragging.set(true);
        zIndex.set(30);
        scale.set(withSpring(1.02, { damping: 22, stiffness: 260 }));
        runOnJS(notifyDrag)(true);
      })
      .onUpdate((event) => {
        const minimum = -index * estimatedRowHeight;
        const maximum = (count - index - 1) * estimatedRowHeight;
        translateY.set(Math.max(minimum, Math.min(maximum, event.translationY)));
      })
      .onEnd(() => {
        const target = Math.max(
          0,
          Math.min(count - 1, index + Math.round(translateY.value / estimatedRowHeight))
        );
        translateY.set(withSpring(0, { damping: 22, stiffness: 260 }));
        scale.set(withSpring(1, { damping: 22, stiffness: 260 }));
        zIndex.set(0);
        dragging.set(false);
        runOnJS(notifyDrag)(false);
        runOnJS(commitMove)(index, target);
      })
      .onFinalize(() => {
        translateY.set(withSpring(0, { damping: 22, stiffness: 260 }));
        scale.set(withSpring(1, { damping: 22, stiffness: 260 }));
        zIndex.set(0);
        if (dragging.value) {
          dragging.set(false);
          runOnJS(notifyDrag)(false);
        }
      }),
    [commitMove, count, dragging, index, notifyDrag, scale, translateY, zIndex]
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: dragging.value ? 0.96 : 1,
    transform: [{ translateY: translateY.value }, { scale: scale.value }],
    zIndex: zIndex.value,
  }));

  return (
    <Animated.View layout={LinearTransition.duration(170)} style={[styles.builderRowWrap, animatedStyle]}>
      <GestureDetector gesture={gesture}>
        <Animated.View
          accessible
          accessibilityRole="button"
          accessibilityLabel={`長按拖曳第 ${index + 1} 個回報區塊`}
          accessibilityHint="長按後上下拖曳以調整順序"
          style={styles.builderDragHandle}
        >
          <Ionicons name="reorder-three-outline" size={25} color={AppTheme.accentSoft} />
        </Animated.View>
      </GestureDetector>
      {children}
    </Animated.View>
  );
}

export default function ProgressScreen() {
  const { selectedModel, userVocabulary } = useGlobalContext();
  const modalBottomInset = useIosBottomInset(8);
  const footerPadding = useInputBottomPadding(modalBottomInset);
  const audioRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(audioRecorder, 250);
  const aiAbortControllerRef = useRef<AbortController | null>(null);
  const [showAutofill, setShowAutofill] = useState(false);
  const aiInputTemplate = useRef('');
  const [aiInput, setAiInput] = useState('');
  const [aiProcessingLabel, setAiProcessingLabel] = useState<string | null>(null);
  const [aiResultMessage, setAiResultMessage] = useState('');
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [completedWorkItems, setCompletedWorkItems] = useState<WorkItem[]>([]);
  const [newWorkItemName, setNewWorkItemName] = useState('');
  const [newCompletedWorkItemName, setNewCompletedWorkItemName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editingFieldLabel, setEditingFieldLabel] = useState('');
  const [expandedWorkItemIds, setExpandedWorkItemIds] = useState<Set<string>>(() => new Set());

  const [reportTitle, setReportTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [todoItems, setTodoItems] = useState('');
  
  const [weather, setWeather] = useState('晴');
  const [managerCount, setManagerCount] = useState('');
  const [managerNames, setManagerNames] = useState('');
  const [actualWorkerCount, setActualWorkerCount] = useState('');
  const [extraAttendees, setExtraAttendees] = useState('');

  const [templates, setTemplates] = useState<ReportTemplate[]>(GUIDED_TEMPLATES);
  const [activeTemplateId, setActiveTemplateId] = useState('guided_daily');
  const [guidePage, setGuidePage] = useState<ReportPage>('form');
  const [choosingTemplate, setChoosingTemplate] = useState(true);
  const today = useLocalToday();
  const [chosenReportDate, setChosenReportDate] = useState<string | null>(null);
  const reportDate = chosenReportDate ?? today;
  const [customAnswers, setCustomAnswers] = useState<Record<string, string>>({});
  const [legacyPreview, setLegacyPreview] = useState(false);
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ReportTemplate | null>(null);
  const [templateEditorTab, setTemplateEditorTab] = useState<'builder' | 'preview'>('builder');
  const [editingBuilderSectionId, setEditingBuilderSectionId] = useState<string | null>(null);
  const [showAdvancedTemplateEditor, setShowAdvancedTemplateEditor] = useState(false);
  const [isTemplateDragging, setIsTemplateDragging] = useState(false);
  const [formatSample, setFormatSample] = useState('');
  const [isAnalyzingFormatSample, setIsAnalyzingFormatSample] = useState(false);

  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [showFastInput, setShowFastInput] = useState(false);
  const [focusedInputId, setFocusedInputId] = useState<string | null>(null);
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);

  const webviewRef = React.useRef<WebView<object>>(null);
  const activeTemplate =
    templates.find((template) => template.id === activeTemplateId) || templates[0] || null;
  const activeReportMode = getReportModeFromTemplate(activeTemplate);
  const assignedWorkerCount = useMemo(() => workItems.reduce(
    (total, item) => total + (item.fields || []).reduce((itemTotal, field) => {
      if (
        field.type === 'number' &&
        (String(field.label).includes('人數') || String(field.label).includes('出工'))
      ) {
        return itemTotal + (parseInt(field.value || '0', 10) || 0);
      }
      return itemTotal;
    }, 0),
    0
  ), [workItems]);
  
  // ====== 接收 AI 總機參數（等 loadData 完成後再套用，避免被本機舊資料蓋掉） ======
  const params = useLocalSearchParams();
  const aiAutoFillApplied = useRef(false);
  const dataReadyRef = useRef(false);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const pendingAiRef = useRef<any>(null);

  const applyAiAutoFill = useCallback((autoFillData: any) => {
    if (!autoFillData || aiAutoFillApplied.current) return;
    aiAutoFillApplied.current = true;
    let filled: string[] = [];

    if (autoFillData.managerCount !== undefined && autoFillData.managerCount !== null) {
      const mc = String(autoFillData.managerCount);
      setManagerCount(mc);
      filled.push(`管理人數 ${mc}`);
      AsyncStorage.getItem(GLOBAL_DATA_KEY)
        .then((saved) => {
          const base = saved ? JSON.parse(saved) : {};
          return AsyncStorage.setItem(
            GLOBAL_DATA_KEY,
            JSON.stringify({ ...base, managerCount: mc })
          );
        })
        .catch(() => {});
    }
    if (autoFillData.workItemName) {
      setNewWorkItemName(String(autoFillData.workItemName));
      filled.push(`工項「${autoFillData.workItemName}」`);
    }
    if (filled.length > 0) {
      Alert.alert('AI 總機已帶入', `已填入：${filled.join('、')}\n請確認後點「新增」完成工項。`);
    }
  }, []);

  useEffect(() => {
    if (!params.aiAutoFill || aiAutoFillApplied.current) return;
    try {
      const raw = Array.isArray(params.aiAutoFill)
        ? params.aiAutoFill[0]
        : params.aiAutoFill;
      const autoFillData = JSON.parse(String(raw || '{}'));
      if (dataReadyRef.current) {
        const timer = setTimeout(() => applyAiAutoFill(autoFillData), 0);
        return () => clearTimeout(timer);
      } else {
        pendingAiRef.current = autoFillData;
      }
    } catch (e) {
      console.log('解析自動填寫參數失敗', e);
    }
  }, [params.aiAutoFill, applyAiAutoFill]);
  // =====================================

  const handleWebViewMessage = (event: any) => {
    try {
      const data = JSON.parse(event.nativeEvent.data);
      if (data.type === 'update') {
        setEditingTemplate(prev => prev ? { ...prev, content: data.content } : null);
      }
    } catch {}
  };

  const insertVariableWebView = (variable: string) => {
    if (webviewRef.current) {
      webviewRef.current.postMessage(JSON.stringify({ type: 'insert', variable }));
    }
  };

  const parseFieldTextFocusId = (focusId: string): { workId: string; fieldId: string } | null => {
    if (!focusId.startsWith('field_text_')) return null;
    const rest = focusId.slice('field_text_'.length);
    if (rest.includes('::')) {
      const parts = rest.split('::');
      const workId = parts[0] || '';
      const fieldId = parts.slice(1).join('::') || '';
      if (!workId || !fieldId) return null;
      return { workId, fieldId };
    }
    const idx = rest.indexOf('_');
    if (idx < 0) return null;
    return { workId: rest.slice(0, idx), fieldId: rest.slice(idx + 1) };
  };

  const getFocusedInputValue = () => {
    if (focusedInputId === 'title') return reportTitle;
    if (focusedInputId === 'weather') return weather;
    if (focusedInputId === 'managerNames') return managerNames;
    if (focusedInputId === 'new_work') return newWorkItemName;
    if (focusedInputId === 'new_cwork') return newCompletedWorkItemName;
    if (focusedInputId === 'notes') return notes;
    if (focusedInputId === 'todo') return todoItems;
    if (focusedInputId && focusedInputId.startsWith('work_')) {
      const workId = focusedInputId.slice('work_'.length);
      const item = workItems.find(i => i.id === workId);
      return item?.name || '';
    }
    if (focusedInputId && focusedInputId.startsWith('cwork_')) {
      const workId = focusedInputId.slice('cwork_'.length);
      const item = completedWorkItems.find(i => i.id === workId);
      return item?.name || '';
    }
    if (focusedInputId && focusedInputId.startsWith('field_text_')) {
      const parsed = parseFieldTextFocusId(focusedInputId);
      if (!parsed) return '';
      const item =
        workItems.find(i => i.id === parsed.workId) ||
        completedWorkItems.find(i => i.id === parsed.workId);
      const field = item?.fields?.find((f) => f.id === parsed.fieldId);
      return field?.value || '';
    }
    return '';
  };

  const updateFocusedInputValue = (text: string) => {
    if (focusedInputId === 'title') {
      setReportTitle(text);
      saveGlobalData({ reportTitle: text, weather, managerCount, managerNames, notes, todoItems });
    } else if (focusedInputId === 'weather') {
      setWeather(text);
      saveGlobalData({ reportTitle, weather: text, managerCount, managerNames, notes, todoItems });
    } else if (focusedInputId === 'managerNames') {
      setManagerNames(text);
      saveGlobalData({ reportTitle, weather, managerCount, managerNames: text, notes, todoItems });
    } else if (focusedInputId === 'new_work') {
      setNewWorkItemName(text);
    } else if (focusedInputId === 'new_cwork') {
      setNewCompletedWorkItemName(text);
    } else if (focusedInputId === 'notes') {
      setNotes(text);
      saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes: text, todoItems });
    } else if (focusedInputId === 'todo') {
      setTodoItems(text);
      saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes, todoItems: text });
    } else if (focusedInputId && focusedInputId.startsWith('work_')) {
      const workId = focusedInputId.slice('work_'.length);
      patchWorkItems(false, (prev) =>
        prev.map((item) => (item.id === workId ? { ...item, name: text } : item))
      );
    } else if (focusedInputId && focusedInputId.startsWith('cwork_')) {
      const workId = focusedInputId.slice('cwork_'.length);
      patchWorkItems(true, (prev) =>
        prev.map((item) => (item.id === workId ? { ...item, name: text } : item))
      );
    } else if (focusedInputId && focusedInputId.startsWith('field_text_')) {
      // 格式：field_text_${workId}::${fieldId}（避免 id 內含 _ 時拆錯）
      const parsed = parseFieldTextFocusId(focusedInputId);
      if (!parsed) return;
      const { workId, fieldId } = parsed;
      // 優先在進行中工項找，找不到再試已完成
      const inActive = workItems.some((i) => i.id === workId);
      const inCompleted = completedWorkItems.some((i) => i.id === workId);
      if (!inActive && !inCompleted) return;
      patchWorkItems(inCompleted && !inActive, (prev) =>
        prev.map((item) => {
          if (item.id !== workId) return item;
          return {
            ...item,
            fields: (item.fields || []).map((f) =>
              f.id === fieldId ? { ...f, value: text } : f
            ),
          };
        })
      );
    }
  };


  const handleToggleCategory = (catId: string) => {
    const next = siteCategories.map(category => category.id === catId
      ? { ...category, visible: category.visible === false }
      : category);
    setSiteCategories(next);
    saveSitePresets(next).catch(() => Alert.alert('儲存失敗', '常用詞設定未儲存。'));
  };

  const appendFastInputText = (text: string) => {
    const cur = getFocusedInputValue();
    setFastInputHistory(prev => [...prev, cur]);
    updateFocusedInputValue(cur ? `${cur} ${text}` : text);
  };

  const undoFastInput = () => {
    if (fastInputHistory.length > 0) {
      const prevHistory = [...fastInputHistory];
      const lastValue = prevHistory.pop() || '';
      setFastInputHistory(prevHistory);
      updateFocusedInputValue(lastValue);
    }
  };

  const renderFastInputTrigger = (inputId: string) => (
    <TouchableOpacity
      accessibilityRole="button" accessibilityLabel="快速輸入"
      style={styles.fastInputTrigger} 
      onPress={() => {
        setFocusedInputId(inputId);
        setFastInputHistory([]);
        Keyboard.dismiss();
        setShowFastInput(true);
      }}
    >
      <Ionicons name="flash" size={16} color={AppTheme.accentSoft} />
    </TouchableOpacity>
  );

  const normalizeWorkItem = useCallback((item: any, isCompleted = false): WorkItem => ({
    id: String(item?.id || makeFieldId()),
    name: String(item?.name || (isCompleted ? '未命名完成工作' : '未命名工項')),
    fields: Array.isArray(item?.fields)
      ? item.fields.map((f: any) => ({
          id: String(f?.id || makeFieldId()),
          label: String(f?.label || '欄位'),
          type: (['text', 'number', 'date', 'progress'].includes(f?.type)
            ? f.type
            : 'text') as FieldType,
          value:
            f?.value != null
              ? String(f.value)
              : f?.type === 'number'
                ? '0'
                : f?.type === 'progress'
                  ? '/'
                  : '',
        }))
      : isCompleted
        ? []
        : DEFAULT_DYNAMIC_FIELDS.map((f) => ({
            ...f,
            id: makeFieldId(),
            value: f.type === 'number' ? '0' : '',
          })),
  }), []);

  const loadData = useCallback(async () => {
    dataReadyRef.current = false;
    try {
      const [saved, savedCompleted, savedTemplates, savedActiveId, savedGlobal] = await readProgressSnapshot(AsyncStorage);

      const backup = await AsyncStorage.getItem(TEMPLATE_RESET_BACKUP_KEY);
      if (backup === null) {
        // Preserve the previous list once so the reset can be recovered.
        await AsyncStorage.multiSet([
          [TEMPLATE_RESET_BACKUP_KEY, JSON.stringify({ templates: savedTemplates, activeId: savedActiveId })],
          [TEMPLATES_KEY, JSON.stringify(GUIDED_TEMPLATES)],
          [ACTIVE_TEMPLATE_KEY, GUIDED_TEMPLATES[0].id],
        ]);
        setTemplates(GUIDED_TEMPLATES);
        setActiveTemplateId(GUIDED_TEMPLATES[0].id);
      } else if (savedTemplates !== null) {
        const restored: ReportTemplate[] = JSON.parse(savedTemplates);
        setTemplates(restored);
        setActiveTemplateId(restored.find(template => template.id === savedActiveId)?.id ?? restored[0]?.id ?? '');
      }
      if (savedGlobal) {
        try {
          const globalData = JSON.parse(savedGlobal);
          if (globalData.customAnswers) setCustomAnswers(globalData.customAnswers);
          if (globalData.reportTitle) setReportTitle(String(globalData.reportTitle));
          if (globalData.weather) setWeather(String(globalData.weather));
          if (globalData.managers && !globalData.managerCount && !globalData.managerNames) {
            setManagerCount(String(globalData.managers));
          }
          if (globalData.managerCount !== undefined && globalData.managerCount !== null) {
            setManagerCount(String(globalData.managerCount));
          }
          if (globalData.managerNames !== undefined && globalData.managerNames !== null) {
            setManagerNames(String(globalData.managerNames));
          }
          if (globalData.actualWorkerCount !== undefined && globalData.actualWorkerCount !== null) {
            setActualWorkerCount(String(globalData.actualWorkerCount));
          }
          if (globalData.extraAttendees !== undefined && globalData.extraAttendees !== null) {
            setExtraAttendees(String(globalData.extraAttendees));
          }
          if (globalData.notes) setNotes(String(globalData.notes));
          if (globalData.todoItems) setTodoItems(String(globalData.todoItems));
        } catch (e) {
          console.log('全域報表資料損壞', e);
        }
      }

      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            setWorkItems(parsed.map((item: any) => normalizeWorkItem(item, false)));
          }
        } catch (e) {
          console.log('工項資料損壞', e);
        }

      }

      if (savedCompleted) {
        try {
          const parsedCompleted = JSON.parse(savedCompleted);
          if (Array.isArray(parsedCompleted)) {
            setCompletedWorkItems(
              parsedCompleted.map((item: any) => normalizeWorkItem(item, true))
            );
          }
        } catch (e) {
          console.log('已完成工項資料損壞', e);
        }
      }
      dataReadyRef.current = true;
      setLoadState('ready');
    } catch (e) {
      console.warn('loadData 失敗', e);
      setLoadState('error');
    } finally {
      if (dataReadyRef.current && pendingAiRef.current) {
        const pending = pendingAiRef.current;
        pendingAiRef.current = null;
        applyAiAutoFill(pending);
      }
    }
  }, [applyAiAutoFill, normalizeWorkItem]);

  useEffect(() => {
    // Hydration updates state only after awaiting the external AsyncStorage read.
    void loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      let active = true;
      loadSitePresets().then(categories => { if (active) setSiteCategories(categories); }).catch((e) => console.log('load presets failed', e));
      return () => { active = false; };
    }, [setSiteCategories])
  );

  const saveGlobalData = async (data: any) => {
    try {
      await AsyncStorage.mergeItem(GLOBAL_DATA_KEY, JSON.stringify(data));
    } catch (e) {
      console.log('儲存全域報表資料失敗', e);
    }
  };

  /**
   * 以「最新 state」更新工項，避免快速輸入時用到過期 workItems 把內容蓋掉。
   */
  const patchWorkItems = (
    isCompleted: boolean,
    patcher: (prev: WorkItem[]) => WorkItem[]
  ) => {
    const persist = (next: WorkItem[]) => {
      const key = isCompleted ? STORAGE_KEY_COMPLETED : STORAGE_KEY;
      AsyncStorage.setItem(key, JSON.stringify(next)).catch((e) => {
        console.log('儲存工項失敗', e);
      });
    };
    if (isCompleted) {
      setCompletedWorkItems((prev) => {
        const next = patcher(prev);
        persist(next);
        return next;
      });
    } else {
      setWorkItems((prev) => {
        const next = patcher(prev);
        persist(next);
        return next;
      });
    }
  };

  const normalizeAiItems = (value: unknown, isCompleted = false): WorkItem[] => {
    if (!Array.isArray(value)) return [];
    return (value as AiReportItem[])
      .map((rawItem) => {
        const name = toOptionalText(rawItem?.name);
        if (!name) return null;
        const fields = Array.isArray(rawItem.fields)
          ? (rawItem.fields as AiReportField[])
              .map((rawField) => {
                const label = toOptionalText(rawField?.label);
                const fieldValue = toOptionalText(rawField?.value);
                if (!label || !fieldValue) return null;
                const requestedType = toOptionalText(rawField?.type);
                let type: FieldType = ['text', 'number', 'date', 'progress'].includes(
                  requestedType || ''
                )
                  ? (requestedType as FieldType)
                  : 'text';
                if (!requestedType && /(人數|數量|人員)$/.test(label)) type = 'number';
                if (!requestedType && /^\d+\s*\/\s*\d+$/.test(fieldValue)) type = 'progress';
                if (!requestedType && /^\d{4}-\d{2}-\d{2}$/.test(fieldValue)) type = 'date';
                return { id: makeFieldId(), label, type, value: fieldValue };
              })
              .filter((field): field is DynamicField => Boolean(field))
          : [];
        return {
          id: makeFieldId(),
          name,
          fields:
            fields.length > 0 || isCompleted
              ? fields
              : DEFAULT_DYNAMIC_FIELDS.map((field) => ({
                  ...field,
                  id: makeFieldId(),
                  value: field.type === 'number' ? '0' : '',
                })),
        };
      })
      .filter((item): item is WorkItem => Boolean(item));
  };

  const mergeAiItems = (current: WorkItem[], incoming: WorkItem[]) => {
    const next = current.map((item) => ({
      ...item,
      fields: (item.fields || []).map((field) => ({ ...field })),
    }));
    incoming.forEach((incomingItem) => {
      const match = next.find(
        (item) => item.name.trim().toLocaleLowerCase() === incomingItem.name.trim().toLocaleLowerCase()
      );
      if (!match) {
        next.push(incomingItem);
        return;
      }
      incomingItem.fields.forEach((incomingField) => {
        const existingField = match.fields.find(
          (field) => field.label.trim() === incomingField.label.trim()
        );
        if (existingField) {
          existingField.value = incomingField.value;
          existingField.type = incomingField.type;
        } else {
          match.fields.push(incomingField);
        }
      });
    });
    return next;
  };

  const applyAiReportResult = async (result: AiReportResult) => {
    const nextTitle = toOptionalText(result.reportTitle) || reportTitle;
    const nextWeather = toOptionalText(result.weather) || weather;
    const nextManagerCount = toOptionalText(result.managerCount) || managerCount;
    const nextManagerNames = toOptionalText(result.managerNames) || managerNames;
    const nextActualWorkerCount = toOptionalText(result.actualWorkerCount) || actualWorkerCount;
    const nextExtraAttendees = toOptionalText(result.extraAttendees) || extraAttendees;
    const nextNotes = toOptionalText(result.notes) || notes;
    const nextTodoItems = toOptionalText(result.todoItems) || todoItems;
    const aiWorkItems = normalizeAiItems(result.workItems, false);
    const aiCompletedItems = normalizeAiItems(result.completedWorkItems, true);
    const nextWorkItems = mergeAiItems(workItems, aiWorkItems);
    const nextCompletedItems = mergeAiItems(completedWorkItems, aiCompletedItems);

    setReportTitle(nextTitle);
    setWeather(nextWeather);
    setManagerCount(nextManagerCount);
    setManagerNames(nextManagerNames);
    setActualWorkerCount(nextActualWorkerCount);
    setExtraAttendees(nextExtraAttendees);
    setNotes(nextNotes);
    setTodoItems(nextTodoItems);
    setWorkItems(nextWorkItems);
    setCompletedWorkItems(nextCompletedItems);

    await Promise.all([
      saveGlobalData({
        reportTitle: nextTitle,
        weather: nextWeather,
        managerCount: nextManagerCount,
        managerNames: nextManagerNames,
        actualWorkerCount: nextActualWorkerCount,
        extraAttendees: nextExtraAttendees,
        notes: nextNotes,
        todoItems: nextTodoItems,
      }),
      AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(nextWorkItems)),
      AsyncStorage.setItem(STORAGE_KEY_COMPLETED, JSON.stringify(nextCompletedItems)),
    ]);

    const filledCount = [
      result.reportTitle,
      result.weather,
      result.managerCount,
      result.managerNames,
      result.actualWorkerCount,
      result.extraAttendees,
      result.notes,
      result.todoItems,
    ].filter((value) => toOptionalText(value)).length;
    setAiResultMessage(
      `AI 已填入 ${aiWorkItems.length} 個工項、${aiCompletedItems.length} 個完成項目與 ${filledCount} 個基本欄位；原有未提及內容已保留。`
    );
  };

  const requestAiReport = async (sourceText: string, signal: AbortSignal) => {
    const vocabulary = (userVocabulary || '').trim().slice(0, 4000);
    const currentStructure = [...workItems, ...completedWorkItems].map((item) => ({
      name: item.name,
      fields: item.fields.map((field) => ({ label: field.label, type: field.type })),
    }));
    const requestBody: Record<string, unknown> = {
      model: selectedModel,
      messages: [
        {
          role: 'system',
          content: `你是台灣營造工地的進度回報助理。今天是 ${getLocalDateString(new Date())}，這份回報的日期是 ${reportDate}。
請將使用者提供的內容整理成結構化回報，只回傳一個 JSON 物件，不要 Markdown、解說或額外文字。
格式：{"reportTitle":"可省略","weather":"可省略","managerCount":"可省略","managerNames":"可省略","actualWorkerCount":"可省略","extraAttendees":"可省略","notes":"可省略","todoItems":"可省略","workItems":[{"name":"工項名稱","fields":[{"label":"欄位名稱","type":"text|number|date|progress","value":"內容"}]}],"completedWorkItems":[{"name":"已完成工作","fields":[]}]}

規則：
1. 未提及的全域欄位請省略；未提及的陣列回傳空陣列。不可猜測人名、數量、日期、天氣、樓層或進度。
2. 同一工項的內容放在 fields。百分比用「目前完成」欄位，型別 number，值填 0 到 100，不加 %。數量進度用「完成數量」欄位，型別 progress，值填「完成數/總數」。負責人數用「出工人數」，型別 number。預計日期用「預計完成日期」，型別 date，日期使用 YYYY-MM-DD。若已有對應欄位請沿用。
3. 優先沿用既有欄位名稱與型別：${JSON.stringify(currentStructure)}
4. 目前套用的業主格式是「${activeTemplate?.name || '未設定'}」。格式只影響輸出，不得因此捏造資料。
5. 以下專有名詞只用於辨識、校正與保留原始寫法，不得把詞庫本身當成今日工作內容：
<terminology>${vocabulary || '目前未設定'}</terminology>`,
        },
        { role: 'user', content: sourceText.trim() },
      ],
    };
    if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
      requestBody.temperature = 0.1;
      requestBody.response_format = { type: 'json_object' };
    }
    const response = await fetchAiChat(requestBody, { signal });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(data?.error?.message || `AI 分析失敗（${response.status}）`);
    }
    return parseAiJson(String(data?.choices?.[0]?.message?.content || ''));
  };

  const transcribeAiAudio = async (uri: string, signal: AbortSignal) => {
    return transcribeAiAudioFile({
      uri,
      uploadName: 'progress-report.m4a',
      language: 'zh',
      prompt: `${WHISPER_PROMPT_VOCABULARY} 首頁專有名詞設定：${userVocabulary || '目前未設定'}`,
      signal,
    });
  };

  const runAiAnalysis = async (sourceText: string) => {
    const text = sourceText.trim();
    if (!text) {
      Alert.alert('請先輸入內容', '請輸入或說出今天的進度、人數、完成工作與待辦事項。');
      return;
    }
    aiAbortControllerRef.current?.abort();
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiResultMessage('');
    setAiProcessingLabel('AI 正在整理回報…');
    try {
      const result = await requestAiReport(text, controller.signal);
      if (controller.signal.aborted) return;
      await applyAiReportResult(result);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        Alert.alert('AI 填寫失敗', (error as Error).message || '請確認網路後再試一次。');
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiProcessingLabel(null);
      }
    }
  };

  const startAiRecording = async () => {
    try {
      ensureAiConfigured();
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        Alert.alert('需要麥克風權限', '請允許使用麥克風，才能用語音填寫進度回報。');
        return;
      }
      aiAbortControllerRef.current?.abort();
      setAiProcessingLabel(null);
      setAiResultMessage('');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (error) {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      Alert.alert('無法開始錄音', (error as Error).message || '請稍後再試。');
    }
  };

  const stopAiRecording = async () => {
    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = audioRecorder.uri;
      if (!uri) throw new Error('沒有取得錄音檔案，請重新錄音。');
      aiAbortControllerRef.current?.abort();
      const controller = new AbortController();
      aiAbortControllerRef.current = controller;
      setAiProcessingLabel('正在辨識語音…');
      setAiResultMessage('');
      const transcript = await transcribeAiAudio(uri, controller.signal);
      if (controller.signal.aborted) return;
      setAiInput(transcript);
      setAiProcessingLabel('AI 正在整理回報…');
      const result = await requestAiReport(transcript, controller.signal);
      if (controller.signal.aborted) return;
      await applyAiReportResult(result);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error) {
      if ((error as Error).name !== 'AbortError') {
        Alert.alert('語音填寫失敗', (error as Error).message || '請確認網路後再試一次。');
      }
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
      aiAbortControllerRef.current = null;
      setAiProcessingLabel(null);
    }
  };

  const cancelAiAction = async () => {
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
    try {
      if (recorderState.isRecording) {
        await audioRecorder.stop();
      }
    } catch {
      // The recorder may already have stopped while cancellation was requested.
    } finally {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
    }
    setAiProcessingLabel(null);
    setAiResultMessage('已取消這次 AI 輸入，原有回報內容沒有變更。');
  };

  useFocusEffect(useCallback(() => () => {
    aiAbortControllerRef.current?.abort();
    aiAbortControllerRef.current = null;
    setAiProcessingLabel(null);
    void audioRecorder.stop().catch(() => {});
    void setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }).catch(() => {});
  }, [audioRecorder]));

  useFocusEffect(useCallback(() => {
    setChoosingTemplate(true);
    setGuidePage('form');
    setLegacyPreview(false);
    setChosenReportDate(null);
    setShowFastInput(false);
    setShowAutofill(false);
  }, []));

  const guideValues = useMemo<GuideValues>(() => ({
    date: reportDate, reportTitle, weather, managerCount, managerNames, actualWorkerCount, notes, todoItems,
  }), [reportDate, reportTitle, weather, managerCount, managerNames, actualWorkerCount, notes, todoItems]);
  function changeGuideValue(key: keyof GuideValues, text: string) {
    if (key === 'date') { setChosenReportDate(text); return; }
    const setters = { reportTitle: setReportTitle, weather: setWeather, managerCount: setManagerCount,
      managerNames: setManagerNames, actualWorkerCount: setActualWorkerCount, notes: setNotes, todoItems: setTodoItems };
    setters[key](text);
    void saveGlobalData({ [key]: text });
  }
  async function saveGuide(t: GuideTemplate) {
    const entry = { ...t, content: '', itemFormat: '' };
    const updated = templates.some(x => x.id === t.id) ? templates.map(x => x.id === t.id ? entry : x) : [...templates, entry];
    await AsyncStorage.multiSet([[TEMPLATES_KEY, JSON.stringify(updated)], [ACTIVE_TEMPLATE_KEY, t.id]]);
    setTemplates(updated);
    setActiveTemplateId(t.id);
  }
  const buildReportText = useCallback((template: ReportTemplate) => {
    if (template.guide) return formatGuide(template.guide, guideValues, workItems, completedWorkItems, customAnswers, today);
    const resolveFieldValue = (field: DynamicField) => {
      if (field.type === 'date') return field.value || today;
      if (field.type === 'number') return field.value || '0';
      if (field.type === 'progress') {
        const [completed, total] = (field.value || '/').split('/');
        const completedNumber = parseInt(completed, 10) || 0;
        const totalNumber = parseInt(total, 10) || 0;
        const percentage = totalNumber > 0 ? Math.round((completedNumber / totalNumber) * 100) : 0;
        return `${completedNumber}/${totalNumber} 完成 ${percentage}%`;
      }
      return field.value || '';
    };

    const mode = getReportModeFromTemplate(template);
    const now = new Date(guideValues.date + 'T12:00:00');
    const todayDisplay = formatRocReportDate(now, mode === 'site');
    const cleanTitle = reportTitle.replace(/^【|】$/g, '').trim();
    const siteBuilding = cleanTitle.match(/([A-Za-z]+\d*)\s*棟/i)?.[1] || 'C1';
    const managementBuilding = siteBuilding.replace(/\d+$/g, '') || siteBuilding;
    const effectiveWorkerCount = actualWorkerCount.trim() || String(assignedWorkerCount);

    const buildBuilderItems = (items: WorkItem[], section: ReportBuilderSection) =>
      items.map((item, index) => {
        const firstLine: string[] = [];
        const details: string[] = [];
        section.fields.forEach((fieldKey) => {
          if (fieldKey === 'sequence') {
            firstLine.push(`${index + 1}.`);
            return;
          }
          if (fieldKey === 'name') {
            firstLine.push(item.name || '未命名工項');
            return;
          }
          if (!fieldKey.startsWith('field:')) return;
          const label = fieldKey.slice('field:'.length);
          const field = (item.fields || []).find((candidate) => candidate.label === label);
          if (!field) return;
          const value = resolveFieldValue(field);
          if (!value && value !== '0') return;
          const suffix = field.type === 'number' && label.includes('人') ? '人' : '';
          details.push(`${label}：${value}${suffix}`);
        });
        if (section.layout === 'singleLine') {
          return [firstLine.join(' '), ...details].filter(Boolean).join('｜');
        }
        return [firstLine.join(' '), ...details.map((detail) => `  ${detail}`)]
          .filter(Boolean)
          .join('\n');
      }).join('\n');

    const builderSections = normalizeBuilderSections(template.builderSections);
    if (builderSections && template.formatMode !== 'advanced') {
      const sectionParts: string[] = [];
      let numberedSectionIndex = 0;
      const chineseNumbers = ['一', '二', '三', '四', '五', '六', '七', '八', '九', '十'];
      builderSections.filter((section) => section.enabled).forEach((section) => {
        if (section.kind === 'basic') {
          const has = (field: string) => section.fields.includes(field);
          const values = mode === 'company'
            ? [
                has('date') ? todayDisplay : '',
                has('weather') ? weather : '',
                has('reportTitle') ? cleanTitle : '',
              ].filter(Boolean)
            : [
                has('reportTitle') ? `${cleanTitle}_工具箱會議` : '',
                has('date') ? `日期:${todayDisplay}` : '',
                has('weather') && weather ? `天氣：${weather}` : '',
              ].filter(Boolean);
          if (values.length > 0) {
            sectionParts.push(values.join(section.layout === 'singleLine' ? ' ' : '\n'));
          }
          return;
        }

        const isUnnumberedCompanySection = mode === 'company' && ['notes', 'todo'].includes(section.kind);
        const numberLabel = chineseNumbers[numberedSectionIndex] || String(numberedSectionIndex + 1);
        if (!isUnnumberedCompanySection) numberedSectionIndex += 1;
        const displayTitle = mode === 'company' && section.kind === 'todo' && section.title.trim() === '待辦事項'
          ? `${managementBuilding}棟待辦事項`
          : section.title.trim();
        const heading = displayTitle
          ? isUnnumberedCompanySection
            ? `${displayTitle}：`
            : `(${numberLabel})${displayTitle}：`
          : '';
        let body = '';
        if (section.kind === 'manpower') {
          const has = (field: string) => section.fields.includes(field);
          const managerLine = has('managerCount') && managerCount
            ? mode === 'company' && has('managerNames') && managerNames
              ? `${managementBuilding}棟管理人員：${managerCount}人（${managerNames.replace(/[、,，]/g, '/')}）`
              : `${managementBuilding}棟管理人員：${managerCount}人`
            : '';
          const workerLine = (has('actualWorkerCount') || has('totalWorkers'))
            ? mode === 'company'
              ? `CW總出工數：${effectiveWorkerCount}人${has('extraAttendees') && extraAttendees.trim() ? `+${extraAttendees.trim()}` : ''}`
              : `${siteBuilding}棟帷幕實際出工數：${effectiveWorkerCount}人`
            : '';
          const standaloneNames = mode === 'site' && has('managerNames') && managerNames
            ? `管理人員名單：${managerNames}`
            : '';
          const lines = [managerLine, workerLine, standaloneNames].filter(Boolean);
          body = lines.join(section.layout === 'singleLine' ? '｜' : '\n');
        } else if (section.kind === 'workItems') {
          body = buildBuilderItems(workItems, section);
        } else if (section.kind === 'completed') {
          body = buildBuilderItems(completedWorkItems, section);
        } else if (section.kind === 'todo') {
          body = todoItems;
        } else if (section.kind === 'notes') {
          body = notes;
        } else if (section.kind === 'custom') {
          body = section.customText || '';
        }
        sectionParts.push([heading, body].filter(Boolean).join('\n'));
      });
      return sectionParts.filter(Boolean).join('\n\n').trim();
    }

    let totalWorkersForLegacy = 0;
    const processLegacyItems = (items: WorkItem[], itemFormat: string, addWorkers = false) =>
      items.map((item, index) => {
        let itemLine = itemFormat
          .replace(/\{\{序號\}\}/g, String(index + 1))
          .replace(/\{\{名稱\}\}/g, item.name || '');
        (item.fields || []).forEach((field) => {
          const escapedLabel = String(field.label || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const token = `{{${field.label}}}`;
          const value = resolveFieldValue(field);
          if (itemLine.includes(token)) {
            itemLine = itemLine.replace(new RegExp('\\{\\{' + escapedLabel + '\\}\\}', 'g'), value);
          } else if (value) {
            itemLine += `\n ${field.label}: ${value}`;
          }
          if (
            addWorkers &&
            field.type === 'number' &&
            (String(field.label).includes('人數') || String(field.label).includes('出工'))
          ) {
            totalWorkersForLegacy += parseInt(field.value || '0', 10) || 0;
          }
        });
        return itemLine;
      }).join('\n');

    const itemsText = processLegacyItems(workItems, template.itemFormat, true);
    const completedItemsText = processLegacyItems(completedWorkItems, template.itemFormat, false);
    let managerValue = '';
    if (managerCount && managerNames) managerValue = `${managerCount}人（${managerNames}）`;
    else if (managerCount) managerValue = `${managerCount}人`;
    else if (managerNames) managerValue = managerNames;

    const legacyText = template.content
      .replace(/\{\{標題\}\}/g, reportTitle || '')
      .replace(/\{\{日期\}\}/g, todayDisplay)
      .replace(/\{\{天氣\}\}/g, weather || '')
      .replace(/\{\{管理人員\}\}/g, managerValue)
      .replace(/\{\{管理人員人數\}\}/g, managerCount || '')
      .replace(/\{\{管理人員名單\}\}/g, managerNames || '')
      .replace(/\{\{總出工數\}\}/g, actualWorkerCount.trim() || String(totalWorkersForLegacy))
      .replace(/\{\{工項列表\}\}/g, itemsText)
      .replace(/\{\{已完成工作\}\}/g, completedItemsText)
      .replace(/\{\{待辦事項\}\}/g, todoItems || '')
      .replace(/\{\{備註\}\}/g, notes || '');

    return legacyText.split('\n').filter((line) => {
      if (!managerValue && line.includes('管理人員') && !line.includes('{{')) {
        const stripped = line.replace(/管理人員[人數名單：:\s]*/g, '').trim();
        if (!stripped || stripped === '人' || stripped === '（）' || stripped === '()') return false;
      }
      return true;
    }).join('\n');
  }, [
    workItems,
    completedWorkItems,
    weather,
    managerCount,
    managerNames,
    actualWorkerCount,
    extraAttendees,
    assignedWorkerCount,
    notes,
    todoItems,
    reportTitle, guideValues, customAnswers, today,
  ]);

  const previewText = useMemo(() => {
    const template = templates.find(candidate => candidate.id === activeTemplateId) || templates[0];
    return template ? buildReportText(template) : '';
  }, [activeTemplateId, buildReportText, templates]);

  const startEditing = (id: string, name: string, isCompleted = false) => {
    setEditingId(id);
    setEditingName(name);
  };

  const saveEditing = async (id: string, isCompleted = false) => {
    if (!editingName.trim()) return Alert.alert('名稱不能為空');
    const name = editingName.trim();
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => (item.id === id ? { ...item, name } : item))
    );
    setEditingId(null);
    setEditingName('');
  };

  const cancelEditing = () => {
    setEditingId(null);
    setEditingName('');
  };

  const updateFieldValue = (
    itemId: string,
    fieldId: string,
    value: string,
    isCompleted = false
  ) => {
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          fields: (item.fields || []).map((f) =>
            f.id === fieldId ? { ...f, value } : f
          ),
        };
      })
    );
  };

  const addFieldToItem = (itemId: string, type: FieldType, isCompleted = false) => {
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          fields: [
            ...(item.fields || []),
            {
              id: makeFieldId(),
              label:
                type === 'number'
                  ? '出工人數'
                  : type === 'date'
                    ? '日期'
                    : type === 'progress'
                      ? '進度'
                      : '新欄位',
              type,
              value: type === 'number' ? '0' : type === 'progress' ? '/' : type === 'date' ? getLocalDateString(new Date()) : '',
            },
          ],
        };
      })
    );
  };

  const deleteField = (itemId: string, fieldId: string, isCompleted = false) => {
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          fields: (item.fields || []).filter((f) => f.id !== fieldId),
        };
      })
    );
  };

  const updateFieldLabel = (
    itemId: string,
    fieldId: string,
    newLabel: string,
    isCompleted = false
  ) => {
    if (!newLabel.trim()) return;
    const label = newLabel.trim();
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          fields: (item.fields || []).map((f) =>
            f.id === fieldId ? { ...f, label } : f
          ),
        };
      })
    );
  };

  const startEditingFieldLabel = (fieldId: string, currentLabel: string) => {
    setEditingFieldId(fieldId);
    setEditingFieldLabel(currentLabel);
  };

  const saveEditingFieldLabel = (itemId: string, fieldId: string, isCompleted = false) => {
    updateFieldLabel(itemId, fieldId, editingFieldLabel, isCompleted);
    setEditingFieldId(null);
    setEditingFieldLabel('');
  };

  const adjustNumberField = (
    itemId: string,
    fieldId: string,
    amount: number,
    isCompleted = false
  ) => {
    patchWorkItems(isCompleted, (prev) =>
      prev.map((item) => {
        if (item.id !== itemId) return item;
        return {
          ...item,
          fields: (item.fields || []).map((f) => {
            if (f.id !== fieldId) return f;
            const currentVal = parseInt(f.value || '0', 10) || 0;
            const newVal = Math.max(0, currentVal + amount);
            return { ...f, value: String(newVal) };
          }),
        };
      })
    );
  };

  const addNewWorkItem = async (isCompleted = false) => {
    if (isCompleted) {
      if (!newCompletedWorkItemName.trim()) return Alert.alert('請輸入名稱');
      const newItem: WorkItem = {
        id: makeFieldId(),
        name: newCompletedWorkItemName.trim(),
        fields: [],
      };
      patchWorkItems(true, (prev) => [...prev, newItem]);
      setNewCompletedWorkItemName('');
    } else {
      if (!newWorkItemName.trim()) return Alert.alert('請輸入工項名稱');
      const newItem: WorkItem = {
        id: makeFieldId(),
        name: newWorkItemName.trim(),
        fields: DEFAULT_DYNAMIC_FIELDS.map((f) => ({
          ...f,
          id: makeFieldId(),
          value: f.type === 'number' ? '0' : '',
        })),
      };
      patchWorkItems(false, (prev) => [...prev, newItem]);
      setNewWorkItemName('');
    }
  };

  const deleteWorkItem = (id: string, isCompleted = false) => {
    Alert.alert('刪除確認', '確定要刪除這個項目嗎？', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          patchWorkItems(isCompleted, (prev) => prev.filter((item) => item.id !== id));
          setExpandedWorkItemIds((current) => {
            const next = new Set(current);
            next.delete(id);
            return next;
          });
          if (editingId === id) {
            setEditingId(null);
            setEditingName('');
          }
        },
      },
    ]);
  };

  const toggleWorkItemSettings = (itemId: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedWorkItemIds((current) => {
      const next = new Set(current);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  };

  const openWorkItemActions = (item: WorkItem, isCompleted: boolean) => {
    Alert.alert(item.name || '未命名工項', '選擇要進行的操作', [
      {
        text: '修改名稱',
        onPress: () => {
          setExpandedWorkItemIds((current) => new Set(current).add(item.id));
          startEditing(item.id, item.name, isCompleted);
        },
      },
      {
        text: '刪除工項',
        style: 'destructive',
        onPress: () => deleteWorkItem(item.id, isCompleted),
      },
      { text: '取消', style: 'cancel' },
    ]);
  };

  const openAddFieldMenu = (itemId: string, isCompleted: boolean) => {
    if (Platform.OS === 'ios') {
      const options = ['文字說明', '數字／人數', '日期', '完成進度', '取消'];
      ActionSheetIOS.showActionSheetWithOptions(
        { title: '新增回報內容', message: '只加入這個工項需要的資料', options, cancelButtonIndex: 4 },
        (buttonIndex) => {
          const type = (['text', 'number', 'date', 'progress'] as FieldType[])[buttonIndex];
          if (type) addFieldToItem(itemId, type, isCompleted);
        },
      );
      return;
    }

    Alert.alert('新增回報內容', '只加入這個工項需要的資料', [
      { text: '文字說明', onPress: () => addFieldToItem(itemId, 'text', isCompleted) },
      { text: '數字／人數', onPress: () => addFieldToItem(itemId, 'number', isCompleted) },
      {
        text: '日期／進度',
        onPress: () => Alert.alert('選擇內容', undefined, [
          { text: '日期', onPress: () => addFieldToItem(itemId, 'date', isCompleted) },
          { text: '完成進度', onPress: () => addFieldToItem(itemId, 'progress', isCompleted) },
          { text: '取消', style: 'cancel' },
        ]),
      },
    ]);
  };

  const copyToLINE = async () => {
    try {
      await Clipboard.setStringAsync(previewText);
      Alert.alert('已複製到剪貼簿', '請直接貼上到 LINE');
    } catch {
      Alert.alert('複製失敗', '請稍後再試');
    }
  };

  async function generateGuide(sample: string, signal: AbortSignal) {
    ensureAiConfigured();
    const response = await fetchAiChat({
      model: selectedModel,
      messages: [
        { role: 'system', content: '你是繁體中文工地回報格式辨識器。使用者文字是待辨識的回報範例。只輸出 JSON 物件，不要輸出填報資料。'
          + '格式：{"name":"範本名稱","kind":"daily 或 toolbox","meetingTitle":"會議名稱","managerLabel":"管理人員","workerLabel":"總出工數","showNames":true,'
          + '"columns":["percent","due","workers"],"columnLabels":{"percent":"目前完成","due":"預計完成日期","workers":"施工人員"},"sections":[{"kind":"work","title":"今日工項"}]}。'
          + '從範例辨識名稱與標頭樣式。日期在前用 daily，工程名稱在前用 toolbox。工程名稱在前而沒有會議名稱時 meetingTitle 用空字串。'
          + '依原文順序保留段落名稱，略去編號、結尾冒號。日期天氣屬標頭。其餘段落 kind 使用 crew 人數、work 今日工作、completed 已完成、notes、todo 或 custom。'
          + '不能歸類的獨立段落保留為 custom。工項 columns 只列原文出現的完成百分比、預計日期、施工人數，columnLabels 使用原文欄名。'
          + '不要把範例中的日期、人名、數字、工項內容填入欄名或段落名稱。看不出回報格式時 sections 回傳空陣列。' },
        { role: 'user', content: sample },
      ],
    }, { signal });
    const body = await response.json().catch(() => null);
    if (!response.ok) throw new Error('AI 暫時無法產生範本，請再試一次（' + response.status + '）。');
    return guideFromAi(parseAiJson(String(body?.choices?.[0]?.message?.content || '')), 'personal_' + makeFieldId());
  }

  async function updateTemplateList(id: string, action: 'up' | 'down' | 'delete' | 'restore') {
    const next = [...templates];
    if (action === 'restore') next.push(...GUIDED_TEMPLATES);
    else {
      const index = next.findIndex(template => template.id === id);
      if (index < 0) return;
      const destination = index + (action === 'up' ? -1 : 1);
      if (action !== 'delete' && (destination < 0 || destination >= next.length)) return;
      const [template] = next.splice(index, 1);
      if (action !== 'delete') next.splice(destination, 0, template);
    }
    const active = next.some(t => t.id === activeTemplateId) ? activeTemplateId : next[0]?.id ?? '';
    await AsyncStorage.multiSet([[TEMPLATES_KEY, JSON.stringify(next)], [ACTIVE_TEMPLATE_KEY, active]]);
    setTemplates(next);
    setActiveTemplateId(active);
  }

  const selectTemplate = (templateId: string) => {
    setActiveTemplateId(templateId);
    AsyncStorage.setItem(ACTIVE_TEMPLATE_KEY, templateId).catch(() => {});
  };

  const openTemplateEditor = (template: ReportTemplate | null = activeTemplate) => {
    if (!template) return;
    const builderSections = normalizeBuilderSections(template.builderSections) ||
      createBuilderSectionsForMode(getReportModeFromTemplate(template));
    setEditingTemplate({
      ...template,
      builderSections: cloneBuilderSections(builderSections),
      formatMode: template.formatMode === 'advanced' ? 'advanced' : 'builder',
    });
    setTemplateEditorTab('builder');
    setEditingBuilderSectionId(null);
    setShowAdvancedTemplateEditor(false);
    setIsTemplateDragging(false);
    setShowTemplateModal(true);
  };

  const updateEditingBuilderSections = (
    updater: (sections: ReportBuilderSection[]) => ReportBuilderSection[]
  ) => {
    setEditingTemplate((current) => {
      if (!current) return current;
      const sections = normalizeBuilderSections(current.builderSections) ||
        createBuilderSectionsForMode(getReportModeFromTemplate(current));
      return {
        ...current,
        formatMode: 'builder',
        builderSections: updater(cloneBuilderSections(sections)),
      };
    });
  };

  const updateBuilderSection = (
    sectionId: string,
    updater: (section: ReportBuilderSection) => ReportBuilderSection
  ) => {
    updateEditingBuilderSections((sections) =>
      sections.map((section) => section.id === sectionId ? updater(section) : section)
    );
  };

  const moveBuilderSection = useCallback((from: number, to: number) => {
    updateEditingBuilderSections((sections) => moveArrayItem(sections, from, to));
  }, []);

  const addCustomBuilderSection = () => {
    const id = `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
    updateEditingBuilderSections((sections) => [
      ...sections,
      {
        id,
        kind: 'custom',
        title: '自訂說明',
        enabled: true,
        fields: [],
        layout: 'multiline',
        customText: '',
      },
    ]);
    setEditingBuilderSectionId(id);
  };

  const deleteCustomBuilderSection = (sectionId: string) => {
    Alert.alert('刪除自訂區塊', '確定刪除這個文字區塊嗎？', [
      { text: '取消', style: 'cancel' },
      {
        text: '刪除',
        style: 'destructive',
        onPress: () => {
          updateEditingBuilderSections((sections) =>
            sections.filter((section) => section.id !== sectionId)
          );
          setEditingBuilderSectionId(null);
        },
      },
    ]);
  };

  const editingBuilderSections = editingTemplate
    ? normalizeBuilderSections(editingTemplate.builderSections) ||
      createBuilderSectionsForMode(getReportModeFromTemplate(editingTemplate))
    : [];
  const editingBuilderSection = editingBuilderSections.find(
    (section) => section.id === editingBuilderSectionId
  ) || null;
  const editingTemplatePreview = editingTemplate ? buildReportText(editingTemplate) : '';

  const analyzeFormatSample = async () => {
    if (!editingTemplate || !formatSample.trim() || isAnalyzingFormatSample) return;
    setIsAnalyzingFormatSample(true);
    try {
      const requestBody: Record<string, unknown> = {
        model: selectedModel,
        messages: [
          {
            role: 'system',
            content: `你是台灣營造工程回報格式分析器。請只分析排版結構，不得把範例內容填入今日資料。
只回傳 JSON：{"mode":"company|site","sections":[{"kind":"basic|manpower|workItems|completed|notes|todo","title":"區塊標題","fields":["欄位代碼"],"layout":"singleLine|multiline"}]}
可用欄位：basic=reportTitle,date,weather；manpower=managerCount,managerNames,actualWorkerCount,extraAttendees；workItems/completed=sequence,name,field:出工人數；notes/todo 不使用 fields。
公司格式通常不在工項逐筆顯示人數；工地格式通常顯示 field:出工人數。依範例順序輸出 sections。`,
          },
          { role: 'user', content: formatSample.trim() },
        ],
      };
      if (!selectedModel.includes('luna') && !selectedModel.includes('o1')) {
        requestBody.temperature = 0.1;
        requestBody.response_format = { type: 'json_object' };
      }
      const response = await fetchAiChat(requestBody);
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data?.error?.message || `AI 分析失敗（${response.status}）`);
      const result = parseAiJson(String(data?.choices?.[0]?.message?.content || '')) as AiFormatResult;
      const mode: ReportMode = result.mode === 'company' ? 'company' : 'site';
      const allowedFields: Record<string, string[]> = {
        basic: ['reportTitle', 'date', 'weather'],
        manpower: ['managerCount', 'managerNames', 'actualWorkerCount', 'extraAttendees'],
        workItems: ['sequence', 'name', 'field:出工人數'],
        completed: ['sequence', 'name', 'field:出工人數'],
        notes: [],
        todo: [],
      };
      const defaults = createBuilderSectionsForMode(mode);
      const rawSections = Array.isArray(result.sections) ? result.sections as AiFormatSection[] : [];
      const analyzed = rawSections.flatMap((raw, index) => {
        const kind = String(raw.kind || '') as ReportBuilderSectionKind;
        if (!['basic', 'manpower', 'workItems', 'completed', 'notes', 'todo'].includes(kind)) return [];
        const base = defaults.find((section) => section.kind === kind);
        if (!base) return [];
        const fields = Array.isArray(raw.fields)
          ? raw.fields.map(String).filter((field) => allowedFields[kind]?.includes(field))
          : base.fields;
        return [{
          ...base,
          id: base.id || `${kind}_${index}`,
          title: toOptionalText(raw.title) || base.title,
          fields,
          layout: raw.layout === 'singleLine' ? 'singleLine' as const : 'multiline' as const,
        }];
      });
      if (!analyzed.length) throw new Error('沒有辨識到可使用的回報區塊。');
      const analyzedKinds = new Set(analyzed.map((section) => section.kind));
      const sections = [
        ...analyzed,
        ...defaults.filter((section) => !analyzedKinds.has(section.kind)).map((section) => ({ ...section, enabled: false })),
      ];
      const targetId = mode === 'company' ? 'company_group' : 'site_group';
      setEditingTemplate((current) => current ? {
        ...current,
        id: targetId,
        name: mode === 'company' ? '公司回報' : '工地回報',
        formatMode: 'builder',
        builderSections: sections,
      } : current);
      setTemplateEditorTab('preview');
      Alert.alert('格式已整理', 'AI 已依照範例調整區塊名稱、順序與顯示內容。請先看預覽，確認後再儲存。');
    } catch (error) {
      Alert.alert('無法分析格式', error instanceof Error ? error.message : '請稍後再試。');
    } finally {
      setIsAnalyzingFormatSample(false);
    }
  };

  const availableBuilderFields = (section: ReportBuilderSection) => {
    if (section.kind === 'basic') {
      return [
        { key: 'reportTitle', label: '回報標題', description: reportTitle || '目前未填寫' },
        { key: 'date', label: '日期', description: reportDate },
        { key: 'weather', label: '天氣', description: weather || '目前未填寫' },
      ];
    }
    if (section.kind === 'manpower') {
      return [
        { key: 'managerCount', label: '管理人員人數', description: `${managerCount || '0'} 人` },
        { key: 'managerNames', label: '管理人員名單', description: managerNames || '目前未填寫' },
        { key: 'actualWorkerCount', label: '實際出工數', description: actualWorkerCount ? `${actualWorkerCount} 人` : '未填時依工項加總' },
        { key: 'extraAttendees', label: '額外出席人員', description: extraAttendees || '例如：溫經理、麒翔' },
      ];
    }
    if (section.kind === 'workItems' || section.kind === 'completed') {
      const sourceItems = section.kind === 'workItems' ? workItems : completedWorkItems;
      const labels = Array.from(new Set(sourceItems.flatMap((item) =>
        (item.fields || []).map((field) => field.label).filter(Boolean)
      )));
      return [
        { key: 'sequence', label: '序號', description: '例如：1、2、3' },
        { key: 'name', label: '工項名稱', description: '例如：預埋件安裝' },
        ...labels.map((label) => ({
          key: `field:${label}`,
          label,
          description: '來自工項的自訂欄位',
        })),
      ];
    }
    return [];
  };

  const renderWorkItems = (items: WorkItem[], isCompleted: boolean) => {
    return items.map((item, index) => {
      const fields = item.fields || [];
      const settingsExpanded = expandedWorkItemIds.has(item.id) || editingId === item.id;
      const summary = fields.length === 0
        ? '尚未加入設定'
        : fields.slice(0, 3).map((field) => {
            if (field.type === 'number') return `${field.label} ${field.value || '0'}`;
            if (field.type === 'date') return `${field.label} ${field.value || today}`;
            if (field.type === 'progress') return `${field.label} ${field.value || '0/0'}`;
            return `${field.label} ${field.value?.trim() || '未填寫'}`;
          }).join(' · ');

      return (
        <View key={`${item.id}_${index}`} style={styles.workItemCard}>
          <View style={styles.workItemHeader}>
            <View style={styles.workItemIndexBadge}>
              <Text style={styles.workItemIndexText}>{index + 1}</Text>
            </View>

            {editingId === item.id ? (
              <View style={styles.workItemTitleEditRow}>
                <ClearableTextInput
                  style={styles.workItemTitleInput}
                  value={editingName}
                  onChangeText={setEditingName}
                  autoFocus
                />
                <TouchableOpacity onPress={() => saveEditing(item.id, isCompleted)} style={styles.workItemSaveButton}>
                  <Ionicons name="checkmark" size={18} color={AppTheme.white} />
                </TouchableOpacity>
                <TouchableOpacity onPress={cancelEditing} style={styles.workItemCancelButton}>
                  <Ionicons name="close" size={18} color={AppTheme.textSecondary} />
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity
                style={styles.workItemSummaryButton}
                onPress={() => toggleWorkItemSettings(item.id)}
                activeOpacity={0.72}
                accessibilityRole="button"
                accessibilityState={{ expanded: settingsExpanded }}
                accessibilityLabel={`${settingsExpanded ? '收起' : '展開'}${item.name}設定`}
              >
                <Text style={styles.workName} numberOfLines={1}>{item.name || '未命名工項'}</Text>
                <Text style={styles.workItemSummary} numberOfLines={1}>{summary}</Text>
              </TouchableOpacity>
            )}

            {editingId !== item.id ? (
              <View style={styles.workItemHeaderActions}>
                {renderFastInputTrigger(isCompleted ? `cwork_${item.id}` : `work_${item.id}`)}
                <TouchableOpacity
                  style={styles.workDisclosure}
                  accessibilityRole="button" aria-expanded={settingsExpanded} accessibilityState={{ expanded: settingsExpanded }}
                  onPress={() => toggleWorkItemSettings(item.id)}
                  accessibilityLabel={settingsExpanded ? '收起工項設定' : '展開工項設定'}
                >
                  <Ionicons
                    name={settingsExpanded ? 'chevron-up' : 'chevron-down'}
                    size={24}
                    color={AppTheme.text}
                  />
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.workItemIconButton}
                  onPress={() => openWorkItemActions(item, isCompleted)}
                  accessibilityLabel="更多工項操作"
                >
                  <Ionicons name="ellipsis-horizontal" size={19} color={AppTheme.textSecondary} />
                </TouchableOpacity>
              </View>
            ) : null}
          </View>

          {settingsExpanded ? (
            <View style={styles.workItemSettingsPanel}>
              <View style={styles.workItemSettingsIntro}>
                <View style={styles.workItemSettingsIcon}>
                  <Ionicons name="construct-outline" size={17} color={AppTheme.accentSoft} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.workItemSettingsTitle}>工項設定</Text>
                  <Text style={styles.workItemSettingsHint}>只填回報需要的內容，未填欄位不會強制顯示。</Text>
                </View>
              </View>

              {fields.map((field, fIndex) => (
                <View key={`${field.id}_${fIndex}`} style={styles.workFieldCard}>
                  <View style={styles.workFieldHeader}>
                    {editingFieldId === field.id ? (
                      <View style={styles.editContainer}>
                        <ClearableTextInput
                          style={styles.workFieldLabelInput}
                          value={editingFieldLabel}
                          onChangeText={setEditingFieldLabel}
                          autoFocus
                        />
                        <TouchableOpacity
                          onPress={() => saveEditingFieldLabel(item.id, field.id, isCompleted)}
                          style={styles.workFieldDoneButton}
                        >
                          <Text style={styles.workFieldDoneText}>完成</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <>
                        <Text style={styles.workFieldLabel}>{field.label}</Text>
                        <View style={styles.workFieldActions}>
                          {field.type === 'text'
                            ? renderFastInputTrigger(`field_text_${item.id}::${field.id}`)
                            : null}
                          <TouchableOpacity
                            style={styles.workFieldIconButton}
                            onPress={() => startEditingFieldLabel(field.id, field.label)}
                            accessibilityLabel={`修改${field.label}名稱`}
                          >
                            <Ionicons name="pencil-outline" size={16} color={AppTheme.textSecondary} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.workFieldIconButton}
                            onPress={() => deleteField(item.id, field.id, isCompleted)}
                            accessibilityLabel={`刪除${field.label}`}
                          >
                            <Ionicons name="trash-outline" size={16} color={AppTheme.danger} />
                          </TouchableOpacity>
                        </View>
                      </>
                    )}
                  </View>

                  {field.type === 'text' ? (
                    <ClearableTextInput
                      style={[styles.input, styles.workTextInput]}
                      value={field.value}
                      onChangeText={(text) => updateFieldValue(item.id, field.id, text, isCompleted)}
                      placeholder="輸入補充說明"
                      placeholderTextColor={AppTheme.textMuted}
                      multiline
                    />
                  ) : null}

                  {field.type === 'number' ? (
                    <View style={styles.workNumberControl}>
                      <TouchableOpacity
                        style={styles.workNumberStepButton}
                        onPress={() => adjustNumberField(item.id, field.id, -1, isCompleted)}
                        accessibilityLabel={`${field.label}減少一`}
                      >
                        <Ionicons name="remove" size={20} color={AppTheme.textSecondary} />
                      </TouchableOpacity>
                      <ClearableTextInput
                        style={styles.workNumberInput}
                        keyboardType="number-pad"
                        value={field.value}
                        onChangeText={(text) => updateFieldValue(item.id, field.id, text.replace(/[^0-9]/g, ''), isCompleted)}
                      />
                      <Text style={styles.workNumberUnit}>{field.label.includes('人') ? '人' : '筆'}</Text>
                      <TouchableOpacity
                        style={styles.workNumberStepButton}
                        onPress={() => adjustNumberField(item.id, field.id, 1, isCompleted)}
                        accessibilityLabel={`${field.label}增加一`}
                      >
                        <Ionicons name="add" size={20} color={AppTheme.textSecondary} />
                      </TouchableOpacity>
                    </View>
                  ) : null}

                  {field.type === 'date' ? (
                    <View style={styles.workDateStrip}>
                      <ReportDateStrip
                        selectedDate={/^\d{4}-\d{2}-\d{2}$/.test(field.value || '')
                          ? field.value
                          : today}
                        onSelectDate={(date) => updateFieldValue(item.id, field.id, date, isCompleted)}
                        closeCalendarOnSelect={false}
                        footerText=""
                      />
                    </View>
                  ) : null}

                  {field.type === 'progress' ? (
                    <View style={styles.progressRow}>
                      <ClearableTextInput
                        style={styles.progressInput}
                        keyboardType="number-pad"
                        placeholder="完成"
                        placeholderTextColor={AppTheme.textMuted}
                        value={(field.value || '').split('/')[0] || ''}
                        onChangeText={(value) => {
                          const left = value.replace(/[^0-9]/g, '');
                          const right = (field.value || '').split('/')[1] || '';
                          updateFieldValue(item.id, field.id, `${left}/${right}`, isCompleted);
                        }}
                      />
                      <Text style={styles.progressSlash}>/</Text>
                      <ClearableTextInput
                        style={styles.progressInput}
                        keyboardType="number-pad"
                        placeholder="總數"
                        placeholderTextColor={AppTheme.textMuted}
                        value={(field.value || '').split('/')[1] || ''}
                        onChangeText={(value) => {
                          const right = value.replace(/[^0-9]/g, '');
                          const left = (field.value || '').split('/')[0] || '';
                          updateFieldValue(item.id, field.id, `${left}/${right}`, isCompleted);
                        }}
                      />
                      <View style={styles.progressPercentBox}>
                        <Text style={styles.progressPercentText}>
                          {(() => {
                            const [completed, total] = (field.value || '/').split('/');
                            const completedNumber = parseInt(completed, 10) || 0;
                            const totalNumber = parseInt(total, 10) || 0;
                            return totalNumber > 0 ? `${Math.round((completedNumber / totalNumber) * 100)}%` : '0%';
                          })()}
                        </Text>
                      </View>
                    </View>
                  ) : null}
                </View>
              ))}

              <TouchableOpacity
                style={styles.addWorkFieldButton}
                onPress={() => openAddFieldMenu(item.id, isCompleted)}
                accessibilityRole="button"
                accessibilityLabel="新增工項回報內容"
              >
                <Ionicons name="add-circle-outline" size={18} color={AppTheme.accentSoft} />
                <Text style={styles.addWorkFieldText}>加入其他回報內容</Text>
                <Ionicons name="chevron-forward" size={16} color={AppTheme.textMuted} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      );
    });
  };

  const renderSectionHeader = (
    eyebrow: string,
    title: string,
    description: string,
    count?: number
  ) => (
    <View style={styles.sectionHeaderRow}>
      <View style={styles.sectionHeaderCopy}>
        <Text style={styles.sectionEyebrow}>{eyebrow}</Text>
        <Text style={styles.sectionHeading}>{title}</Text>
        <Text style={styles.sectionDescription}>{description}</Text>
      </View>
      {typeof count === 'number' ? (
        <View style={styles.countBadge}>
          <Text style={styles.countBadgeText}>{count}</Text>
        </View>
      ) : null}
    </View>
  );

  const getBuilderSectionMeta = (section: ReportBuilderSection): {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    description: string;
  } => {
    if (section.kind === 'basic') return { icon: 'document-text-outline', description: '標題、日期、天氣' };
    if (section.kind === 'manpower') return { icon: 'people-outline', description: '管理人員與總出工數' };
    if (section.kind === 'workItems') return { icon: 'construct-outline', description: '今日施工內容與欄位' };
    if (section.kind === 'completed') return { icon: 'checkmark-circle-outline', description: '已完成並可回報的工作' };
    if (section.kind === 'todo') return { icon: 'checkbox-outline', description: '下一步與追蹤事項' };
    if (section.kind === 'notes') return { icon: 'chatbox-ellipses-outline', description: '其他補充說明' };
    return { icon: 'text-outline', description: '自訂固定文字' };
  };

  const getBuilderSectionSummary = (section: ReportBuilderSection) => {
    if (!section.enabled) return '不會顯示在回報中';
    if (section.kind === 'todo' || section.kind === 'notes') return '直接帶入目前填寫內容';
    if (section.kind === 'custom') return section.customText?.trim() || '尚未輸入固定文字';
    const layoutLabel = section.layout === 'singleLine' ? '單行顯示' : '分行顯示';
    return `${section.fields.length} 個欄位 · ${layoutLabel}`;
  };

  if (loadState !== 'ready') {
    return <IosScreen><IosNavBar title="進度回報" /><View style={{ padding: 24, gap: 16 }}>
      {loadState === 'loading' ? <ActivityIndicator color={AppTheme.accentSoft} /> : <>
        <Text style={{ color: AppTheme.text }}>無法讀取進度資料。原有內容已保留，請重試。</Text>
        <TouchableOpacity accessibilityRole="button" onPress={() => { setLoadState('loading'); void loadData(); }}><Text style={{ color: AppTheme.accentSoft }}>重新載入</Text></TouchableOpacity>
      </>}
    </View></IosScreen>;
  }

  const openAutofill = () => {
    Keyboard.dismiss();
    if (aiInputTemplate.current !== activeTemplateId) setAiInput('');
    aiInputTemplate.current = activeTemplateId;
    setAiResultMessage('');
    setShowAutofill(true);
  };
  const closeAutofill = () => {
    Keyboard.dismiss();
    if (recorderState.isRecording || aiAbortControllerRef.current) void cancelAiAction();
    setShowAutofill(false);
  };
  const chooseTemplate = () => { Keyboard.dismiss(); setChoosingTemplate(true); };
  const showLegacyManagerNames = activeTemplate?.formatMode !== 'builder'
    || activeTemplate.builderSections?.some(section => section.enabled && section.kind === 'manpower' && section.fields.includes('managerNames'));
  const legacyOptions = <ReportOptions fill={openAutofill} choose={chooseTemplate} edit={() => openTemplateEditor()} />;

  return (
    <IosScreen>
      {!choosingTemplate && activeTemplate && !activeTemplate.guide && <ReportBackBar title="進度回報" subtitle={activeTemplate?.name} back={chooseTemplate} backLabel="返回選擇範本" right={legacyOptions} showHome />}

      {choosingTemplate || !activeTemplate ? <ProgressTemplatePicker templates={templates} selected={activeTemplateId}
        generate={generateGuide} updateList={updateTemplateList}
        select={id => { selectTemplate(id); setGuidePage('form'); setLegacyPreview(false); setChoosingTemplate(false); }}
        today={today} values={guideValues} work={workItems} done={completedWorkItems} extras={customAnswers}
        save={async t => { await saveGuide(t); setGuidePage('form'); setChoosingTemplate(false); }}
      /> : activeTemplate?.guide ? <GuidedProgressReport key={activeTemplate.id} page={guidePage} setPage={setGuidePage}
        template={{ id: activeTemplate.id, name: activeTemplate.name, guide: activeTemplate.guide }}
        today={today} values={guideValues} change={changeGuideValue} extras={customAnswers} changeExtra={(id, value) => {
          setCustomAnswers(prev => ({ ...prev, [id]: value }));
          void saveGlobalData({ customAnswers: { [id]: value } });
        }}
        work={workItems} done={completedWorkItems} patch={patchWorkItems} preview={previewText} copy={copyToLINE}
        choose={chooseTemplate} autofill={openAutofill} save={saveGuide}
      /> : legacyPreview ? <ReportPreview title={activeTemplate?.name || '回報預覽'} text={previewText}
        back={() => setLegacyPreview(false)} copy={copyToLINE} /> : <>
      <AppKeyboardAwareScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.pageContent,
          { paddingBottom: 8 },
        ]}
        bottomOffset={56}
        disableScrollOnKeyboardHide
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View style={styles.topStack}>
            <View style={styles.card}>
              {renderSectionHeader('基本資料', '回報資訊', '標題、天氣與現場管理人員')}
              <ReportDateStrip selectedDate={reportDate} onSelectDate={d => changeGuideValue('date', d)} />
              <View style={styles.fieldBlock}>
                <View style={styles.fieldHeader}>
                  <Text style={styles.fieldLabelInline}>回報標題</Text>
                  {renderFastInputTrigger('title')}
                </View>
                <ClearableTextInput
                  style={styles.input}
                  value={reportTitle}
                  onChangeText={(text) => {
                    setReportTitle(text);
                    saveGlobalData({ reportTitle: text, weather, managerCount, managerNames, notes, todoItems });
                  }}
                />
              </View>
              <View style={styles.twoColumnRow}>
                <View style={styles.columnField}>
                  <View style={styles.fieldHeader}>
                    <Text style={styles.fieldLabelInline}>天氣</Text>
                    {renderFastInputTrigger('weather')}
                  </View>
                  <ClearableTextInput style={styles.input} value={weather} onChangeText={(text) => { setWeather(text); saveGlobalData({ reportTitle, weather: text, managerCount, managerNames, notes, todoItems }); }} />
                </View>
                {showLegacyManagerNames && <View style={[styles.columnField, { flex: 2 }]}>
                  <View style={styles.fieldHeader}>
                    <Text style={styles.fieldLabelInline}>管理人員名單</Text>
                    {renderFastInputTrigger('managerNames')}
                  </View>
                  <ClearableTextInput style={styles.input} value={managerNames} onChangeText={(text) => { setManagerNames(text); saveGlobalData({ reportTitle, weather, managerCount, managerNames: text, notes, todoItems }); }} />
                </View>}
              </View>
              <View style={styles.fieldBlock}>
                <View style={styles.fieldHeader}>
                  <Text style={styles.fieldLabelInline}>管理人員人數</Text>
                  <Text style={styles.valueCaption}>{managerCount || '0'} 人</Text>
                </View>
                <View style={styles.managerCountRow}>
                  <TouchableOpacity onPress={() => { const next = Math.max(0, (parseInt(managerCount, 10) || 0) - 1); setManagerCount(String(next)); saveGlobalData({ reportTitle, weather, managerCount: String(next), managerNames, notes, todoItems }); }} style={styles.stepButton}>
                    <Ionicons name="remove" size={18} color={AppTheme.text} />
                  </TouchableOpacity>
                  <Slider style={{ flex: 1 }} minimumValue={0} maximumValue={30} step={1} value={parseInt(managerCount, 10) || 0} onValueChange={(value) => { setManagerCount(String(value)); saveGlobalData({ reportTitle, weather, managerCount: String(value), managerNames, notes, todoItems }); }} minimumTrackTintColor={AppTheme.accentSoft} maximumTrackTintColor={AppThemeHex.border} thumbTintColor={AppTheme.accentSoft} />
                  <TouchableOpacity onPress={() => { const next = Math.min(30, (parseInt(managerCount, 10) || 0) + 1); setManagerCount(String(next)); saveGlobalData({ reportTitle, weather, managerCount: String(next), managerNames, notes, todoItems }); }} style={styles.stepButton}>
                    <Ionicons name="add" size={18} color={AppTheme.text} />
                  </TouchableOpacity>
                  <ClearableTextInput style={styles.countInput} value={managerCount} keyboardType="number-pad" onChangeText={(text) => { const value = text.replace(/[^0-9]/g, ''); setManagerCount(value); saveGlobalData({ reportTitle, weather, managerCount: value, managerNames, notes, todoItems }); }} />
                </View>
              </View>
              <View style={styles.twoColumnRow}>
                <View style={styles.columnField}>
                  <Text style={styles.fieldLabelInline}>實際出工人數</Text>
                  <ClearableTextInput
                    style={styles.input}
                    value={actualWorkerCount}
                    keyboardType="number-pad"
                    placeholder={String(assignedWorkerCount)}
                    placeholderTextColor={AppTheme.textDim}
                    onChangeText={(text) => {
                      const value = text.replace(/[^0-9]/g, '');
                      setActualWorkerCount(value);
                      saveGlobalData({ actualWorkerCount: value });
                    }}
                  />
                </View>
                {activeReportMode === 'company' ? (
                  <View style={[styles.columnField, { flex: 2 }]}>
                    <Text style={styles.fieldLabelInline}>額外出席人員</Text>
                    <ClearableTextInput
                      style={styles.input}
                      value={extraAttendees}
                      placeholder="例如：溫經理、麒翔"
                      placeholderTextColor={AppTheme.textDim}
                      onChangeText={(text) => {
                        setExtraAttendees(text);
                        saveGlobalData({ extraAttendees: text });
                      }}
                    />
                  </View>
                ) : null}
              </View>
              <View style={[
                styles.workerCheckBanner,
                actualWorkerCount && Number(actualWorkerCount) !== assignedWorkerCount && styles.workerCheckBannerWarning,
              ]}>
                <Ionicons
                  name={actualWorkerCount && Number(actualWorkerCount) !== assignedWorkerCount ? 'warning-outline' : 'checkmark-circle-outline'}
                  size={18}
                  color={actualWorkerCount && Number(actualWorkerCount) !== assignedWorkerCount ? AppTheme.warning : AppTheme.success}
                />
                <Text style={styles.workerCheckText}>
                  工項人數加總 {assignedWorkerCount} 人
                  {actualWorkerCount && Number(actualWorkerCount) !== assignedWorkerCount
                    ? `，與實際出工 ${actualWorkerCount} 人相差 ${Math.abs(Number(actualWorkerCount) - assignedWorkerCount)} 人，請確認是否有未分配人員。`
                    : '，目前人數一致。'}
                </Text>
              </View>
            </View>
          </View>
        </TouchableWithoutFeedback>

        <View style={styles.sectionBlock}>
          {renderSectionHeader('工作內容', '今日工項', '同名工項再次經 AI 分析時會更新，不會重複新增', workItems.length)}
          <View style={styles.addContainer}>
          <ClearableTextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="輸入新的工項名稱"
            placeholderTextColor={AppTheme.textDim}
            value={newWorkItemName}
            onChangeText={setNewWorkItemName}
           />
          {renderFastInputTrigger('new_work')}
          <TouchableOpacity style={styles.addButton} onPress={() => addNewWorkItem(false)}>
            <Ionicons name="add" size={20} color={AppTheme.white} />
            <Text style={styles.addButtonText}>新增</Text>
          </TouchableOpacity>
          </View>

          {renderWorkItems(workItems, false)}
        </View>

        <View style={styles.sectionBlock}>
          {renderSectionHeader('完成紀錄', '已完成工作', '只顯示已經完成且可對外回報的內容', completedWorkItems.length)}
          <View style={styles.addContainer}>
          <ClearableTextInput
            style={[styles.input, { flex: 1 }]}
            placeholder="輸入已完成工作名稱"
            placeholderTextColor={AppTheme.textDim}
            value={newCompletedWorkItemName}
            onChangeText={setNewCompletedWorkItemName}
           />
          {renderFastInputTrigger('new_cwork')}
          <TouchableOpacity style={styles.addButton} onPress={() => addNewWorkItem(true)}>
            <Ionicons name="add" size={20} color={AppTheme.white} />
            <Text style={styles.addButtonText}>新增</Text>
          </TouchableOpacity>
          </View>

          {renderWorkItems(completedWorkItems, true)}
        </View>

        <View style={styles.card}>
          {renderSectionHeader('補充資訊', '備註與待辦', '不屬於單一工項的補充內容')}
          <View style={styles.fieldBlock}>
            <View style={styles.fieldHeader}>
              <Text style={styles.fieldLabelInline}>備註事項</Text>
            {renderFastInputTrigger('notes')}
          </View>
            <ClearableTextInput
              style={[styles.input, styles.compactTextArea]}
              placeholder="輸入備註..."
              placeholderTextColor={AppTheme.textDim}
              value={notes}
              onChangeText={(t) => { setNotes(t); saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes: t, todoItems }); }}
              multiline
            />
          </View>

          <View style={styles.fieldBlock}>
            <View style={styles.fieldHeader}>
              <Text style={styles.fieldLabelInline}>待辦事項</Text>
            {renderFastInputTrigger('todo')}
          </View>
            <ClearableTextInput
              style={[styles.input, styles.compactTextArea]}
              placeholder="輸入待辦事項..."
              placeholderTextColor={AppTheme.textDim}
              value={todoItems}
              onChangeText={(t) => { setTodoItems(t); saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes, todoItems: t }); }}
              multiline
            />
          </View>
        </View>

      </AppKeyboardAwareScrollView>
      <ReportFooter><ReportAction primary title="預覽回報" onPress={() => { Keyboard.dismiss(); setLegacyPreview(true); }} /></ReportFooter>
      </>}

      <Modal visible={showAutofill} animationType="slide" onRequestClose={closeAutofill}>
        <IosScreen>
          <ReportBackBar title="AI 自動填寫" back={closeAutofill} />
          <AppKeyboardAwareScrollView style={styles.scroll} contentContainerStyle={[styles.pageContent, { paddingBottom: modalBottomInset }]}>
            <View style={[styles.card, styles.aiCard]}>
              <Text style={styles.cardTitle}>{activeTemplate?.name}</Text>
              <Text style={styles.cardSubtitle}>{isAiConfigured ? '貼上今天的工地紀錄，或用語音輸入。' : '請先設定 AI 服務網址。'}</Text>
              <ClearableTextInput
                style={styles.aiInput}
                accessibilityLabel="今日回報內容"
                value={aiInput}
                onChangeText={text => { setAiInput(text); setAiResultMessage(''); }}
                editable={!recorderState.isRecording && !aiProcessingLabel}
                multiline
                textAlignVertical="top"
                placeholder="例如：今天晴天，管理 3 人；59F 預埋件安裝 12 組，完成 8 組；明天要追材料進場…"
                placeholderTextColor={AppTheme.textMuted}
              />
              {recorderState.isRecording ? (
                <View style={styles.recordingStatus}>
                  <View style={styles.recordingDot} />
                  <Text style={styles.recordingText}>
                    錄音中 {Math.max(1, Math.round(recorderState.durationMillis / 1000))} 秒
                  </Text>
                  <Text style={styles.recordingHint}>說完後按「結束並填入」</Text>
                </View>
              ) : null}
              {aiProcessingLabel ? (
                <View style={styles.processingRow}>
                  <ActivityIndicator color={AppTheme.accentSoft} />
                  <Text style={styles.processingText}>{aiProcessingLabel}</Text>
                </View>
              ) : null}
              {aiResultMessage ? (
                <View style={styles.aiResultBanner}>
                  <Ionicons name="checkmark-circle-outline" size={18} color={AppTheme.success} />
                  <Text style={styles.aiResultText}>{aiResultMessage}</Text>
                </View>
              ) : null}
              <View style={styles.aiActions}>
                {recorderState.isRecording || aiProcessingLabel ? (
                  <TouchableOpacity style={styles.cancelAiButton} onPress={cancelAiAction}>
                    <Text style={styles.cancelAiText}>取消</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity style={styles.voiceButton} onPress={startAiRecording}>
                    <Ionicons name="mic" size={19} color={AppTheme.accentSoft} />
                    <Text style={styles.voiceButtonText}>語音輸入</Text>
                  </TouchableOpacity>
                )}
                {recorderState.isRecording ? (
                  <TouchableOpacity style={styles.primaryAiButton} onPress={stopAiRecording}>
                    <Ionicons name="stop-circle" size={19} color={AppTheme.white} />
                    <Text style={styles.primaryAiButtonText}>結束並填入</Text>
                  </TouchableOpacity>
                ) : aiProcessingLabel ? (
                  <View style={[styles.primaryAiButton, styles.disabledButton]}>
                    <Text style={styles.primaryAiButtonText}>處理中</Text>
                  </View>
                ) : (
                  <TouchableOpacity accessibilityRole="button" disabled={!aiInput.trim()} style={[styles.primaryAiButton, !aiInput.trim() && styles.disabledButton]} onPress={() => { Keyboard.dismiss(); void runAiAnalysis(aiInput); }}>
                    <Ionicons name="sparkles" size={18} color={AppTheme.white} />
                    <Text style={styles.primaryAiButtonText}>AI 分析並填入</Text>
                  </TouchableOpacity>
                )}
              </View>
              {aiResultMessage.startsWith('AI 已填入') &&
                <ReportAction title="返回查看回報" onPress={closeAutofill} />}
            </View>
          </AppKeyboardAwareScrollView>
        </IosScreen>
      </Modal>

      {/* Template Settings Modal */}
      <Modal visible={showTemplateModal} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <GestureHandlerRootView style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <TouchableOpacity onPress={() => editingBuilderSection ? setEditingBuilderSectionId(null) : setShowTemplateModal(false)}
                style={styles.modalBackBtn} accessibilityLabel="返回">
                <Ionicons name="chevron-back" size={23} color={AppTheme.accentSoft} /><Text style={styles.modalBackText}>返回</Text>
              </TouchableOpacity>
              <Text style={styles.modalTitle} numberOfLines={1}>{editingBuilderSection?.title || '自訂範本'}</Text>
            </View>

            {editingBuilderSection ? (
              <ScrollView
                style={styles.modalBody}
                contentContainerStyle={styles.sectionEditorContent}
                keyboardShouldPersistTaps="handled"
                contentInsetAdjustmentBehavior="automatic"
              >
                <View style={styles.sectionEditorIntro}>
                  <View style={styles.sectionIconLarge}>
                    <Ionicons
                      name={getBuilderSectionMeta(editingBuilderSection).icon}
                      size={24}
                      color={AppTheme.accentSoft}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.sectionEditorTitle}>設定這個回報區塊</Text>
                    <Text style={styles.sectionEditorSubtitle}>
                      {getBuilderSectionMeta(editingBuilderSection).description}
                    </Text>
                  </View>
                  <AppSwitch
                    value={editingBuilderSection.enabled}
                    onValueChange={(enabled) => updateBuilderSection(
                      editingBuilderSection.id,
                      (section) => ({ ...section, enabled })
                    )}
                  />
                </View>

                <View style={styles.builderSettingsGroup}>
                  <Text style={styles.builderGroupTitle}>
                    {editingBuilderSection.kind === 'basic' ? '設定名稱' : '回報中的區塊標題'}
                  </Text>
                  <ClearableTextInput
                    style={styles.templateNameInput}
                    value={editingBuilderSection.title}
                    onChangeText={(title) => updateBuilderSection(
                      editingBuilderSection.id,
                      (section) => ({ ...section, title })
                    )}
                    placeholder="輸入區塊標題"
                    placeholderTextColor={AppTheme.textMuted}
                  />
                  {editingBuilderSection.kind === 'basic' ? (
                    <Text style={styles.builderHelperText}>這個名稱只用於設定畫面，不會輸出到回報。</Text>
                  ) : null}
                </View>

                {availableBuilderFields(editingBuilderSection).length > 0 ? (
                  <View style={styles.builderSettingsGroup}>
                    <Text style={styles.builderGroupTitle}>要顯示哪些內容</Text>
                    <Text style={styles.builderHelperText}>關閉不需要的欄位，預覽會立即更新。</Text>
                    <View style={styles.builderOptionList}>
                      {availableBuilderFields(editingBuilderSection).map((fieldOption, index) => {
                        const selected = editingBuilderSection.fields.includes(fieldOption.key);
                        return (
                          <View
                            key={fieldOption.key}
                            style={[
                              styles.builderOptionRow,
                              index > 0 && styles.builderOptionRowBorder,
                            ]}
                          >
                            <View style={{ flex: 1 }}>
                              <Text style={styles.builderOptionTitle}>{fieldOption.label}</Text>
                              <Text style={styles.builderOptionDescription} numberOfLines={1}>
                                {fieldOption.description}
                              </Text>
                            </View>
                            <AppSwitch
                              value={selected}
                              onValueChange={(enabled) => updateBuilderSection(
                                editingBuilderSection.id,
                                (section) => ({
                                  ...section,
                                  fields: enabled
                                    ? [...section.fields, fieldOption.key]
                                    : section.fields.filter((key) => key !== fieldOption.key),
                                })
                              )}
                            />
                          </View>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {['basic', 'manpower', 'workItems', 'completed'].includes(editingBuilderSection.kind) ? (
                  <View style={styles.builderSettingsGroup}>
                    <Text style={styles.builderGroupTitle}>排列方式</Text>
                    <View style={styles.builderSegmentedControl}>
                      {[
                        { value: 'multiline' as const, label: '分行顯示', icon: 'reorder-two-outline' as const },
                        { value: 'singleLine' as const, label: '單行精簡', icon: 'remove-outline' as const },
                      ].map((option) => {
                        const selected = editingBuilderSection.layout === option.value;
                        return (
                          <TouchableOpacity
                            key={option.value}
                            style={[styles.builderSegment, selected && styles.builderSegmentActive]}
                            onPress={() => updateBuilderSection(
                              editingBuilderSection.id,
                              (section) => ({ ...section, layout: option.value })
                            )}
                          >
                            <Ionicons name={option.icon} size={17} color={selected ? AppTheme.white : AppTheme.textMuted} />
                            <Text style={[styles.builderSegmentText, selected && styles.builderSegmentTextActive]}>
                              {option.label}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                ) : null}

                {editingBuilderSection.kind === 'custom' ? (
                  <View style={styles.builderSettingsGroup}>
                    <Text style={styles.builderGroupTitle}>固定文字內容</Text>
                    <ClearableTextInput
                      style={styles.builderCustomTextInput}
                      value={editingBuilderSection.customText || ''}
                      onChangeText={(customText) => updateBuilderSection(
                        editingBuilderSection.id,
                        (section) => ({ ...section, customText })
                      )}
                      multiline
                      textAlignVertical="top"
                      placeholder="輸入要固定顯示在回報中的文字"
                      placeholderTextColor={AppTheme.textMuted}
                    />
                    <TouchableOpacity
                      style={styles.deleteCustomSectionButton}
                      onPress={() => deleteCustomBuilderSection(editingBuilderSection.id)}
                    >
                      <Ionicons name="trash-outline" size={18} color={AppTheme.dangerBright} />
                      <Text style={styles.deleteCustomSectionText}>刪除這個文字區塊</Text>
                    </TouchableOpacity>
                  </View>
                ) : null}

                <View style={styles.inlinePreviewCard}>
                  <View style={styles.inlinePreviewHeader}>
                    <Ionicons name="eye-outline" size={18} color={AppTheme.accentSoft} />
                    <Text style={styles.inlinePreviewTitle}>即時預覽</Text>
                  </View>
                  <Text selectable style={styles.inlinePreviewText}>{editingTemplatePreview}</Text>
                </View>
              </ScrollView>
            ) : (
              <>
                <View style={styles.templateEditorTop}>
                  <Text style={styles.modalLabel}>格式名稱</Text>
                  <ClearableTextInput
                    style={styles.templateNameInput}
                    value={editingTemplate?.name || ''}
                    onChangeText={(name) => setEditingTemplate((current) => current ? { ...current, name } : null)}
                    placeholder="例如：業主每日出工回報"
                    placeholderTextColor={AppTheme.textMuted}
                  />
                  <View style={styles.templateTabs}>
                    {[
                      { value: 'builder' as const, label: '內容與順序', icon: 'list-outline' as const },
                      { value: 'preview' as const, label: '即時預覽', icon: 'eye-outline' as const },
                    ].map((tab) => {
                      const selected = templateEditorTab === tab.value;
                      return (
                        <TouchableOpacity
                          key={tab.value}
                          style={[styles.templateTab, selected && styles.templateTabActive]}
                          onPress={() => setTemplateEditorTab(tab.value)}
                        >
                          <Ionicons name={tab.icon} size={17} color={selected ? AppTheme.white : AppTheme.textMuted} />
                          <Text style={[styles.templateTabText, selected && styles.templateTabTextActive]}>{tab.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                {templateEditorTab === 'builder' ? (
                  <ScrollView
                    style={styles.modalBody}
                    contentContainerStyle={styles.builderListContent}
                    keyboardShouldPersistTaps="handled"
                    scrollEnabled={!isTemplateDragging}
                    contentInsetAdjustmentBehavior="automatic"
                  >
                    {editingTemplate?.formatMode === 'advanced' ? (
                      <View style={styles.advancedModeBanner}>
                        <Ionicons name="code-slash-outline" size={20} color={AppTheme.warning} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.advancedModeBannerTitle}>目前使用進階樣板輸出</Text>
                          <Text style={styles.advancedModeBannerText}>調整下方區塊後，會自動切回簡易積木模式。</Text>
                        </View>
                      </View>
                    ) : null}

                    <View style={styles.aiFormatCard}>
                      <View style={styles.aiFormatHeader}>
                        <View style={styles.aiFormatIcon}>
                          <Ionicons name="sparkles" size={18} color={AppTheme.accentSoft} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.builderGroupTitle}>貼上業主範例，AI 幫您整理格式</Text>
                          <Text style={styles.builderHelperText}>只會調整區塊、名稱與順序，不會把範例內容寫進今天的回報。</Text>
                        </View>
                      </View>
                      <ClearableTextInput
                        style={styles.formatSampleInput}
                        value={formatSample}
                        onChangeText={setFormatSample}
                        multiline
                        textAlignVertical="top"
                        placeholder="把公司或工地要求的完整回報範例貼在這裡…"
                        placeholderTextColor={AppTheme.textMuted}
                      />
                      <TouchableOpacity
                        style={[styles.analyzeFormatButton, (!formatSample.trim() || isAnalyzingFormatSample) && styles.disabledButton]}
                        disabled={!formatSample.trim() || isAnalyzingFormatSample}
                        onPress={analyzeFormatSample}
                      >
                        {isAnalyzingFormatSample ? <ActivityIndicator color={AppTheme.white} /> : <Ionicons name="color-wand-outline" size={18} color={AppTheme.white} />}
                        <Text style={styles.primaryAiButtonText}>{isAnalyzingFormatSample ? '正在分析格式' : 'AI 建立格式'}</Text>
                      </TouchableOpacity>
                    </View>

                    <View style={styles.builderInstruction}>
                      <Ionicons name="hand-left-outline" size={20} color={AppTheme.accentSoft} />
                      <Text style={styles.builderInstructionText}>
                        長按左側把手可調整順序；點擊區塊可選擇欄位與顯示方式。
                      </Text>
                    </View>

                    <View style={styles.builderRows}>
                      {editingBuilderSections.map((section, index) => {
                        const meta = getBuilderSectionMeta(section);
                        return (
                          <DraggableBuilderSectionRow
                            key={section.id}
                            index={index}
                            count={editingBuilderSections.length}
                            onMove={moveBuilderSection}
                            onDragActiveChange={setIsTemplateDragging}
                          >
                            <TouchableOpacity
                              style={styles.builderRowMain}
                              onPress={() => setEditingBuilderSectionId(section.id)}
                              activeOpacity={0.7}
                            >
                              <View style={[styles.builderRowIcon, !section.enabled && styles.builderRowIconDisabled]}>
                                <Ionicons name={meta.icon} size={20} color={section.enabled ? AppTheme.accentSoft : AppTheme.textDim} />
                              </View>
                              <View style={styles.builderRowCopy}>
                                <Text style={[styles.builderRowTitle, !section.enabled && styles.builderRowTitleDisabled]} numberOfLines={1}>
                                  {section.title}
                                </Text>
                                <Text style={styles.builderRowSummary} numberOfLines={1}>
                                  {getBuilderSectionSummary(section)}
                                </Text>
                              </View>
                              <Ionicons name="chevron-forward" size={19} color={AppTheme.textDim} />
                            </TouchableOpacity>
                            <AppSwitch
                              value={section.enabled}
                              onValueChange={(enabled) => updateBuilderSection(
                                section.id,
                                (current) => ({ ...current, enabled })
                              )}
                              style={styles.builderRowSwitch}
                            />
                          </DraggableBuilderSectionRow>
                        );
                      })}
                    </View>

                    <TouchableOpacity style={styles.addCustomSectionButton} onPress={addCustomBuilderSection}>
                      <Ionicons name="add-circle-outline" size={20} color={AppTheme.accentSoft} />
                      <Text style={styles.addCustomSectionText}>新增自訂文字區塊</Text>
                    </TouchableOpacity>

                    <View style={styles.advancedDisclosure}>
                      <TouchableOpacity
                        style={styles.advancedDisclosureHeader}
                        onPress={() => setShowAdvancedTemplateEditor((visible) => !visible)}
                      >
                        <View style={styles.advancedDisclosureIcon}>
                          <Ionicons name="code-slash-outline" size={18} color={AppTheme.textMuted} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.advancedDisclosureTitle}>進階樣板編輯</Text>
                          <Text style={styles.advancedDisclosureText}>只有特殊格式才需要使用</Text>
                        </View>
                        {editingTemplate?.formatMode === 'advanced' ? (
                          <View style={styles.inUseBadge}><Text style={styles.inUseBadgeText}>使用中</Text></View>
                        ) : null}
                        <Ionicons
                          name={showAdvancedTemplateEditor ? 'chevron-up' : 'chevron-down'}
                          size={19}
                          color={AppTheme.textDim}
                        />
                      </TouchableOpacity>

                      {showAdvancedTemplateEditor ? (
                        <View style={styles.advancedEditorContent}>
                          <View style={styles.advancedWarning}>
                            <Ionicons name="warning-outline" size={19} color={AppTheme.warning} />
                            <Text style={styles.advancedWarningText}>進階模式需要保留雙大括號變數，通常不建議修改。</Text>
                          </View>
                          <View style={styles.builderSegmentedControl}>
                            <TouchableOpacity
                              style={[styles.builderSegment, editingTemplate?.formatMode !== 'advanced' && styles.builderSegmentActive]}
                              onPress={() => setEditingTemplate((current) => current ? { ...current, formatMode: 'builder' } : null)}
                            >
                              <Text style={[styles.builderSegmentText, editingTemplate?.formatMode !== 'advanced' && styles.builderSegmentTextActive]}>使用簡易積木</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                              style={[styles.builderSegment, editingTemplate?.formatMode === 'advanced' && styles.builderSegmentActive]}
                              onPress={() => setEditingTemplate((current) => current ? { ...current, formatMode: 'advanced' } : null)}
                            >
                              <Text style={[styles.builderSegmentText, editingTemplate?.formatMode === 'advanced' && styles.builderSegmentTextActive]}>使用進階樣板</Text>
                            </TouchableOpacity>
                          </View>
                          <Text style={styles.modalLabel}>報表主體</Text>
                          <View style={styles.editorContainer}>
                            <View style={styles.toolbar}>
                              {['標題', '日期', '天氣', '管理人員人數', '管理人員名單', '總出工數', '工項列表', '已完成工作', '待辦事項', '備註'].map((variable) => (
                                <TouchableOpacity key={variable} style={styles.varBtn} onPress={() => insertVariableWebView(variable)}>
                                  <Text style={styles.varBtnText}>+{variable}</Text>
                                </TouchableOpacity>
                              ))}
                            </View>
                            <View style={styles.webEditorHeight}>
                              <WebView<object>
                                ref={webviewRef}
                                source={{ html: EDITOR_HTML }}
                                style={{ flex: 1, backgroundColor: 'transparent' }}
                                onMessage={handleWebViewMessage}
                                javaScriptEnabled
                                scrollEnabled
                                onLoadEnd={() => {
                                  if (webviewRef.current && editingTemplate) {
                                    webviewRef.current.postMessage(JSON.stringify({ type: 'init', content: editingTemplate.content }));
                                  }
                                }}
                              />
                            </View>
                          </View>
                          <Text style={styles.modalLabel}>每筆工項的進階格式</Text>
                          <ClearableTextInput
                            style={styles.itemFormatInput}
                            value={editingTemplate?.itemFormat || ''}
                            onChangeText={(itemFormat) => setEditingTemplate((current) => current ? { ...current, itemFormat } : null)}
                            multiline
                            textAlignVertical="top"
                            placeholder="{{序號}}. {{名稱}}"
                            placeholderTextColor={AppTheme.textMuted}
                          />
                        </View>
                      ) : null}
                    </View>
                  </ScrollView>
                ) : (
                  <ScrollView
                    style={styles.modalBody}
                    contentContainerStyle={styles.previewEditorContent}
                    contentInsetAdjustmentBehavior="automatic"
                  >
                    <View style={styles.previewModeHeader}>
                      <View style={styles.previewModeIcon}>
                        <Ionicons name="eye-outline" size={22} color={AppTheme.accentSoft} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.previewModeTitle}>實際輸出內容</Text>
                        <Text style={styles.previewModeSubtitle}>所有調整都會立即顯示，不需要先儲存。</Text>
                      </View>
                    </View>
                    <Text selectable style={styles.builderFullPreview}>{editingTemplatePreview || '目前沒有可預覽的內容'}</Text>
                    <View style={styles.previewTip}>
                      <Ionicons name="information-circle-outline" size={18} color={AppTheme.textMuted} />
                      <Text style={styles.previewTipText}>儲存後，首頁的複製回報會使用這個格式。</Text>
                    </View>
                  </ScrollView>
                )}
              </>
            )}

            <View style={[styles.modalFooter, { paddingBottom: footerPadding }]}>
              <TouchableOpacity
                style={styles.modalSaveBtn}
                onPress={() => {
                  if (editingBuilderSection) {
                    setEditingBuilderSectionId(null);
                    return;
                  }
                  if (editingTemplate) {
                    if (!editingTemplate.name.trim()) {
                      Alert.alert('請輸入格式名稱');
                      return;
                    }
                    const normalizedTemplate: ReportTemplate = {
                      ...editingTemplate,
                      name: editingTemplate.name.trim(),
                      builderSections: normalizeBuilderSections(editingTemplate.builderSections) ||
                        createBuilderSectionsForMode(getReportModeFromTemplate(editingTemplate)),
                    };
                    const exists = templates.some((template) => template.id === normalizedTemplate.id);
                    const newTemplates = exists
                      ? templates.map((template) => template.id === normalizedTemplate.id ? normalizedTemplate : template)
                      : [...templates, normalizedTemplate];
                    setTemplates(newTemplates);
                    setActiveTemplateId(normalizedTemplate.id);
                    AsyncStorage.multiSet([
                      [TEMPLATES_KEY, JSON.stringify(newTemplates)],
                      [ACTIVE_TEMPLATE_KEY, normalizedTemplate.id],
                    ]).catch(() => {});
                  }
                  setShowTemplateModal(false);
                }}
              >
                <Text style={styles.modalSaveBtnText}>
                  {editingBuilderSection ? '完成區塊設定' : '儲存回報格式'}
                </Text>
              </TouchableOpacity>
            </View>
          </GestureHandlerRootView>
        </KeyboardAvoidingView>
      </Modal>

      <Modal visible={showFastInput} animationType="slide" onRequestClose={() => setShowFastInput(false)}>
        <IosScreen>
          <ReportBackBar title="快速輸入" back={() => setShowFastInput(false)} />
          <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
            <View style={styles.fastInputEditor}>
              <ClearableTextInput style={styles.fastInputText} accessibilityLabel="快速輸入內容"
                value={getFocusedInputValue()} onChangeText={updateFocusedInputValue} multiline
                placeholder="點選下方選項快速輸入" placeholderTextColor={AppTheme.textMuted} />
              <ReportAction title="上一動" onPress={undoFastInput} disabled={!fastInputHistory.length} />
            </View>
            <FastInputPanel
              siteCategories={siteCategories}
              onAppend={appendFastInputText}
              onToggleCategory={handleToggleCategory}
              onUpdateCategories={(categories) => {
                setSiteCategories(categories);
                saveSitePresets(categories).catch(() => Alert.alert('儲存失敗', '常用詞未儲存，請稍後再試。'));
              }}
              currentText={getFocusedInputValue()}
              projectName=""
              onSelectProject={() => {}}
              defaultFloor="12"
              rememberLastFloor={true}
            />
          </KeyboardAvoidingView>
        </IosScreen>
      </Modal>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  pageContent: {
    paddingHorizontal: AppTheme.spacing.md,
    paddingTop: 12,
    gap: 11,
  },
  topStack: { gap: 11 },
  sectionBlock: { gap: AppTheme.spacing.sm },
  modalOverlay: { flex: 1, backgroundColor: AppTheme.overlay, justifyContent: 'flex-end' },
  modalContent: { backgroundColor: AppTheme.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, height: '90%', overflow: 'hidden' },
  modalHeader: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: AppTheme.card, position: 'relative' },
  modalTitle: { color: AppTheme.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginHorizontal: 32 },
  modalCloseBtn: { padding: 4, position: 'absolute', right: 16, top: 14 },
  modalBackBtn: { minHeight: 44, flexDirection: 'row', alignItems: 'center', position: 'absolute', left: 10, top: 6, zIndex: 2 },
  modalBackText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '600' },
  modalBody: { flex: 1 },
  modalBodyContent: { padding: 16, gap: 16, paddingBottom: 24 },
  modalLabel: { color: AppTheme.text, fontSize: 15, fontWeight: '700', marginBottom: 6 },
  modalHelp: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18, marginBottom: 8 },
  modalFooter: { padding: 16, borderTopWidth: 1, borderTopColor: AppTheme.card },
  modalSaveBtn: { backgroundColor: AppTheme.accentDeep, padding: 14, borderRadius: 12, alignItems: 'center' },
  modalSaveBtnText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
  templateEditorField: { gap: 2 },
  templateNameInput: { minHeight: 48, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border, color: AppTheme.text, borderRadius: 12, paddingHorizontal: 12, fontSize: 16 },
  itemFormatInput: { minHeight: 92, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border, color: AppTheme.text, borderRadius: 12, padding: 12, fontSize: 15 },
  webEditorHeight: { height: 250 },
  templateEditorTop: { paddingHorizontal: 16, paddingTop: 14, paddingBottom: 12, gap: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: AppTheme.borderMuted },
  templateTabs: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 12, backgroundColor: AppTheme.inset, marginTop: 4 },
  templateTab: { flex: 1, minHeight: 40, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center', borderRadius: 9 },
  templateTabActive: { backgroundColor: AppTheme.accentStrong },
  templateTabText: { color: AppTheme.textMuted, fontSize: 14, fontWeight: '700' },
  templateTabTextActive: { color: AppTheme.white },
  builderListContent: { padding: 16, gap: 14, paddingBottom: 26 },
  builderInstruction: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 12, backgroundColor: AppTheme.accentMuted },
  builderInstructionText: { flex: 1, color: AppTheme.textSecondary, fontSize: 13, lineHeight: 19 },
  aiFormatCard: { gap: 10, padding: 12, borderRadius: 14, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.accentPressed },
  aiFormatHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  aiFormatIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted },
  formatSampleInput: { minHeight: 96, maxHeight: 180, color: AppTheme.text, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border, borderRadius: 11, paddingHorizontal: 11, paddingVertical: 10, fontSize: 14, lineHeight: 20 },
  analyzeFormatButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, backgroundColor: AppTheme.accentStrong },
  builderRows: { gap: 8 },
  builderRowWrap: { minHeight: 68, flexDirection: 'row', alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card, overflow: 'visible', boxShadow: AppTheme.shadow.card },
  builderDragHandle: { width: 44, minHeight: 66, alignItems: 'center', justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: AppTheme.borderMuted },
  builderRowMain: { flex: 1, minHeight: 66, flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10, paddingRight: 4 },
  builderRowIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted },
  builderRowIconDisabled: { backgroundColor: AppTheme.inset },
  builderRowCopy: { flex: 1, gap: 2 },
  builderRowTitle: { color: AppTheme.text, fontSize: 15, lineHeight: 20, fontWeight: '700' },
  builderRowTitleDisabled: { color: AppTheme.textDim },
  builderRowSummary: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 16 },
  builderRowSwitch: { marginHorizontal: 8 },
  addCustomSectionButton: { minHeight: 48, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: 12, borderWidth: 1, borderColor: AppTheme.border, borderStyle: 'dashed', backgroundColor: AppTheme.inset },
  addCustomSectionText: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '700' },
  advancedModeBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: colorWithAlpha(AppTheme.warning, 0.38), backgroundColor: colorWithAlpha(AppTheme.warning, 0.12) },
  advancedModeBannerTitle: { color: AppTheme.warning, fontSize: 14, fontWeight: '700' },
  advancedModeBannerText: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  advancedDisclosure: { borderRadius: 14, borderWidth: 1, borderColor: AppTheme.borderMuted, backgroundColor: AppTheme.inset, overflow: 'hidden' },
  advancedDisclosureHeader: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 },
  advancedDisclosureIcon: { width: 34, height: 34, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.card },
  advancedDisclosureTitle: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '700' },
  advancedDisclosureText: { color: AppTheme.textDim, fontSize: 12, marginTop: 2 },
  inUseBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 999, backgroundColor: colorWithAlpha(AppTheme.warning, 0.18) },
  inUseBadgeText: { color: AppTheme.warning, fontSize: 11, fontWeight: '700' },
  advancedEditorContent: { gap: 12, padding: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.borderMuted },
  advancedWarning: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, backgroundColor: colorWithAlpha(AppTheme.warning, 0.12) },
  advancedWarningText: { flex: 1, color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  sectionEditorContent: { padding: 16, gap: 16, paddingBottom: 28 },
  sectionEditorIntro: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border },
  sectionIconLarge: { width: 46, height: 46, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted },
  sectionEditorTitle: { color: AppTheme.text, fontSize: 16, lineHeight: 21, fontWeight: '700' },
  sectionEditorSubtitle: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  builderSettingsGroup: { gap: 8 },
  builderGroupTitle: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '700' },
  builderHelperText: { color: AppTheme.textDim, fontSize: 12, lineHeight: 17 },
  builderOptionList: { borderRadius: 14, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.card, overflow: 'hidden' },
  builderOptionRow: { minHeight: 62, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 12, paddingVertical: 8 },
  builderOptionRowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: AppTheme.borderMuted },
  builderOptionTitle: { color: AppTheme.text, fontSize: 15, lineHeight: 20, fontWeight: '600' },
  builderOptionDescription: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 16, marginTop: 2 },
  builderSegmentedControl: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: 12, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.borderMuted },
  builderSegment: { flex: 1, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 9, paddingHorizontal: 8 },
  builderSegmentActive: { backgroundColor: AppTheme.accentStrong },
  builderSegmentText: { color: AppTheme.textMuted, fontSize: 13, fontWeight: '700' },
  builderSegmentTextActive: { color: AppTheme.white },
  builderCustomTextInput: { minHeight: 72, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border, color: AppTheme.text, borderRadius: 12, padding: 12, fontSize: 15, lineHeight: 21 },
  deleteCustomSectionButton: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, backgroundColor: AppTheme.dangerSoft },
  deleteCustomSectionText: { color: AppTheme.dangerBright, fontSize: 14, fontWeight: '700' },
  inlinePreviewCard: { gap: 10, padding: 12, borderRadius: 14, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset },
  inlinePreviewHeader: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  inlinePreviewTitle: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '700' },
  inlinePreviewText: { color: AppTheme.textSecondary, fontSize: 13, lineHeight: 20 },
  previewEditorContent: { padding: 16, gap: 14, paddingBottom: 28 },
  previewModeHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  previewModeIcon: { width: 42, height: 42, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.accentMuted },
  previewModeTitle: { color: AppTheme.text, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  previewModeSubtitle: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 17, marginTop: 2 },
  builderFullPreview: { color: AppTheme.text, fontSize: 15, lineHeight: 23, padding: 15, borderRadius: 14, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset },
  previewTip: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 4 },
  previewTipText: { flex: 1, color: AppTheme.textDim, fontSize: 12, lineHeight: 17 },
  presetButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 13, paddingVertical: 8, borderRadius: 999, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border },
  presetButtonActive: { backgroundColor: AppTheme.accentMuted, borderColor: AppTheme.accent },
  presetButtonText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  formatCard: { gap: 14 },
  formatHeader: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  formatIcon: { width: 40, height: 40, borderRadius: 12, backgroundColor: AppTheme.accentMuted, alignItems: 'center', justifyContent: 'center' },
  reportModeControl: { flexDirection: 'row', gap: 5, padding: 4, borderRadius: 13, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.borderMuted },
  reportModeButton: { flex: 1, minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, borderRadius: 10, paddingHorizontal: 10 },
  reportModeButtonActive: { backgroundColor: AppTheme.accentStrong },
  reportModeButtonText: { color: AppTheme.textMuted, fontSize: 14, fontWeight: '700' },
  reportModeButtonTextActive: { color: AppTheme.white },
  modeExplanationRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  modeExplanationText: { flex: 1, color: AppTheme.textMuted, fontSize: 12, lineHeight: 17 },
  templateScroller: { gap: 8, paddingRight: 8 },
  templateActions: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  secondaryAction: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, borderRadius: 10, borderWidth: 1, borderColor: AppTheme.border, paddingHorizontal: 11, backgroundColor: AppTheme.inset },
  secondaryActionText: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  iconSecondaryAction: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset },
  cardTitle: { color: AppTheme.text, fontSize: 17, lineHeight: 22, fontWeight: '700' },
  cardSubtitle: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  aiCard: { gap: 12, borderWidth: 1, borderColor: AppTheme.accentPressed },
  aiInput: { minHeight: 72, maxHeight: 210, backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border, color: AppTheme.text, borderRadius: 14, paddingHorizontal: 13, paddingTop: 12, paddingBottom: 12, fontSize: 16, lineHeight: 22 },
  aiActions: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  voiceButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: AppTheme.border, backgroundColor: AppTheme.inset },
  voiceButtonText: { color: AppTheme.accentSoft, fontSize: 15, fontWeight: '700' },
  primaryAiButton: { minHeight: 48, flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7, paddingHorizontal: 14, borderRadius: 12, backgroundColor: AppTheme.accentStrong },
  primaryAiButtonText: { color: AppTheme.white, fontSize: 15, fontWeight: '700' },
  cancelAiButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, borderRadius: 12, borderWidth: 1, borderColor: AppTheme.danger, backgroundColor: AppTheme.dangerSoft },
  cancelAiText: { color: AppTheme.dangerBright, fontSize: 15, fontWeight: '700' },
  disabledButton: { opacity: 0.55 },
  recordingStatus: { minHeight: 38, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 10, borderRadius: 10, backgroundColor: AppTheme.dangerSoft },
  recordingDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: AppTheme.dangerBright },
  recordingText: { color: AppTheme.dangerBright, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  recordingHint: { flex: 1, color: AppTheme.textMuted, fontSize: 12, textAlign: 'right' },
  processingRow: { minHeight: 40, flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10, borderRadius: 10, backgroundColor: AppTheme.inset },
  processingText: { color: AppTheme.textSecondary, fontSize: 14, fontWeight: '600' },
  aiResultBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 10, backgroundColor: colorWithAlpha(AppTheme.success, 0.16) },
  aiResultText: { flex: 1, color: AppTheme.textSecondary, fontSize: 13, lineHeight: 18 },
  fastInputEditor: { padding: 8, gap: 5, flexDirection: 'row', alignItems: 'center', backgroundColor: AppTheme.surface },
  fastInputText: { flex: 1, minHeight: 52, maxHeight: 80, color: AppTheme.text, backgroundColor: AppTheme.inset,
    borderColor: AppTheme.border, borderWidth: 1, borderRadius: 8, padding: 8, fontSize: 16, textAlignVertical: 'top' },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 },
  sectionHeaderCopy: { flex: 1 },
  sectionEyebrow: { color: AppTheme.accentSoft, fontSize: 12, lineHeight: 16, fontWeight: '700', letterSpacing: 0.4 },
  sectionHeading: { color: AppTheme.text, fontSize: 21, lineHeight: 27, fontWeight: '700', marginTop: 2 },
  sectionDescription: { color: AppTheme.textMuted, fontSize: 13, lineHeight: 18, marginTop: 2 },
  countBadge: { minWidth: 32, height: 32, borderRadius: 16, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 8 },
  countBadgeText: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  fieldLabelInline: { fontSize: 15, fontWeight: '700', color: AppTheme.text },
  fieldBlock: { gap: 6 },
  fieldHeader: { minHeight: 30, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  twoColumnRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  columnField: { flex: 1, gap: 7 },
  valueCaption: { color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'] },
  managerCountRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  workerCheckBanner: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, padding: 10, borderRadius: 11, backgroundColor: colorWithAlpha(AppTheme.success, 0.13) },
  workerCheckBannerWarning: { backgroundColor: colorWithAlpha(AppTheme.warning, 0.14) },
  workerCheckText: { flex: 1, color: AppTheme.textSecondary, fontSize: 12, lineHeight: 18 },
  stepButton: { width: 42, height: 42, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border },
  countInput: { width: 62, height: 44, textAlign: 'center', backgroundColor: AppTheme.inset, borderWidth: 1, borderColor: AppTheme.border, color: AppTheme.text, borderRadius: 10, paddingHorizontal: 8, fontSize: 16, fontVariant: ['tabular-nums'] },
  sectionTitle: { color: AppTheme.text, fontSize: 16, fontWeight: '600', marginBottom: 8 },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  titleEditRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  titleEditInput: {
    flex: 1,
    backgroundColor: AppTheme.card,
    color: AppTheme.text,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
  },
  titleSaveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: AppTheme.accentStrong,
  },
  titleSaveText: { color: AppTheme.white, fontWeight: '600', fontSize: 15 },
  copyButton: {
    backgroundColor: AppTheme.accentStrong,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginRight: 8,
    minHeight: 44,
    justifyContent: 'center',
  },
  copyButtonText: { color: AppTheme.textOnAccent, fontWeight: '600', fontSize: 14 },
  addContainer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  input: { minHeight: 48, backgroundColor: AppTheme.inset, color: AppTheme.text, borderRadius: 12, borderWidth: 1, borderColor: AppTheme.border, paddingHorizontal: 12, paddingVertical: 10, fontSize: 16 },
  addButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: AppTheme.accentDeep, paddingHorizontal: 14, borderRadius: 12, justifyContent: 'center' },
  addButtonText: { color: AppTheme.white, fontWeight: 'bold' },
  card: { backgroundColor: AppTheme.card, paddingHorizontal: 11, paddingVertical: 13, borderRadius: 12, gap: 9, borderCurve: 'continuous', boxShadow: AppTheme.shadow.card },
  workItemCard: {
    overflow: 'hidden',
    borderRadius: 16,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.card,
    boxShadow: AppTheme.shadow.card,
  },
  workItemHeader: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  workItemIndexBadge: {
    width: 32,
    height: 32,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
    borderWidth: 1,
    borderColor: AppTheme.accentPressed,
  },
  workItemIndexText: {
    color: AppTheme.accentSoft,
    fontSize: 14,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  workItemSummaryButton: { flex: 1, minWidth: 0, gap: 3 },
  workItemSummary: { color: AppTheme.textMuted, fontSize: 12, lineHeight: 16 },
  workItemHeaderActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  workDisclosure: { width: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 9, backgroundColor: AppTheme.elevated, borderColor: AppTheme.accentSoft, borderWidth: 1 },
  workItemIconButton: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workItemTitleEditRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7 },
  workItemTitleInput: {
    flex: 1,
    minHeight: 42,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: AppTheme.accentPressed,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    paddingHorizontal: 11,
    fontSize: 15,
  },
  workItemSaveButton: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentStrong,
  },
  workItemCancelButton: {
    width: 38,
    height: 38,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  workItemSettingsPanel: {
    gap: 10,
    padding: 12,
    paddingTop: 10,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
  },
  workItemSettingsIntro: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingBottom: 2,
  },
  workItemSettingsIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.accentMuted,
  },
  workItemSettingsTitle: { color: AppTheme.text, fontSize: 14, fontWeight: '700' },
  workItemSettingsHint: { color: AppTheme.textMuted, fontSize: 11, lineHeight: 15, marginTop: 1 },
  workFieldCard: {
    gap: 8,
    padding: 11,
    borderRadius: 13,
    borderCurve: 'continuous',
    borderWidth: 1,
    borderColor: AppTheme.borderMuted,
    backgroundColor: AppTheme.card,
  },
  workFieldHeader: { minHeight: 34, flexDirection: 'row', alignItems: 'center', gap: 8 },
  workFieldLabel: { flex: 1, color: AppTheme.textSecondary, fontSize: 13, fontWeight: '700' },
  workFieldActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  workFieldIconButton: {
    width: 34,
    height: 34,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workFieldLabelInput: {
    flex: 1,
    minHeight: 40,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    paddingHorizontal: 10,
    fontSize: 14,
  },
  workFieldDoneButton: {
    minHeight: 40,
    justifyContent: 'center',
    paddingHorizontal: 12,
    borderRadius: 9,
    backgroundColor: AppTheme.accentStrong,
  },
  workFieldDoneText: { color: AppTheme.white, fontSize: 13, fontWeight: '700' },
  workTextInput: { minHeight: 70, textAlignVertical: 'top' },
  workNumberControl: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  workNumberStepButton: {
    width: 42,
    height: 42,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: AppTheme.inset,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
  workNumberInput: {
    flex: 1,
    minHeight: 44,
    borderRadius: 11,
    borderWidth: 1,
    borderColor: AppTheme.border,
    backgroundColor: AppTheme.inset,
    color: AppTheme.text,
    textAlign: 'center',
    paddingHorizontal: 10,
    fontSize: 17,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  workNumberUnit: { color: AppTheme.textMuted, fontSize: 13, fontWeight: '600' },
  addWorkFieldButton: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: AppTheme.accentPressed,
    backgroundColor: AppTheme.accentMuted,
  },
  addWorkFieldText: { flex: 1, color: AppTheme.accentSoft, fontSize: 13, fontWeight: '700' },
  cardHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  workName: { fontSize: 18, fontWeight: '600', color: AppTheme.text },
  editIcon: { fontSize: 16 },
  editContainer: { flexDirection: 'row', alignItems: 'center', flex: 1, gap: 8 },
  editInput: { flex: 1, backgroundColor: AppTheme.border, color: AppTheme.text, borderRadius: 6, padding: 8 },
  saveBtn: { backgroundColor: AppTheme.accentStrong, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  saveText: { color: AppTheme.textOnAccent, fontWeight: '600' },
  cancelBtn: { backgroundColor: AppTheme.textDim, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 6 },
  cancelText: { color: AppTheme.textOnAccent, fontWeight: '600' },
  deleteBtn: { padding: 8, backgroundColor: colorWithAlpha(AppTheme.danger, 0.1), borderRadius: 8 },
  deleteFieldBtn: { backgroundColor: colorWithAlpha(AppTheme.danger, 0.1), paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.danger },
  deleteFieldText: { color: AppTheme.danger, fontWeight: '600', paddingHorizontal: 8 },
  dynamicFieldContainer: { marginBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: AppTheme.border, paddingBottom: 12 },
  dynamicFieldHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  workersContainer: { marginBottom: 12 },
  workersAdjustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  workersAdjustButton: { backgroundColor: AppTheme.border, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 6 },
  workersAdjustText: { color: AppTheme.text, fontWeight: '600' },
  workDateStrip: {
    marginBottom: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: AppTheme.border,
    borderRadius: 12,
    overflow: 'hidden',
  },
  progressInput: { backgroundColor: AppTheme.border, color: AppTheme.text, borderRadius: 8, padding: 10, fontSize: 18, width: 80, textAlign: 'center' },
  addFieldButton: { backgroundColor: AppTheme.border, padding: 8, borderRadius: 8, alignItems: 'center', marginTop: 4, flex: 1, marginHorizontal: 4 },
  addFieldText: { color: AppTheme.accentSoft, fontWeight: '600', fontSize: 13 },
  varBtnRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  varBtn: { backgroundColor: AppTheme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.border },
  varBtnText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '600' },
  fastInputChip: { backgroundColor: AppTheme.inset, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.border, marginRight: 4, marginBottom: 4 },
  fastInputChipText: { color: AppTheme.text, fontSize: 12, fontWeight: '500' },
  fastInputTrigger: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', backgroundColor: AppTheme.inset, borderRadius: 10, borderWidth: 1, borderColor: AppTheme.border },
  fastInputTriggerText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700', marginLeft: 4 },
  editorContainer: { borderWidth: 1, borderColor: AppTheme.elevated, borderRadius: 12, overflow: 'hidden', backgroundColor: AppTheme.inset },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: AppTheme.surface, padding: 10, borderBottomWidth: 1, borderBottomColor: AppTheme.elevated },
  toolbarCompact: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  progressSlash: { color: AppTheme.textSecondary, fontSize: 20, fontWeight: 'bold' },
  progressPercentBox: { backgroundColor: AppTheme.accentMuted, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: AppTheme.accentPressed, marginLeft: 4, flex: 1, alignItems: 'center' },
  progressPercentText: { color: AppTheme.accentSoft, fontSize: 16, fontWeight: '700' },
  compactTextArea: { minHeight: 92, textAlignVertical: 'top' },
});
