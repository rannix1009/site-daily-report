import { Platform, useWindowDimensions } from 'react-native';
import { WEB_APP_MAX_WIDTH } from '@/constants/app-theme';

export function useAppWindowDimensions() {
  const size = useWindowDimensions();
  return Platform.OS === 'web' ? { ...size, width: Math.min(size.width, WEB_APP_MAX_WIDTH) } : size;
}
