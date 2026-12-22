// Today: the weather (opens the city modal), the day's plan when there is one, an optional occasion (the
// calendar's when Profile turns it on), and the day's outfit with "Another", "I'll wear it" and "How does it look?" (the rating).
import { router, useIsFocused } from 'expo-router';
import { Check, Layers, Shirt, Shuffle } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { useAuth } from '../../auth/AuthProvider';
import { OCCASIONS, type Occasion } from '../../closet/catalog';
import { useCloset } from '../../closet/ClosetProvider';
import type { Garment } from '../../closet/garmentRepository';
import { useI18n } from '../../i18n';
import type { RequestError } from '../../lib/requestResult';
import { formatWeather, formatWeekday, orderPieces, pieceLabel } from '../../outfits/outfitDisplay';
import { buildLink } from '../../outfits/buildParams';
import { OutfitStack } from '../../outfits/OutfitStack';
import { ShareOutfitSheet } from '../../outfits/ShareOutfitSheet';
import { noOutfitCause } from '../../outfits/noOutfitCause';
import { CardHeader } from '../../outfits/today/CardHeader';
import { LoadingCard } from '../../outfits/today/LoadingCard';
import { Message } from '../../outfits/today/Message';
import { MoreIdeas } from '../../outfits/today/MoreIdeas';
import { NotForMePanel } from '../../outfits/today/NotForMePanel';
import { OfflineNote } from '../../outfits/today/OfflineNote';
import { errorAction, noOutfitCopy } from '../../outfits/today/todayCopy';
import { NOT_FOR_ME_SLOP, useTodayStyles } from '../../outfits/today/todayStyles';
import { useProfileCity, WeatherLine } from '../../outfits/today/WeatherLine';
import { LaundryNote } from '../../closet/LaundryNote';
import { useLuckyList, useTodayOccasion } from '../../outfits/useLuckyList';
import { UNDO_WINDOW_MS, useWearLog } from '../../outfits/useWearLog';
import { dismissOutfit, resumeSuggesting, stopSuggesting, undismissOutfit } from '../../outfits/suggestionFeedback';
import { outfitIdentity } from '../../outfits/wornToday';
import { announceForAccessibility } from '../../ui/a11y';
import { ActionNotice, UndoNotice } from '../../ui/ActionNotice';
import type { CtaAction } from '../../ui/AnchoredCta';
import { ChipGroup } from '../../ui/ChipGroup';
import { OpenSettingsLink } from '../../ui/OpenSettingsLink';
import { Screen } from '../../ui/Screen';
import { PlannedTodayCard } from '../../planner/PlannedTodayCard';
import { QuotaLine } from '../../quota/QuotaLine';
import { planFor, usePlans } from '../../planner/planCache';
import { refreshPlans } from '../../planner/planStore';
import { ReminderPromptCard } from '../../reminder/ReminderPromptCard';
import { RecapReadyCard } from '../../stats/RecapReadyCard';
import { useDictation } from '../../voice/dictation';
import { MicButton } from '../../voice/MicButton';
import { occasionFromSpeech } from '../../voice/occasionFromSpeech';
import { todaySpeech } from '../../voice/speechText';
import { useOutfitWidget } from '../../widget/useOutfitWidget';
import { layout, spacing } from '../../ui/theme';

// Room for a message shown above the buttons, so it never covers the card's last row.
const NOTICE_ROOM = 56;

export default function TodayScreen(): React.JSX.Element {
  const shared = useTodayStyles();
  const { t, locale } = useI18n();
  const [occasion, setOccasion, occasionSource] = useTodayOccasion();
  const lucky = useLuckyList(occasion, occasionSource.settled);
  const { garments, thumbUrls, replaceLocal } = useCloset();
  const byId = useMemo(() => new Map(garments.map((garment) => [garment.id, garment])), [garments]);

  const outfit = lucky.state === 'ready' ? lucky.outfits[lucky.index] : undefined;
  const pieces = useMemo(() => outfit?.garmentIds.flatMap((id) => byId.get(id) ?? []) ?? [], [outfit, byId]);

  const [shareOpen, setShareOpen] = useState(false);

  // Keyed by outfit: a failed or queued wear's note stays with the outfit it was for.
  const wearLog = useWearLog(lucky.day);

  // The stored plans show at once; each visit asks the server for the window again.
  const { userId } = useAuth();
  const focused = useIsFocused();
  const plans = usePlans(userId);
  const todayPlan = planFor(plans, lucky.day);

  // The home-screen widget: the outfit worn from this list, else the day's last wear when it's off the list (another
  // occasion's list, a wear from the rating), else today's plan, else the list's first; once the list settles with
  // none, the empty state (docs/app.md#home-screen-widget-srcwidget).
  const { lastWorn } = wearLog;
  const planWorn = todayPlan !== null && wearLog.isLogged(todayPlan.garmentIds);
  const wornOutfit =
    lucky.outfits.find((candidate) => wearLog.isLogged(candidate.garmentIds)) ??
    (lastWorn !== null && !planWorn ? { garmentIds: lastWorn } : undefined);
  const listSettled = lucky.state === 'ready' || lucky.state === 'too_small';
  useOutfitWidget({
    day: lucky.day,
    outfit: wornOutfit ?? todayPlan ?? lucky.outfits[0] ?? (listSettled ? null : undefined),
    worn: wornOutfit !== undefined || planWorn,
    weather: lucky.weather,
  });

  useEffect(() => {
    if (focused && userId !== null) void refreshPlans(userId, lucky.day);
  }, [focused, userId, lucky.day]);

  // Wearing, rating or editing an outfit makes the calendar's occasion the day's choice, so a later calendar
  // read can't swap the list (and the outfit just worn) from under it.
  const keepOccasion = useCallback(() => {
    if (occasionSource.fromCalendar) setOccasion(occasion);
  }, [occasionSource.fromCalendar, occasion, setOccasion]);

  // The calendar's pick is announced once per account and day; on Android the note's live region reads it.
  const announcedPick = useRef<string | null>(null);
  useEffect(() => {
    if (!occasionSource.fromCalendar || occasion === null) return;
    const key = `${userId ?? ''}|${lucky.day}`;
    if (announcedPick.current === key) return;
    announcedPick.current = key;
    announceForAccessibility(t('today.occasion.fromCalendar.announce', { occasion: t(`occasion.${occasion}`) }));
  }, [occasionSource.fromCalendar, occasion, userId, lucky.day, t]);

  // "Say the occasion": the words that name no occasion leave the chips as they were.
  const [occasionMissed, setOccasionMissed] = useState(false);
  const occasionDictation = useDictation((text) => {
    const heard = occasionFromSpeech(text, locale);
    setOccasionMissed(heard === null);
    if (heard === null) {
      announceForAccessibility(t('dictate.occasionNoMatch'));
      return;
    }
    wearLog.clearError();
    setOccasion(heard);
    announceForAccessibility(t('listen.occasion', { occasion: t(`occasion.${heard}`) }));
  });

  // "Not for me" is open for one outfit at a time; its confirmation outlives the outfit it hid.
  const [feedbackFor, setFeedbackFor] = useState<string | null>(null);
  const [feedbackBusy, setFeedbackBusy] = useState(false);
  const [feedbackError, setFeedbackError] = useState<RequestError | null>(null);
  const [feedbackDone, setFeedbackDone] = useState<string | null>(null);
  // The last "Not for me", which Undo takes back for `UNDO_WINDOW_MS`.
  const [feedbackUndo, setFeedbackUndo] = useState<
    { kind: 'combination'; garmentIds: readonly string[] } | { kind: 'piece'; piece: Garment } | null
  >(null);
  useEffect(() => {
    if (feedbackUndo === null) return undefined;
    const timer = setTimeout(() => {
      setFeedbackUndo(null);
    }, UNDO_WINDOW_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [feedbackUndo]);
  const openFeedback = useCallback((garmentIds: readonly string[]) => {
    setFeedbackFor(outfitIdentity(garmentIds));
    setFeedbackError(null);
    setFeedbackDone(null);
  }, []);
  const closeFeedback = useCallback(() => {
    setFeedbackFor(null);
    setFeedbackError(null);
  }, []);
  const finishFeedback = useCallback((message: string) => {
    setFeedbackFor(null);
    setFeedbackDone(message);
    announceForAccessibility(message);
  }, []);
  const dismissCombination = useCallback(
    async (garmentIds: readonly string[]) => {
      setFeedbackBusy(true);
      setFeedbackError(null);
      const result = await dismissOutfit(garmentIds);
      setFeedbackBusy(false);
      if (!result.ok) {
        setFeedbackError(result.error);
        return;
      }
      lucky.dismiss(garmentIds);
      finishFeedback(t('today.notForMe.doneCombination'));
      setFeedbackUndo({ kind: 'combination', garmentIds });
    },
    [lucky, finishFeedback, t],
  );
  const unsuggestPiece = useCallback(
    async (piece: Garment) => {
      setFeedbackBusy(true);
      setFeedbackError(null);
      const result = await stopSuggesting(piece.id);
      setFeedbackBusy(false);
      if (!result.ok) {
        setFeedbackError(result.error);
        return;
      }
      lucky.skip((candidate) => candidate.garmentIds.includes(piece.id));
      replaceLocal({ ...piece, suggest: false });
      finishFeedback(t('today.notForMe.donePiece', { piece: pieceLabel(piece, t) }));
      setFeedbackUndo({ kind: 'piece', piece });
    },
    [lucky, replaceLocal, finishFeedback, t],
  );
  const undoFeedback = useCallback(async () => {
    const target = feedbackUndo;
    if (target === null) return;
    setFeedbackUndo(null);
    const result =
      target.kind === 'combination' ? await undismissOutfit(target.garmentIds) : await resumeSuggesting(target.piece.id);
    if (!result.ok) {
      setFeedbackDone(t('today.notForMe.undoFailed'));
      return;
    }
    if (target.kind === 'combination') lucky.undismiss(target.garmentIds);
    else replaceLocal({ ...target.piece, suggest: true });
    setFeedbackDone(null);
    announceForAccessibility(t('today.notForMe.undone'));
  }, [feedbackUndo, lucky, replaceLocal, t]);

  const weatherResolved = lucky.state === 'ready' || lucky.state === 'too_small';
  const cityWithoutWeather = useProfileCity();
  // Noon of the list's day, so the weekday is the day's whatever the time zone.
  const dayDate = new Date(`${lucky.day}T12:00:00`);
  const weekday = formatWeekday(locale, dayDate);
  let weatherText = formatWeather(lucky.weather, locale, dayDate);
  if (weatherText === null && weatherResolved && cityWithoutWeather !== undefined) {
    weatherText = `${weekday} · ${
      cityWithoutWeather === null
        ? t('today.weather.add')
        : t('today.weather.unavailable', { city: cityWithoutWeather })
    }`;
  }

  let notice: React.ReactNode = undefined;
  // The queued note and Undo stack for the first seconds after an offline wear.
  let noticeRows = 1;
  const wearError = outfit === undefined ? null : wearLog.errorFor(outfit.garmentIds);
  if (wearError !== null) {
    notice = <ActionNotice tone="error">{t(`outfit.error.${wearError}`)}</ActionNotice>;
  } else if (outfit !== undefined && wearLog.canUndo(outfit.garmentIds)) {
    const { garmentIds } = outfit;
    const undoFailed = wearLog.undoFailedFor(garmentIds);
    const queued = wearLog.isQueued(garmentIds);
    noticeRows = undoFailed || queued ? 2 : 1;
    notice = (
      <View style={styles.notices}>
        {undoFailed ? <ActionNotice tone="error">{t('outfit.undoFailed')}</ActionNotice> : null}
        {!undoFailed && queued ? <ActionNotice tone="queued">{t('outfit.queued')}</ActionNotice> : null}
        <UndoNotice
          label={t('outfit.undo')}
          hint={t('outfit.undo.hint')}
          onPress={() => {
            void wearLog.undo(garmentIds);
          }}
        />
      </View>
    );
  } else if (outfit !== undefined && wearLog.undoFailedFor(outfit.garmentIds)) {
    notice = <ActionNotice tone="error">{t('outfit.undoFailed')}</ActionNotice>;
  } else if (outfit !== undefined && wearLog.isQueued(outfit.garmentIds)) {
    notice = <ActionNotice tone="queued">{t('outfit.queued')}</ActionNotice>;
  } else if (feedbackUndo !== null) {
    notice = (
      <UndoNotice
        label={t('outfit.undo')}
        hint={t('today.notForMe.undo.hint')}
        onPress={() => {
          void undoFeedback();
        }}
      />
    );
  }

  let body: React.ReactNode;
  let primary: CtaAction | undefined;
  let secondary: CtaAction | undefined;
  if (lucky.state === 'loading') {
    body = <LoadingCard />;
  } else if (lucky.state === 'error') {
    const error = lucky.error ?? 'unknown';
    body = <Message>{t(`today.error.${error}`)}</Message>;
    primary = errorAction(error, t, lucky.reload);
  } else if (lucky.state === 'too_small' && noOutfitCause(garments)?.kind === 'laundry') {
    // The server says a slot has no available piece; here the laundry is why, so say that instead.
    const copy = noOutfitCopy({ kind: 'laundry' }, t);
    body = <Message>{copy.message}</Message>;
    primary = copy.action;
  } else if (lucky.state === 'too_small') {
    const slots = lucky.missing.map((slot) => t(`today.missing.${slot}`)).join(', ');
    body = <Message>{t('today.tooSmall', { n: lucky.missing.length, slots })}</Message>;
    primary = {
      label: t('today.tooSmall.cta'),
      tone: 'commit',
      icon: Shirt,
      onPress: () => {
        router.push('/closet');
      },
    };
  } else if (outfit === undefined && lucky.refetchError !== null) {
    // Every outfit was hidden (a piece went to the laundry) and the refetch failed: say why, offer a retry.
    const error = lucky.refetchError;
    body = <Message>{t(`today.error.${error}`)}</Message>;
    primary = errorAction(error, t, lucky.reload);
  } else if (outfit === undefined) {
    const buildOwn = (tone: CtaAction['tone']): CtaAction => ({
      label: t('today.buildOwn'),
      tone,
      icon: Layers,
      onPress: () => {
        router.push('/build');
      },
    });
    const cause = noOutfitCause(garments);
    if (cause === null) {
      body = <Message>{occasion === null ? t('today.empty') : t('today.empty.occasion')}</Message>;
      primary = buildOwn('commit');
    } else {
      const copy = noOutfitCopy(cause, t);
      body = <Message>{copy.message}</Message>;
      primary = copy.action;
      secondary = buildOwn('ghost');
    }
  } else {
    const logged = wearLog.isLogged(outfit.garmentIds);
    const { garmentIds } = outfit;
    const feedbackOpen = feedbackFor === outfitIdentity(garmentIds);
    const listenText = todaySpeech(
      {
        pieces: orderPieces(pieces).map((piece) => pieceLabel(piece, t)),
        weather: formatWeather(lucky.weather, locale, dayDate),
        occasion: occasion === null ? null : t(`occasion.${occasion}`),
      },
      t,
    );
    body = (
      <View style={shared.card}>
        <CardHeader
          listenText={listenText}
          onRate={() => {
            keepOccasion();
            router.push({
              pathname: '/rate',
              params: { ids: outfit.garmentIds.join(','), ...(occasion === null ? {} : { occasion }) },
            });
          }}
          onShare={() => {
            setShareOpen(true);
          }}
        />
        <OutfitStack garments={pieces} thumbUrls={thumbUrls} />
        <ShareOutfitSheet
          visible={shareOpen}
          garments={pieces}
          thumbUrls={thumbUrls}
          score={outfit.score}
          onClose={() => {
            setShareOpen(false);
          }}
        />
        <View style={styles.cardFooter}>
          {outfit.freshThisWeek ? <Text style={[shared.muted, styles.fresh]}>{t('today.fresh')}</Text> : <View />}
          {feedbackOpen ? null : (
            <View style={styles.cardLinks}>
              <Pressable
                accessibilityRole="button"
                hitSlop={NOT_FOR_ME_SLOP}
                onPress={() => {
                  keepOccasion();
                  router.navigate(buildLink({ garmentIds, occasion }));
                }}
                style={shared.notForMe}
              >
                <Text style={shared.notForMeText}>{t('outfit.editInBuild')}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                hitSlop={NOT_FOR_ME_SLOP}
                onPress={() => {
                  openFeedback(garmentIds);
                }}
                style={shared.notForMe}
              >
                <Text style={shared.notForMeText}>{t('today.notForMe')}</Text>
              </Pressable>
            </View>
          )}
        </View>
        {feedbackOpen ? (
          <NotForMePanel
            pieces={pieces}
            busy={feedbackBusy}
            error={feedbackError}
            onCombination={() => {
              void dismissCombination(garmentIds);
            }}
            onPiece={(piece) => {
              void unsuggestPiece(piece);
            }}
            onCancel={closeFeedback}
          />
        ) : null}
        {feedbackDone === null || feedbackOpen ? null : (
          <Text style={[shared.muted, styles.fresh]} accessibilityLiveRegion="polite">
            {feedbackDone}
          </Text>
        )}
      </View>
    );
    secondary = {
      label: t('today.another'),
      tone: 'ghost',
      icon: Shuffle,
      disabled: wearLog.busy || lucky.outfits.length < 2,
      onPress: () => {
        wearLog.clearError();
        closeFeedback();
        setFeedbackDone(null);
        lucky.next();
      },
    };
    primary = {
      label: logged ? t('outfit.logged') : t('outfit.wear'),
      tone: 'commit',
      ...(logged ? {} : { icon: Check }),
      disabled: logged || wearLog.busy,
      onPress: () => {
        keepOccasion();
        void wearLog.log(outfit.garmentIds, occasion, outfit.score);
      },
    };
  }

  return (
    <Screen
      title={t('screen.today')}
      {...(primary === undefined
        ? {}
        : {
            cta: {
              primary,
              ...(secondary === undefined ? {} : { secondary }),
              ...(notice === undefined ? {} : { notice }),
            },
          })}
    >
      <WeatherLine weekday={weekday} text={weatherText} action={lucky.weather === null} />
      {todayPlan === null ? null : <PlannedTodayCard plan={todayPlan} byId={byId} thumbUrls={thumbUrls} wearLog={wearLog} />}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroller}
        contentContainerStyle={styles.chipsContent}
      >
        <MicButton dictation={occasionDictation} label={t('dictate.occasion')} />
        <ChipGroup
          multiple={false}
          wrap={false}
          accessibilityLabel={t('today.occasion')}
          options={OCCASIONS.map((value) => ({ value, label: t(`occasion.${value}`) }))}
          selected={occasion === null ? [] : [occasion]}
          onChange={([next]: Occasion[]) => {
            wearLog.clearError();
            setOccasionMissed(false);
            occasionDictation.clearProblem();
            setOccasion(next ?? null);
          }}
        />
      </ScrollView>
      {occasionMissed || occasionDictation.problem !== null ? (
        <View style={styles.chipsNote} accessibilityLiveRegion="polite">
          <Text style={shared.muted}>
            {occasionDictation.problem === 'denied'
              ? t('dictate.denied')
              : occasionDictation.problem === 'failed'
                ? t('dictate.failed')
                : t('dictate.occasionNoMatch')}
          </Text>
          {occasionDictation.problem === 'denied' ? <OpenSettingsLink /> : null}
        </View>
      ) : null}
      {occasionSource.fromCalendar ? (
        <View style={styles.chipsNote} accessibilityLiveRegion="polite">
          <Text style={shared.muted}>{t('today.occasion.fromCalendar')}</Text>
        </View>
      ) : null}
      {lucky.state === 'error' && lucky.error === 'over_quota' ? null : <QuotaLine kind="lucky" />}
      {lucky.offline ? <OfflineNote /> : null}
      {body}
      <LaundryNote />
      {/* Under the outfit, which it must never push down. */}
      {userId === null ? null : <RecapReadyCard userId={userId} day={lucky.day} />}
      {userId === null ? null : <ReminderPromptCard userId={userId} />}
      <MoreIdeas />
      {notice === undefined ? null : <View style={{ height: NOTICE_ROOM * noticeRows }} />}
    </Screen>
  );
}

const styles = StyleSheet.create({
  chipsScroller: {
    marginHorizontal: -spacing.md,
    flexGrow: 0,
  },
  chipsContent: {
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: (layout.minHitTarget - 36) / 2,
  },
  chipsNote: {
    paddingHorizontal: 2,
  },
  fresh: {
    flexShrink: 1,
    marginTop: 2,
    paddingHorizontal: 2,
  },
  // Wraps "Not for me" under the fresh line when a large text size leaves no room for both.
  cardFooter: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  // At a large text size the two links wrap under each other rather than off the card.
  cardLinks: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    marginLeft: 'auto',
  },
  notices: {
    gap: spacing.sm,
  },
});
