import { requireOptionalNativeModule } from 'expo-modules-core';

type SiteDailyReportAudioRouteModule = {
  forceSpeakerAsync(): Promise<void>;
};

const nativeModule = requireOptionalNativeModule<SiteDailyReportAudioRouteModule>(
  'SiteDailyReportAudioRoute'
);

export async function forceSpeakerOutputAsync() {
  if (process.env.EXPO_OS !== 'ios' || !nativeModule) return;
  await nativeModule.forceSpeakerAsync();
}
