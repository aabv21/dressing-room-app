// "Your polls": the polls the user asked, newest first, each with its state and votes, until the cleanup removes
// it a week after it ends (docs/app.md#polls-srcpolls). Pushed from the Closet tab's Saved segment.
import { router, useIsFocused } from 'expo-router';
import { ChevronRight, Plus, RotateCw } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { formatSavedDate } from '../closet/dayLabels';
import { leaveToCloset } from '../closet/leaveToCloset';
import { useI18n } from '../i18n';
import { pollStateLine, votesText } from '../polls/pollCopy';
import { removalAt, totalVotes, type Poll } from '../polls/pollModel';
import { listPolls } from '../polls/pollRepository';
import { BackChevron } from '../ui/BackChevron';
import { Screen } from '../ui/Screen';
import { fonts, fontSizes, layout, radii, spacing } from '../ui/theme';
import { makeStyles, useTheme } from '../ui/useTheme';

function PollRow({ poll, now }: { poll: Poll; now: number }): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t, locale } = useI18n();
  const question = t(`poll.question.${poll.question}`);
  const line = `${pollStateLine(poll, now, t)} · ${votesText(totalVotes(poll), t)}`;
  const asked = t('polls.asked', { date: formatSavedDate(locale, poll.createdAt, new Date(now)) });
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${question}, ${line}, ${asked}`}
      onPress={() => {
        router.push({ pathname: '/poll/[id]', params: { id: poll.id } });
      }}
      style={styles.row}
      testID={`poll-row-${poll.id}`}
    >
      <View style={styles.rowText}>
        <Text style={styles.question}>{question}</Text>
        <Text style={styles.line}>{line}</Text>
        <Text style={styles.muted}>{asked}</Text>
      </View>
      <ChevronRight size={18} color={c.muted} />
    </Pressable>
  );
}

export default function PollsScreen(): React.JSX.Element {
  const c = useTheme();
  const styles = useStyles();
  const { t } = useI18n();
  const focused = useIsFocused();
  const [polls, setPolls] = useState<Poll[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!focused) return undefined;
    let active = true;
    listPolls().then(
      (list) => {
        if (!active) return;
        const at = Date.now();
        setNow(at);
        // A poll past its removal is only waiting for the daily cleanup.
        setPolls(list.filter((poll) => Date.parse(removalAt(poll)) > at));
        setFailed(false);
      },
      () => {
        if (active) setFailed(true);
      },
    );
    return () => {
      active = false;
    };
  }, [focused, attempt]);

  let body: React.ReactNode;
  if (polls === null && !failed) body = <ActivityIndicator color={c.accent} style={styles.loading} />;
  else if (polls === null) {
    body = (
      <View style={styles.failed}>
        <Text style={styles.error}>{t('polls.error')}</Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setAttempt((value) => value + 1);
          }}
          style={styles.retry}
        >
          <RotateCw size={14} color={c.accentText} />
          <Text style={styles.retryLabel}>{t('polls.retry')}</Text>
        </Pressable>
      </View>
    );
  } else if (polls.length === 0) body = <Text style={styles.empty}>{t('polls.empty')}</Text>;
  else body = polls.map((poll) => <PollRow key={poll.id} poll={poll} now={now} />);

  return (
    <Screen
      title={t('polls.title')}
      chrome="none"
      headerAccessory={<BackChevron label={t('polls.back')} onPress={leaveToCloset} />}
      cta={{
        primary: {
          label: t('polls.new'),
          tone: 'commit',
          icon: Plus,
          onPress: () => {
            router.push('/new-poll');
          },
        },
      }}
    >
      <View style={styles.list}>{body}</View>
    </Screen>
  );
}

const useStyles = makeStyles((c) =>
  StyleSheet.create({
    list: {
      gap: spacing.sm,
    },
    loading: {
      paddingVertical: spacing.lg,
    },
    empty: {
      color: c.muted,
      fontSize: fontSizes.body,
      lineHeight: 21,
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
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    retryLabel: {
      color: c.accentText,
      fontSize: fontSizes.body,
      fontWeight: '700',
    },
    row: {
      minHeight: layout.minHitTarget,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm + 4,
      borderRadius: radii.cell + 2,
      borderWidth: 1,
      borderColor: c.hairline,
      backgroundColor: c.surface,
    },
    rowText: {
      flex: 1,
      gap: 2,
    },
    question: {
      color: c.ink,
      fontSize: fontSizes.body,
      ...fonts.heading,
    },
    line: {
      color: c.accentText,
      fontSize: fontSizes.bodySmall,
      fontWeight: '700',
    },
    muted: {
      color: c.muted,
      fontSize: fontSizes.caption,
    },
  }),
);
