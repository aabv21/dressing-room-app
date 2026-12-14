import { WifiOff } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../../i18n';
import { useTheme } from '../../ui/useTheme';
import { useTodayStyles } from './todayStyles';

/** Shown when the list is an earlier one because the fetch couldn't connect. */
export function OfflineNote(): React.JSX.Element {
  const c = useTheme();
  const shared = useTodayStyles();
  const { t } = useI18n();
  return (
    <View style={styles.offline} accessible accessibilityLiveRegion="polite">
      <WifiOff size={13} color={c.muted} />
      <Text style={[shared.muted, styles.offlineText]}>{t('today.offline')}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  offline: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 2,
  },
  // Wraps beside the icon at a large text size instead of running off the screen.
  offlineText: {
    flexShrink: 1,
  },
});
