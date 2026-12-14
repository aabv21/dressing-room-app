// The garment detail's history: last worn, times worn (this month and all time), its latest diary days
// and the planned and saved outfits it's in, each opening where it lives.
import { router, useIsFocused } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { formatWearCount, useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import { capitalize } from '../outfits/outfitDisplay';
import { useSavedOutfits } from '../outfits/useSavedOutfits';
import { formatPlanDay, usePlans } from '../planner/planCache';
import { fontSizes, layout, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { formatDiaryDay, formatMonthDay, formatSavedDate } from './dayLabels';
import { garmentWearSummary, type GarmentWearSummary } from './garmentWears';
import { garmentOutfits, lastWornParts } from './garmentOutfits';
import type { Garment } from './garmentRepository';

type Translate = ReturnType<typeof useI18n>['t'];

function relativeDay(days: number, t: Translate): string {
  if (days <= 0) return t('garment.lastWorn.today');
  if (days === 1) return t('garment.lastWorn.yesterday');
  return t('garment.lastWorn.daysAgo', { count: days });
}

function Row({ label, hint, onPress }: { label: string; hint?: string; onPress: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...(hint === undefined ? {} : { accessibilityHint: hint })}
      onPress={onPress}
      style={styles.row}
    >
      <Text style={styles.rowText}>{label}</Text>
      <ChevronRight size={16} color={c.muted} />
    </Pressable>
  );
}

/** The month's count and the diary days, fetched on focus and again when the garment's wear count moves. */
function useWearSummary(garmentId: string, wearCount: number, monthStart: string): { summary: GarmentWearSummary | null; failed: boolean } {
  const focused = useIsFocused();
  const [state, setState] = useState<{ key: string; summary: GarmentWearSummary | null; failed: boolean } | null>(null);
  const key = `${garmentId}|${String(wearCount)}|${monthStart}`;
  useEffect(() => {
    if (!focused) return undefined;
    let current = true;
    garmentWearSummary(garmentId, monthStart).then(
      (summary) => {
        if (current) setState({ key, summary, failed: false });
      },
      () => {
        if (current) setState((previous) => ({ key, summary: previous?.summary ?? null, failed: true }));
      },
    );
    return () => {
      current = false;
    };
  }, [focused, garmentId, monthStart, key]);
  return { summary: state?.summary ?? null, failed: state?.key === key && state.failed && state.summary === null };
}

export function GarmentHistory({ garment }: { garment: Garment }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const focused = useIsFocused();
  const today = localDate();
  const { summary, failed } = useWearSummary(garment.id, garment.wear_count, `${today.slice(0, 7)}-01`);
  const plans = usePlans(userId);
  const { saved } = useSavedOutfits(focused);
  const outfits = useMemo(() => garmentOutfits(garment.id, plans, saved, today), [garment.id, plans, saved, today]);

  const last = lastWornParts(garment.last_worn_at, today);
  const lastWorn =
    last === null
      ? capitalize(formatWearCount(0, locale))
      : t('garment.lastWorn.value', { relative: relativeDay(last.days, t), date: formatMonthDay(locale, last.day) });

  return (
    <>
      <View style={styles.section}>
        <Text style={styles.label}>{t('garment.lastWorn')}</Text>
        <Text style={styles.value}>{lastWorn}</Text>
      </View>
      <View style={styles.section}>
        <Text style={styles.label}>{t('garment.timesWorn')}</Text>
        {summary === null ? null : (
          <Text style={styles.value}>{t('garment.timesWorn.month', { wears: formatWearCount(summary.thisMonth, locale) })}</Text>
        )}
        <Text style={styles.value}>{t('garment.timesWorn.all', { wears: formatWearCount(garment.wear_count, locale) })}</Text>
      </View>
      <View style={styles.section} testID="garment-history">
        <Text style={styles.label}>{t('garment.history')}</Text>
        {failed ? <Text style={styles.muted}>{t('garment.history.error')}</Text> : null}
        {summary === null && !failed ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
        {summary !== null && summary.days.length === 0 ? <Text style={styles.muted}>{t('garment.history.empty')}</Text> : null}
        {(summary?.days ?? []).map((day) => (
          <Row
            key={day}
            label={formatDiaryDay(locale, day)}
            hint={t('garment.history.hint')}
            onPress={() => {
              // Back down to the tabs under this screen, on the Diary's day.
              router.dismissTo({ pathname: '/closet', params: { segment: 'diary', day } });
            }}
          />
        ))}
      </View>
      <View style={styles.section} testID="garment-outfits">
        <Text style={styles.label}>{t('garment.outfits')}</Text>
        {outfits.length === 0 ? <Text style={styles.muted}>{t('garment.outfits.empty')}</Text> : null}
        {outfits.map((outfit) =>
          outfit.kind === 'planned' ? (
            <Row
              key={`planned-${outfit.day}`}
              label={t('garment.outfits.planned', { day: formatPlanDay(locale, outfit.day) })}
              onPress={() => {
                router.push({ pathname: '/plan', params: { day: outfit.day } });
              }}
            />
          ) : (
            <Row
              key={`saved-${outfit.id}`}
              label={t('saved.title', { date: formatSavedDate(locale, outfit.savedAt) })}
              onPress={() => {
                router.dismissTo({ pathname: '/closet', params: { segment: 'saved' } });
              }}
            />
          ),
        )}
      </View>
    </>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    section: {
      gap: spacing.xs,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth * 2,
      borderBottomColor: c.divider,
    },
    label: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    value: {
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    loading: {
      alignSelf: 'flex-start',
    },
    row: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    rowText: {
      flexShrink: 1,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
  }),
);
