import * as Location from 'expo-location';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState, Platform } from 'react-native';

import { pickHeading, type HeadingSample, type NorthReference } from '@/lib/compassMath';

export type CompassStatus = 'waiting' | 'ready' | 'denied' | 'missing';

/**
 * 讀手機上方朝哪個方向（首頁的小指針和「指北針」頁共用）。
 * - active=false 時完全停止，不耗電；App 切到背景也會停。
 * - ask=true 時，還沒允許定位會跳出詢問（iPhone 規定讀方向要先允許定位）。
 */
export function useCompassHeading({ active, ask, prefer = 'true' }: {
  active: boolean;
  ask: boolean;
  prefer?: NorthReference;
}) {
  const [sample, setSample] = useState<HeadingSample | null>(null);
  const [status, setStatus] = useState<CompassStatus>('waiting');
  const [canAsk, setCanAsk] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!active) return;
    let sequence = 0;
    let subscription: { remove: () => void } | undefined;
    let noReading: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      sequence++;
      subscription?.remove();
      subscription = undefined;
      if (noReading) clearTimeout(noReading);
    };

    async function start() {
      stop();
      const run = sequence;
      const receive = (next: HeadingSample) => {
        if (run !== sequence) return;
        if (noReading) clearTimeout(noReading);
        setSample(next);
        setStatus('ready');
      };
      // 幾秒都沒有讀數（模擬器、沒有磁力感應器的裝置），就說明讀不到
      noReading = setTimeout(() => {
        if (run === sequence) setStatus(current => current === 'ready' ? current : 'missing');
      }, 4000);

      // 網頁開發測試用：電腦沒有感應器，可以手動塞一個角度
      if (__DEV__ && Platform.OS === 'web') {
        const timer = setInterval(() => {
          const test = (globalThis as { __compassTestHeading?: HeadingSample }).__compassTestHeading;
          if (test) receive(test);
        }, 100);
        subscription = { remove: () => clearInterval(timer) };
        return;
      }

      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (run !== sequence) return;
        if (!permission.granted && ask && permission.canAskAgain) {
          permission = await Location.requestForegroundPermissionsAsync();
          if (run !== sequence) return;
        }
        if (!permission.granted) {
          if (noReading) clearTimeout(noReading);
          setCanAsk(permission.canAskAgain);
          setStatus('denied');
          return;
        }
        const next = await Location.watchHeadingAsync(value => receive({
          trueHeading: value.trueHeading, magHeading: value.magHeading, accuracy: value.accuracy,
        }));
        if (run === sequence) subscription = next; else next.remove();
      } catch {
        if (run !== sequence) return;
        if (noReading) clearTimeout(noReading);
        setStatus('missing');
      }
    }

    if (AppState.currentState !== 'background') void start();
    const appState = AppState.addEventListener('change', state => state === 'active' ? void start() : stop());
    return () => { stop(); appState.remove(); };
  }, [active, ask, attempt]);

  const heading = useMemo(() => sample ? pickHeading(sample, prefer) : null, [prefer, sample]);
  /** 使用者按「允許」後再試一次 */
  const retry = useCallback(() => {
    setStatus('waiting');
    setAttempt(value => value + 1);
  }, []);

  return { heading, status, canAsk, retry };
}
