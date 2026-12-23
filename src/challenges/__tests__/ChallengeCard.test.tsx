import { render, screen } from '@testing-library/react-native';

import { SchemeOverride } from '../../ui/useTheme';
import { palettes } from '../../ui/theme';
import { ChallengeCard } from '../ChallengeCard';
import type { Challenge } from '../challengeKinds';

const RUNNING: Challenge = {
  id: 'c-1',
  kind: 'rewear_forgotten',
  target: 5,
  startsOn: '2026-12-14',
  endsOn: '2026-12-31',
  pausedAt: null,
  completedAt: null,
  endedAt: null,
};

test('running: the kind, the goal, the progress and the days left', async () => {
  await render(<ChallengeCard challenge={RUNNING} state="running" done={2} today="2026-12-30" />);

  expect(screen.getByText("Wear 5 pieces you haven't worn in 3 months")).toBeOnTheScreen();
  expect(screen.getByText('Forgotten pieces')).toBeOnTheScreen();
  expect(screen.queryByText("Wear pieces you haven't worn in 3 months.")).toBeNull();
  expect(screen.getByText('2 of 5 pieces')).toBeOnTheScreen();
  expect(screen.getByText('2 days left · until Thu, Dec 31')).toBeOnTheScreen();
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ min: 0, max: 5, now: 2, text: '2 of 5 pieces' });
});

test('on its last day it says so', async () => {
  await render(<ChallengeCard challenge={RUNNING} state="running" done={2} today="2026-12-31" />);
  expect(screen.getByText('Last day')).toBeOnTheScreen();
});

test('scheduled, paused, completed and wrapped up each say where it stands, calmly', async () => {
  const view = await render(<ChallengeCard challenge={{ ...RUNNING, startsOn: '2026-12-16' }} state="scheduled" done={0} today="2026-12-14" />);
  expect(screen.getByText('Starts Wed, Dec 16 · until Thu, Dec 31')).toBeOnTheScreen();

  await view.rerender(<ChallengeCard challenge={RUNNING} state="paused" done={1} today="2026-12-20" />);
  expect(screen.getByText('Paused. The days it rests are added back when you resume.')).toBeOnTheScreen();

  await view.rerender(<ChallengeCard challenge={RUNNING} state="completed" done={5} today="2026-12-20" />);
  expect(screen.getByText('You did it. Nicely done.')).toBeOnTheScreen();

  await view.rerender(<ChallengeCard challenge={RUNNING} state="ended" done={3} today="2027-01-02" />);
  expect(screen.getByText('Wrapped up: 3 of 5 pieces. Each step counted.')).toBeOnTheScreen();
});

test('progress past the target reads as the target, and a completed one as full', async () => {
  const view = await render(<ChallengeCard challenge={RUNNING} state="paused" done={7} today="2026-12-20" />);
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ now: 5, text: '5 of 5 pieces' });

  await view.rerender(<ChallengeCard challenge={RUNNING} state="completed" done={4} today="2026-12-20" />);
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ now: 5, text: '5 of 5 pieces' });
});

test('closet share reads in percent', async () => {
  await render(<ChallengeCard challenge={{ ...RUNNING, kind: 'closet_share', target: 40 }} state="running" done={25} today="2026-12-20" />);
  expect(screen.getByText('Wear 40% of your closet')).toBeOnTheScreen();
  expect(screen.getByText('25% of 40%')).toBeOnTheScreen();
});

test("a wrapped-up challenge whose outfits haven't loaded says so without a count", async () => {
  await render(<ChallengeCard challenge={RUNNING} state="ended" done={null} today="2027-01-02" />);
  expect(screen.getByText('This challenge has wrapped up.')).toBeOnTheScreen();
  expect(screen.queryByText(/0 of 5/)).toBeNull();
});

test('the state line is a polite live region, so TalkBack hears a pause or a completion', async () => {
  await render(<ChallengeCard challenge={RUNNING} state="running" done={2} today="2026-12-20" />);
  expect(screen.getByText('12 days left · until Thu, Dec 31')).toHaveProp('accessibilityLiveRegion', 'polite');
});

test("before the outfits load, the bar is empty and says why", async () => {
  await render(<ChallengeCard challenge={RUNNING} state="running" done={null} today="2026-12-20" />);
  expect(screen.getByRole('progressbar')).toHaveAccessibilityValue({ now: 0, text: 'Your progress shows once your outfits load.' });
});

test('the fill is accentText on the track, in either scheme', async () => {
  for (const [scheme, palette] of [
    ['light', palettes.light],
    ['dark', palettes.dark],
  ] as const) {
    const view = await render(
      <SchemeOverride scheme={scheme}>
        <ChallengeCard challenge={RUNNING} state="running" done={2} today="2026-12-20" />
      </SchemeOverride>,
    );
    expect(screen.getByRole('progressbar')).toHaveStyle({ backgroundColor: palette.track });
    expect(screen.getByTestId('challenge-fill')).toHaveStyle({ backgroundColor: palette.accentText, width: '40%' });
    await view.unmount();
  }
});
