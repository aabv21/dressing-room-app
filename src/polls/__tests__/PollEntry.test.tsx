// The Saved segment's way into polls: only while the owner's polls flag is on, and asking needs 2 saved outfits.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import { fetchPublicAppConfig } from '../../lib/publicAppConfig';
import { PollEntry } from '../PollEntry';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- see src/test/publicAppConfigMock.ts
jest.mock('../../lib/publicAppConfig', () => require('../../test/publicAppConfigMock'));
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const ON = { captchaSiteKey: null, appleWebSignIn: false, studioPhoto: false, tryOn: false, connector: false, household: false, polls: true };

beforeEach(() => {
  jest.mocked(router.push).mockClear();
});

test('shows nothing while polls are off', async () => {
  await render(<PollEntry savedCount={3} />);
  expect(screen.queryByTestId('poll-entry')).toBeNull();
});

test('with polls on, asks friends and lists the polls', async () => {
  jest.mocked(fetchPublicAppConfig).mockResolvedValueOnce(ON);
  await render(<PollEntry savedCount={3} />);
  expect(await screen.findByText('Which one should I wear?')).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Ask friends' }));
  expect(router.push).toHaveBeenCalledWith('/new-poll');
  await fireEvent.press(screen.getByRole('button', { name: 'Your polls' }));
  expect(router.push).toHaveBeenLastCalledWith('/polls');
});

test('asking waits for 2 saved outfits, and says so', async () => {
  jest.mocked(fetchPublicAppConfig).mockResolvedValueOnce(ON);
  await render(<PollEntry savedCount={1} />);
  expect(await screen.findByText('Save at least 2 outfits to ask.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Ask friends' })).toBeDisabled();
});
