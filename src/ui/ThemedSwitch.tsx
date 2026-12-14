import { Switch, type SwitchProps } from 'react-native';

import { useTheme } from './useTheme';

/** React Native's Switch in the app's colors: Android would otherwise draw its own teal thumb in both schemes. */
export function ThemedSwitch(props: SwitchProps): React.JSX.Element {
  const c = useTheme();
  return <Switch trackColor={{ true: c.accent, false: c.track }} thumbColor={c.onFill} ios_backgroundColor={c.track} {...props} />;
}
