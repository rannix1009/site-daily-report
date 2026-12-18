import { getLocalDateString } from './dateUtils';

type Values = Record<string, number | undefined>;
type Period = { summary: { symbol_code: string }; details?: Values };
type Hour = { time: string; data: {
  instant: { details: Values }; next_1_hours?: Period; next_6_hours?: Period;
} };
type Forecast = { properties: { timeseries: Hour[] } };
export type DayWeather = {
  date: string; high: number; low: number; symbol: string; rain: string;
  /** 施工時段（6～18 點）的最大風速、最大陣風（m/s）、最高降雨機率（%），以及會不會打雷 */
  wind?: number | null; gust?: number | null; rainChance?: number | null; thunder?: boolean;
};
export type HomeWeather = {
  place: string; fetched: number; temperature: number; feels: number | null; symbol: string;
  rain: string; humidity: number | null; wind: number | null; days: DayWeather[];
};

/** 首頁天氣卡片存放最近一次天氣預報的位置；施工日報會用它帶入今天的天氣。 */
export const HOME_WEATHER_CACHE_KEY = 'homeWeather_met_v1';

/** 從首頁的天氣暫存找出今天的天氣代碼；沒有今天的預報時回傳空字串。 */
export function todayWeatherSymbol(raw: string | null, today: string) {
  try {
    const data: unknown = raw ? JSON.parse(raw) : null;
    const days = data && typeof data === 'object' ? (data as { days?: unknown }).days : null;
    if (!Array.isArray(days)) return '';
    const day = days.find(item => item && typeof item === 'object' && (item as DayWeather).date === today) as DayWeather | undefined;
    return typeof day?.symbol === 'string' ? day.symbol : '';
  } catch {
    return '';
  }
}

const rounded = (n?: number) => typeof n === 'number' && Number.isFinite(n) ? Math.round(n) : null;

export function weatherLabel(symbol = ''): [string, 'cloud-outline' | 'sunny-outline' | 'moon-outline' | 'partly-sunny-outline' | 'rainy-outline' | 'snow-outline' | 'thunderstorm-outline'] {
  if (symbol.includes('thunder')) return ['雷雨', 'thunderstorm-outline'];
  if (/snow|sleet/.test(symbol)) return ['雨雪', 'snow-outline'];
  if (symbol.includes('rain')) return ['有雨', 'rainy-outline'];
  if (symbol.startsWith('clearsky')) return ['晴朗', symbol.endsWith('_night') ? 'moon-outline' : 'sunny-outline'];
  if (/partlycloudy|fair/.test(symbol)) return ['晴時多雲', 'partly-sunny-outline'];
  if (symbol.startsWith('fog')) return ['有霧', 'cloud-outline'];
  return [symbol === 'cloudy' ? '陰天' : '—', 'cloud-outline'];
}

function rainText(values?: Values) {
  const probability = rounded(values?.probability_of_precipitation);
  if (probability !== null) return probability + '%';
  const amount = values?.precipitation_amount;
  return typeof amount === 'number' && Number.isFinite(amount) ? amount + ' mm' : '—';
}

export function summarizeWeather(forecast: Forecast, place: string, now = new Date()): HomeWeather {
  const hours = forecast.properties.timeseries;
  const hour = [...hours].reverse().find(h => Date.parse(h.time) <= now.getTime()) ?? hours[0];
  const current = hour?.data.instant.details;
  const temperature = rounded(current?.air_temperature);
  if (temperature === null) throw new Error('天氣來源缺少氣溫資料');
  const days: DayWeather[] = [];
  for (let offset = 0; offset < 3; offset++) {
    const day = new Date(now);
    day.setDate(day.getDate() + offset);
    const date = getLocalDateString(day);
    const entries = hours.filter(h => getLocalDateString(new Date(h.time)) === date);
    const temps = entries.map(h => h.data.instant.details.air_temperature).filter((v): v is number => typeof v === 'number');
    if (!temps.length) continue;
    const noon = entries.reduce((a, b) => Math.abs(new Date(a.time).getHours()-12) <= Math.abs(new Date(b.time).getHours()-12) ? a : b);
    const period = noon.data.next_6_hours ?? noon.data.next_1_hours;
    // 施工時段才算風雨；那一天沒有白天的預報時（例如晚上才打開），就看整天
    const daytime = entries.filter(h => { const hour = new Date(h.time).getHours(); return hour >= 6 && hour <= 18; });
    const work = daytime.length ? daytime : entries;
    const most = (values: (number | undefined)[]) => {
      const numbers = values.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
      return numbers.length ? Math.round(Math.max(...numbers)) : null;
    };
    const periodOf = (h: Hour) => h.data.next_1_hours ?? h.data.next_6_hours;
    days.push({ date, high: Math.round(Math.max(...temps)), low: Math.round(Math.min(...temps)),
      symbol: period?.summary.symbol_code ?? '', rain: rainText(period?.details),
      wind: most(work.map(h => h.data.instant.details.wind_speed)),
      gust: most(work.map(h => h.data.instant.details.wind_speed_of_gust)),
      rainChance: most(work.map(h => periodOf(h)?.details?.probability_of_precipitation)),
      thunder: work.some(h => periodOf(h)?.summary.symbol_code.includes('thunder')
        || (periodOf(h)?.details?.probability_of_thunder ?? 0) >= 30) });
  }
  const next = hour.data.next_1_hours ?? hour.data.next_6_hours;
  return { place, fetched: now.getTime(), temperature, feels: rounded(current.apparent_air_temperature),
    humidity: rounded(current.relative_humidity), wind: rounded(current.wind_speed),
    rain: rainText(next?.details), symbol: next?.summary.symbol_code ?? '', days };
}

export async function fetchWeather(latitude: number, longitude: number, place: string, signal: AbortSignal) {
  const url = 'https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=' + latitude.toFixed(2) + '&lon=' + longitude.toFixed(2);
  const response = await fetch(url, { signal, headers: { 'User-Agent': 'SiteDailyReport/1.0 (https://github.com/rannix1009/site-daily-report)' } });
  if (!response.ok) throw new Error('暫時無法取得天氣預報');
  return summarizeWeather(await response.json(), place);
}
