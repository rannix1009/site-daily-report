import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';
import { IosNavBar, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppCard } from '@/components/ui/app-card';
import { AppTheme } from '@/constants/app-theme';

export default function GuideModal() {
  const router = useRouter();
  const { content, question } = useLocalSearchParams<{ content?: string; question?: string }>();
  const bottom = useIosBottomInset(20);
  return <IosScreen>
    <IosNavBar title="AI 回覆" showHome={false} right={
      <Pressable accessibilityRole="button" accessibilityLabel="完成，返回首頁"
        onPress={() => router.canGoBack() ? router.back() : router.replace('/')}
        style={({pressed}) => [s.done, pressed && {opacity:0.65}]}>
        <Ionicons name="checkmark" size={16} color={AppTheme.accentSoft}/><Text style={s.action}>完成</Text>
      </Pressable>
    }/>
    <ScrollView style={{flex:1}} contentInsetAdjustmentBehavior="never" contentContainerStyle={[s.content,{paddingBottom:bottom}]}>
      {question ? <Text selectable style={s.question}>{question}</Text> : null}
      <AppCard><Text selectable style={s.answer}>{content || '目前沒有可顯示的回覆。'}</Text></AppCard>
    </ScrollView>
  </IosScreen>;
}
const s = StyleSheet.create({
  done:{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:12,minHeight:38,borderRadius:19,backgroundColor:AppTheme.elevated},
  action:{fontSize:15,fontWeight:'600',color:AppTheme.accentSoft},content:{padding:16,gap:12,width:'100%',maxWidth:720,alignSelf:'center'},
  question:{fontSize:17,fontWeight:'600',color:AppTheme.textSecondary},answer:{...AppTheme.typography.body,color:AppTheme.text,lineHeight:27},
});
