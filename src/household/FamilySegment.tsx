// The Closet tab's Family segment: the other members' shared pieces, whose each is and who has it; a tap opens
// one read-only (docs/app.md#household-srchousehold). Nothing here reaches the user's own closet or suggestions.
import { router, useIsFocused } from 'expo-router';
import { useCallback, useEffect, useMemo } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { ClosetGrid } from '../closet/ClosetGrid';
import { useI18n } from '../i18n';
import { Screen, ScreenTitle, useScreenContentInsets } from '../ui/Screen';
import { fontSizes, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { familyGridItems } from './familyItems';
import { useHousehold } from './HouseholdProvider';

export function FamilySegment({ tabs }: { tabs: React.ReactNode }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const insets = useScreenContentInsets();
  const { userId } = useAuth();
  const { household, refresh, family, refreshFamily } = useHousehold();
  const focused = useIsFocused();

  // Whenever the segment shows, the household first: a member who was removed sees the segment go, not an
  // empty list. Leaving, a removal or a member leaving resets the list in the provider.
  useEffect(() => {
    if (focused) void refresh().then(refreshFamily);
  }, [focused, refresh, refreshFamily]);

  const items = useMemo(() => familyGridItems(family.garments, family.thumbUrls, household, userId, t), [family, household, userId, t]);
  const onPressItem = useCallback((id: string) => {
    router.push(`/family/${id}`);
  }, []);

  const loading = family.status === 'idle' || (family.status === 'loading' && family.garments.length === 0);
  // Offline with nothing loaded: only the error, not "Nothing shared yet".
  const offlineEmpty = family.status === 'offline' && family.garments.length === 0;
  const header = (
    <View style={styles.header}>
      <ScreenTitle title={t('screen.closet')} />
      {tabs}
      {family.status === 'offline' ? <Text style={styles.offline}>{t('family.offline')}</Text> : null}
      {loading ? <ActivityIndicator accessibilityLabel={t('family.loading')} color={c.accent} style={styles.loading} /> : null}
    </View>
  );

  return (
    <Screen scroll={false}>
      <ClosetGrid
        items={loading ? [] : items}
        header={header}
        contentInset={insets}
        onPressItem={onPressItem}
        emptyText={loading || offlineEmpty ? null : t('family.empty')}
      />
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    header: {
      gap: spacing.sm + 2,
    },
    offline: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    loading: {
      alignSelf: 'center',
      marginVertical: spacing.lg,
    },
  }),
);
