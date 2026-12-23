import { useLocalSearchParams, useRouter } from 'expo-router';
import { ScrollView, StyleSheet, Text } from 'react-native';
import { IosNavBar, IosNavTextButton, IosScreen, useIosBottomInset } from '@/components/ios/IosNavBar';
import { AppCard } from '@/components/ui/app-card';
import { AppTheme } from '@/constants/app-theme';

export default function GuideModal() {
  const router = useRouter();
  const { content, question } = useLocalSearchParams<{ content?: string; question?: string }>();
  const bottom = useIosBottomInset(20);
  return <IosScreen>
    {/* 「完成」放左上角，跟「設定」一樣 */}
    <IosNavBar title="AI 回覆" showHome={false} leftExtra={
      <IosNavTextButton label="完成" bold accessibilityLabel="完成，返回首頁"
        onPress={() => router.canGoBack() ? router.back() : router.replace('/')} />
    }/>
    <ScrollView style={{flex:1}} contentInsetAdjustmentBehavior="never" contentContainerStyle={[s.content,{paddingBottom:bottom}]}>
      {question ? <Text selectable style={s.question}>{question}</Text> : null}
      <AppCard><Text selectable style={s.answer}>{content || '還沒有可顯示的回覆。'}</Text></AppCard>
    </ScrollView>
  </IosScreen>;
}
const s = StyleSheet.create({
  content:{padding:16,gap:12,width:'100%',maxWidth:720,alignSelf:'center'},
  question:{fontSize:17,fontWeight:'600',color:AppTheme.textSecondary},answer:{...AppTheme.typography.body,color:AppTheme.text,lineHeight:27},
});
