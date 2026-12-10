// What a build older than `min_app_version()` shows instead of the app: one way forward, the latest build.
import { Linking, StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import { updatePageUrl } from '../lib/links';
import { Screen } from './Screen';
import { colors, fontSizes } from './theme';

export function UpdateRequired(): React.JSX.Element {
  const { t } = useI18n();
  return (
    <Screen
      title={t('minVersion.title')}
      chrome="none"
      cta={{
        primary: {
          label: t('minVersion.cta'),
          tone: 'commit',
          onPress: () => {
            Linking.openURL(updatePageUrl()).catch(() => undefined);
          },
        },
      }}
    >
      <Text style={styles.body}>{t('minVersion.body')}</Text>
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
