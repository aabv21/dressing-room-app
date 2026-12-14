// Today's "Planned for today": the plan's pieces still there and available, and its own "I'll wear it".
// A plan is never a wear by itself: only this tap logs one, through the shared `useWearLog`.
import { router } from 'expo-router';
import { CalendarCheck, Check } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { slotOf } from '../closet/catalog';
import type { Garment } from '../closet/garmentRepository';
import { useI18n } from '../i18n';
import { buildLink } from '../outfits/buildParams';
import { OutfitStack } from '../outfits/OutfitStack';
import type { WearLog } from '../outfits/useWearLog';
import { wearableToday } from '../outfits/wornToday';
import { isCompleteOutfit } from '../../supabase/functions/_shared/outfitRules.ts';
import { ActionNotice, UndoNotice } from '../ui/ActionNotice';
import { useAndroidRipple, tapHaptic } from '../ui/feedback';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import type { PlannedOutfit } from './plannedOutfits';

/** The planned pieces that can be worn now, and whether they still make a complete outfit. */
export function wearablePieces(
  plan: PlannedOutfit,
  byId: ReadonlyMap<string, Garment>,
  wornPieces: ReadonlySet<string>,
): { pieces: Garment[]; garmentIds: string[]; wearable: boolean } {
  const pieces = plan.garmentIds.flatMap((id) => {
    const garment = byId.get(id);
    return garment !== undefined && wearableToday(garment, wornPieces) ? [garment] : [];
  });
  const slots = pieces.flatMap((garment) => (garment.category === null ? [] : [slotOf(garment.category)]));
  return { pieces, garmentIds: pieces.map((garment) => garment.id), wearable: isCompleteOutfit(slots) };
}

export function PlannedTodayCard({
  plan,
  byId,
  thumbUrls,
  wearLog,
}: {
  plan: PlannedOutfit;
  byId: ReadonlyMap<string, Garment>;
  thumbUrls: Map<string, string>;
  wearLog: WearLog;
}): React.JSX.Element {
  const androidRipple = useAndroidRipple();
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { wornPieces } = wearLog;
  const { pieces, garmentIds, wearable } = useMemo(() => wearablePieces(plan, byId, wornPieces), [plan, byId, wornPieces]);
  const logged = wearLog.isLogged(garmentIds);
  const error = wearLog.errorFor(garmentIds);
  const disabled = logged || wearLog.busy || !wearable;
  return (
    <View style={styles.card} testID="planned-today">
      <View style={styles.header}>
        <CalendarCheck size={14} color={c.accentText} />
        <Text style={styles.title} accessibilityRole="header">
          {t('today.planned')}
        </Text>
        {plan.occasion === null ? null : <Text style={styles.muted}>{t(`occasion.${plan.occasion}`)}</Text>}
        <Pressable
          accessibilityRole="button"
          // A 20 pt line; the slop keeps the 44 pt target.
          hitSlop={{ top: 12, bottom: 12, left: 8, right: 8 }}
          onPress={() => {
            // Every planned piece: Build leaves out the ones gone or in the laundry, and says so.
            router.navigate(buildLink({ garmentIds: plan.garmentIds, occasion: plan.occasion }));
          }}
          style={styles.edit}
        >
          <Text style={styles.editText}>{t('outfit.editInBuild')}</Text>
        </Pressable>
      </View>
      <OutfitStack garments={pieces} thumbUrls={thumbUrls} compact />
      {wearable || logged ? null : <Text style={styles.muted}>{t('saved.unavailable')}</Text>}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={logged ? t('outfit.logged') : t('outfit.wear')}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={() => {
          tapHaptic('commit');
          void wearLog.log(garmentIds, plan.occasion, null);
        }}
        android_ripple={androidRipple}
        style={[styles.wear, disabled ? styles.dimmed : null]}
      >
        {logged ? null : <Check size={16} color={c.onCommit} />}
        <Text style={styles.wearLabel}>{logged ? t('outfit.logged') : t('outfit.wear')}</Text>
      </Pressable>
      {error === null ? null : <ActionNotice tone="error">{t(`outfit.error.${error}`)}</ActionNotice>}
      {wearLog.undoFailedFor(garmentIds) ? <ActionNotice tone="error">{t('outfit.undoFailed')}</ActionNotice> : null}
      {wearLog.isQueued(garmentIds) ? <ActionNotice tone="queued">{t('outfit.queued')}</ActionNotice> : null}
      {wearLog.canUndo(garmentIds) ? (
        <UndoNotice
          label={t('outfit.undo')}
          hint={t('outfit.undo.hint')}
          onPress={() => {
            void wearLog.undo(garmentIds);
          }}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    card: {
      backgroundColor: c.glass[75],
      borderWidth: 1,
      borderColor: c.accentBorder,
      borderRadius: radii.card,
      padding: 10,
      gap: spacing.sm - 2,
    },
    header: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: 5,
    },
    edit: {
      marginLeft: 'auto',
      minHeight: 20,
      justifyContent: 'center',
    },
    editText: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    // The card's title, sized like the lucky card's "Feeling lucky".
    title: {
      flexShrink: 1,
      color: c.accentText,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    // An anchored-CTA-sized pill inside the card: Today's own anchored button stays the lucky outfit's.
    wear: {
      minHeight: layout.ctaHeight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs + 2,
      borderRadius: radii.pill,
      backgroundColor: c.commit,
      paddingHorizontal: spacing.md,
    },
    wearLabel: {
      color: c.onCommit,
      fontSize: fontSizes.body,
      ...fonts.button,
    },
    dimmed: {
      opacity: 0.4,
    },
  }),
);
