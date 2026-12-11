// "Open settings" under a permission the user denied: the system's page for this app.
import { Linking, Pressable, StyleSheet, Text } from 'react-native';

import { useI18n } from '../i18n';
import { fontSizes, layout } from './theme';
import { makeStyles } from './useTheme';

export function OpenSettingsLink(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const label = t('settings.open');
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={label}
      onPress={() => {
        Linking.openSettings().catch(() => undefined);
      }}
      style={styles.link}
    >
      <Text style={styles.label}>{label}</Text>
    </Pressable>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    link: {
      alignSelf: 'flex-start',
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
    },
    label: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
  }),
);
