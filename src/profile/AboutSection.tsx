// Profile's About: which build is running (and which update), the privacy policy in the app's language,
// and the contact address.
import { ExternalLink, Info, Mail } from 'lucide-react-native';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useI18n } from '../i18n';
import { installedVersion, runningUpdate } from '../lib/appVersion';
import { CONTACT_EMAIL, privacyPolicyUrl } from '../lib/links';
import { fontSizes, layout, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

function open(url: string): void {
  Linking.openURL(url).catch(() => undefined);
}

export function AboutSection(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const version = installedVersion();
  const { updateId, channel, embedded } = runningUpdate();
  let running: string | null = null;
  if (updateId !== null) running = t('about.update', { id: updateId.slice(0, 8) });
  // Only a release build has a channel; there "built-in" says no update has been applied yet.
  else if (embedded && channel !== null) running = t('about.builtIn');
  const updateLine = [channel, running].filter((part): part is string => part !== null).join(' · ');
  const privacyLabel = t('about.privacy');
  const contactLabel = t('about.contact');

  return (
    <View style={styles.card}>
      <View style={styles.row} accessible>
        <Info size={18} color={c.muted} />
        <View style={styles.text}>
          <Text style={styles.label}>{version === null ? t('about.versionUnknown') : t('about.version', { version })}</Text>
          {updateLine === '' ? null : <Text style={styles.muted}>{updateLine}</Text>}
        </View>
      </View>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={privacyLabel}
        onPress={() => {
          open(privacyPolicyUrl(locale));
        }}
        style={styles.row}
      >
        <ExternalLink size={18} color={c.ink} />
        <Text style={[styles.label, styles.text]}>{privacyLabel}</Text>
      </Pressable>
      <View style={styles.divider} />
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${contactLabel}, ${CONTACT_EMAIL}`}
        onPress={() => {
          open(`mailto:${CONTACT_EMAIL}`);
        }}
        style={styles.row}
      >
        <Mail size={18} color={c.ink} />
        <View style={styles.text}>
          <Text style={styles.label}>{contactLabel}</Text>
          <Text style={styles.muted}>{CONTACT_EMAIL}</Text>
        </View>
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: 14,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: layout.minHitTarget,
      paddingVertical: spacing.sm,
    },
    text: {
      flex: 1,
      gap: 2,
    },
    label: {
      color: c.ink,
      fontSize: fontSizes.body,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
    divider: {
      height: 1,
      backgroundColor: c.hairline,
    },
  }),
);
