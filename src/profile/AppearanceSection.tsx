// Profile's System / Light / Dark choice, applied at once without a restart (docs/app.md#the-profile-srcprofile).
import { StyleSheet, View } from 'react-native';

import { SegmentTabs } from '../closet/SegmentTabs';
import { useI18n } from '../i18n';
import { type AppearancePreference, useAppearancePreference } from '../ui/appearance';
import { makeStyles } from '../ui/useTheme';

export function AppearanceSection(): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const [preference, choose] = useAppearancePreference();
  const options: { value: AppearancePreference; label: string }[] = [
    { value: 'system', label: t('profile.appearance.system') },
    { value: 'light', label: t('profile.appearance.light') },
    { value: 'dark', label: t('profile.appearance.dark') },
  ];
  return (
    <View style={styles.card}>
      <SegmentTabs options={options} value={preference} onChange={choose} accessibilityLabel={t('profile.section.appearance')} />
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
      padding: 10,
    },
  }),
);
