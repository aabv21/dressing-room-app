// What the root `ErrorBoundary` shows instead of a screen that threw: a calm message and Try again.
import { StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import { Screen } from './Screen';
import { fontSizes } from './theme';
import { makeStyles } from './useTheme';

/** `onRestart` once an update is downloaded: a render error that Try again can't fix may be fixed by it. */
export function ErrorScreen({ onRetry, onRestart }: { onRetry: () => void; onRestart?: () => void }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const retry = { label: t('crash.retry'), tone: 'ghost' as const, onPress: onRetry };
  return (
    <Screen
      title={t('crash.title')}
      chrome="none"
      cta={
        onRestart === undefined
          ? { primary: { ...retry, tone: 'commit' } }
          : { primary: { label: t('crash.restart'), tone: 'commit', onPress: onRestart }, secondary: retry }
      }
    >
      <Text style={styles.body}>{t('crash.body')}</Text>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      color: c.ink,
      fontSize: fontSizes.body,
      lineHeight: 22,
    },
  }),
);
