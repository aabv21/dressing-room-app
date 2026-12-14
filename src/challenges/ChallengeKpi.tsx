// Stats' fourth tile: the challenge's progress, from the same year of wears Stats reads, opening the
// challenge screen (docs/app.md#challenges-srcchallenges).
import { router } from 'expo-router';

import type { Garment } from '../closet/garmentRepository';
import { pluralKey, useI18n } from '../i18n';
import { formatPlanDay } from '../planner/planCache';
import type { WearWithItems } from '../stats/wearsRepository';
import { KpiTile } from '../ui/charts/KpiTile';
import { daysLeft } from './challengeRules';
import { useChallenge, useChallengeStatus } from './useChallenge';

const open = (): void => {
  router.push('/challenge');
};

export function ChallengeKpi({
  enabled,
  garments,
  wears,
  today,
}: {
  enabled: boolean;
  garments: readonly Garment[];
  wears: readonly WearWithItems[];
  today: string;
}): React.JSX.Element {
  const { t, locale } = useI18n();
  const { challenge, loaded, failed, reloads } = useChallenge({ enabled });
  // A blur and a focus, or a reload, retry a completion that failed.
  const { shown, state, done } = useChallengeStatus(challenge, garments, wears, today, enabled ? reloads : -1);

  if (shown === null || state === null || done === null) {
    const waiting = !loaded && !failed;
    return (
      <KpiTile
        value="—"
        label={t(waiting ? 'stats.kpi.challenge.loading' : 'stats.kpi.challenge.none')}
        accessibilityLabel={t(waiting ? 'stats.kpi.challenge.loading' : 'stats.kpi.challenge.noneA11y')}
        onPress={open}
        testID="challenge-tile"
      />
    );
  }

  // A completed challenge reads as its target even if a piece has left since.
  const reached = state === 'completed' ? shown.target : Math.min(done, shown.target);
  const percent = shown.kind === 'closet_share';
  const value = percent ? `${String(reached)}%/${String(shown.target)}%` : `${String(reached)}/${String(shown.target)}`;
  let label: string;
  switch (state) {
    case 'running': {
      const left = daysLeft(shown, today);
      label = t(pluralKey('stats.kpi.challenge.running', left), { count: left });
      break;
    }
    case 'scheduled':
      label = t('stats.kpi.challenge.scheduled', { date: formatPlanDay(locale, shown.startsOn) });
      break;
    case 'paused':
      label = t('stats.kpi.challenge.paused');
      break;
    case 'completed':
      label = t('stats.kpi.challenge.completed');
      break;
    case 'ended':
      label = t('stats.kpi.challenge.ended');
      break;
  }
  const of = t(percent ? 'stats.kpi.challenge.ofPercent' : 'stats.kpi.challenge.of', { done: reached, target: shown.target });
  return <KpiTile value={value} label={label} accessibilityLabel={`${of}, ${label}`} onPress={open} liveLabel testID="challenge-tile" />;
}
