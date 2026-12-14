import { useFocusEffect } from '@react-navigation/native';
import * as Location from 'expo-location';
import { useCallback, useState } from 'react';
import { AppState, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppTheme as theme } from '@/constants/app-theme';

export function HomeCompassButton() {
  const [open, setOpen] = useState(false);
  const [heading, setHeading] = useState<number | null>(null);
  const [status, setStatus] = useState('正在讀取方向…');
  useFocusEffect(useCallback(() => {
    let sequence = 0;
    let subscription: Location.LocationSubscription | undefined;
    const stop = () => { sequence++; subscription?.remove(); subscription = undefined; };
    async function start() {
      stop();
      const run = sequence;
      try {
        let permission = await Location.getForegroundPermissionsAsync();
        if (run !== sequence) return;
        if (open && !permission.granted && permission.canAskAgain) permission = await Location.requestForegroundPermissionsAsync();
        if (run !== sequence) return;
        if (!permission.granted) { setHeading(null); setStatus('請在設定中允許定位以讀取方向'); return; }
        setStatus('正在讀取方向…');
        const next = await Location.watchHeadingAsync(value => {
          if (run !== sequence) return;
          const degrees = value.trueHeading >= 0 ? value.trueHeading : value.magHeading;
          if (Number.isFinite(degrees) && degrees >= 0) setHeading(Math.round(degrees) % 360);
        });
        if (run === sequence) subscription = next; else next.remove();
      } catch { if (run === sequence) { setHeading(null); setStatus('此裝置暫時無法讀取方向'); } }
    }
    if (AppState.currentState !== 'background') void start();
    const sub = AppState.addEventListener('change', state => state === 'active' ? void start() : stop());
    return () => { stop(); sub.remove(); };
  }, [open]));
  const dial = (large: boolean) => {
    const radius = large ? 70 : 13;
    return <View style={[s.dial, {width:2*radius,height:2*radius,borderRadius:radius}]}>
      <View style={{ transform:[{rotate:(heading === null ? 0 : -heading)+'deg'}] }}>
        <View style={[s.needle,{height:radius*0.65, backgroundColor:heading === null ? theme.textMuted : theme.dangerBright}]}/>
        <View style={[s.needle,{height:radius*0.65, backgroundColor:theme.textSecondary}]}/>
      </View>
    </View>;
  };
  return <>
    <Pressable accessibilityRole="button" accessibilityLabel="開啟指南針" onPress={() => setOpen(true)} style={s.button}>{dial(false)}</Pressable>
    <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
      <View style={s.overlay}><View style={s.panel}><Text style={s.title}>指南針</Text>
        {dial(true)}
        <Text style={s.text}>{heading === null ? status : ['北','東北','東','東南','南','西南','西','西北'][Math.round(heading/45)%8] + '　' + heading + '°'}</Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)} style={s.close}><Text style={s.text}>關閉</Text></Pressable>
      </View></View>
    </Modal>
  </>;
}
const s = StyleSheet.create({
  button:{height:42,width:42,borderRadius:21,backgroundColor:theme.elevated,alignItems:'center',justifyContent:'center'},
  dial:{borderWidth:1,borderColor:theme.accentSoft,backgroundColor:theme.bg,justifyContent:'center',alignItems:'center'},
  needle:{width:3,borderRadius:2}, overlay:{flex:1,backgroundColor:theme.overlay,alignItems:'center',justifyContent:'center'},
  panel:{backgroundColor:theme.card,borderRadius:20,padding:25,alignItems:'center',gap:16},title:{color:theme.text,fontSize:20,fontWeight:'600'},
  text:{color:theme.textSecondary,fontSize:16}, close:{padding:10}
});
