import { useFocusEffect } from '@react-navigation/native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';

import {
  cancelSystemReminder,
  readPendingSystemReminder,
  scheduleSystemReminder,
  supportsSystemReminder,
} from '@/lib/social-break-notifications';

export function useSocialBreakNotification() {
  const [pendingAt, setPendingAt] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const mutation = useRef({ busy: false, revision: 0 });

  useFocusEffect(useCallback(() => {
    if (!supportsSystemReminder) return;
    let active = true;
    function updatePendingReminder() {
      if (mutation.current.busy) return;
      const revision = mutation.current.revision;
      void readPendingSystemReminder().then(time => {
        if (active && revision === mutation.current.revision) setPendingAt(time);
      }).catch(() => {});
    }
    updatePendingReminder();
    const subscription = AppState.addEventListener('change', state => {
      if (state === 'active') updatePendingReminder();
    });
    return () => { active = false; subscription.remove(); };
  }, []));

  useEffect(() => {
    if (pendingAt === null) return;
    const timer = setTimeout(() => {
      setPendingAt(current => current === pendingAt ? null : current);
    }, Math.max(0, pendingAt - Date.now()));
    return () => clearTimeout(timer);
  }, [pendingAt]);

  async function run(action: () => Promise<void>, errorMessage: string) {
    if (!supportsSystemReminder || mutation.current.busy) return;
    mutation.current.busy = true;
    mutation.current.revision += 1;
    setBusy(true);
    setNote('');
    try {
      await action();
    } catch {
      setNote(errorMessage);
    } finally {
      mutation.current.busy = false;
      setBusy(false);
    }
  }

  function schedule(label: string, sound: boolean, delay: number) {
    return run(async () => {
      const result = await scheduleSystemReminder(label, sound, delay);
      if (result.status === 'blocked') {
        setNote('請在 iPhone「設定 → 通知」允許此 App 顯示橫幅。');
        return;
      }
      setPendingAt(result.scheduledAt);
    }, '無法安排 iPhone 通知，請再試一次。');
  }

  function cancel() {
    return run(async () => {
      await cancelSystemReminder();
      setPendingAt(null);
    }, '無法取消這則提醒，請再試一次。');
  }

  return { available: supportsSystemReminder, pendingAt, busy, note, schedule, cancel };
}
