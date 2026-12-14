import { Platform, Switch, type SwitchProps } from 'react-native';
import { AppTheme } from '@/constants/app-theme';

type Props = Omit<SwitchProps, 'thumbColor' | 'trackColor' | 'ios_backgroundColor'>;

export function AppSwitch({ value, ...props }: Props) {
  const webColors = Platform.OS === 'web' ? { activeThumbColor: AppTheme.textOnPrimary } : {};

  return (
    <Switch
      {...props}
      {...webColors}
      value={value}
      thumbColor={Platform.OS !== 'web' && value ? AppTheme.textOnPrimary : AppTheme.text}
      trackColor={{ false: AppTheme.borderMuted, true: AppTheme.primaryFill }}
      ios_backgroundColor={AppTheme.borderMuted}
    />
  );
}
