import AsyncStorage from '@react-native-async-storage/async-storage';

import { getLocalDateString } from './dateUtils';
import type { DayWeather, HomeWeather } from './homeWeather';
import { ensureAlertPermission, loadNotifications, supportsSystemReminder } from './localNotifications';

/**
 * 施工天氣預警：風太大、可能下雨、打雷或太熱時提醒，
 * 讓工地提早調整吊裝、高空作業和室外工作。門檻可以在設定頁改。
 */
export const WEATHER_ALERT_SETTINGS_KEY = 'site-daily-report.weather-alerts.v1';
export const WEATHER_ALERT_PREFIX = 'site-daily-report.weather.';

export type WeatherAlertSettings = {
  enabled: boolean;
  /** 前一天傍晚和當天早上用通知提醒 */
  notify: boolean;
  /** 平均風速（m/s）達到多少就提醒 */
  wind: number;
  /** 陣風（m/s） */
  gust: number;
  /** 降雨機率（%） */
  rain: number;
  /** 最高溫（°C） */
  heat: number;
};
export const DEFAULT_WEATHER_ALERT_SETTINGS: WeatherAlertSettings = {
  enabled: true, notify: false, wind: 10, gust: 15, rain: 60, heat: 33,
};
export const WEATHER_ALERT_LIMITS: Record<'wind' | 'gust' | 'rain' | 'heat', { min: number; max: number; step: number; unit: string; label: string }> = {
  wind: { min: 5, max: 25, step: 1, unit: 'm/s', label: '平均風速' },
  gust: { min: 8, max: 35, step: 1, unit: 'm/s', label: '陣風' },
  rain: { min: 20, max: 100, step: 10, unit: '%', label: '降雨機率' },
  heat: { min: 28, max: 40, step: 1, unit: '°C', label: '最高溫' },
};

export type WeatherAlertKind = 'wind' | 'thunder' | 'rain' | 'heat';
export type WeatherAlert = { kind: WeatherAlertKind; title: string; advice: string };

export function parseWeatherAlertSettings(raw: string | null): WeatherAlertSettings {
  const result = { ...DEFAULT_WEATHER_ALERT_SETTINGS };
  try {
    const data = raw ? JSON.parse(raw) as Partial<WeatherAlertSettings> : null;
    if (!data || typeof data !== 'object') return result;
    if (typeof data.enabled === 'boolean') result.enabled = data.enabled;
    if (typeof data.notify === 'boolean') result.notify = data.notify;
    for (const key of ['wind', 'gust', 'rain', 'heat'] as const) {
      const value = data[key];
      const limit = WEATHER_ALERT_LIMITS[key];
      if (typeof value === 'number' && value >= limit.min && value <= limit.max) result[key] = value;
    }
  } catch {
    // 讀不到就用預設值
  }
  return result;
}

export async function loadWeatherAlertSettings() {
  return parseWeatherAlertSettings(await AsyncStorage.getItem(WEATHER_ALERT_SETTINGS_KEY).catch(() => null));
}

export async function saveWeatherAlertSettings(settings: WeatherAlertSettings) {
  await AsyncStorage.setItem(WEATHER_ALERT_SETTINGS_KEY, JSON.stringify(settings));
  alertListeners.forEach(listener => listener(settings));
}

const alertListeners = new Set<(settings: WeatherAlertSettings) => void>();
export function subscribeWeatherAlertSettings(listener: (settings: WeatherAlertSettings) => void) {
  alertListeners.add(listener);
  return () => { alertListeners.delete(listener); };
}

/** 這一天要注意什麼（依嚴重程度排：強風、雷雨、下雨、高溫） */
export function dayAlerts(day: DayWeather | undefined, settings: WeatherAlertSettings): WeatherAlert[] {
  if (!day || !settings.enabled) return [];
  const alerts: WeatherAlert[] = [];
  const wind = day.wind ?? null;
  const gust = day.gust ?? null;
  if ((wind !== null && wind >= settings.wind) || (gust !== null && gust >= settings.gust)) {
    const parts = [wind !== null ? `風速 ${wind} m/s` : '', gust !== null ? `陣風 ${gust} m/s` : ''].filter(Boolean);
    alerts.push({ kind: 'wind', title: '強風：' + parts.join('、'),
      advice: '不適合吊裝和高空作業；帷幕板、模板、施工架上的材料要綁好固定。' });
  }
  if (day.thunder) {
    alerts.push({ kind: 'thunder', title: '可能有雷雨', advice: '打雷時停止高處、吊掛和室外電焊作業，人員到室內避雷。' });
  }
  if (day.rainChance != null && day.rainChance >= settings.rain) {
    alerts.push({ kind: 'rain', title: `降雨機率 ${day.rainChance}%`,
      advice: '室外工作可能要調整；材料、開口和電器設備做好防水，打膠、油漆要避開。' });
  }
  if (day.high >= settings.heat) {
    alerts.push({ kind: 'heat', title: `高溫 ${day.high}°C`, advice: '注意熱危害：多補水、多休息，中午最熱時避免重體力的室外工作。' });
  }
  return alerts;
}

/** 今天、明天、後天各自的提醒 */
export function forecastAlerts(weather: HomeWeather | null, settings: WeatherAlertSettings, now = new Date()) {
  return ['今天', '明天', '後天'].map((label, offset) => {
    const date = new Date(now);
    date.setDate(date.getDate() + offset);
    const day = weather?.days.find(item => item.date === getLocalDateString(date));
    return { label, date: getLocalDateString(date), alerts: dayAlerts(day, settings) };
  });
}

/** 一行簡短的說法：「強風、降雨機率 80%」 */
export function shortAlertText(alerts: readonly WeatherAlert[]) {
  return alerts.map(alert => alert.kind === 'wind' ? '強風' : alert.kind === 'thunder' ? '雷雨' : alert.title).join('、');
}

export type PlannedWeatherNotice = { identifier: string; at: number; title: string; body: string };

/** 明天有狀況：今天 18:00 和明天 06:30 各提醒一次（已經過的時間不排） */
export function planWeatherNotices(weather: HomeWeather, settings: WeatherAlertSettings, now = new Date()): PlannedWeatherNotice[] {
  if (!settings.enabled || !settings.notify) return [];
  const tomorrow = new Date(now);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const date = getLocalDateString(tomorrow);
  const alerts = dayAlerts(weather.days.find(day => day.date === date), settings);
  if (!alerts.length) return [];
  const body = alerts.map(alert => alert.title).join('；') + '。' + alerts[0].advice;
  const evening = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 18, 0, 0, 0);
  const morning = new Date(tomorrow.getFullYear(), tomorrow.getMonth(), tomorrow.getDate(), 6, 30, 0, 0);
  return [
    { identifier: WEATHER_ALERT_PREFIX + date + '.evening', at: evening.getTime(), title: '明天施工天氣提醒', body },
    { identifier: WEATHER_ALERT_PREFIX + date + '.morning', at: morning.getTime(), title: '今天施工天氣提醒', body },
  ].filter(plan => plan.at > now.getTime()).map(plan => ({ ...plan, body: plan.body.slice(0, 170) }));
}

/** 天氣更新後重新排好通知（關掉提醒時全部取消） */
export async function syncWeatherNotices(weather: HomeWeather | null) {
  if (!supportsSystemReminder) return;
  try {
    const notifications = await loadNotifications();
    const settings = await loadWeatherAlertSettings();
    // 有打開天氣通知、但重新安裝後還沒問過通知權限：問一次，通知就會恢復
    const plans = weather && settings.notify && await ensureAlertPermission(true) ? planWeatherNotices(weather, settings) : [];
    const scheduled = (await notifications.getAllScheduledNotificationsAsync())
      .filter(request => request.identifier.startsWith(WEATHER_ALERT_PREFIX));
    for (const request of scheduled) await notifications.cancelScheduledNotificationAsync(request.identifier);
    for (const plan of plans) {
      await notifications.scheduleNotificationAsync({
        identifier: plan.identifier,
        content: { title: plan.title, body: plan.body, sound: 'default', data: { url: '/' } },
        trigger: { type: notifications.SchedulableTriggerInputTypes.DATE, date: plan.at },
      });
    }
  } catch (error) {
    console.log('更新天氣提醒失敗', error);
  }
}

/** 打開通知提醒：要先取得通知權限 */
export async function enableWeatherNotices(enabled: boolean, settings: WeatherAlertSettings): Promise<'ok' | 'blocked' | 'unsupported'> {
  if (enabled && !supportsSystemReminder) return 'unsupported';
  if (enabled && !(await ensureAlertPermission(true))) return 'blocked';
  await saveWeatherAlertSettings({ ...settings, notify: enabled });
  return 'ok';
}
