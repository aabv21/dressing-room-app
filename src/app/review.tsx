// The review queue: AI-filled garments one at a time, asking only what the AI doubted (`fieldsToAsk`).
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { Check } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { GARMENT_FIELDS, type ClothingType, type GarmentField } from '../closet/catalog';
import { useCloset, usePendingPolling } from '../closet/ClosetProvider';
import { fieldsToAsk, firstOutfitProgress, isStalePending, reviewQueue, sureGarments } from '../closet/closetSelectors';
import { duplicateOf } from '../closet/duplicates';
import { markFirstOutfitNoteDone } from '../closet/firstOutfitNote';
import { ConfirmedRow, FieldEditor, fieldValuesOf } from '../closet/GarmentFields';
import { confirmReview, deleteGarment, type Garment } from '../closet/garmentRepository';
import { GarmentPhoto } from '../closet/GarmentPhoto';
import { leaveToCloset } from '../closet/leaveToCloset';
import { useNow } from '../closet/useNow';
import { useI18n } from '../i18n';
import type { RequestError } from '../lib/requestResult';
import { pieceLabel } from '../outfits/outfitDisplay';
import { useClothingType } from '../profile/useClothingType';
import { formatResetTime } from '../quota/quotaRules';
import { useQuota } from '../quota/quotaStore';
import { announceForAccessibility } from '../ui/a11y';
import { AnchoredCta } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { CtaBackdrop } from '../ui/CtaBackdrop';
import { ScreenTitle, useScreenContentInsets } from '../ui/Screen';
import { SheetChoice } from '../ui/SheetChoice';
import { fonts, fontSizes, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

const CLOCK_TICK_MS = 30_000;
const ERROR_ROOM = 56;

// The basics as confirmed rows, then the questions, then the finer details.
const BASIC_FIELDS: readonly GarmentField[] = ['category', 'colors', 'seasons', 'formality'];
const DETAIL_FIELDS: readonly GarmentField[] = GARMENT_FIELDS.filter((field) => !BASIC_FIELDS.includes(field));

/** Never deletes by itself: "Delete this one" asks first, and takes only the new upload. */
function DuplicateNote({
  garment,
  original,
  busy,
  onDeleting,
  onKeep,
}: {
  garment: Garment;
  original: Garment;
  /** The card is being confirmed or deleted, or the batch is running. */
  busy: boolean;
  onDeleting: (deleting: boolean) => void;
  onKeep: () => void;
}): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const { removeLocal } = useCloset();
  const [error, setError] = useState<RequestError | null>(null);
  const remove = async (): Promise<void> => {
    onDeleting(true);
    setError(null);
    const result = await deleteGarment(garment.user_id, garment.id);
    if (result.ok) {
      removeLocal(garment.id);
      return;
    }
    onDeleting(false);
    setError(result.error);
    announceForAccessibility(t(`garment.deleteError.${result.error}`));
  };
  return (
    <View style={styles.doubt}>
      <Text style={styles.doubtText}>{t('review.duplicate', { piece: pieceLabel(original, t) })}</Text>
      <SheetChoice label={t('review.duplicate.keep')} tone="plain" disabled={busy} onPress={onKeep} />
      <SheetChoice
        label={t('review.duplicate.delete')}
        tone="quiet"
        disabled={busy}
        onPress={() => {
          Alert.alert(t('garment.delete.title'), t('garment.delete.message'), [
            { text: t('garment.delete.cancel'), style: 'cancel' },
            { text: t('garment.delete.confirm'), style: 'destructive', onPress: () => void remove() },
          ]);
        }}
      />
      {error === null ? null : (
        <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite">
          {t(`garment.deleteError.${error}`)}
        </Text>
      )}
    </View>
  );
}

function ReviewCard(props: {
  garment: Garment;
  now: number;
  clothingType: ClothingType;
  index: number;
  total: number;
  onSkip: () => void;
  onConfirmed: (id: string) => void;
  /** The piece this one likely repeats, until the user says it's another. */
  original: Garment | null;
  onKeep: (id: string) => void;
  /** "Confirm the N the AI was sure of", shown when at least two garments need no answer. */
  batch: { count: number; running: boolean; failed: boolean; onPress: () => void } | null;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { garment, now, clothingType, index, total, onSkip, onConfirmed, original, onKeep, batch } = props;
  const { t, locale } = useI18n();
  const extractionReset = useQuota('extraction')?.resetsAt ?? null;
  const insets = useScreenContentInsets('none');
  const { replaceLocal } = useCloset();
  // Fixed for this garment: answering a question doesn't turn it into a confirmed row mid-review.
  const [asked] = useState(() => new Set(fieldsToAsk(garment, now)));
  const [values, setValues] = useState(() => fieldValuesOf(garment));
  const [editing, setEditing] = useState<ReadonlySet<GarmentField>>(() => new Set());
  const [error, setError] = useState<RequestError | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // One decision at a time: a piece being deleted can't be confirmed, and the other way round.
  const busy = saving || deleting || batch?.running === true;

  const confirm = useCallback(async () => {
    setSaving(true);
    setError(null);
    const result = await confirmReview(garment.id, values);
    setSaving(false);
    if (result.ok) {
      replaceLocal({ ...garment, ...values, reviewed_at: new Date().toISOString() });
      onConfirmed(garment.id);
    } else {
      setError(result.error);
      announceForAccessibility(t(`closet.error.${result.error}`));
    }
  }, [garment, values, replaceLocal, onConfirmed, t]);

  let notice: string | null = null;
  if (garment.extraction_status === 'over_quota') {
    // Extraction counts on the UTC day, so the server's reset instant is the one to show.
    notice = extractionReset === null ? t('review.overQuota') : t('review.overQuota.at', { time: formatResetTime(extractionReset, locale) });
  } else if (garment.extraction_status === 'failed' || isStalePending(garment, now)) {
    notice = t('review.failed');
  }

  const row = (field: GarmentField): React.JSX.Element =>
    editing.has(field) ? (
      <View key={field} style={styles.editingRow}>
        <Text style={styles.editingLabel}>{t(`garment.field.${field}`)}</Text>
        <FieldEditor field={field} values={values} onChange={setValues} clothingType={clothingType} />
      </View>
    ) : (
      <ConfirmedRow
        key={field}
        field={field}
        values={values}
        onEdit={() => {
          setEditing((current) => new Set(current).add(field));
        }}
      />
    );

  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={[
          styles.content,
          // Room for the error shown above the buttons, so it never covers the last field.
          { paddingTop: insets.top, paddingBottom: insets.bottom + (error === null ? 0 : ERROR_ROOM) },
        ]}
      >
        <View style={styles.titleRow}>
          <BackChevron label={t('review.back')} onPress={leaveToCloset} />
          <ScreenTitle title={t('review.title')} />
          <Text style={styles.progressText}>{t('review.progress', { index, total })}</Text>
        </View>
        <View style={styles.track}>
          <LinearGradient
            colors={c.gradients.ai}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={[styles.trackFill, { width: `${String((index / total) * 100)}%` }]}
          />
        </View>
        {batch === null ? null : (
          <View style={styles.batch}>
            {batch.count >= 2 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: busy }}
                disabled={busy}
                onPress={batch.onPress}
                style={({ pressed }) => [styles.batchButton, pressed || batch.running ? styles.batchButtonDim : null]}
              >
                <Check size={16} color={c.accentText} />
                <Text style={styles.batchLabel}>{t('review.confirmSure', { count: batch.count })}</Text>
              </Pressable>
            ) : null}
            {batch.failed ? (
              <Text style={styles.error} accessibilityRole="alert">
                {t('review.confirmSure.error')}
              </Text>
            ) : null}
          </View>
        )}
        {notice === null ? null : <Text style={styles.notice}>{notice}</Text>}
        <GarmentPhoto garment={garment} />
        {original === null ? null : (
          <DuplicateNote
            garment={garment}
            original={original}
            busy={busy}
            onDeleting={setDeleting}
            onKeep={() => {
              onKeep(garment.id);
            }}
          />
        )}
        <View>{BASIC_FIELDS.filter((field) => !asked.has(field)).map(row)}</View>
        {GARMENT_FIELDS.filter((field) => asked.has(field)).map((field) => (
          <View key={field} style={styles.doubt}>
            <Text style={styles.doubtText}>
              <Text style={styles.doubtLead}>{t('review.unsure')}</Text> {t(`review.ask.${field}`)}
            </Text>
            <FieldEditor
              field={field}
              values={values}
              onChange={setValues}
              clothingType={clothingType}
              narrowCategory={false}
            />
          </View>
        ))}
        <View>{DETAIL_FIELDS.filter((field) => !asked.has(field)).map(row)}</View>
      </ScrollView>
      <CtaBackdrop />
      <AnchoredCta
        chrome="none"
        // By the buttons, so it's on screen however far the form scrolls.
        {...(error === null
          ? {}
          : {
              notice: (
                <Text style={styles.error} accessibilityRole="alert" accessibilityLiveRegion="polite" testID="review-error">
                  {t(`closet.error.${error}`)}
                </Text>
              ),
            })}
        secondary={{ label: t('review.skip'), tone: 'ghost', onPress: onSkip, disabled: busy }}
        primary={{
          label: t('review.confirm'),
          tone: 'commit',
          icon: Check,
          disabled: busy || values.category === null,
          onPress: () => {
            void confirm();
          },
        }}
      />
    </LinearGradient>
  );
}

/** Once the closet makes an outfit (the closet's goal rule), Today comes first. */
function CaughtUp({ outfitReady }: { outfitReady: boolean }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { userId } = useAuth();
  const insets = useScreenContentInsets('none');
  const back = { label: t('review.done.back'), onPress: leaveToCloset };
  return (
    <LinearGradient colors={c.gradients.background} style={styles.fill}>
      <View style={[styles.content, { paddingTop: insets.top }]}>
        <View style={styles.titleRow}>
          <BackChevron label={t('review.back')} onPress={leaveToCloset} />
          <ScreenTitle title={t('review.title')} />
        </View>
        <View style={styles.caughtUp}>
          <Text style={styles.caughtUpTitle}>{t('review.done.title')}</Text>
          <Text style={styles.caughtUpBody}>{t(outfitReady ? 'review.done.bodyReady' : 'review.done.body')}</Text>
        </View>
      </View>
      {outfitReady ? (
        <AnchoredCta
          chrome="none"
          secondary={{ ...back, tone: 'ghost' }}
          primary={{
            label: t('review.done.today'),
            tone: 'commit',
            onPress: () => {
              if (userId !== null) markFirstOutfitNoteDone(userId);
              router.dismissTo('/');
            },
          }}
        />
      ) : (
        <AnchoredCta chrome="none" primary={{ ...back, tone: 'commit' }} />
      )}
    </LinearGradient>
  );
}

export default function ReviewScreen(): React.JSX.Element {
  usePendingPolling(useIsFocused());
  const { t } = useI18n();
  const { garments, replaceLocal } = useCloset();
  const clothingType = useClothingType();
  // A pending garment joins the queue once it turns stale (10 minutes).
  const now = useNow(CLOCK_TICK_MS);
  // Confirmed here: dropped even if an older refresh brings the unreviewed row back, and counted so
  // "3 of 12" keeps moving forward.
  const [confirmed, setConfirmed] = useState<ReadonlySet<string>>(() => new Set());
  // Pinned by id so a garment joining the queue ahead of it (an extraction finishing, a pending one
  // going stale) never swaps the card and its draft. When it leaves, the queue being oldest first,
  // the next is the first garment no older than its `created_at`.
  const [pinned, setPinned] = useState<{ id: string; createdAt: number } | null>(null);

  const queue = useMemo(
    () => reviewQueue(garments, now).filter((g) => !confirmed.has(g.id)),
    [garments, now, confirmed],
  );
  const outfitReady = useMemo(() => firstOutfitProgress(garments).complete, [garments]);
  let position = 0;
  if (pinned !== null) {
    const found = queue.findIndex((g) => g.id === pinned.id);
    const next = queue.findIndex((g) => Date.parse(g.created_at) >= pinned.createdAt);
    position = found !== -1 ? found : Math.max(next, 0);
  }
  const current = queue.at(position);
  if (current !== undefined && current.id !== pinned?.id) {
    // Storing derived state during render (React's documented pattern): pins the garment now shown.
    setPinned({ id: current.id, createdAt: Date.parse(current.created_at) });
  }

  const onSkip = useCallback(() => {
    const next = queue.at((position + 1) % queue.length);
    if (next !== undefined) {
      setPinned({ id: next.id, createdAt: Date.parse(next.created_at) });
    }
  }, [position, queue]);

  // The confirmed garment leaves the queue; the pin then resolves to the one after it.
  const onConfirmed = useCallback((id: string) => {
    setConfirmed((previous) => new Set(previous).add(id));
  }, []);

  // The card on screen stays out of the batch: its draft may hold edits the batch would overwrite.
  const currentId = current?.id;
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());
  const onKeep = useCallback((id: string) => {
    setKept((previous) => new Set(previous).add(id));
  }, []);
  const original = useMemo(
    () => (current === undefined || kept.has(current.id) ? null : duplicateOf(current, garments)),
    [current, kept, garments],
  );
  // A likely duplicate stays out too: the batch would confirm it before its note was ever seen.
  const sure = useMemo(
    () => sureGarments(queue, now).filter((g) => g.id !== currentId && (kept.has(g.id) || duplicateOf(g, garments) === null)),
    [queue, now, currentId, kept, garments],
  );
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchFailed, setBatchFailed] = useState(false);
  // A card confirmed by hand after a failed batch clears the batch's error.
  const onCardConfirmed = useCallback(
    (id: string) => {
      setBatchFailed(false);
      onConfirmed(id);
    },
    [onConfirmed],
  );
  // The ref locks a second tap before the running state renders; `mounted` drops a late result.
  const batchLock = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  // One garment at a time, stopping at the first failure; the rest stays queued for a retry or the card.
  const confirmSure = useCallback(async () => {
    if (batchLock.current) return;
    batchLock.current = true;
    setBatchRunning(true);
    setBatchFailed(false);
    let saved = 0;
    for (const g of sure) {
      const values = fieldValuesOf(g);
      const result = await confirmReview(g.id, values);
      if (!result.ok) {
        if (mounted.current) setBatchFailed(true);
        break;
      }
      // Leaving Review doesn't stop the batch: the closet takes each one; only this screen's state waits.
      replaceLocal({ ...g, ...values, reviewed_at: new Date().toISOString() });
      if (mounted.current) onConfirmed(g.id);
      saved += 1;
    }
    batchLock.current = false;
    if (!mounted.current) return;
    setBatchRunning(false);
    // No live region carries the done message, so it's announced on both platforms.
    AccessibilityInfo.announceForAccessibility(
      saved === sure.length ? t('review.confirmSure.done', { count: saved }) : t('review.confirmSure.error'),
    );
  }, [sure, replaceLocal, onConfirmed, t]);

  if (current === undefined) {
    return <CaughtUp outfitReady={outfitReady} />;
  }

  return (
    <ReviewCard
      key={current.id}
      garment={current}
      now={now}
      clothingType={clothingType}
      index={confirmed.size + position + 1}
      total={confirmed.size + queue.length}
      onSkip={onSkip}
      onConfirmed={onCardConfirmed}
      original={original}
      onKeep={onKeep}
      batch={
        sure.length >= 2 || batchFailed
          ? { count: sure.length, running: batchRunning, failed: batchFailed, onPress: () => void confirmSure() }
          : null
      }
    />
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    fill: {
      flex: 1,
    },
    content: {
      paddingHorizontal: spacing.md,
      gap: spacing.sm + 2,
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
    },
    batch: {
      gap: spacing.xs,
    },
    batchButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderRadius: 999,
      borderWidth: 1.5,
      borderColor: c.accent,
      backgroundColor: c.glass[80],
    },
    batchButtonDim: {
      opacity: 0.6,
    },
    batchLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    progressText: {
      color: c.muted,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    track: {
      height: 7,
      borderRadius: radii.pill,
      backgroundColor: c.track,
      overflow: 'hidden',
    },
    trackFill: {
      height: '100%',
      borderRadius: radii.pill,
    },
    notice: {
      paddingHorizontal: 14,
      paddingVertical: 10,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '600',
    },
    editingRow: {
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth * 2,
      borderBottomColor: c.divider,
    },
    editingLabel: {
      color: c.muted,
      fontSize: fontSizes.body,
    },
    doubt: {
      gap: spacing.sm,
      padding: 10,
      borderRadius: radii.cell,
      borderWidth: 1,
      borderColor: c.tintBorder,
      backgroundColor: c.tint,
    },
    doubtText: {
      color: c.ink,
      fontSize: fontSizes.body,
    },
    doubtLead: {
      fontWeight: '700',
    },
    error: {
      alignSelf: 'center',
      overflow: 'hidden',
      paddingHorizontal: 14,
      paddingVertical: 8,
      borderRadius: radii.cell,
      backgroundColor: c.errorTint,
      textAlign: 'center',
      color: c.error,
      fontSize: fontSizes.body,
    },
    caughtUp: {
      marginTop: spacing.xl,
      alignItems: 'center',
      gap: spacing.sm,
    },
    caughtUpTitle: {
      color: c.ink,
      fontSize: fontSizes.headline,
      ...fonts.heading,
      textAlign: 'center',
    },
    caughtUpBody: {
      color: c.muted,
      fontSize: fontSizes.body,
      textAlign: 'center',
    },
  }),
);
