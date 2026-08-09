import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import { useFocusEffect } from '@react-navigation/native';
import * as Clipboard from 'expo-clipboard';
// ====== 新增：用來接收首頁傳過來的參數 ======
import { ClearableTextInput } from '@/components/ClearableTextInput';
import { FastInputPanel } from '@/components/FastInputPanel';
import {
  IosNavBar,
  IosNavIconButton,
  IosScreen,
  useIosBottomInset,
} from '@/components/ios/IosNavBar';
import { AppTheme } from '@/constants/app-theme';
import { getLocalDateString } from '@/lib/dateUtils';
import { SitePresetCategory, loadSitePresets } from '@/lib/sitePresets';
import Slider from '@react-native-community/slider';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View
} from 'react-native';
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

export type ReportTemplate = {
  id: string;
  name: string;
  content: string;
  itemFormat: string;
};

const DEFAULT_TEMPLATES: ReportTemplate[] = [
  {
    id: 'site_group',
    name: '工地群組',
    content: '【{{標題}} 日期:{{日期}} 天氣:{{天氣}}\n(一)出工人數 \n管理人員：{{管理人員人數}}人\n實際出工數：{{總出工數}}人\n(二)工項:\n{{工項列表}}\n(三)目前已完成工作 \n{{已完成工作}}\n(四)待辦事項：\n{{待辦事項}}\n{{備註}}】',
    itemFormat: '{{序號}}. {{名稱}}\n 施工人員: {{出工人數}}人'
  },
  {
    id: 'company_group',
    name: '公司群組',
    content: '【{{日期}} {{天氣}} {{標題}}\n(一)人數統計：\n管理人員：{{管理人員人數}}人（{{管理人員名單}}）\n總出工數：{{總出工數}}人\n(二)今日工作分配：\n{{工項列表}}\n(三)前日已完成工作：\n{{已完成工作}}\n備註：\n{{備註}}\n待辦事項：\n{{待辦事項}}】',
    itemFormat: '{{序號}}. {{名稱}}'
  }
];

const STORAGE_KEY = 'dynamicWorkItemsProgress';
const STORAGE_KEY_COMPLETED = 'dynamicCompletedWorkItemsProgress';
const TEMPLATES_KEY = 'reportTemplates';
const ACTIVE_TEMPLATE_KEY = 'activeReportTemplate';
const GLOBAL_DATA_KEY = 'reportGlobalData';

const EDITOR_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=0">
  <style>
    body {
      background-color: #17110d;
      color: #f7f0e8;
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
      background-color: rgba(224, 178, 122, 0.2);
      color: #e0b27a;
      border: 1px solid #e0b27a;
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

export default function ProgressScreen() {
  const bottomInset = useIosBottomInset(24);
  const [workItems, setWorkItems] = useState<WorkItem[]>([]);
  const [completedWorkItems, setCompletedWorkItems] = useState<WorkItem[]>([]);
  const [newWorkItemName, setNewWorkItemName] = useState('');
  const [newCompletedWorkItemName, setNewCompletedWorkItemName] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');
  const [editingFieldId, setEditingFieldId] = useState<string | null>(null);
  const [editingFieldLabel, setEditingFieldLabel] = useState('');

  const [reportTitle, setReportTitle] = useState('【C1棟帷幕工程】');
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [tempTitle, setTempTitle] = useState('');

  const [notes, setNotes] = useState('');
  const [todoItems, setTodoItems] = useState('');
  
  const [weather, setWeather] = useState('晴');
  const [managerCount, setManagerCount] = useState('');
  const [managerNames, setManagerNames] = useState('');

  const [templates, setTemplates] = useState<ReportTemplate[]>(DEFAULT_TEMPLATES);
  const [activeTemplateId, setActiveTemplateId] = useState('site_group');
  const [previewText, setPreviewText] = useState('');
  const [showTemplateModal, setShowTemplateModal] = useState(false);
  const [editingTemplate, setEditingTemplate] = useState<ReportTemplate | null>(null);

  const [contentSelection, setContentSelection] = useState({ start: 0, end: 0 });
  const [formatSelection, setFormatSelection] = useState({ start: 0, end: 0 });
  const [focusedInput, setFocusedInput] = useState<'content' | 'format'>('content');
  
  const [siteCategories, setSiteCategories] = useState<SitePresetCategory[]>([]);
  const [showFastInputModal, setShowFastInputModal] = useState(false);
  const [focusedInputId, setFocusedInputId] = useState<string | null>(null);
  const [fastInputHistory, setFastInputHistory] = useState<string[]>([]);

  const webviewRef = React.useRef<WebView>(null);
  
  // ====== 接收 AI 總機參數（等 loadData 完成後再套用，避免被本機舊資料蓋掉） ======
  const params = useLocalSearchParams();
  const aiAutoFillApplied = useRef(false);
  const dataReadyRef = useRef(false);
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
        applyAiAutoFill(autoFillData);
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
    } catch (e) {}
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
    if (focusedInputId === 'title') return tempTitle;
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
      setTempTitle(text);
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


  const handleToggleCategory = useCallback((catId: string) => {
    setSiteCategories((prev) => {
      const next = prev.map((c) => {
        if (c.id !== catId) return c;
        const currentlyShown = c.visible !== false;
        return { ...c, visible: !currentlyShown };
      });
      import('@/lib/sitePresets').then(({ saveSitePresets }) => {
        saveSitePresets(next).catch(() => {});
      });
      return next;
    });
  }, []);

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
      style={styles.fastInputTrigger} 
      onPress={() => {
        setFocusedInputId(inputId);
        setFastInputHistory([]);
        Keyboard.dismiss();
        setShowFastInputModal(true);
      }}
    >
      <Ionicons name="flash" size={16} color={AppTheme.accentSoft} />
    </TouchableOpacity>
  );

  const makeFieldId = () =>
    `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;

  const normalizeWorkItem = (item: any, isCompleted = false): WorkItem => ({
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
  });

  const loadData = useCallback(async () => {
    try {
      const [saved, savedCompleted, savedTemplates, savedActiveId, savedGlobal] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(STORAGE_KEY_COMPLETED),
        AsyncStorage.getItem(TEMPLATES_KEY),
        AsyncStorage.getItem(ACTIVE_TEMPLATE_KEY),
        AsyncStorage.getItem(GLOBAL_DATA_KEY),
      ]);

      if (savedTemplates) {
        try {
          const parsed = JSON.parse(savedTemplates);
          if (Array.isArray(parsed) && parsed.length > 0) {
            const safeTemplates = parsed
              .filter((t: any) => t && t.id)
              .map((t: any) => ({
                id: String(t.id),
                name: String(t.name || '未命名樣板'),
                content: String(t.content || ''),
                itemFormat: String(t.itemFormat || '{{序號}}. {{名稱}}'),
              }));
            if (safeTemplates.length > 0) setTemplates(safeTemplates);
          }
        } catch (e) {
          console.log('樣板資料損壞，改用預設', e);
        }
      }
      if (savedActiveId) {
        setActiveTemplateId(String(savedActiveId));
      }
      if (savedGlobal) {
        try {
          const globalData = JSON.parse(savedGlobal);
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
      } else {
        const defaultItem: WorkItem = {
          id: makeFieldId(),
          name: '基礎開挖',
          fields: DEFAULT_DYNAMIC_FIELDS.map((f) => ({
            ...f,
            id: makeFieldId(),
            value: f.type === 'number' ? '0' : '',
          })),
        };
        setWorkItems([defaultItem]);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify([defaultItem]));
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
    } catch (e) {
      console.log('loadData 失敗', e);
    } finally {
      dataReadyRef.current = true;
      if (pendingAiRef.current) {
        const pending = pendingAiRef.current;
        pendingAiRef.current = null;
        applyAiAutoFill(pending);
      }
    }
  }, [applyAiAutoFill]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useFocusEffect(
    useCallback(() => {
      loadSitePresets().then(setSiteCategories).catch((e) => console.log('load presets failed', e));
    }, [])
  );

  const saveGlobalData = async (data: any) => {
    try {
      await AsyncStorage.setItem(GLOBAL_DATA_KEY, JSON.stringify(data));
    } catch (e) {
      console.log('儲存全域報表資料失敗', e);
    }
  };

  const saveWorkItems = async (items: WorkItem[], isCompleted = false) => {
    try {
      if (isCompleted) {
        setCompletedWorkItems(items);
        await AsyncStorage.setItem(STORAGE_KEY_COMPLETED, JSON.stringify(items));
      } else {
        setWorkItems(items);
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(items));
      }
    } catch (e) {
      console.log('儲存工項失敗', e);
      Alert.alert('儲存失敗', '無法寫入本機資料，請稍後再試');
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

  const generatePreviewText = useCallback(() => {
    const template = templates.find((t) => t.id === activeTemplateId) || templates[0];
    if (!template) return;

    let text = template.content;
    let totalWorkers = 0;

    const processItems = (items: WorkItem[], templateItemFormat: string, addWorkers = false) => {
      let resultText = '';
      items.forEach((item, index) => {
        let itemLine = templateItemFormat;
        itemLine = itemLine.replace(/\{\{序號\}\}/g, (index + 1).toString());
        itemLine = itemLine.replace(/\{\{名稱\}\}/g, item.name || '');

        const resolveFieldValue = (f: DynamicField) => {
          if (f.type === 'number') return f.value || '0';
          if (f.type === 'progress') {
            const [comp, tot] = (f.value || '/').split('/');
            const c = parseInt(comp, 10) || 0;
            const t = parseInt(tot, 10) || 0;
            const percent = t > 0 ? Math.round((c / t) * 100) : 0;
            return c + '/' + t + '完成' + percent + '%';
          }
          return f.value || '';
        };

        (item.fields || []).forEach((f) => {
          // 跳脫 label 中的正則特殊字元，避免崩潰
          const escapedLabel = String(f.label || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const token = `{{${f.label}}}`;
          const regex = new RegExp('\\{\\{' + escapedLabel + '\\}\\}', 'g');
          const val = resolveFieldValue(f);

          // 注意：不可用 regex.test() 再 replace 同一個 /g RegExp
          // （test 會推進 lastIndex，導致後續 replace 漏替換）
          if (itemLine.includes(token)) {
            itemLine = itemLine.replace(regex, val);
          } else if (val) {
            itemLine += '\n ' + f.label + ': ' + val;
          }

          if (
            addWorkers &&
            f.type === 'number' &&
            (String(f.label).includes('人數') || String(f.label).includes('出工'))
          ) {
            totalWorkers += parseInt(f.value || '0', 10) || 0;
          }
        });
        resultText += itemLine + '\n';
      });
      return resultText.trimEnd();
    };

    const itemsText = processItems(workItems, template.itemFormat, true);
    const completedItemsText = processItems(completedWorkItems, template.itemFormat, false);

    const today = getLocalDateString(new Date());
    // 顯示用：yyyy-mm-dd → 民國或本地可讀格式
    const todayDisplay = (() => {
      try {
        return new Date().toLocaleDateString('zh-TW');
      } catch {
        return today;
      }
    })();

    let managerVal = '';
    if (managerCount && managerNames) {
      managerVal = managerCount + '人（' + managerNames + '）';
    } else if (managerCount) {
      managerVal = managerCount + '人';
    } else if (managerNames) {
      managerVal = managerNames;
    }

    text = text.replace(/\{\{標題\}\}/g, reportTitle || '');
    text = text.replace(/\{\{日期\}\}/g, todayDisplay);
    text = text.replace(/\{\{天氣\}\}/g, weather || '');
    text = text.replace(/\{\{管理人員\}\}/g, managerVal);
    text = text.replace(/\{\{管理人員人數\}\}/g, managerCount || '');
    text = text.replace(/\{\{管理人員名單\}\}/g, managerNames || '');
    text = text.replace(/\{\{總出工數\}\}/g, totalWorkers.toString());
    text = text.replace(/\{\{工項列表\}\}/g, itemsText);
    text = text.replace(/\{\{已完成工作\}\}/g, completedItemsText);
    text = text.replace(/\{\{待辦事項\}\}/g, todoItems || '');
    text = text.replace(/\{\{備註\}\}/g, notes || '');

    // 無管理人員資料時，隱藏僅含「管理人員」的空行
    const lines = text.split('\n').filter((line) => {
      if (!managerVal && line.includes('管理人員') && !line.includes('{{')) {
        // 若整行幾乎只有標籤與空白，略過
        const stripped = line.replace(/管理人員[人數名單：:\s]*/g, '').trim();
        if (!stripped || stripped === '人' || stripped === '（）' || stripped === '()') return false;
      }
      return true;
    });
    setPreviewText(lines.join('\n'));
  }, [
    workItems,
    completedWorkItems,
    weather,
    managerCount,
    managerNames,
    notes,
    todoItems,
    reportTitle,
    activeTemplateId,
    templates,
  ]);

  useEffect(() => {
    generatePreviewText();
  }, [generatePreviewText]);

  // 若目前選中的樣板 id 不在清單中，自動改用第一個
  useEffect(() => {
    if (!templates.length) return;
    if (!templates.some((t) => t.id === activeTemplateId)) {
      setActiveTemplateId(templates[0].id);
    }
  }, [templates, activeTemplateId]);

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
              value: type === 'number' ? '0' : type === 'progress' ? '/' : '',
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
          if (editingId === id) {
            setEditingId(null);
            setEditingName('');
          }
        },
      },
    ]);
  };

  const copyToLINE = async () => {
    try {
      await Clipboard.setStringAsync(previewText);
      Alert.alert('已複製到剪貼簿', '請直接貼上到 LINE');
    } catch (error) {
      Alert.alert('複製失敗', '請稍後再試');
    }
  };

  const years = Array.from({ length: 16 }, (_, i) =>
    String(new Date().getFullYear() - 2 + i)
  );
  const months = Array.from({ length: 12 }, (_, i) => (i + 1).toString().padStart(2, '0'));
  const days = Array.from({ length: 31 }, (_, i) => (i + 1).toString().padStart(2, '0'));
  const defaultYear = String(new Date().getFullYear());

  const renderWorkItems = (items: WorkItem[], isCompleted: boolean) => {
    return items.map((item, index) => (
      <View key={`${item.id}_${index}`} style={styles.card}>
        <View style={styles.cardHeader}>
          {editingId === item.id ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
              <ClearableTextInput style={styles.editInput} value={editingName} onChangeText={setEditingName} autoFocus  />
              <TouchableOpacity onPress={() => saveEditing(item.id, isCompleted)} style={styles.saveBtn}>
                <Text style={styles.saveText}>儲存</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={cancelEditing} style={styles.cancelBtn}>
                <Text style={styles.cancelText}>取消</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1, paddingRight: 4 }}>
              <Text style={styles.workName} numberOfLines={2} ellipsizeMode="tail">
                {index + 1}. {item.name || '未命名工項'}
              </Text>
              <TouchableOpacity onPress={() => startEditing(item.id, item.name, isCompleted)} style={{ marginLeft: 8 }}>
                <Text style={styles.editIcon}>✏️</Text>
              </TouchableOpacity>
              <View style={{ flex: 1 }} />
              {renderFastInputTrigger(isCompleted ? `cwork_${item.id}` : `work_${item.id}`)}
            </View>
          )}
          <TouchableOpacity onPress={() => deleteWorkItem(item.id, isCompleted)} style={styles.deleteBtn}>
             <Ionicons name="trash-outline" size={20} color={AppTheme.danger} />
          </TouchableOpacity>
        </View>

        {(item.fields || []).map((field, fIndex) => (
          <View key={`${field.id}_${fIndex}`} style={styles.dynamicFieldContainer}>
            <View style={styles.dynamicFieldHeader}>
              {editingFieldId === field.id ? (
                <View style={styles.editContainer}>
                  <ClearableTextInput style={styles.editInput} value={editingFieldLabel} onChangeText={setEditingFieldLabel} autoFocus  />
                  <TouchableOpacity onPress={() => saveEditingFieldLabel(item.id, field.id, isCompleted)} style={styles.saveBtn}><Text style={styles.saveText}>儲存</Text></TouchableOpacity>
                </View>
              ) : (
                <View style={styles.nameRow}>
                  <Text style={styles.sectionTitle}>{field.label}</Text>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    {field.type === 'text' &&
                      renderFastInputTrigger(`field_text_${item.id}::${field.id}`)}
                    <TouchableOpacity onPress={() => startEditingFieldLabel(field.id, field.label)}>
                      <Text style={styles.editIcon}>✏️</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => deleteField(item.id, field.id, isCompleted)} style={styles.deleteFieldBtn}>
                      <Text style={styles.deleteFieldText}>刪除</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>

            {field.type === 'text' && (
              <ClearableTextInput
                style={[styles.input, { height: 60, textAlignVertical: 'top' }]}
                value={field.value}
                onChangeText={(text) => updateFieldValue(item.id, field.id, text, isCompleted)}
                multiline
              />
            )}

            {field.type === 'number' && (
              <View style={styles.workersContainer}>
                <ClearableTextInput
                  style={[styles.progressInput, { width: 100 }]}
                  keyboardType="numeric"
                  value={field.value}
                  onChangeText={(text) => updateFieldValue(item.id, field.id, text.replace(/[^0-9]/g, ''), isCompleted)}
                />
                <View style={styles.workersAdjustRow}>
                  {[-10, -5, -1, 1, 5, 10].map(amount => (
                    <TouchableOpacity key={amount} style={styles.workersAdjustButton} onPress={() => adjustNumberField(item.id, field.id, amount, isCompleted)}>
                      <Text style={styles.workersAdjustText}>{amount > 0 ? '+' + amount : amount}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {field.type === 'date' && (() => {
              const parts = String(field.value || '').split('-');
              const yv = parts[0] || '';
              const mv = parts[1] || '';
              const dv = parts[2] || '';
              const joinDate = (y: string, m: string, d: string) =>
                `${y || defaultYear}-${m || '01'}-${d || '01'}`;
              return (
              <View style={styles.dateRow}>
                <View style={styles.pickerWrapper}>
                  <Picker
                    {...({ themeVariant: "dark" } as any)}
                    dropdownIconColor={AppTheme.text}
                    itemStyle={{ color: AppTheme.text }}
                    selectedValue={yv}
                    onValueChange={(y) =>
                      updateFieldValue(item.id, field.id, joinDate(String(y), mv, dv), isCompleted)
                    }
                    style={styles.picker}
                  >
                    <Picker.Item label="年" value="" color={AppTheme.text} />
                    {years.map(y => <Picker.Item key={y} label={y} value={y} color={AppTheme.text} />)}
                  </Picker>
                </View>
                <View style={styles.pickerWrapper}>
                  <Picker
                    {...({ themeVariant: "dark" } as any)}
                    dropdownIconColor={AppTheme.text}
                    itemStyle={{ color: AppTheme.text }}
                    selectedValue={mv}
                    onValueChange={(m) =>
                      updateFieldValue(item.id, field.id, joinDate(yv, String(m), dv), isCompleted)
                    }
                    style={styles.picker}
                  >
                    <Picker.Item label="月" value="" color={AppTheme.text} />
                    {months.map(m => <Picker.Item key={m} label={m} value={m} color={AppTheme.text} />)}
                  </Picker>
                </View>
                <View style={styles.pickerWrapper}>
                  <Picker
                    {...({ themeVariant: "dark" } as any)}
                    dropdownIconColor={AppTheme.text}
                    itemStyle={{ color: AppTheme.text }}
                    selectedValue={dv}
                    onValueChange={(d) =>
                      updateFieldValue(item.id, field.id, joinDate(yv, mv, String(d)), isCompleted)
                    }
                    style={styles.picker}
                  >
                    <Picker.Item label="日" value="" color={AppTheme.text} />
                    {days.map(d => <Picker.Item key={d} label={d} value={d} color={AppTheme.text} />)}
                  </Picker>
                </View>
              </View>
              );
            })()}

            {field.type === 'progress' && (
              <View style={styles.progressRow}>
                <ClearableTextInput
                  style={styles.progressInput}
                  keyboardType="numeric"
                  placeholder="完成"
                  placeholderTextColor={AppTheme.textMuted}
                  value={(field.value || '').split('/')[0] || ''}
                  onChangeText={(t) => {
                    const left = t.replace(/[^0-9]/g, '');
                    // 用最新 state 的右半，避免連點時覆蓋
                    patchWorkItems(isCompleted, (prev) =>
                      prev.map((it) => {
                        if (it.id !== item.id) return it;
                        return {
                          ...it,
                          fields: (it.fields || []).map((f) => {
                            if (f.id !== field.id) return f;
                            const right = (f.value || '').split('/')[1] || '';
                            return { ...f, value: `${left}/${right}` };
                          }),
                        };
                      })
                    );
                  }}
                />
                <Text style={styles.progressSlash}>/</Text>
                <ClearableTextInput
                  style={styles.progressInput}
                  keyboardType="numeric"
                  placeholder="總數"
                  placeholderTextColor={AppTheme.textMuted}
                  value={(field.value || '').split('/')[1] || ''}
                  onChangeText={(t) => {
                    const right = t.replace(/[^0-9]/g, '');
                    patchWorkItems(isCompleted, (prev) =>
                      prev.map((it) => {
                        if (it.id !== item.id) return it;
                        return {
                          ...it,
                          fields: (it.fields || []).map((f) => {
                            if (f.id !== field.id) return f;
                            const left = (f.value || '').split('/')[0] || '';
                            return { ...f, value: `${left}/${right}` };
                          }),
                        };
                      })
                    );
                  }}
                />
                <Text style={styles.progressSlash}>=</Text>
                <View style={styles.progressPercentBox}>
                  <Text style={styles.progressPercentText}>
                    {(() => {
                      const [c, t] = (field.value || '/').split('/');
                      const comp = parseInt(c, 10) || 0;
                      const tot = parseInt(t, 10) || 0;
                      return tot > 0 ? Math.round((comp / tot) * 100) + '%' : '0%';
                    })()}
                  </Text>
                </View>
              </View>
            )}
          </View>
        ))}

        <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 16 }}>
          <TouchableOpacity style={styles.addFieldButton} onPress={() => addFieldToItem(item.id, 'text', isCompleted)}>
            <Text style={styles.addFieldText}>+ 文字欄位</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addFieldButton} onPress={() => addFieldToItem(item.id, 'number', isCompleted)}>
            <Text style={styles.addFieldText}>+ 數字欄位</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addFieldButton} onPress={() => addFieldToItem(item.id, 'date', isCompleted)}>
            <Text style={styles.addFieldText}>+ 日期欄位</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.addFieldButton} onPress={() => addFieldToItem(item.id, 'progress', isCompleted)}>
            <Text style={styles.addFieldText}>+ 進度欄位</Text>
          </TouchableOpacity>
        </View>
      </View>
    ));
  };

  const saveTitle = (val: string) => {
    if (val.trim()) {
      setReportTitle(val.trim());
      saveGlobalData({ reportTitle: val.trim(), weather, managerCount, managerNames, notes, todoItems });
    }
    setIsEditingTitle(false);
  };

  return (
    <IosScreen>
      <IosNavBar
        title={isEditingTitle ? '編輯標題' : reportTitle}
        right={
          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
            {!isEditingTitle && (
              <>
                <IosNavIconButton
                  accessibilityLabel="樣板設定"
                  onPress={() => {
                    setEditingTemplate(templates.find(t => t.id === activeTemplateId) || null);
                    setShowTemplateModal(true);
                  }}
                >
                  <Ionicons name="settings-outline" size={22} color={AppTheme.accentSoft} />
                </IosNavIconButton>
                <IosNavIconButton
                  accessibilityLabel="編輯報表標題"
                  onPress={() => {
                    setTempTitle(reportTitle);
                    setIsEditingTitle(true);
                  }}
                >
                  <Ionicons name="create-outline" size={22} color={AppTheme.accentSoft} />
                </IosNavIconButton>
              </>
            )}
            <TouchableOpacity style={styles.copyButton} onPress={copyToLINE} activeOpacity={0.7}>
              <Text style={styles.copyButtonText}>複製</Text>
            </TouchableOpacity>
          </View>
        }
      >
        {isEditingTitle ? (
          <View style={[styles.titleEditRow, { alignItems: 'center' }]}>
            <ClearableTextInput
              style={[styles.titleEditInput, { flex: 1, marginRight: 8 }]}
              value={tempTitle}
              onChangeText={setTempTitle}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={() => saveTitle(tempTitle)}
            />
            {renderFastInputTrigger('title')}
            <TouchableOpacity onPress={() => saveTitle(tempTitle)} style={[styles.titleSaveBtn, { marginLeft: 8 }]}>
              <Text style={styles.titleSaveText}>儲存</Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </IosNavBar>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ padding: 16, paddingBottom: bottomInset }}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentInsetAdjustmentBehavior="automatic"
      >
        <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
          <View>
            <View style={[styles.card, { marginBottom: 16 }]}>
              <Text style={styles.sectionTitle}>報表格式樣板</Text>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                {templates.map(t => (
                  <TouchableOpacity 
                    key={t.id} 
                    style={[styles.presetButton, activeTemplateId === t.id && styles.presetButtonActive]}
                    onPress={() => {
                      setActiveTemplateId(t.id);
                      AsyncStorage.setItem(ACTIVE_TEMPLATE_KEY, t.id);
                    }}
                  >
                    <Text style={[styles.presetButtonText, activeTemplateId === t.id && styles.presetButtonTextActive]}>{t.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            <View style={[styles.card, { marginBottom: 16 }]}>
              <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft }]}>(一) 人數統計與基本資料</Text>
              <View style={{ flexDirection: 'row', gap: 12, marginBottom: 12, marginTop: 12 }}>
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={styles.fieldLabelInline}>天氣</Text>
                    {renderFastInputTrigger('weather')}
                  </View>
                  <ClearableTextInput style={[styles.input, { marginTop: 6, backgroundColor: AppTheme.bg, color: AppTheme.text }]} value={weather} onChangeText={(t) => { setWeather(t); saveGlobalData({ reportTitle, weather: t, managerCount, managerNames, notes, todoItems }); }} />
                </View>
                <View style={{ flex: 3 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                    <Text style={styles.fieldLabelInline}>名單</Text>
                    {renderFastInputTrigger('managerNames')}
                  </View>
                  <ClearableTextInput style={[styles.input, { marginTop: 6, backgroundColor: AppTheme.bg, color: AppTheme.text }]} value={managerNames} onChangeText={(t) => { setManagerNames(t); saveGlobalData({ reportTitle, weather, managerCount, managerNames: t, notes, todoItems }); }} />
                </View>
              </View>
              <View style={{ marginBottom: 12 }}>
                <Text style={styles.fieldLabelInline}>人數</Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 6 }}>
                  <TouchableOpacity 
                    onPress={() => {
                      const cur = parseInt(managerCount) || 0;
                      const next = Math.max(1, cur - 1);
                      setManagerCount(next.toString());
                      saveGlobalData({ reportTitle, weather, managerCount: next.toString(), managerNames, notes, todoItems });
                    }} 
                    style={styles.workersAdjustButton}
                  >
                    <Text style={styles.workersAdjustText}>-1</Text>
                  </TouchableOpacity>
                  
                  <Slider
                    style={{ flex: 1, marginHorizontal: 12 }}
                    minimumValue={1}
                    maximumValue={30}
                    step={1}
                    value={parseInt(managerCount) || 1}
                    onValueChange={(val) => { 
                      setManagerCount(val.toString()); 
                      saveGlobalData({ reportTitle, weather, managerCount: val.toString(), managerNames, notes, todoItems }); 
                    }}
                    minimumTrackTintColor={AppTheme.accentSoft}
                    maximumTrackTintColor={AppTheme.card}
                    thumbTintColor={AppTheme.accentSoft}
                  />
                  
                  <TouchableOpacity 
                    onPress={() => {
                      const cur = parseInt(managerCount) || 0;
                      const next = Math.min(30, cur + 1);
                      setManagerCount(next.toString());
                      saveGlobalData({ reportTitle, weather, managerCount: next.toString(), managerNames, notes, todoItems });
                    }} 
                    style={styles.workersAdjustButton}
                  >
                    <Text style={styles.workersAdjustText}>+1</Text>
                  </TouchableOpacity>
                  
                  <ClearableTextInput 
                    style={[styles.input, { width: 55, textAlign: 'center', marginLeft: 12, backgroundColor: AppTheme.bg, color: AppTheme.text, padding: 8 }]} 
                    value={managerCount} 
                    keyboardType="numeric" 
                    onChangeText={(t) => { 
                      setManagerCount(t); 
                      saveGlobalData({ reportTitle, weather, managerCount: t, managerNames, notes, todoItems }); 
                    }} 
                  />
                </View>
              </View>
            </View>
          </View>
        </TouchableWithoutFeedback>

        <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft, marginLeft: 16, marginBottom: 8 }]}>(二) 今日工作分配 (工項)</Text>
        <View style={styles.addContainer}>
          <ClearableTextInput
            style={[styles.input, { color: AppTheme.text, flex: 1 }]}
            placeholder="輸入新的工項名稱"
            placeholderTextColor={AppTheme.textSecondary}
            value={newWorkItemName}
            onChangeText={setNewWorkItemName}
           />
          {renderFastInputTrigger('new_work')}
          <TouchableOpacity style={styles.addButton} onPress={() => addNewWorkItem(false)}>
            <Text style={styles.addButtonText}>新增</Text>
          </TouchableOpacity>
        </View>

        {renderWorkItems(workItems, false)}

        <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft, marginLeft: 16, marginTop: 16, marginBottom: 8 }]}>(三) 已完成工作</Text>
        <View style={styles.addContainer}>
          <ClearableTextInput
            style={[styles.input, { color: AppTheme.text, flex: 1 }]}
            placeholder="輸入已完成工作名稱"
            placeholderTextColor={AppTheme.textSecondary}
            value={newCompletedWorkItemName}
            onChangeText={setNewCompletedWorkItemName}
           />
          {renderFastInputTrigger('new_cwork')}
          <TouchableOpacity style={styles.addButton} onPress={() => addNewWorkItem(true)}>
            <Text style={styles.addButtonText}>新增</Text>
          </TouchableOpacity>
        </View>

        {renderWorkItems(completedWorkItems, true)}

        {/* 全域備註與待辦事項 */}
        <View style={{ padding: 16, backgroundColor: AppTheme.card, marginTop: 16, borderRadius: 12 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 }}>
            <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft, marginBottom: 0 }]}>備註事項</Text>
            {renderFastInputTrigger('notes')}
          </View>
          <View style={[styles.card, { marginBottom: 16 }]}>
            <ClearableTextInput
              style={[styles.input, { flex: 1, minHeight: 120, textAlignVertical: 'top', backgroundColor: AppTheme.bg, color: AppTheme.text }]}
              placeholder="輸入備註..."
              placeholderTextColor={AppTheme.textMuted}
              value={notes}
              onChangeText={(t) => { setNotes(t); saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes: t, todoItems }); }}
              multiline
            />
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8, gap: 8 }}>
            <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft, marginBottom: 0 }]}>待辦事項</Text>
            {renderFastInputTrigger('todo')}
          </View>
          <View style={[styles.card, { marginBottom: 16 }]}>
            <ClearableTextInput
              style={[styles.input, { flex: 1, minHeight: 120, textAlignVertical: 'top', backgroundColor: AppTheme.bg, color: AppTheme.text }]}
              placeholder="輸入待辦事項..."
              placeholderTextColor={AppTheme.textMuted}
              value={todoItems}
              onChangeText={(t) => { setTodoItems(t); saveGlobalData({ reportTitle, weather, managerCount, managerNames, notes, todoItems: t }); }}
              multiline
            />
          </View>
        </View>

        {/* 報表預覽（複製到 LINE 的內容） */}
        <View style={[styles.card, { marginTop: 8 }]}>
          <Text style={[styles.sectionTitle, { fontSize: 18, color: AppTheme.accentSoft }]}>
            報表預覽
          </Text>
          <Text style={styles.previewText}>{previewText || '（尚無內容，請填寫上方欄位）'}</Text>
        </View>
      </ScrollView>

      {/* Template Settings Modal */}
      <Modal visible={showTemplateModal} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle} numberOfLines={1}>編輯樣板 ({editingTemplate?.name})</Text>
              <TouchableOpacity onPress={() => setShowTemplateModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={24} color={AppTheme.text} />
              </TouchableOpacity>
            </View>
            <ScrollView style={styles.modalBody} scrollEnabled={false} contentContainerStyle={{ flexGrow: 1 }}>
              <Text style={styles.modalLabel}>樣板內容</Text>
              <View style={styles.editorContainer}>
                {focusedInput === 'content' && (
                  <View style={styles.toolbar}>
                    {['標題', '日期', '天氣', '管理人員人數', '管理人員名單', '總出工數', '工項列表', '已完成工作', '待辦事項', '備註'].map(v => (
                      <TouchableOpacity key={v} style={styles.varBtn} onPress={() => insertVariableWebView(v)}>
                        <Text style={styles.varBtnText}>+{v}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
                <View style={{ flex: 1, minHeight: 250 }}>
                  <WebView
                    ref={webviewRef}
                    source={{ html: EDITOR_HTML }}
                    style={{ flex: 1, backgroundColor: 'transparent' }}
                    onMessage={handleWebViewMessage}
                    javaScriptEnabled={true}
                    scrollEnabled={true}
                    onLoadEnd={() => {
                      if (webviewRef.current && editingTemplate) {
                        webviewRef.current.postMessage(JSON.stringify({ type: 'init', content: editingTemplate.content }));
                      }
                    }}
                    onFocus={() => setFocusedInput('content')}
                  />
                </View>
              </View>
            </ScrollView>
            <View style={styles.modalFooter}>
              <TouchableOpacity 
                style={styles.modalSaveBtn}
                onPress={() => {
                  if (editingTemplate) {
                    const newTemplates = templates.map(t => t.id === editingTemplate.id ? editingTemplate : t);
                    setTemplates(newTemplates);
                    AsyncStorage.setItem(TEMPLATES_KEY, JSON.stringify(newTemplates));
                  }
                  setShowTemplateModal(false);
                }}
              >
                <Text style={styles.modalSaveBtnText}>儲存設定</Text>
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Fast Input Modal */}
      <Modal visible={showFastInputModal} animationType="slide" transparent>
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
                              <TouchableOpacity 
                  onPress={undoFastInput} 
                  style={{ position: 'absolute', right: 56, top: 14, padding: 4, opacity: fastInputHistory.length > 0 ? 1 : 0.4 }}
                  disabled={fastInputHistory.length === 0}
                  accessibilityLabel="上一動"
                >
                  <Ionicons name="arrow-undo" size={24} color={AppTheme.accentSoft} />
                </TouchableOpacity>
              <Text style={styles.modalTitle} numberOfLines={1}>⚡</Text>
              <TouchableOpacity onPress={() => setShowFastInputModal(false)} style={styles.modalCloseBtn}>
                <Ionicons name="close" size={24} color={AppTheme.text} />
              </TouchableOpacity>
            </View>
            <View style={{ paddingHorizontal: 16, paddingTop: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: AppTheme.card }}>
              <ClearableTextInput
                style={{ minHeight: 80, textAlignVertical: 'top', backgroundColor: AppTheme.bg, color: AppTheme.text, borderColor: AppTheme.border, borderWidth: 1, borderRadius: 10, padding: 12, fontSize: 16 }}
                value={getFocusedInputValue()}
                onChangeText={updateFocusedInputValue}
                multiline
                placeholder="點選下方標籤快速輸入..."
                placeholderTextColor={AppTheme.textMuted}
               />
            </View>
            <View style={{ flex: 1 }}>
                <FastInputPanel
                  siteCategories={siteCategories}
                  onAppend={appendFastInputText}
                  onToggleCategory={handleToggleCategory}
                  onUpdateCategories={setSiteCategories}
                  currentText={getFocusedInputValue()}
                  reportDate={getLocalDateString(new Date())}
                  onSelectDate={() => {}}
                  projectName=""
                  onSelectProject={() => {}}
                  defaultFloor="12"
                  rememberLastFloor={true}
                />
              </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </IosScreen>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: AppTheme.bg, borderTopLeftRadius: 16, borderTopRightRadius: 16, height: '75%' },
  modalHeader: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: AppTheme.card, position: 'relative' },
  modalTitle: { color: AppTheme.text, fontSize: 18, fontWeight: '700', textAlign: 'center', marginHorizontal: 32 },
  modalCloseBtn: { padding: 4, position: 'absolute', right: 16, top: 14 },
  modalBody: { padding: 16 },
  modalLabel: { color: AppTheme.accentSoft, fontSize: 14, fontWeight: '600', marginBottom: 8 },
  modalFooter: { padding: 16, borderTopWidth: 1, borderTopColor: AppTheme.card },
  modalSaveBtn: { backgroundColor: AppTheme.accentDeep, padding: 14, borderRadius: 12, alignItems: 'center' },
  modalSaveBtnText: { color: AppTheme.white, fontSize: 16, fontWeight: '700' },
  presetButton: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, backgroundColor: AppTheme.card, borderWidth: 1, borderColor: AppTheme.border },
  presetButtonActive: { backgroundColor: 'rgba(168, 115, 61, 0.35)', borderColor: AppTheme.accentSoft },
  presetButtonText: { color: AppTheme.text, fontSize: 13, fontWeight: '700' },
  presetButtonTextActive: { color: AppTheme.accentSoft },
  fieldLabelInline: { fontSize: 13, fontWeight: '700', color: AppTheme.accentSoft },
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
    backgroundColor: AppTheme.accent,
  },
  titleSaveText: { color: AppTheme.white, fontWeight: '600', fontSize: 15 },
  copyButton: {
    backgroundColor: AppTheme.accentStrong,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    marginRight: 8,
    minHeight: 32,
    justifyContent: 'center',
  },
  copyButtonText: { color: AppTheme.textOnAccent, fontWeight: '600', fontSize: 14 },
  addContainer: { flexDirection: 'row', marginBottom: 16 },
  input: { flex: 1, backgroundColor: AppTheme.card, color: AppTheme.text, borderRadius: 10, padding: 12, fontSize: 16 },
  addButton: { backgroundColor: AppTheme.accentDeep, paddingHorizontal: 16, paddingVertical: 12, borderRadius: 8, justifyContent: 'center' },
  addButtonText: { color: AppTheme.white, fontWeight: 'bold' },
  card: { backgroundColor: AppTheme.card, padding: 16, borderRadius: 12, marginBottom: 16 },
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
  deleteBtn: { padding: 8, backgroundColor: 'rgba(196, 107, 90, 0.1)', borderRadius: 8 },
  deleteFieldBtn: { backgroundColor: 'rgba(196, 107, 90, 0.1)', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.danger },
  deleteFieldText: { color: AppTheme.danger, fontWeight: '600', paddingHorizontal: 8 },
  dynamicFieldContainer: { marginBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: AppTheme.border, paddingBottom: 12 },
  dynamicFieldHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  workersContainer: { marginBottom: 12 },
  workersAdjustRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  workersAdjustButton: { backgroundColor: AppTheme.border, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 6 },
  workersAdjustText: { color: AppTheme.text, fontWeight: '600' },
  dateRow: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  pickerWrapper: { flex: 1, backgroundColor: AppTheme.border, borderRadius: 8, overflow: 'hidden' },
  picker: { color: AppTheme.text, height: 50, backgroundColor: AppTheme.card },
  progressInput: { backgroundColor: AppTheme.border, color: AppTheme.text, borderRadius: 8, padding: 10, fontSize: 18, width: 80, textAlign: 'center' },
  addFieldButton: { backgroundColor: AppTheme.border, padding: 8, borderRadius: 8, alignItems: 'center', marginTop: 4, flex: 1, marginHorizontal: 4 },
  addFieldText: { color: AppTheme.accentSoft, fontWeight: '600', fontSize: 13 },
  varBtnRow: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 12 },
  varBtn: { backgroundColor: AppTheme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.border },
  varBtnText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '600' },
  fastInputChip: { backgroundColor: AppTheme.inset, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 6, borderWidth: 1, borderColor: AppTheme.border, marginRight: 4, marginBottom: 4 },
  fastInputChipText: { color: AppTheme.text, fontSize: 12, fontWeight: '500' },
  fastInputTrigger: { flexDirection: 'row', alignItems: 'center', backgroundColor: AppTheme.card, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, borderWidth: 1, borderColor: AppTheme.border, marginLeft: 12 },
  fastInputTriggerText: { color: AppTheme.accentSoft, fontSize: 12, fontWeight: '700', marginLeft: 4 },
  editorContainer: { borderWidth: 1, borderColor: AppTheme.elevated, borderRadius: 10, overflow: 'hidden', marginBottom: 16, backgroundColor: AppTheme.inset },
  toolbar: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, backgroundColor: '#231a14', padding: 10, borderBottomWidth: 1, borderBottomColor: AppTheme.elevated },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  progressSlash: { color: AppTheme.textSecondary, fontSize: 20, fontWeight: 'bold' },
  progressPercentBox: { backgroundColor: 'rgba(224, 178, 122, 0.1)', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8, borderWidth: 1, borderColor: 'rgba(224, 178, 122, 0.3)', marginLeft: 4, flex: 1, alignItems: 'center' },
  progressPercentText: { color: AppTheme.accentSoft, fontSize: 16, fontWeight: '700' },
  previewText: {
    color: AppTheme.text,
    fontSize: 14,
    lineHeight: 22,
    marginTop: 8,
    backgroundColor: AppTheme.bg,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: AppTheme.border,
  },
});