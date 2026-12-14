import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { getLocalDateString } from '@/lib/dateUtils';

export function useLocalToday() {
  const [today, setToday] = useState(() => getLocalDateString(new Date()));
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    function refresh() {
      clearTimeout(timer);
      const now = new Date();
      setToday(getLocalDateString(now));
      const midnight = new Date(now);
      midnight.setHours(24, 0, 0, 0);
      timer = setTimeout(refresh, midnight.getTime() - now.getTime() + 25);
    }
    refresh();
    const sub = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    return () => { sub.remove(); clearTimeout(timer); };
  }, []);
  return today;
}
