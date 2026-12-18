import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTheme as theme } from '@/constants/app-theme';
import { getLocalDateString } from '@/lib/dateUtils';
import { fetchWeather, HOME_WEATHER_CACHE_KEY, HomeWeather, weatherLabel } from '@/lib/homeWeather';
import {
  DEFAULT_WEATHER_ALERT_SETTINGS, forecastAlerts, loadWeatherAlertSettings, shortAlertText, subscribeWeatherAlertSettings,
  syncWeatherNotices, type WeatherAlertKind, type WeatherAlertSettings,
} from '@/lib/weatherAlerts';

const alertIcons: Record<WeatherAlertKind, 'flag-outline' | 'thunderstorm-outline' | 'rainy-outline' | 'thermometer-outline'> = {
  wind: 'flag-outline', thunder: 'thunderstorm-outline', rain: 'rainy-outline', heat: 'thermometer-outline',
};

const cacheKey = HOME_WEATHER_CACHE_KEY;
const refreshInterval = 30 * 60_000;
function validCache(data: HomeWeather | null): data is HomeWeather {
  return !!data && Number.isFinite(data.temperature) && Number.isFinite(data.fetched)
    && typeof data.place === 'string' && Array.isArray(data.days);
}

export function HomeWeatherCard() {
  const [data, setData] = useState<HomeWeather | null>(null);
  const [expanded, expand] = useState(false);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState(false);
  const [now, setNow] = useState(Date.now);
  const active = useRef<AbortController | null>(null);
  const latest = useRef<HomeWeather | null>(null);
  const router = useRouter();
  const [alertSettings, setAlertSettings] = useState<WeatherAlertSettings>(DEFAULT_WEATHER_ALERT_SETTINGS);
  useEffect(() => {
    let active = true;
    void loadWeatherAlertSettings().then(value => { if (active) setAlertSettings(value); });
    const unsubscribe = subscribeWeatherAlertSettings(value => {
      setAlertSettings(value);
      void syncWeatherNotices(latest.current);
    });
    return () => { active = false; unsubscribe(); };
  }, []);

  const load = useCallback(async (manual: boolean) => {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const signal = controller.signal;
    setBusy(true);
    setMessage('');
    const timer = setTimeout(() => controller.abort(), 45000);
    try {
      if (!latest.current) {
        const raw = await AsyncStorage.getItem(cacheKey).catch(() => null);
        let cached: HomeWeather | null = null;
        try { cached = raw && JSON.parse(raw); } catch { /* The forecast cache can be fetched again. */ }
        if (signal.aborted) return;
        if (validCache(cached)) { latest.current = cached; setData(cached); }
      }
      if (!manual && latest.current && Date.now() - latest.current.fetched < refreshInterval) return;
      let permission = await Location.getForegroundPermissionsAsync();
      if (signal.aborted) return;
      if (!permission.granted && manual && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
      if (signal.aborted) return;
      setSettings(!permission.granted && !permission.canAskAgain);
      if (!permission.granted) { setMessage('允許使用目前位置，即可查看附近工地天氣。'); return; }
      const location = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60000, requiredAccuracy: 1500 })
        ?? await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (signal.aborted) return;
      const { latitude, longitude } = location.coords;
      const [address] = await Location.reverseGeocodeAsync({ latitude, longitude }).catch(() => []);
      const names = [address?.city ?? address?.subregion, address?.district].filter(Boolean);
      if (signal.aborted) return;
      const weather = await fetchWeather(latitude, longitude, [...new Set(names)].join(' ') || '目前位置', signal);
      if (signal.aborted) return;
      latest.current = weather;
      setData(weather);
      setNow(Date.now());
      await AsyncStorage.setItem(cacheKey, JSON.stringify(weather)).catch(() => {});
      void syncWeatherNotices(weather);
    } catch {
      if (active.current === controller) setMessage('暫時無法更新天氣，請稍後重試。');
    } finally {
      clearTimeout(timer);
      if (active.current === controller) {
        if (signal.aborted) setMessage('更新逾時，請再試一次。');
        active.current = null;
        setBusy(false);
      }
    }
  }, []);
  useFocusEffect(useCallback(() => {
    expand(false);
    const refresh = () => { if (AppState.currentState === 'active') { setNow(Date.now()); void load(false); } };
    refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    const tick = setInterval(refresh, 60000);
    return () => { clearInterval(tick); sub.remove(); active.current?.abort(); active.current = null; };
  }, [load]));
  const [label, icon] = weatherLabel(data?.symbol);
  const minutes = data && Math.max(0, Math.floor((now - data.fetched) / 60000));
  const age = busy ? '更新中' : minutes === null ? '' : minutes === 0 ? '剛剛更新' : minutes < 60 ? minutes + ' 分鐘前更新' : Math.floor(minutes / 60) + ' 小時前更新';
  const today = data?.days.find(day => day.date === getLocalDateString(new Date(now)));
  const alertDays = forecastAlerts(data, alertSettings, new Date(now));
  const soon = alertDays.slice(0, 2).filter(day => day.alerts.length);
  const alertStrip = soon.length > 0 && <Pressable style={s.alertStrip} onPress={() => expand(true)} accessibilityRole="button"
    accessibilityLabel={'施工天氣提醒：' + soon.map(day => day.label + shortAlertText(day.alerts)).join('，')}>
    <Ionicons name="warning" size={16} color={theme.warning}/>
    <Text style={s.alertStripText} numberOfLines={2}>{soon.map(day => day.label + '：' + shortAlertText(day.alerts)).join('　')}</Text>
  </Pressable>;
  const refreshButton = <Pressable accessibilityRole="button" onPress={() => settings ? void Linking.openSettings() : void load(true)} disabled={busy}>
    <Text style={s.link}>{busy ? '更新中…' : settings ? '開啟定位設定' : data ? '更新天氣' : '取得目前位置天氣'}</Text>
  </Pressable>;
  return <View style={s.card}>
    <Pressable style={s.header} onPress={() => expand(value => !value)} accessibilityRole="button"
      accessibilityState={{ expanded }}
      accessibilityLabel={expanded ? '收合天氣' : data ? `今日${label}，${data.temperature}度，展開天氣詳情` : '展開天氣詳情'}>
      {expanded ? <>
        <View style={s.row}><Ionicons name="location" size={15} color={theme.accentSoft}/><Text style={s.place}>{data?.place ?? '工地天氣'}</Text></View>
        <Text style={s.age}>{age}</Text>
      </> : <View style={[s.row, s.compact]}>
        <Ionicons name={icon} size={25} color={theme.accentSoft}/>
        <Text style={s.place}>今日</Text>
        <Text style={s.compactLabel}>{data ? label : '天氣'}</Text>
        <Text style={s.compactTemp}>{data ? `${data.temperature}°` : '—°'}</Text>
      </View>}
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={17} color={theme.textMuted}/>
    </Pressable>
    {expanded && data && <>
      <View style={s.header}>
        <View style={s.conditions}><Ionicons name={icon} size={34} color={theme.accentSoft}/><Text style={s.temp}>{data.temperature}°</Text>
          <View><Text style={s.label}>{label}</Text><Text style={s.dim}>體感 {data.feels ?? '—'}°</Text></View></View>
        <View style={s.metrics}>
          <Text style={s.text}>最高 {today?.high ?? '—'}°　最低 {today?.low ?? '—'}°</Text>
          {([['water-outline', '降雨 ' + data.rain], ['water', '濕度 ' + (data.humidity ?? '—') + '%'], ['leaf-outline', '風速 ' + (data.wind ?? '—') + ' m/s']] as const).map(([name, value]) =>
            <View key={name} style={s.row}><Ionicons name={name} size={12} color={theme.accentSoft}/><Text style={s.text}>{value}</Text></View>)}
        </View>
      </View>
      <View style={s.forecast}>{['明天','後天'].map((title, i) => {
        const date = new Date(now); date.setDate(date.getDate() + i + 1);
        const day = data.days.find(d => d.date === getLocalDateString(date));
        return <View key={title} style={s.row}><Text style={s.text}>{title}</Text><Ionicons name={weatherLabel(day?.symbol)[1]} size={15} color={theme.accentSoft}/><Text style={s.text}>{day?.high ?? '—'}° / {day?.rain ?? '—'}</Text></View>;
      })}</View>
    </>}
    {!expanded && alertStrip}
    {expanded && data && <View style={s.alerts}>
      <View style={s.alertsHead}>
        <Text style={s.alertsTitle}>施工天氣提醒</Text>
        <Pressable onPress={() => router.push({ pathname: '/modal', params: { section: 'weather' } })} accessibilityRole="button" hitSlop={8}><Text style={s.link}>提醒設定</Text></Pressable>
      </View>
      {!alertSettings.enabled ? <Text style={s.dim}>天氣提醒已關閉，可以在「提醒設定」打開。</Text>
        : alertDays.every(day => !day.alerts.length) ? <Text style={s.dim}>這三天沒有強風、雷雨、大雨或高溫，適合施工。</Text>
        : alertDays.filter(day => day.alerts.length).map(day => <View key={day.date} style={s.alertDay}>
          <Text style={s.alertDayLabel}>{day.label}</Text>
          {day.alerts.map(alert => <View key={alert.kind} style={s.alertItem}>
            <Ionicons name={alertIcons[alert.kind]} size={16} color={theme.warning} style={s.alertIcon}/>
            <View style={s.flex}><Text style={s.alertTitle}>{alert.title}</Text><Text style={s.alertAdvice}>{alert.advice}</Text></View>
          </View>)}
        </View>)}
    </View>}
    {!data && (expanded || busy) && <Text style={s.dim}>{message || (busy ? '正在取得天氣…' : '查看目前位置的天氣')}</Text>}
    {expanded && data && !!message && <Text style={s.dim}>{message}</Text>}
    {!expanded && !data && !busy && refreshButton}
    {expanded && <View style={s.details}>
      {refreshButton}<Text style={s.dim} accessibilityRole="link" onPress={() => void Linking.openURL('https://api.met.no/weatherapi/locationforecast/2.0/documentation')}>天氣資料 © MET Norway · CC BY 4.0</Text>
    </View>}
  </View>;
}
const s = StyleSheet.create({
  card: { backgroundColor: theme.card, borderWidth: 1, borderColor: theme.border, borderRadius: 16, paddingHorizontal: 15, paddingVertical: 12, gap: 8 },
  header: { flexDirection:'row', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', minHeight:28, gap:5 },
  row:{ flexDirection:'row', alignItems:'center', gap:4 }, place:{ color:theme.textSecondary, fontWeight:'600', fontSize:15 },
  compact:{ flex:1, gap:8 }, compactLabel:{color:theme.text,fontWeight:'600',fontSize:16},
  compactTemp:{color:theme.text,fontSize:22,fontWeight:'700',fontVariant:['tabular-nums']},
  age:{ flex:1, textAlign:'right', color:theme.textMuted, fontSize:12 },
  conditions:{ flexDirection:'row', alignItems:'center', gap:7 }, temp:{color:theme.text, fontSize:38, fontWeight:'300'},
  label:{color:theme.text, fontSize:17, fontWeight:'600'}, metrics:{alignItems:'flex-end',gap:1},
  text:{color:theme.textSecondary,fontSize:13}, dim:{color:theme.textMuted,fontSize:12}, link:{color:theme.accentSoft,fontWeight:'600',paddingVertical:6},
  forecast:{flexDirection:'row',flexWrap:'wrap',justifyContent:'space-around',borderTopWidth:StyleSheet.hairlineWidth,borderColor:theme.borderMuted,paddingTop:8},
  details:{flexDirection:'row',flexWrap:'wrap',alignItems:'center',justifyContent:'space-between',gap:6},
  flex:{flex:1},
  alertStrip:{flexDirection:'row',alignItems:'center',gap:6,paddingHorizontal:10,paddingVertical:8,borderRadius:12,backgroundColor:theme.warningSoft},
  alertStripText:{flex:1,color:theme.text,fontSize:15,fontWeight:'600',lineHeight:20},
  alerts:{gap:8,borderTopWidth:StyleSheet.hairlineWidth,borderColor:theme.borderMuted,paddingTop:8},
  alertsHead:{flexDirection:'row',alignItems:'center',justifyContent:'space-between'},
  alertsTitle:{color:theme.text,fontSize:15,fontWeight:'700'},
  alertDay:{gap:6,padding:10,borderRadius:12,backgroundColor:theme.warningSoft},
  alertDayLabel:{color:theme.warning,fontSize:13,fontWeight:'700'},
  alertItem:{flexDirection:'row',gap:6},
  alertIcon:{marginTop:2},
  alertTitle:{color:theme.text,fontSize:15,fontWeight:'700'},
  alertAdvice:{color:theme.textSecondary,fontSize:13,lineHeight:19}
});
