import { setAudioModeAsync, type AudioPlayer } from 'expo-audio';

type TonePlayer = Pick<AudioPlayer, 'isLoaded' | 'currentTime' | 'seekTo' | 'loop' | 'muted' | 'volume' | 'play'>;

export async function playSocialBreakTone(player: TonePlayer, repeat: boolean, isCancelled: () => boolean) {
  await setAudioModeAsync({
    playsInSilentMode: true,
    allowsRecording: false,
    shouldPlayInBackground: false,
    interruptionMode: 'mixWithOthers',
  });
  if (isCancelled()) return;

  // Only rewind an already playing or previously played item. The first play can begin as it loads.
  if (player.isLoaded && player.currentTime > 0) {
    await player.seekTo(0);
    if (isCancelled()) return;
  }

  player.loop = repeat;
  player.muted = false;
  player.volume = 0.7;
  player.play();
}
