import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Updates from 'expo-updates';
import { useEffect, useRef, useState } from 'react';
import { Alert, AppState, Platform } from 'react-native';
import { getAppUpdateNotice } from '@/lib/appUpdateNotice';

const NOTICE_KEY = '@app_last_notified_update';

export function AppUpdateNotice() {
  if (__DEV__ || Platform.OS === 'web' || !Updates.isEnabled) return null;
  return <ReleaseUpdateNotice />;
}

function ReleaseUpdateNotice() {
  const update = Updates.useUpdates();
  const [isActive, setIsActive] = useState(() => AppState.currentState === 'active');
  const [lastNoticeId, setLastNoticeId] = useState<string | null>();
  const checkedRunningUpdate = useRef(false);
  const shownIds = useRef(new Set<string>());

  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setIsActive(state === 'active'));
    setIsActive(AppState.currentState === 'active');
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    let mounted = true;
    void AsyncStorage.getItem(NOTICE_KEY).catch(() => null).then(id => {
      if (mounted) setLastNoticeId(id);
    });
    return () => { mounted = false; };
  }, []);

  useEffect(() => {
    if (!isActive || AppState.currentState !== 'active' || lastNoticeId === undefined) return;
    const notice = getAppUpdateNotice(update, !checkedRunningUpdate.current);
    if (!notice) return;

    checkedRunningUpdate.current = true;
    if (notice.id === lastNoticeId || shownIds.current.has(notice.id)) return;
    shownIds.current.add(notice.id);
    void AsyncStorage.setItem(NOTICE_KEY, notice.id).catch(() => {});

    if (notice.kind === 'downloaded') {
      Alert.alert('更新已下載完成', '新版已準備好。你可以繼續使用，完全關閉並重新開啟 App 後就會套用。', [{ text: '知道了' }]);
    } else {
      Alert.alert('App 已更新', '目前已套用新版。', [{ text: '知道了' }]);
    }
  }, [isActive, lastNoticeId, update]);

  return null;
}
