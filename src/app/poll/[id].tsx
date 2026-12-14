// One poll: each option's image with its live count, the time left, and Share link, Close poll and Delete poll
// (docs/app.md#polls-srcpolls). Refreshes every 15 s while open and in front.
import { Image } from 'expo-image';
import { router, useIsFocused, useLocalSearchParams } from 'expo-router';
import { RotateCw, Share2 } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { formatSavedDate } from '../../closet/dayLabels';
import { useI18n } from '../../i18n';
import { percentOf, pollStateLine, votesText } from '../../polls/pollCopy';
import { pollUrl } from '../../polls/pollLink';
import { leaders, pollState, removalAt, totalVotes, type Poll } from '../../polls/pollModel';
import { closePoll, deletePoll, getPoll, signPollImages } from '../../polls/pollRepository';
import { forgetPollToken, readPollToken } from '../../polls/pollStore';
import { sharePollLink } from '../../polls/sharePollLink';
import { announceForAccessibility } from '../../ui/a11y';
import type { CtaAction } from '../../ui/AnchoredCta';
import { BackChevron } from '../../ui/BackChevron';
import { Screen } from '../../ui/Screen';
import { fonts, fontSizes, layout, radii, spacing } from '../../ui/theme';
import { makeStyles, useTheme } from '../../ui/useTheme';

/** How often an open poll's counts are read again while its screen is in front. */
export const POLL_REFRESH_MS = 15_000;

type Load = { status: 'loading' } | { status: 'failed' } | { status: 'gone' } | { status: 'ready'; poll: Poll };

function leave(): void {
  if (router.canGoBack()) router.back();
  else router.replace('/polls');
}

function OptionResult({ poll, position, imageUrl }: { poll: Poll; position: number; imageUrl: string | undefined }): React.JSX.Element {
  const styles = useStyles();
  const { t } = useI18n();
  const count = poll.counts[position - 1] ?? 0;
  const total = totalVotes(poll);
  const percent = percentOf(count, total);
  const leading = leaders(poll).includes(position);
  return (
    <View
      style={[styles.option, leading ? styles.optionLeading : null]}
      accessible
      accessibilityLabel={t(leading ? 'poll.optionLabelLeading' : 'poll.optionLabel', { n: position, votes: votesText(count, t), percent })}
      testID={`poll-option-${String(position)}`}
    >
      <View style={styles.frame}>
        {imageUrl === undefined ? (
          <Text style={styles.missing}>{t('poll.imageMissing')}</Text>
        ) : (
          <Image source={{ uri: imageUrl, cacheKey: `poll:${poll.id}:${String(position)}` }} style={styles.image} contentFit="contain" accessibilityIgnoresInvertColors />
        )}
      </View>
      <View style={styles.result}>
        <View style={styles.resultHeader}>
          <Text style={styles.optionName}>{t('poll.option', { n: position })}</Text>
          {leading ? <Text style={styles.leading}>{t('poll.leading')}</Text> : null}
        </View>
        <View style={styles.track}>
          <View style={[styles.fill, { width: `${String(percent)}%` }]} />
        </View>
        <Text style={styles.count}>{`${votesText(count, t)} · ${String(percent)}%`}</Text>
      </View>
    </View>
  );
}

export default function PollScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const focused = useIsFocused();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const pollId = typeof id === 'string' ? id : '';
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [images, setImages] = useState<Map<number, string>>(() => new Map());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);

  const show = useCallback((poll: Poll | null) => {
    setNow(Date.now());
    setLoad(poll === null ? { status: 'gone' } : { status: 'ready', poll });
  }, []);
  // A failed refresh keeps the poll already shown.
  const keep = useCallback(() => {
    setLoad((current) => (current.status === 'ready' ? current : { status: 'failed' }));
  }, []);
  const read = useCallback((): Promise<void> => getPoll(pollId).then(show, keep), [pollId, show, keep]);

  useEffect(() => {
    if (focused) getPoll(pollId).then(show, keep);
  }, [focused, pollId, attempt, show, keep]);

  // The images are signed once per visit, for an hour.
  const ready = load.status === 'ready' ? load.poll : null;
  const optionCount = ready?.optionCount ?? 0;
  useEffect(() => {
    if (userId === null || optionCount === 0) return undefined;
    let active = true;
    signPollImages(userId, { id: pollId, optionCount }).then(
      (urls) => {
        if (active) setImages(urls);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [userId, pollId, optionCount]);

  const open = ready !== null && pollState(ready, now) === 'open';

  // The total is the one thing worth hearing as it changes; iOS has no live regions, so it's announced there once.
  const total = ready === null ? null : totalVotes(ready);
  const heardTotal = useRef<number | null>(null);
  useEffect(() => {
    if (total === null) return;
    if (heardTotal.current !== null && heardTotal.current !== total) announceForAccessibility(votesText(total, t));
    heardTotal.current = total;
  }, [total, t]);
  useEffect(() => {
    if (!focused || !open) return undefined;
    const timer = setInterval(() => {
      void read();
    }, POLL_REFRESH_MS);
    return () => {
      clearInterval(timer);
    };
  }, [focused, open, read]);

  const token = userId === null ? null : readPollToken(userId, pollId);

  const run = useCallback(
    async (action: () => Promise<{ ok: boolean }>, after: () => void) => {
      setBusy(true);
      setNotice(null);
      const result = await action();
      setBusy(false);
      if (!result.ok) {
        setNotice(t('poll.actionError'));
        announceForAccessibility(t('poll.actionError'));
        return;
      }
      after();
    },
    [t],
  );

  const confirmClose = (): void => {
    Alert.alert(t('poll.closeTitle'), t('poll.closeMessage'), [
      { text: t('poll.cancel'), style: 'cancel' },
      {
        text: t('poll.close'),
        onPress: () => {
          void run(
            () => closePoll(pollId),
            () => {
              void read();
            },
          );
        },
      },
    ]);
  };

  const confirmDelete = (poll: Poll): void => {
    Alert.alert(t('poll.deleteTitle'), t('poll.deleteMessage'), [
      { text: t('poll.cancel'), style: 'cancel' },
      {
        text: t('poll.delete'),
        style: 'destructive',
        onPress: () => {
          if (userId === null) return;
          void run(
            () => deletePoll(userId, poll),
            () => {
              forgetPollToken(userId, poll.id);
              leave();
            },
          );
        },
      },
    ]);
  };

  const share: CtaAction | null =
    ready !== null && open && token !== null
      ? {
          label: t('poll.share'),
          tone: 'commit',
          icon: Share2,
          onPress: () => {
            void sharePollLink(t('poll.share.message', { question: t(`poll.question.${ready.question}`), url: pollUrl(token) }));
          },
        }
      : null;

  // Neutral until the poll is here: loading, a failed read or a deleted poll asks no question.
  let title = t('poll.title');
  let body: React.ReactNode;
  if (load.status === 'loading') {
    body = <ActivityIndicator color={c.accent} style={styles.loading} />;
  } else if (load.status === 'failed') {
    body = (
      <View style={styles.failed}>
        <Text style={styles.error}>{t('poll.loadError')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setAttempt((value) => value + 1);
          }}
          style={styles.retry}
        >
          <RotateCw size={14} color={c.accentText} />
          <Text style={styles.retryLabel}>{t('poll.retry')}</Text>
        </Pressable>
      </View>
    );
  } else if (load.status === 'gone') {
    body = <Text style={styles.muted}>{t('poll.gone')}</Text>;
  } else {
    const { poll } = load;
    title = t(`poll.question.${poll.question}`);
    const pollTotal = totalVotes(poll);
    body = (
      <>
        <View style={styles.stateRow}>
          <Text style={styles.state}>{`${pollStateLine(poll, now, t)} ·`}</Text>
          <Text style={styles.state} accessibilityLiveRegion="polite">
            {votesText(totalVotes(poll), t)}
          </Text>
        </View>
        {pollTotal === 0 && open ? <Text style={styles.muted}>{t('poll.noVotes')}</Text> : null}
        <View style={styles.options}>
          {Array.from({ length: poll.optionCount }, (_, index) => (
            <OptionResult key={index + 1} poll={poll} position={index + 1} imageUrl={images.get(index + 1)} />
          ))}
        </View>
        {open && token === null ? <Text style={styles.muted}>{t('poll.noLink')}</Text> : null}
        <Text style={styles.muted}>{t('poll.removal', { date: formatSavedDate(locale, removalAt(poll), new Date(now)) })}</Text>
        {notice === null ? null : (
          <Text style={styles.error} accessibilityRole="alert">
            {notice}
          </Text>
        )}
        <View style={styles.actions}>
          {open ? (
            <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy }} disabled={busy} onPress={confirmClose} style={[styles.inline, busy ? styles.dimmed : null]} testID="poll-close">
              <Text style={styles.inlineLabel}>{t('poll.close')}</Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={() => {
              confirmDelete(poll);
            }}
            style={[styles.inline, busy ? styles.dimmed : null]}
            testID="poll-delete"
          >
            <Text style={[styles.inlineLabel, styles.danger]}>{t('poll.delete')}</Text>
          </Pressable>
        </View>
      </>
    );
  }

  return (
    <Screen title={title} chrome="none" headerAccessory={<BackChevron label={t('poll.back')} onPress={leave} />} {...(share === null ? {} : { cta: { primary: share } })}>
      {body}
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    loading: {
      paddingVertical: spacing.lg,
    },
    stateRow: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      columnGap: 4,
    },
    state: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      lineHeight: 18,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
    failed: {
      gap: spacing.xs,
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
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    options: {
      gap: spacing.sm,
    },
    option: {
      flexDirection: 'row',
      gap: spacing.sm + 4,
      padding: spacing.sm,
      borderRadius: radii.cell + 2,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    optionLeading: {
      borderColor: c.selected,
    },
    frame: {
      width: 84,
      height: 112,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.cell,
      backgroundColor: c.thumbFill,
      overflow: 'hidden',
    },
    image: {
      width: '100%',
      height: '100%',
    },
    missing: {
      color: c.muted,
      fontSize: fontSizes.micro,
      textAlign: 'center',
      paddingHorizontal: spacing.xs,
    },
    result: {
      flex: 1,
      justifyContent: 'center',
      gap: spacing.sm,
    },
    resultHeader: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      gap: spacing.xs,
    },
    optionName: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    leading: {
      color: c.accentText,
      fontSize: fontSizes.caption,
      fontWeight: '700',
    },
    track: {
      height: 8,
      borderRadius: radii.pill,
      backgroundColor: c.track,
      overflow: 'hidden',
    },
    fill: {
      height: '100%',
      borderRadius: radii.pill,
      backgroundColor: c.accent,
    },
    count: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
      fontVariant: ['tabular-nums'],
    },
    actions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: spacing.sm,
    },
    inline: {
      minHeight: layout.minHitTarget,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    inlineLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    danger: {
      color: c.error,
    },
    dimmed: {
      opacity: 0.45,
    },
  }),
);
