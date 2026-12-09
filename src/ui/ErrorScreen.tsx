// What the root `ErrorBoundary` shows instead of a screen that threw: a calm message and Try again.
import { StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import { Screen } from './Screen';
import { colors, fontSizes } from './theme';

export function ErrorScreen({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  const { t } = useI18n();
  return (
    <Screen
      title={t('crash.title')}
      chrome="none"
      cta={{ primary: { label: t('crash.retry'), tone: 'commit', onPress: onRetry } }}
    >
      <Text style={styles.body}>{t('crash.body')}</Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: {
    color: colors.ink,
    fontSize: fontSizes.body,
    lineHeight: 22,
  },
});
