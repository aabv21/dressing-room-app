import { Switch, type SwitchProps } from 'react-native';

import { useTheme } from './useTheme';

/** React Native's Switch in the app's colors (Android draws its own teal thumb otherwise), with an Off track the card doesn't swallow. */
export function ThemedSwitch(props: SwitchProps): React.JSX.Element {
  const c = useTheme();
  return <Switch trackColor={{ true: c.accent, false: c.switchOff }} thumbColor={c.onFill} ios_backgroundColor={c.switchOff} {...props} />;
}
