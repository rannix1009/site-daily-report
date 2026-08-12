import AsyncStorage from '@react-native-async-storage/async-storage';

export const VOICE_LOGS_STORAGE_KEY = '@voice_logs_history';

export interface VoiceLogRecord {
  id: string;
  timestamp: number;
  originalText: string;
  polishedText: string;
  tags?: string[];
  priority?: '高' | '中' | '低';
  dueDate?: number;
  source?: 'voice' | 'manual' | 'camera_report';
  photoUris?: string[];
}

export interface CameraReportForVoiceMemo {
  reportDate: string;
  projectName?: string;
  floorWorkItem?: string;
  floorNumber?: string;
  photoItems?: Array<{ uri: string; text?: string }>;
}

const parseReportTimestamp = (reportDate: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(reportDate);
  if (!match) return Date.now();
  const [, year, month, day] = match;
  return new Date(Number(year), Number(month) - 1, Number(day), 12, 0, 0).getTime();
};

export const compactCameraReportText = (value: string) => {
  const workItemLine = String(value || '')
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
  const stored = await AsyncStorage.getItem(VOICE_LOGS_STORAGE_KEY);
  const current = stored ? JSON.parse(stored) : [];
  const logs: VoiceLogRecord[] = Array.isArray(current) ? current : [];
  const text = buildCameraReportText(report);

  const newLog: VoiceLogRecord = {
    id: `camera_${Date.now()}_${Math.floor(Math.random() * 100000)}`,
    timestamp: parseReportTimestamp(report.reportDate),
    originalText: text,
    polishedText: text,
    tags: ['紀錄'],
    source: 'camera_report',
    photoUris: (report.photoItems ?? []).map((photo) => photo.uri).filter(Boolean),
  };

  await AsyncStorage.setItem(VOICE_LOGS_STORAGE_KEY, JSON.stringify([newLog, ...logs]));
  return newLog;
}
