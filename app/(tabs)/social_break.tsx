import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect } from '@react-navigation/native';
import { requireOptionalNativeModule } from 'expo';
import { useAudioPlayer } from 'expo-audio';
import * as Clipboard from 'expo-clipboard';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useState } from 'react';
import { AppState, Keyboard, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import Animated, { Easing, FadeInUp, ReduceMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IOS_NAV_CONTENT_HEIGHT, IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppKeyboardAwareScrollView } from '@/components/keyboard/app-keyboard-aware-scroll-view';
import { AppButton } from '@/components/ui/app-button';
import { AppCard } from '@/components/ui/app-card';
import { AppSwitch } from '@/components/ui/app-switch';
import { AppTheme as c } from '@/constants/app-theme';
import { useSocialBreakNotification } from '@/hooks/use-social-break-notification';
import { playSocialBreakTone } from '@/lib/social-break-audio';

const settingsKey = '@site_daily_report/social_break/settings/v1';
const delays = [5, 10, 20, 30] as const;
// 用一般的聯絡方式命名，不使用其他公司的 App 名稱（避免審核時被認為冒用商標）。
const contactMethods = ['電話', '訊息', '視訊', '郵件'] as const;
const durations = [15, '無上限'] as const;
const deliveryModes = ['App 內橫幅', 'iPhone 通知'] as const;
type ContactMethod = (typeof contactMethods)[number];
// 舊版存的名稱改成新的名稱，使用者原本的選擇不會不見。
const legacyMethods: Record<string, ContactMethod> = { 'iPhone 電話': '電話', LINE: '訊息', 微信: '視訊', WhatsApp: '郵件' };
const replies: Record<ContactMethod, string> = {
  電話: '我先離開一下，稍後再回電。',
  訊息: '我先離開一下，稍後再回訊息。',
  視訊: '我先離開一下，稍後再跟你視訊。',
  郵件: '我先離開一下，稍後再回信。',
};
// Original tones synthesized by scripts/generate-social-break-tones.js. Do not
// ship ringtones recorded from other apps or phones: they belong to their makers.
const reminderTones: Record<ContactMethod, { asset: number; durationMs: number }> = {
  電話: { asset: require('../../assets/audio/social-break-phone.wav'), durationMs: 6000 },
  訊息: { asset: require('../../assets/audio/social-break-chime-a.wav'), durationMs: 7200 },
  視訊: { asset: require('../../assets/audio/social-break-chime-b.wav'), durationMs: 7000 },
  郵件: { asset: require('../../assets/audio/social-break-chime-c.wav'), durationMs: 7000 },
};
const keepAwake = Platform.OS === 'ios' ? requireOptionalNativeModule<{
  activate: (tag: string) => Promise<boolean>; deactivate: (tag: string) => Promise<boolean>;
}>('ExpoKeepAwake') : null;
let keepAwakeSequence = 0;
const reminderTime = new Intl.DateTimeFormat('zh-TW', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const bannerEntrance = FadeInUp.duration(280).easing(Easing.out(Easing.cubic)).reduceMotion(ReduceMotion.System);
type Settings = {
  delay: (typeof delays)[number];
  duration: (typeof durations)[number];
  method: ContactMethod;
  delivery: (typeof deliveryModes)[number];
  label: string;
  sound: boolean;
};
type Reminder = { stage: 'waiting' | 'visible'; time: number; settings: Settings };
const defaults: Settings = {
  delay: 10,
  duration: 15,
  method: '電話',
  delivery: 'App 內橫幅',
  label: '',
  sound: true,
};

function readSettings(raw: string): Settings {
  const stored: unknown = JSON.parse(raw);
  if (!stored || typeof stored !== 'object') return defaults;
  const values = stored as Record<string, unknown>;
  return {
    delay: delays.find(delay => delay === values.delay) ?? defaults.delay,
    duration: durations.find(duration => duration === values.duration) ?? defaults.duration,
    method: contactMethods.find(method => method === values.method)
      ?? (typeof values.method === 'string' ? legacyMethods[values.method] : undefined) ?? defaults.method,
    delivery: deliveryModes.find(delivery => delivery === values.delivery) ?? defaults.delivery,
    label: typeof values.label === 'string' ? values.label.slice(0, 32) : defaults.label,
    sound: typeof values.sound === 'boolean' ? values.sound : defaults.sound,
  };
}

function ReminderOptions<T extends string | number>({ label, options, value, select }: {
  label: string; options: readonly T[]; value: T; select: (option: T) => void;
}) {
  return <View style={styles.field}>
    <Text style={styles.label}>{label}</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel={label} style={styles.options}>
      {options.map(option => {
        const checked = option === value;
        return <Pressable key={option} accessibilityRole="radio" accessibilityState={{ checked }}
          onPress={() => select(option)} style={({ pressed }) => [styles.option, checked && styles.optionOn, pressed && styles.pressed]}>
          <Text style={[styles.optionText, checked && styles.optionTextOn]}>{typeof option === 'number' ? `${option} 秒` : option}</Text>
        </Pressable>;
      })}
    </View>
  </View>;
}

export default function SocialBreakScreen() {
  const [settings, setSettings] = useState(defaults);
  const [loaded, setLoaded] = useState(false);
  const [reminder, setReminder] = useState<Reminder | null>(null);
  const [clock, setClock] = useState(0);
  const [copyStatus, setCopyStatus] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [toneFailed, setToneFailed] = useState(false);
  const systemReminder = useSocialBreakNotification();
  const method = reminder?.settings.method ?? settings.method;
  const tone = reminderTones[method];
  const player = useAudioPlayer(tone.asset);
  const bottom = useIosBottomInset(c.spacing.sm);
  const insets = useSafeAreaInsets();
  const cancel = useCallback(() => {
    setReminder(null);
    setCopyStatus('');
    setPreviewing(false);
    setToneFailed(false);
  }, []);
  const bannerVisible = reminder?.stage === 'visible';
  const useSystem = systemReminder.available && settings.delivery === 'iPhone 通知';
  const showSettings = systemReminder.pendingAt === null && (!reminder || bannerVisible);
  const startDisabled = !loaded || bannerVisible || systemReminder.busy;
  const running = reminder !== null;
  const audible = previewing || (bannerVisible && reminder.settings.sound);

  useEffect(() => {
    let disposed = false;
    void AsyncStorage.getItem(settingsKey).then(raw => {
      if (!disposed && raw) setSettings(readSettings(raw));
    }).catch(() => {}).finally(() => { if (!disposed) setLoaded(true); });
    return () => { disposed = true; };
  }, []);

  useFocusEffect(useCallback(() => {
    const subscription = AppState.addEventListener('change', state => {
      if (state !== 'active') cancel();
    });
    return () => { subscription.remove(); cancel(); };
  }, [cancel]));

  useEffect(() => {
    if (!reminder) return;
    if (reminder.stage === 'waiting') {
      const countdown = setInterval(() => setClock(Date.now()), 150);
      const activate = setTimeout(() => {
        setReminder(current => current === reminder ? { ...reminder, stage: 'visible', time: Date.now() } : current);
      }, Math.max(0, reminder.time - Date.now()));
      return () => { clearInterval(countdown); clearTimeout(activate); };
    }
    if (reminder.settings.duration === '無上限') return;
    const expiry = setTimeout(() => {
      setReminder(current => current === reminder ? null : current);
    }, Math.max(0, reminder.time + reminder.settings.duration * 1000 - Date.now()));
    return () => clearTimeout(expiry);
  }, [reminder]);

  useEffect(() => {
    if (!running || !keepAwake) return;
    const module = keepAwake;
    const tag = `site-social-break-${++keepAwakeSequence}`;
    const activation = module.activate(tag).catch(() => false);
    return () => { void activation.then(active => active && module.deactivate(tag)).catch(() => {}); };
  }, [running]);

  useEffect(() => {
    if (bannerVisible) void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
  }, [bannerVisible]);

  useEffect(() => {
    if (!audible) return;
    let stopped = false;
    let previewStarted = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const completion = bannerVisible ? undefined : player.addListener('playbackStatusUpdate', status => {
      if (!stopped && previewStarted && status.didJustFinish) setPreviewing(false);
    });
    void (async () => {
      await playSocialBreakTone(player, bannerVisible, () => stopped);
      if (stopped) return;
      if (!bannerVisible) {
        previewStarted = true;
        // Some web players do not emit a final status update at the end of a clip.
        const reportedDuration = player.duration * 1000;
        const duration = Number.isFinite(reportedDuration) ? Math.max(tone.durationMs, reportedDuration) : tone.durationMs;
        timeout = setTimeout(() => setPreviewing(false), duration + 250);
      }
    })().catch(() => {
      if (stopped) return;
      setToneFailed(true);
      if (!bannerVisible) setPreviewing(false);
    });
    return () => {
      stopped = true;
      clearTimeout(timeout);
      completion?.remove();
      try { player.pause(); } catch { /* The audio player may already be released during unmount. */ }
    };
  }, [audible, player, bannerVisible, tone.durationMs]);

  function start(delay: number) {
    if (startDisabled || reminder || systemReminder.pendingAt !== null) return;
    Keyboard.dismiss();
    setPreviewing(false);
    setToneFailed(false);
    const selected = { ...settings, label: settings.label.trim() };
    void AsyncStorage.setItem(settingsKey, JSON.stringify(selected)).catch(() => {});
    if (useSystem) {
      void systemReminder.schedule(selected.label, selected.sound, delay);
      return;
    }
    const now = Date.now();
    setClock(now);
    setReminder({ stage: delay ? 'waiting' : 'visible', time: now + delay * 1000, settings: selected });
  }

  const remaining = reminder ? Math.max(1, Math.ceil((reminder.time - clock) / 1000)) : settings.delay;
  const reply = replies[method];
  const reminderLabel = reminder?.settings.label || '回覆工作聯絡';

  async function copyReply() {
    const copied = await Clipboard.setStringAsync(reply).catch(() => false);
    setCopyStatus(copied ? '已複製短句' : '複製失敗，請再試一次');
  }

  return <IosScreen>
    <IosNavBar title="社交逃離器" />
    <AppKeyboardAwareScrollView style={styles.scroll} bottomOffset={22}
      contentContainerStyle={[styles.content, { paddingBottom: bottom }]}>
      <AppCard style={styles.hero}>
        <View style={styles.icon}>
          <Ionicons name="notifications-outline" size={25} color={c.accent} />
        </View>
        {showSettings && <>
          <Text accessibilityRole="header" style={styles.title}>回電提醒</Text>
          {systemReminder.available && (
            <ReminderOptions label="顯示方式" options={deliveryModes} value={settings.delivery}
              select={delivery => {
                if (systemReminder.busy || bannerVisible) return;
                setPreviewing(false);
                setSettings(current => ({ ...current, delivery }));
              }} />
          )}
          <Text style={styles.description}>{useSystem ? '切換 App 或鎖定螢幕後，也會由 iPhone 顯示提醒。' : '留在這一頁，時間到會顯示提醒。'}</Text>
          <View style={styles.switchRow}>
            <Text style={styles.label}>播放提示音</Text>
            <AppSwitch accessibilityLabel="播放提示音" value={settings.sound} disabled={bannerVisible || systemReminder.busy}
              onValueChange={sound => setSettings(current => ({ ...current, sound }))} />
          </View>
          <AppButton title="立即提醒" disabled={startDisabled} onPress={() => start(0)} fullWidth />
          <AppButton title={`${settings.delay} 秒後提醒`} variant="secondary" disabled={startDisabled} onPress={() => start(settings.delay)} fullWidth />
        </>}
        {reminder?.stage === 'waiting' && <>
          <Text accessibilityRole="header" style={styles.title}>提醒倒數</Text>
          <Text style={styles.countdown} accessibilityLabel={`剩餘 ${remaining} 秒`}>{remaining}</Text>
          <Text style={styles.description}>請留在這一頁</Text>
          <AppButton title="取消提醒" variant="secondary" onPress={cancel} fullWidth />
        </>}
        {systemReminder.pendingAt !== null && <>
          <Text accessibilityRole="header" style={styles.title}>iPhone 通知已排定</Text>
          <Text style={styles.description}>{`預計在 ${reminderTime.format(systemReminder.pendingAt)} 顯示回電提醒。`}</Text>
          <AppButton title="取消提醒" variant="secondary" loading={systemReminder.busy} onPress={() => void systemReminder.cancel()} fullWidth />
        </>}
        {systemReminder.note && (useSystem || systemReminder.pendingAt !== null)
          ? <Text accessibilityLiveRegion="polite" style={styles.description}>{systemReminder.note}</Text> : null}
      </AppCard>
      {showSettings && <AppCard style={styles.settings}>
        <ReminderOptions label="多久後提醒" options={delays} value={settings.delay}
          select={delay => setSettings(current => ({ ...current, delay }))} />
        {!useSystem && <ReminderOptions label="提醒持續時間" options={durations} value={settings.duration}
          select={duration => setSettings(current => ({ ...current, duration }))} />}
        <View style={styles.field}>
          <Text style={styles.label}>提醒文字</Text>
          <TextInput accessibilityLabel="提醒文字" value={settings.label} placeholder="例如：回覆工作聯絡"
            placeholderTextColor={c.textDim} maxLength={32} returnKeyType="done" style={styles.input}
            onChangeText={label => setSettings(current => ({ ...current, label }))} />
        </View>
        <ReminderOptions label="稍後聯絡方式" options={contactMethods} value={settings.method}
          select={method => { setPreviewing(false); setSettings(current => ({ ...current, method })); }} />
        {!useSystem && <AppButton title={previewing ? '停止試聽' : '試聽提示音'} size="compact" variant="secondary"
          disabled={!loaded || bannerVisible} onPress={() => { setToneFailed(false); setPreviewing(current => !current); }} />}
        {!useSystem && !bannerVisible && toneFailed && (
          <Text accessibilityLiveRegion="polite" style={styles.description}>提示音播放失敗，請再試聽一次。</Text>
        )}
        <AppButton title="複製回覆短句" size="compact" variant="secondary" onPress={() => void copyReply()} />
        {copyStatus ? <Text accessibilityLiveRegion="polite" style={styles.description}>{copyStatus}</Text> : null}
      </AppCard>}
    </AppKeyboardAwareScrollView>
    {bannerVisible && (
      <Animated.View
        entering={bannerEntrance}
        style={[
          styles.bannerDock,
          {
            top: insets.top + IOS_NAV_CONTENT_HEIGHT + c.spacing.xs,
            left: Math.max(insets.left, c.spacing.md),
            right: Math.max(insets.right, c.spacing.md),
          },
        ]}
      >
        <AppCard style={styles.banner}>
          <View style={styles.identity}>
            <View style={styles.bannerIcon} aria-hidden>
              <Ionicons name="notifications-outline" size={23} color="#BAD4E8" />
            </View>
            <View style={styles.bannerText} accessibilityLiveRegion="polite">
              <Text style={styles.bannerTitle}>回電提醒</Text>
              <Text accessibilityRole="header" style={styles.bannerLabel}>{reminderLabel}</Text>
              {toneFailed && <Text style={styles.bannerTitle}>提示音播放失敗</Text>}
            </View>
          </View>
          <AppButton title="關閉" accessibilityLabel="關閉提醒" onPress={cancel} />
        </AppCard>
      </Animated.View>
    )}
  </IosScreen>;
}

const styles = StyleSheet.create({
  scroll: { flex: 1 },
  content: { width: '100%', maxWidth: 540, alignSelf: 'center', padding: c.spacing.md, gap: c.spacing.md },
  hero: { gap: c.spacing.sm },
  icon: { width: 48, height: 48, borderRadius: c.radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: c.accentMuted },
  bannerDock: { position: 'absolute', zIndex: 20, alignItems: 'center', pointerEvents: 'box-none' },
  banner: {
    width: '100%', maxWidth: 508, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center',
    gap: c.spacing.sm, padding: c.spacing.sm, backgroundColor: '#212327', boxShadow: c.shadow.floating,
    borderRadius: c.radius.xl, borderWidth: 1, borderColor: '#474C54',
  },
  identity: {
    flexGrow: 1, flexShrink: 1, flexBasis: 156, minWidth: 0,
    flexDirection: 'row', alignItems: 'center', gap: c.spacing.sm,
  },
  bannerIcon: {
    width: 44, height: 44, borderRadius: c.radius.lg, backgroundColor: '#33404D',
    alignItems: 'center', justifyContent: 'center',
  },
  bannerText: { flex: 1, minWidth: 0, gap: c.spacing.xxs },
  bannerTitle: { ...c.typography.footnote, color: '#C3CBD5', fontWeight: '600' },
  bannerLabel: { ...c.typography.headline, color: '#F3F5F8' },
  title: { ...c.typography.title2, color: c.text },
  description: { ...c.typography.subheadline, color: c.textMuted },
  countdown: { ...c.typography.largeTitle, fontSize: 56, lineHeight: 64, fontVariant: ['tabular-nums'], color: c.accent },
  settings: { gap: c.spacing.md },
  field: { gap: c.spacing.xs },
  label: { ...c.typography.headline, color: c.text },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: c.spacing.xs },
  option: { minHeight: c.control.minimumHitSize, justifyContent: 'center', paddingHorizontal: c.spacing.sm,
    borderRadius: c.radius.md, borderWidth: StyleSheet.hairlineWidth, borderColor: c.controlBorder, backgroundColor: c.inset },
  optionOn: { backgroundColor: c.accentMuted, borderColor: c.accent },
  optionText: { ...c.typography.subheadline, color: c.text },
  optionTextOn: { color: c.accentSoft, fontWeight: '600' },
  pressed: { opacity: 0.72 },
  input: { ...c.typography.body, minHeight: c.control.fieldHeight, color: c.text, backgroundColor: c.inset,
    paddingHorizontal: c.spacing.sm, borderWidth: StyleSheet.hairlineWidth, borderColor: c.controlBorder, borderRadius: c.radius.md },
  switchRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: c.spacing.xs },
});
