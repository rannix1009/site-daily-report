/**
 * 首頁 AI 總機的「直接回答」：
 * - 單純問天氣（今天／明天／後天／現在）時，直接用首頁天氣卡的預報回答，不呼叫雲端 AI、不用 AI 次數。
 * - 其他問題交給 AI，並附上今天日期和天氣預報，讓 AI 回答「明天要不要延後灌漿」這類問題。
 *
 * 這個檔案不能 import React Native（tests/home-answer.test.cjs 直接讀它）。
 */
import { getLocalDateString } from './dateUtils';
import type { DayWeather, HomeWeather } from './homeWeather';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
const DAY_LABELS = ['今天', '明天', '後天'];

/** 天氣預報超過這麼久就提醒「可能不是最新的」 */
const STALE_MS = 6 * 60 * 60 * 1000;

const WEATHER_WORDS = /天氣|下雨|降雨|雨量|會下雨|有雨|氣溫|溫度|幾度|冷不冷|熱不熱|颳風|刮風|風大|風速|陣風|打雷|雷雨|濕度/;
const QUESTION_WORDS = /[?？]|嗎|如何|怎樣|怎麼樣|會不會|有沒有|多少|幾度|冷不冷|熱不熱|大不大|好不好|呢/;
/** 有這些字就是要做事（記下來、提醒、寫日報…），不是單純問天氣，交給 AI 判斷 */
const ACTION_WORDS = /記|提醒|待辦|日報|備忘|翻譯|寫|填|通知|告訴|跟.{0,6}說|安排|準備|拍|傳/;
/** 超過三天或講星期幾：首頁只有三天預報，交給 AI 說明 */
const FAR_DAYS = /大後天|下週|下周|下禮拜|下星期|週末|周末|禮拜|星期|週[一二三四五六日天]|周[一二三四五六日天]|這週|這禮拜|\d+\s*[月\/]\s*\d+/;

export type WeatherQuestion = { day: 0 | 1 | 2; now: boolean };

/** 這句話是不是單純問天氣？是的話回傳問哪一天；不是就回傳 null，交給 AI */
export function weatherQuestion(input: string): WeatherQuestion | null {
  const text = input.replace(/\s+/g, '');
  if (!text || text.length > 24) return null;
  if (!WEATHER_WORDS.test(text) || ACTION_WORDS.test(text) || FAR_DAYS.test(text)) return null;
  const shortWeather = text.length <= 8 && /天氣/.test(text);
  if (!QUESTION_WORDS.test(text) && !shortWeather) return null;
  if (/後天/.test(text)) return { day: 2, now: false };
  if (/明天|明日|明早|明晚/.test(text)) return { day: 1, now: false };
  return { day: 0, now: /現在|目前|這時候|外面/.test(text) };
}

function dayOffset(now: Date, offset: number) {
  const date = new Date(now);
  date.setDate(date.getDate() + offset);
  return date;
}

function dayTitle(now: Date, offset: number) {
  const date = dayOffset(now, offset);
  return `${DAY_LABELS[offset]}（${date.getMonth() + 1}/${date.getDate()} 星期${WEEKDAYS[date.getDay()]}）`;
}

function clock(ms: number) {
  const date = new Date(ms);
  return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function staleNote(weather: HomeWeather, nowMs: number) {
  const hours = Math.floor((nowMs - weather.fetched) / 3600000);
  return nowMs - weather.fetched > STALE_MS
    ? `預報是 ${hours} 小時前更新的，打開首頁天氣卡按「重新整理」可以看最新的。`
    : `預報更新於 ${clock(weather.fetched)}（天氣資料 © MET Norway）。`;
}

function dayLines(day: DayWeather, label: (symbol: string) => string) {
  const lines = [`・${label(day.symbol)}，氣溫 ${day.low}～${day.high}°C`];
  if (day.rainChance != null) lines.push(`・施工時段（6～18 點）降雨機率最高 ${day.rainChance}%`);
  else if (day.rain && day.rain !== '—') lines.push(`・降雨 ${day.rain}`);
  const wind = [day.wind != null ? `風速 ${day.wind} m/s` : '', day.gust != null ? `陣風 ${day.gust} m/s` : ''].filter(Boolean);
  if (wind.length) lines.push(`・${wind.join('，')}`);
  if (day.thunder) lines.push('・可能打雷');
  return lines;
}

/**
 * 用首頁天氣卡的預報回答天氣問題。
 * @param label 天氣代碼換成中文（homeWeather 的 weatherLabel 第一個值）
 * @param advice 這一天的施工提醒（weatherAlerts 的 dayAlerts），每項一句建議
 */
export function weatherAnswer(question: WeatherQuestion, weather: HomeWeather | null, now: Date,
  label: (symbol: string) => string, advice: (day: DayWeather) => string[] = () => []): string {
  const title = dayTitle(now, question.day);
  if (!weather) {
    return `首頁天氣卡還沒有預報，所以查不到${DAY_LABELS[question.day]}的天氣。\n\n請回到首頁，在天氣卡允許「定位」後按「重新整理」，再問一次就可以了。`;
  }
  const place = weather.place || '目前位置';
  if (question.now) {
    return [
      `現在 ${place}：${label(weather.symbol)}，${weather.temperature}°C` + (weather.feels != null ? `（體感 ${weather.feels}°C）` : ''),
      `・接下來降雨 ${weather.rain}`,
      ...(weather.humidity != null ? [`・濕度 ${weather.humidity}%`] : []),
      ...(weather.wind != null ? [`・風速 ${weather.wind} m/s`] : []),
      '',
      staleNote(weather, now.getTime()),
    ].join('\n');
  }
  const date = getLocalDateString(dayOffset(now, question.day));
  const day = weather.days.find(item => item.date === date);
  if (!day) return `天氣卡目前沒有${title}的預報。請在首頁天氣卡按「重新整理」後再問一次。`;
  const tips = advice(day);
  return [
    `${title} ${place}`,
    ...dayLines(day, label),
    ...(tips.length ? ['', '施工提醒：', ...tips.map(tip => '・' + tip)] : []),
    '',
    staleNote(weather, now.getTime()),
  ].join('\n');
}

/** 讀首頁天氣卡存下來的預報（HOME_WEATHER_CACHE_KEY）；壞掉或沒有就回傳 null */
export function parseCachedWeather(raw: string | null): HomeWeather | null {
  try {
    const data = raw ? JSON.parse(raw) as HomeWeather : null;
    if (!data || typeof data !== 'object' || !Number.isFinite(data.temperature) || !Number.isFinite(data.fetched)
      || !Array.isArray(data.days)) return null;
    return data;
  } catch {
    return null;
  }
}

/** 給 AI 參考的背景：今天日期、現在時間和三天天氣（沒有預報就說沒有） */
export function answerContext(weather: HomeWeather | null, now: Date, label: (symbol: string) => string): string {
  const today = `今天是 ${now.getFullYear()}/${now.getMonth() + 1}/${now.getDate()} 星期${WEEKDAYS[now.getDay()]}，現在 ${clock(now.getTime())}（台灣時間）。`;
  if (!weather) return today + '\n天氣：App 還沒有天氣預報（使用者要先在首頁天氣卡允許定位）。';
  const days = [0, 1, 2].flatMap(offset => {
    const day = weather.days.find(item => item.date === getLocalDateString(dayOffset(now, offset)));
    return day ? [`${dayTitle(now, offset)}：${dayLines(day, label).map(line => line.slice(1)).join('，')}`] : [];
  });
  return [today, `天氣預報（${weather.place || '目前位置'}，更新於 ${clock(weather.fetched)}，只有今天到後天）：`, ...days].join('\n');
}
