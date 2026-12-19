import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PhotoEditorStateMap } from './photoEditorTypes';
import { readTagRenames, renameTagIn, resolveSharedTag } from './tagRenames';

export const VOICE_LOGS_STORAGE_KEY = '@voice_logs_history';
export const VOICE_LOG_TAGS_STORAGE_KEY = '@voice_log_tags';
export const VOICE_LOG_VENDORS_STORAGE_KEY = '@voice_log_vendors';

export interface VoiceLogRecord {
  id: string;
  timestamp: number;
  originalText: string;
  polishedText: string;
  /** AI 產生的一行首頁摘要；完整內容仍保留於 originalText／polishedText。 */
  summaryText?: string;
  note?: string;
  floor?: string;
  tags?: string[];
  /** 事件發生的時間 'HH:mm'；日期在 timestamp。舊資料與相機回報等沒有這一欄。 */
  eventTime?: string;
  /** 相關廠商（可多個）。 */
  vendors?: string[];
  /** 舊版欄位：備忘錄已不使用優先度與期限，只為了讀取舊資料而保留。 */
  priority?: '高' | '中' | '低';
  dueDate?: number;
  source?: 'voice' | 'manual' | 'camera_report' | 'material_issue';
  photoUris?: string[];
  photoEditorStates?: PhotoEditorStateMap;
  materialIssueRef?: {
    categoryId: string;
    categoryLabel: string;
    floorKey: string;
    itemId: string;
  };
}

export interface MaterialIssueForVoiceMemo {
  itemId: string;
  materialCode: string;
  note?: string;
  photoUris?: string[];
  photoDescriptions?: Record<string, string>;
}

let voiceLogWriteQueue: Promise<void> = Promise.resolve();

const runVoiceLogWrite = <T>(operation: () => Promise<T>): Promise<T> => {
  const task = voiceLogWriteQueue.then(operation, operation);
  voiceLogWriteQueue = task.then(() => undefined, () => undefined);
  return task;
};

const parseVoiceLogs = (stored: string | null): VoiceLogRecord[] => {
  if (!stored) return [];
  const parsed = JSON.parse(stored);
  if (!Array.isArray(parsed)) throw new Error('無法讀取原有語音備忘錄');
  return parsed;
};

export async function findVoiceMemo(id: string): Promise<VoiceLogRecord | undefined> {
  await voiceLogWriteQueue;
  const logs = parseVoiceLogs(await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY));
  return logs.find((log) => log.id === id);
}

export function editVoiceMemo(id: string, update: (current: VoiceLogRecord) => VoiceLogRecord) {
  return runVoiceLogWrite(async () => {
    const logs = parseVoiceLogs(await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY));
    const index = logs.findIndex((log) => log.id === id);
    if (index < 0) throw new Error('找不到備忘錄');
    const previous = logs[index];
    const updated = update(previous);
    logs[index] = updated;
    await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(logs));
    return { logs, previous, updated };
  });
}

const ensureMissingTagOption = async (missing: string) => {
  const stored = await AsyncStorage.getItem(VOICE_LOG_TAGS_STORAGE_KEY);
  // 尚未自訂標籤時，畫面會使用包含「缺失」的 DEFAULT_TAGS；不要建立只有一個標籤的設定覆蓋預設值。
  if (!stored) return;
  let tags: string[] = [];
  try {
    const parsed = JSON.parse(stored);
    if (Array.isArray(parsed)) {
      tags = parsed.filter((tag): tag is string => typeof tag === 'string' && tag.trim().length > 0);
    }
  } catch {
    return;
  }
  if (!tags.includes(missing)) {
    await AsyncStorage.setItem(VOICE_LOG_TAGS_STORAGE_KEY, JSON.stringify([missing, ...tags]));
  }
};

const buildMaterialIssueText = (
  categoryLabel: string,
  floorKey: string,
  issue: MaterialIssueForVoiceMemo
) => {
  const lines = [
    `缺失材料：${categoryLabel} · 樓層：${floorKey} · 材料編號：${issue.materialCode}`,
  ];
  if (issue.note?.trim()) lines.push(`備註：${issue.note.trim()}`);
  (issue.photoUris ?? []).forEach((uri, index) => {
    const description = issue.photoDescriptions?.[uri]?.trim();
    if (description) lines.push(`照片${index + 1}說明：${description}`);
  });
  return lines.join('\n');
};

/** 將舊版三行材料缺失標頭轉為一行；其他完整內容保持不變。 */
export const compactMaterialIssueText = (value: string) => {
  const lines = String(value || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const material = lines.find((line) => /^缺失材料[：:]/.test(line));
  const floor = lines.find((line) => /^樓層[：:]/.test(line));
  const code = lines.find((line) => /^材料編號[：:]/.test(line));
  if (!material || !floor || !code) return lines.join('\n');
  const remaining = lines.filter((line) => line !== material && line !== floor && line !== code);
  return [`${material} · ${floor} · ${code}`, ...remaining].join('\n');
};

/**
 * 將某材料／樓層的缺失完整同步到 AI 語音備忘錄。
 * 使用固定關聯欄位更新既有紀錄，避免每次編輯都重複新增。
 */
export function syncMaterialFloorIssuesToVoiceLogs(input: {
  categoryId: string;
  categoryLabel: string;
  floorKey: string;
  issues: MaterialIssueForVoiceMemo[];
}) {
  return runVoiceLogWrite(async () => {
    const logs = parseVoiceLogs(await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY));
    // 「缺失」標籤改過名稱就用新名稱
    const missing = resolveSharedTag('缺失', await readTagRenames());
    const sameFloorLogs = new Map(
      logs
        .filter(
          (log) =>
            log.source === 'material_issue' &&
            log.materialIssueRef?.categoryId === input.categoryId &&
            log.materialIssueRef?.floorKey === input.floorKey
        )
        .map((log) => [log.materialIssueRef!.itemId, log])
    );
    const otherLogs = logs.filter(
      (log) =>
        !(
          log.source === 'material_issue' &&
          log.materialIssueRef?.categoryId === input.categoryId &&
          log.materialIssueRef?.floorKey === input.floorKey
        )
    );
    const now = Date.now();
    const issueLogs = input.issues.map((issue, index): VoiceLogRecord => {
      const existing = sameFloorLogs.get(issue.itemId);
      const text = buildMaterialIssueText(input.categoryLabel, input.floorKey, issue);
      const contentChanged = existing?.polishedText !== text;
      return {
        ...existing,
        id: existing?.id || `material_issue_${now}_${index}_${Math.floor(Math.random() * 100000)}`,
        timestamp: existing?.timestamp || now + index,
        originalText: text,
        polishedText: text,
        summaryText: contentChanged ? undefined : existing?.summaryText,
        tags: Array.from(new Set([...(existing?.tags ?? []), missing])),
        priority: existing?.priority,
        dueDate: existing?.dueDate,
        source: 'material_issue',
        photoUris: [...(issue.photoUris ?? [])],
        materialIssueRef: {
          categoryId: input.categoryId,
          categoryLabel: input.categoryLabel,
          floorKey: input.floorKey,
          itemId: issue.itemId,
        },
      };
    });
    await Promise.all([
      AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify([...issueLogs, ...otherLogs])),
      ensureMissingTagOption(missing),
    ]);
    return issueLogs;
  });
}

/** 標籤改名：已經貼上舊名稱的備忘錄改成新名稱 */
export function renameVoiceLogTag(from: string, to: string) {
  return runVoiceLogWrite(async () => {
    const stored = await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY);
    if (!stored) return;
    const logs = parseVoiceLogs(stored);
    if (!logs.some((log) => log.tags?.includes(from))) return;
    await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify(logs.map((log) => log.tags?.includes(from)
      ? { ...log, tags: renameTagIn(log.tags, from, to) } : log)));
  });
}

export interface CameraReportForVoiceMemo {
  reportDate: string;
  projectName?: string;
  floorWorkItem?: string;
  floorNumber?: string;
  photoItems?: { uri: string; text?: string }[];
}

const parseReportTimestamp = (reportDate: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  if (!match) return Date.now();
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0).getTime();
};

export const compactCameraReportText = (value: string) => {
  // 現在的格式就是「工項：…」開頭；工項可以有好幾行（相機回報有「換行」），整段保留
  const text = String(value || '').trim();
  if (/^工項[：:]/.test(text)) {
    const workItem = text.replace(/^工項[：:]\s*/, '').trim();
    return `工項：${workItem || '未填寫'}`;
  }
  // 舊格式（好幾行資訊）：只留下「工項」那一行
  const workItemLine = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => /^工項[：:]/.test(line));
  const workItem = workItemLine?.replace(/^工項[：:]\s*/, '').trim();
  return `工項：${workItem || '未填寫'}`;
};

const buildCameraReportText = (report: CameraReportForVoiceMemo) => {
  return `工項：${report.floorWorkItem?.trim() || '未填寫'}`;
};

export async function addCameraReportToVoiceLogs(report: CameraReportForVoiceMemo) {
  return runVoiceLogWrite(async () => {
    const logs = parseVoiceLogs(await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY));
    const text = buildCameraReportText(report);
    const tag = resolveSharedTag('紀錄', await readTagRenames());

    const newLog: VoiceLogRecord = {
      id: `camera_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
      timestamp: parseReportTimestamp(report.reportDate),
      originalText: text,
      polishedText: text,
      tags: [tag],
      source: 'camera_report',
      photoUris: (report.photoItems ?? []).map((photo) => photo.uri).filter(Boolean),
    };

    await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify([newLog, ...logs]));
    return newLog;
  });
}
