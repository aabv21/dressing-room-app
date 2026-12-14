// The Closet tab's Saved segment: polls' entry, then saved outfits newest first, filtered by occasion, each with
// Rename, Rate, "I'll wear it" and Delete. Deleting removes only the saved outfit; the diary never changes (docs/database.md).
import { router, useIsFocused } from 'expo-router';
import { PencilLine, RotateCw } from 'lucide-react-native';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { pluralKey, useI18n } from '../i18n';
import { buildLink } from '../outfits/buildParams';
import type { RequestError } from '../lib/requestResult';
import { localDate } from '../lib/localDate';
import { OutfitStack } from '../outfits/OutfitStack';
import { PollEntry } from '../polls/PollEntry';
import { pollChoices } from '../polls/pollModel';
import { filterSaved, SAVED_LIMIT, savedOccasions } from '../outfits/savedList';
import { deleteSavedOutfit, type SavedOutfit } from '../outfits/savedOutfits';
import { useSavedOutfits } from '../outfits/useSavedOutfits';
import { useWearLog, type WearLog } from '../outfits/useWearLog';
import { wearableToday } from '../outfits/wornToday';
import { isCompleteOutfit } from '../../supabase/functions/_shared/outfitRules.ts';
import { ChipGroup } from '../ui/ChipGroup';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';
import { type Occasion, slotOf } from './catalog';
import { useCloset } from './ClosetProvider';
import { formatSavedDate } from './dayLabels';
import type { Garment } from './garmentRepository';
import { SavedNameSheet } from './SavedNameSheet';

const MINI_HEIGHT = 28;
const MINI_SLOP = (layout.minHitTarget - MINI_HEIGHT) / 2;

function MiniButton({
  label,
  onPress,
  disabled = false,
  tone = 'plain',
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'plain' | 'accent' | 'danger';
}): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      hitSlop={MINI_SLOP}
      onPress={onPress}
      style={[styles.mini, disabled ? styles.dimmed : null]}
    >
      <Text style={[styles.miniText, tone === 'accent' ? styles.miniAccent : tone === 'danger' ? styles.miniDanger : null]}>
        {label}
      </Text>
    </Pressable>
  );
}

function SavedCard({
  outfit,
  byId,
  thumbUrls,
  wearLog,
  busy,
  error,
  onDelete,
  onRename,
}: {
  outfit: SavedOutfit;
  byId: ReadonlyMap<string, Garment>;
  thumbUrls: Map<string, string>;
  wearLog: WearLog;
  busy: boolean;
  error: RequestError | null;
  onDelete: (outfit: SavedOutfit) => void;
  onRename: (outfit: SavedOutfit) => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const pieces = useMemo(() => outfit.garmentIds.flatMap((id) => byId.get(id) ?? []), [outfit.garmentIds, byId]);
  // A deleted piece leaves the outfit (its item cascades) or isn't in the closet yet: rate what's there.
  const presentIds = useMemo(() => pieces.map((g) => g.id), [pieces]);
  // Only pieces that are there and wearable today are worn; the rest of the outfit must still be complete.
  const { wornPieces } = wearLog;
  const wearablePieces = useMemo(() => pieces.filter((g) => wearableToday(g, wornPieces)), [pieces, wornPieces]);
  const garmentIds = useMemo(() => wearablePieces.map((g) => g.id), [wearablePieces]);
  const wearable = useMemo(
    () => isCompleteOutfit(wearablePieces.flatMap((g) => (g.category === null ? [] : [slotOf(g.category)]))),
    [wearablePieces],
  );
  const logged = wearLog.isLogged(garmentIds);
  const wearError = wearLog.errorFor(garmentIds);
  const message = error === null ? (wearError === null ? null : t(`outfit.error.${wearError}`)) : t(`saved.deleteError.${error}`);
  const savedOn = t('saved.title', { date: formatSavedDate(locale, outfit.savedAt) });
  const title = outfit.name ?? savedOn;
  const details = [outfit.name === null ? null : savedOn, outfit.occasion === null ? null : t(`occasion.${outfit.occasion}`)]
    .filter((part): part is string => part !== null)
    .join(' · ');
  const occasionParam = outfit.occasion === null ? {} : { occasion: outfit.occasion };
  return (
    <View style={styles.card} testID={`saved-outfit-${outfit.id}`}>
      <View style={styles.header}>
        <View style={styles.titleBlock}>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {details === '' ? null : <Text style={styles.muted}>{details}</Text>}
        </View>
        {outfit.score === null ? null : <Text style={styles.muted}>{`${String(outfit.score)}%`}</Text>}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('saved.renameLabel', { name: title })}
          hitSlop={MINI_SLOP}
          onPress={() => {
            onRename(outfit);
          }}
          style={styles.rename}
        >
          <PencilLine size={15} color={c.accentText} />
        </Pressable>
      </View>
      <OutfitStack garments={pieces} thumbUrls={thumbUrls} compact />
      {message === null ? null : (
        <Text style={styles.error} accessibilityRole="alert">
          {message}
        </Text>
      )}
      {wearable || logged ? null : <Text style={styles.muted}>{t('saved.unavailable')}</Text>}
      <View style={styles.footer}>
        <MiniButton
          label={t('outfit.editInBuild')}
          onPress={() => {
            router.navigate(buildLink({ garmentIds: outfit.garmentIds, occasion: outfit.occasion, savedId: outfit.id }));
          }}
        />
        <MiniButton
          label={t('saved.rate')}
          disabled={presentIds.length < 2}
          onPress={() => {
            router.push({ pathname: '/rate', params: { ids: presentIds.join(','), ...occasionParam } });
          }}
        />
        {wearLog.canUndo(garmentIds) ? (
          <MiniButton
            label={t('outfit.undo')}
            tone="accent"
            disabled={wearLog.busy}
            onPress={() => {
              void wearLog.undo(garmentIds);
            }}
          />
        ) : null}
        <MiniButton
          label={logged ? t('outfit.logged') : t('outfit.wear')}
          tone="accent"
          disabled={logged || wearLog.busy || !wearable}
          onPress={() => {
            void wearLog.log(garmentIds, outfit.occasion, outfit.score);
          }}
        />
        <MiniButton
          label={t('saved.delete')}
          tone="danger"
          disabled={busy}
          onPress={() => {
            onDelete(outfit);
          }}
        />
      </View>
    </View>
  );
}

/** The Saved segment's body, rendered under the Closet title and segment tabs. */
export function SavedSegment(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { garments, thumbUrls } = useCloset();
  const focused = useIsFocused();
  const { saved, offline, failed, reload, removeLocal, replaceLocal } = useSavedOutfits(focused);
  const [filter, setFilter] = useState<Occasion | null>(null);
  const [renaming, setRenaming] = useState<SavedOutfit | null>(null);
  const occasions = useMemo(() => savedOccasions(saved ?? []), [saved]);
  // A retag can leave the chosen occasion with no outfit: then the filter lets go.
  const activeFilter = filter !== null && occasions.includes(filter) ? filter : null;
  const shown = useMemo(() => filterSaved(saved ?? [], activeFilter), [saved, activeFilter]);
  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  const wearLog = useWearLog(localDate());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<{ id: string; error: RequestError } | null>(null);

  // One delete at a time: a second confirm tap (Android lets one through) is ignored before busy renders.
  const deleting = useRef(false);
  const remove = useCallback(
    async (outfit: SavedOutfit) => {
      if (deleting.current) return;
      deleting.current = true;
      setDeletingId(outfit.id);
      setDeleteError(null);
      const result = await deleteSavedOutfit(outfit.id);
      deleting.current = false;
      setDeletingId(null);
      if (!result.ok) {
        setDeleteError({ id: outfit.id, error: result.error });
        return;
      }
      removeLocal(outfit.id);
    },
    [removeLocal],
  );

  const confirmDelete = useCallback(
    (outfit: SavedOutfit) => {
      Alert.alert(t('saved.deleteTitle'), t('saved.deleteMessage'), [
        { text: t('saved.cancel'), style: 'cancel' },
        {
          text: t('saved.delete'),
          style: 'destructive',
          onPress: () => {
            void remove(outfit);
          },
        },
      ]);
    },
    [t, remove],
  );

  const count = saved?.length ?? 0;
  return (
    <View style={styles.body}>
      <PollEntry savedCount={pollChoices(saved ?? [], (garmentId) => byId.has(garmentId)).length} />
      {count === 0 ? null : <Text style={styles.muted}>{t(pluralKey('saved.count', count), { count })}</Text>}
      {failed ? (
        <View style={styles.failed}>
          <Text style={styles.error}>{t('saved.error')}</Text>
          <Pressable accessibilityRole="button" onPress={reload} style={styles.retry}>
            <RotateCw size={14} color={c.accentText} />
            <Text style={styles.retryLabel}>{t('saved.retry')}</Text>
          </Pressable>
        </View>
      ) : null}
      {offline ? <Text style={styles.offline}>{t('saved.offline')}</Text> : null}
      {saved === null && !failed ? <ActivityIndicator color={c.accent} style={styles.loading} /> : null}
      {saved !== null && saved.length === 0 ? <Text style={styles.empty}>{t('saved.empty')}</Text> : null}
      {occasions.length === 0 ? null : (
        <ChipGroup
          multiple={false}
          accessibilityLabel={t('saved.filter')}
          testID="saved-filter"
          options={occasions.map((value) => ({ value, label: t(`occasion.${value}`) }))}
          selected={activeFilter === null ? [] : [activeFilter]}
          onChange={([next]: Occasion[]) => {
            setFilter(next ?? null);
          }}
        />
      )}
      {shown.map((outfit) => (
        <SavedCard
          key={outfit.id}
          outfit={outfit}
          byId={byId}
          thumbUrls={thumbUrls}
          wearLog={wearLog}
          // Offline the delete can't reach the server.
          busy={deletingId !== null || offline}
          error={deleteError?.id === outfit.id ? deleteError.error : null}
          onDelete={confirmDelete}
          onRename={setRenaming}
        />
      ))}
      {count >= SAVED_LIMIT ? <Text style={styles.muted}>{t('saved.cap', { count: SAVED_LIMIT })}</Text> : null}
      {renaming === null ? null : (
        <SavedNameSheet
          key={renaming.id}
          outfit={renaming}
          onClose={() => {
            setRenaming(null);
          }}
          onSaved={(outfit) => {
            replaceLocal(outfit);
            setRenaming(null);
          }}
        />
      )}
    </View>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    body: {
      gap: spacing.sm + 2,
    },
    card: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.hairline,
      borderRadius: radii.cell + 2,
      padding: spacing.sm + 4,
      gap: spacing.sm,
    },
    // Wraps the score under the date when a large text size leaves no room for both.
    header: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      columnGap: spacing.sm,
    },
    titleBlock: {
      flexShrink: 1,
      flexGrow: 1,
      gap: 2,
    },
    title: {
      fontSize: fontSizes.body,
      ...fonts.heading,
      color: c.ink,
    },
    rename: {
      width: MINI_HEIGHT,
      height: MINI_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
    },
    footer: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      justifyContent: 'flex-end',
      gap: spacing.sm,
    },
    muted: {
      fontSize: fontSizes.caption,
      color: c.muted,
    },
    error: {
      flexShrink: 1,
      fontSize: fontSizes.bodySmall,
      color: c.error,
    },
    offline: {
      fontSize: fontSizes.bodySmall,
      color: c.muted,
    },
    loading: {
      paddingVertical: spacing.md,
    },
    empty: {
      textAlign: 'center',
      fontSize: fontSizes.bodySmall,
      color: c.muted,
      paddingVertical: spacing.sm,
    },
    failed: {
      gap: spacing.sm,
      alignItems: 'flex-start',
    },
    retry: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    retryLabel: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    mini: {
      minHeight: MINI_HEIGHT,
      justifyContent: 'center',
      paddingHorizontal: spacing.sm + 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    miniText: {
      fontSize: fontSizes.caption,
      fontWeight: '700',
      color: c.ink,
    },
    miniAccent: {
      color: c.accentText,
    },
    miniDanger: {
      color: c.error,
    },
    dimmed: {
      opacity: 0.4,
    },
  }),
);
