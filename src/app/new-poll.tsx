// "Ask your friends": pick 2 to 4 saved outfits, a question and how long it stays open, then publish the poll and
// share its link (docs/app.md#polls-srcpolls). Pushed from the Closet tab's Saved segment.
import { randomUUID } from 'expo-crypto';
import { router } from 'expo-router';
import { Check, Link } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../auth/AuthProvider';
import { useCloset } from '../closet/ClosetProvider';
import { formatSavedDate } from '../closet/dayLabels';
import type { Garment } from '../closet/garmentRepository';
import { leaveToCloset } from '../closet/leaveToCloset';
import { useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import { OutfitStack } from '../outfits/OutfitStack';
import { ShareCard } from '../outfits/ShareCard';
import { IMAGE_WAIT_MS } from '../outfits/ShareImageSheet';
import type { SavedOutfit } from '../outfits/savedOutfits';
import { useSavedOutfits } from '../outfits/useSavedOutfits';
import { createPoll } from '../polls/createPoll';
import { capturePollImage } from '../polls/pollImage';
import { DEFAULT_POLL_HOURS, POLL_HOURS, POLL_QUESTIONS, type PollHours, type PollQuestion } from '../polls/pollModel';
import type { CreatePollError } from '../polls/pollRepository';
import { pollUrl } from '../polls/pollLink';
import { sharePollLink } from '../polls/sharePollLink';
import { POLL_MAX_OPTIONS, POLL_MIN_OPTIONS } from '../../supabase/functions/_shared/pollRules.ts';
import { announceForAccessibility } from '../ui/a11y';
import { ActionNotice } from '../ui/ActionNotice';
import type { AnchoredCta } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { ChipGroup } from '../ui/ChipGroup';
import { Screen } from '../ui/Screen';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

type CreateError = CreatePollError | 'capture';

type CaptureTarget = Parameters<typeof capturePollImage>[0];

function OutfitChoice({
  outfit,
  pieces,
  thumbUrls,
  position,
  onPress,
}: {
  outfit: SavedOutfit;
  pieces: readonly Garment[];
  thumbUrls: Map<string, string>;
  /** Its option number once picked. */
  position: number | null;
  onPress: () => void;
}): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const name = outfit.name ?? t('saved.title', { date: formatSavedDate(locale, outfit.savedAt) });
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={t('poll.new.pickLabel', { name })}
      accessibilityState={{ checked: position !== null }}
      onPress={onPress}
      style={[styles.choice, position === null ? null : styles.choicePicked]}
      testID={`poll-choice-${outfit.id}`}
    >
      <View style={styles.choiceHeader}>
        <Text style={styles.choiceTitle} numberOfLines={1}>
          {name}
        </Text>
        <View style={[styles.check, position === null ? null : styles.checkOn]}>
          {position === null ? null : <Check size={14} color={c.onFill} />}
        </View>
      </View>
      <OutfitStack garments={[...pieces]} thumbUrls={thumbUrls} compact />
    </Pressable>
  );
}

export default function NewPollScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const { userId } = useAuth();
  const { garments, thumbUrls } = useCloset();
  const { saved, failed, reload } = useSavedOutfits(true);
  const [picked, setPicked] = useState<string[]>([]);
  const [question, setQuestion] = useState<PollQuestion>('which_one');
  const [hours, setHours] = useState<PollHours>(DEFAULT_POLL_HOURS);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<CreateError | null>(null);
  const [full, setFull] = useState(false);
  const cards = useRef(new Map<string, CaptureTarget>());

  const byId = useMemo(() => new Map(garments.map((g) => [g.id, g])), [garments]);
  const piecesOf = useCallback((outfit: SavedOutfit) => outfit.garmentIds.flatMap((id) => byId.get(id) ?? []), [byId]);
  // An outfit whose every piece left the closet has nothing to show.
  const choices = useMemo(() => (saved ?? []).filter((outfit) => piecesOf(outfit).length > 0), [saved, piecesOf]);
  const chosen = useMemo(() => picked.flatMap((id) => choices.find((outfit) => outfit.id === id) ?? []), [picked, choices]);

  // The capture waits for every thumbnail of the picked outfits, or a few seconds at most.
  const expected = useMemo(() => chosen.flatMap((outfit) => piecesOf(outfit).flatMap((g) => (thumbUrls.has(g.id) ? [g.id] : []))), [chosen, piecesOf, thumbUrls]);
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set());
  // The selection the wait ran out for; a new pick starts the wait over.
  const pickKey = picked.join(',');
  const [waitedFor, setWaitedFor] = useState<string | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      setWaitedFor(pickKey);
    }, IMAGE_WAIT_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [pickKey]);
  const waited = waitedFor === pickKey;
  const settle = useCallback((garmentId: string) => {
    setSettled((current) => (current.has(garmentId) ? current : new Set(current).add(garmentId)));
  }, []);
  const ready = waited || expected.every((id) => settled.has(id));

  const toggle = useCallback(
    (id: string) => {
      setError(null);
      if (picked.includes(id)) {
        setFull(false);
        setPicked(picked.filter((value) => value !== id));
        return;
      }
      if (picked.length >= POLL_MAX_OPTIONS) {
        setFull(true);
        announceForAccessibility(t('poll.new.full'));
        return;
      }
      setPicked([...picked, id]);
    },
    [picked, t],
  );

  const sending = useRef(false);
  const create = useCallback(async () => {
    if (sending.current || userId === null) return;
    sending.current = true;
    setBusy(true);
    setError(null);
    const fail = (reason: CreateError): void => {
      sending.current = false;
      setBusy(false);
      setError(reason);
      announceForAccessibility(t(`poll.error.${reason}`));
    };
    const images: Uint8Array<ArrayBuffer>[] = [];
    try {
      for (const outfit of chosen) images.push(await capturePollImage(cards.current.get(outfit.id) ?? null));
    } catch {
      fail('capture');
      return;
    }
    const result = await createPoll({ userId, pollId: randomUUID(), question, hours, day: localDate(), images });
    if (!result.ok) {
      fail(result.error);
      return;
    }
    await sharePollLink(t('poll.share.message', { question: t(`poll.question.${question}`), url: pollUrl(result.token) }));
    sending.current = false;
    setBusy(false);
    router.replace({ pathname: '/poll/[id]', params: { id: result.pollId } });
  }, [chosen, hours, question, t, userId]);

  const count = picked.length;
  const cta = useMemo<React.ComponentProps<typeof AnchoredCta>>(
    () => ({
      primary: {
        label: busy ? t('poll.new.creating') : count < POLL_MIN_OPTIONS ? t('poll.new.needTwo') : t('poll.new.create'),
        tone: 'commit',
        icon: Link,
        disabled: busy || count < POLL_MIN_OPTIONS || !ready,
        onPress: () => {
          void create();
        },
      },
      ...(error === null ? {} : { notice: <ActionNotice tone="error">{t(`poll.error.${error}`)}</ActionNotice> }),
    }),
    [busy, count, create, error, ready, t],
  );

  let outfits: React.ReactNode;
  if (saved === null && !failed) {
    outfits = <ActivityIndicator color={c.accent} style={styles.loading} />;
  } else if (saved === null) {
    outfits = (
      <View style={styles.failed}>
        <Text style={styles.error}>{t('poll.new.loadError')}</Text>
        <Pressable accessibilityRole="button" onPress={reload} style={styles.retry}>
          <Text style={styles.retryLabel}>{t('poll.new.retry')}</Text>
        </Pressable>
      </View>
    );
  } else if (choices.length < POLL_MIN_OPTIONS) {
    outfits = <Text style={styles.muted}>{t('poll.new.empty')}</Text>;
  } else {
    outfits = choices.map((outfit) => {
      const index = picked.indexOf(outfit.id);
      return (
        <OutfitChoice
          key={outfit.id}
          outfit={outfit}
          pieces={piecesOf(outfit)}
          thumbUrls={thumbUrls}
          position={index === -1 ? null : index + 1}
          onPress={() => {
            toggle(outfit.id);
          }}
        />
      );
    });
  }

  return (
    <Screen title={t('poll.new.title')} chrome="none" headerAccessory={<BackChevron label={t('poll.new.back')} onPress={leaveToCloset} disabled={busy} />} cta={cta}>
      <Text style={styles.intro}>{t('poll.new.intro')}</Text>

      <Text style={styles.section} accessibilityRole="header">
        {t('poll.new.question')}
      </Text>
      <ChipGroup
        multiple={false}
        accessibilityLabel={t('poll.new.question')}
        options={POLL_QUESTIONS.map((value) => ({ value, label: t(`poll.question.${value}`) }))}
        selected={[question]}
        onChange={([next]: PollQuestion[]) => {
          if (next !== undefined) setQuestion(next);
        }}
      />

      <Text style={styles.section} accessibilityRole="header">
        {t('poll.new.length')}
      </Text>
      <ChipGroup
        multiple={false}
        accessibilityLabel={t('poll.new.length')}
        options={POLL_HOURS.map((value) => ({ value: String(value), label: t('poll.new.hours', { count: value }) }))}
        selected={[String(hours)]}
        onChange={([next]: string[]) => {
          const value = POLL_HOURS.find((option) => String(option) === next);
          if (value !== undefined) setHours(value);
        }}
      />

      <View style={styles.sectionRow}>
        <Text style={styles.section} accessibilityRole="header">
          {t('poll.new.outfits')}
        </Text>
        <Text style={styles.muted}>{t('poll.new.picked', { count })}</Text>
      </View>
      {full ? (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {t('poll.new.full')}
        </Text>
      ) : null}
      <View style={styles.choices}>{outfits}</View>

      {chosen.length === 0 ? null : (
        <>
          <Text style={styles.section} accessibilityRole="header">
            {t('poll.new.preview')}
          </Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.previews} style={styles.previewRow}>
            {chosen.map((outfit, index) => (
              <View key={outfit.id} style={styles.preview}>
                <Text style={styles.previewLabel}>{t('poll.new.option', { n: index + 1 })}</Text>
                {/* Without `collapsable={false}` Android drops the view the capture needs. */}
                <View
                  collapsable={false}
                  ref={(view) => {
                    cards.current.set(outfit.id, view);
                  }}
                >
                  <ShareCard garments={piecesOf(outfit)} thumbUrls={thumbUrls} score={null} onImageSettled={settle} />
                </View>
              </View>
            ))}
          </ScrollView>
        </>
      )}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    intro: {
      color: c.muted,
      fontSize: fontSizes.body,
      lineHeight: 21,
    },
    section: {
      marginTop: spacing.sm,
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    sectionRow: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    notice: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
    },
    loading: {
      paddingVertical: spacing.lg,
    },
    failed: {
      gap: spacing.xs,
      alignItems: 'flex-start',
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
    retry: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
    },
    retryLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    choices: {
      gap: spacing.sm,
    },
    choice: {
      gap: spacing.sm,
      padding: spacing.sm + 4,
      borderRadius: radii.cell + 2,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    choicePicked: {
      borderColor: c.selected,
      boxShadow: c.selectionRing,
    },
    choiceHeader: {
      minHeight: 24,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    choiceTitle: {
      flexShrink: 1,
      color: c.ink,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    check: {
      width: 24,
      height: 24,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.pill,
      borderWidth: 1.5,
      borderColor: c.dashed,
    },
    checkOn: {
      borderColor: c.selected,
      backgroundColor: c.selected,
    },
    previewRow: {
      marginHorizontal: -spacing.md,
    },
    previews: {
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingBottom: spacing.sm,
    },
    preview: {
      gap: spacing.xs,
    },
    previewLabel: {
      color: c.muted,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
  }),
);
