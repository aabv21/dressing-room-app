// "Your challenge": the one challenge at a time, with pause, resume and end, or the picker when there's none
// (docs/app.md#challenges-srcchallenges). Pushed from Stats' challenge tile.
import { randomUUID } from 'expo-crypto';
import { useIsFocused } from 'expo-router';
import { Play, Plus, RotateCw, Sparkles } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, AppState, Pressable, StyleSheet, Text, View } from 'react-native';

import { ChallengeCard } from '../challenges/ChallengeCard';
import type { WriteResult } from '../challenges/challengeRepository';
import { ChallengePicker, initialPick, resolvePick, type ChallengePick } from '../challenges/ChallengePicker';
import { useChallenge, useChallengeStatus } from '../challenges/useChallenge';
import { useCloset } from '../closet/ClosetProvider';
import { leaveToCloset } from '../closet/leaveToCloset';
import { useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import { addDays, STATS_HISTORY_DAYS } from '../stats/periods';
import { useWears } from '../stats/useWears';
import { announceForAccessibility } from '../ui/a11y';
import type { CtaAction } from '../ui/AnchoredCta';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

/** Retries a failed read, with its message. */
function RetryLine({ text, onPress }: { text: string; onPress: () => void }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.failed}>
      <Text style={styles.error}>{text}</Text>
      <Pressable accessibilityRole="button" onPress={onPress} style={styles.retry}>
        <RotateCw size={14} color={c.accentText} />
        <Text style={styles.retryLabel}>{t('challenge.retry')}</Text>
      </Pressable>
    </View>
  );
}

/** A pill button under the card: Pause and End are second choices, never the anchored CTA. */
function InlineButton({ label, onPress, disabled, testID }: { label: string; onPress: () => void; disabled: boolean; testID: string }): React.JSX.Element {
  const styles = useStyles();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[styles.inline, disabled ? styles.dimmed : null]}
    >
      <Text style={styles.inlineLabel}>{label}</Text>
    </Pressable>
  );
}

export default function ChallengeScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const focused = useIsFocused();
  const { garments } = useCloset();
  // Back in the foreground, the screen reads the day again: it may have been left open past midnight.
  const [, setForegrounds] = useState(0);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setForegrounds((count) => count + 1);
    });
    return () => {
      subscription.remove();
    };
  }, []);
  // The same year Stats reads, so the card and Stats' tile count from the same wears.
  const rangeEnd = localDate();
  const { today, wears, failed: wearsFailed, reload: reloadWears } = useWears(addDays(rangeEnd, -STATS_HISTORY_DAYS), rangeEnd, {
    enabled: focused,
    record: 'replace',
  });
  const api = useChallenge({ enabled: focused });
  const { shown, state, done } = useChallengeStatus(api.challenge, garments, wears, today, focused ? api.reloads : -1);
  const [picking, setPicking] = useState(false);
  const [pick, setPickState] = useState<ChallengePick>(() => initialPick(today));
  // One id per pick, kept across retries, so a retried start finds its own row instead of reading as another device's.
  const [startId, setStartId] = useState<string | null>(null);
  const setPick = (next: ChallengePick): void => {
    setStartId(null);
    setPickState(next);
  };
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const say = (text: string | null): void => {
    setNotice(text);
    if (text !== null) announceForAccessibility(text);
  };

  const closed = state === 'completed' || state === 'ended';
  const showPicker = api.loaded && (shown === null || (closed && picking));
  const pickerWears = wears ?? [];
  const resolved = resolvePick(pick, today, garments, pickerWears);

  async function start(): Promise<void> {
    // The day of the tap, not of the last read: a window never starts yesterday.
    const now = localDate();
    const chosen = resolvePick(pick, now, garments, pickerWears);
    if (pick.kind === null || chosen.target === null) return;
    const id = startId ?? randomUUID();
    setStartId(id);
    setBusy(true);
    say(null);
    const result = await api.start({ id, kind: pick.kind, target: chosen.target, ...chosen.window }, now);
    setBusy(false);
    if (result.ok) {
      setPicking(false);
      setPick(initialPick(now));
    } else if (result.error === 'taken') {
      setPicking(false);
      say(t('challenge.taken'));
    } else {
      say(t(`challenge.error.${result.error}`));
    }
  }

  async function run(write: () => Promise<WriteResult | null>): Promise<void> {
    setBusy(true);
    say(null);
    const result = await write();
    setBusy(false);
    if (result !== null && !result.ok) say(t(`challenge.error.${result.error}`));
  }

  function confirmEnd(): void {
    Alert.alert(t('challenge.end.title'), t('challenge.end.message'), [
      { text: t('challenge.end.keep'), style: 'cancel' },
      {
        text: t('challenge.end.confirm'),
        style: 'destructive',
        onPress: () => {
          void run(api.end);
        },
      },
    ]);
  }

  let cta: CtaAction | null = null;
  if (showPicker) {
    cta = {
      label: t('challenge.start'),
      tone: 'commit',
      icon: Sparkles,
      disabled: busy || resolved.target === null,
      onPress: () => {
        void start();
      },
    };
  } else if (state === 'paused') {
    cta = {
      label: t('challenge.resume'),
      tone: 'commit',
      icon: Play,
      disabled: busy,
      onPress: () => {
        void run(() => api.resume(today));
      },
    };
  } else if (closed) {
    cta = {
      label: t('challenge.new'),
      tone: 'commit',
      icon: Plus,
      onPress: () => {
        say(null);
        setPicking(true);
      },
    };
  }

  let body: React.ReactNode;
  if (!api.loaded && !api.failed) {
    body = <ActivityIndicator color={c.accent} style={styles.loading} />;
  } else if (!api.loaded) {
    body = (
      <RetryLine
        text={t('challenge.loadError')}
        onPress={() => {
          api.reload();
          if (wearsFailed) reloadWears();
        }}
      />
    );
  } else if (showPicker) {
    body = (
      <>
        <Text style={styles.intro}>{t('challenge.intro')}</Text>
        {wears === null && !wearsFailed ? (
          <ActivityIndicator color={c.accent} style={styles.loading} />
        ) : (
          <ChallengePicker pick={pick} onChange={setPick} today={today} garments={garments} wears={pickerWears} />
        )}
      </>
    );
  } else if (shown !== null && state !== null) {
    body = (
      <>
        <ChallengeCard challenge={shown} state={state} done={done} today={today} />
        {wears === null && wearsFailed ? <RetryLine text={t('challenge.wearsError')} onPress={reloadWears} /> : null}
        {state === 'running' || state === 'scheduled' || state === 'paused' ? (
          <View style={styles.actions}>
            {state === 'running' ? (
              <InlineButton
                label={t('challenge.pause')}
                disabled={busy}
                testID="challenge-pause"
                onPress={() => {
                  void run(() => api.pause(today));
                }}
              />
            ) : null}
            <InlineButton label={t('challenge.end')} disabled={busy} onPress={confirmEnd} testID="challenge-end" />
          </View>
        ) : null}
      </>
    );
  }

  return (
    // Screen's own scroll and status-bar scrim, so content scrolled up never shows behind the clock.
    <Screen
      title={t('challenge.title')}
      chrome="none"
      headerAccessory={<BackChevron label={t('challenge.back')} onPress={leaveToCloset} />}
      {...(cta === null ? {} : { cta: { primary: cta } })}
    >
      {api.offline ? <Text style={styles.muted}>{t('challenge.offline')}</Text> : null}
      {body}
      {notice === null ? null : (
        <Text style={styles.notice} accessibilityLiveRegion="polite">
          {notice}
        </Text>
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
    muted: {
      color: c.muted,
      fontSize: fontSizes.bodySmall,
    },
    loading: {
      paddingVertical: spacing.lg,
    },
    notice: {
      color: c.ink,
      fontSize: fontSizes.bodySmall,
    },
    error: {
      color: c.error,
      fontSize: fontSizes.bodySmall,
    },
    failed: {
      alignItems: 'flex-start',
      gap: spacing.xs,
    },
    retry: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs + 2,
      minHeight: layout.minHitTarget,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.accentBorder,
      backgroundColor: c.surface,
    },
    retryLabel: {
      fontSize: fontSizes.body,
      fontWeight: '700',
      color: c.accentText,
    },
    // Wraps the two buttons onto two lines at a large text size instead of squeezing them.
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
    dimmed: {
      opacity: 0.45,
    },
  }),
);
