// The color palette screen: the quiz, the optional selfie's suggestions, saving the season and the result.
// Rendered directly with `useAuth()`, the profile write, the selfie hand-off and the native check mocked.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../auth/AuthProvider', () => require('../test/authMock'));
jest.mock('../profile/profileRepository', () => ({ saveProfile: jest.fn() }));
jest.mock('../palette/selfieSession', () => ({ openSelfie: jest.fn() }));
let mockCanSample = true;
jest.mock('../palette/colorSampling', () => ({ canSampleColors: () => mockCanSample }));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), canGoBack: () => true, replace: jest.fn() } }));

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';

import PaletteScreen from '../app/palette';
import { openSelfie } from '../palette/selfieSession';
import { saveProfile } from '../profile/profileRepository';
import { currentAuth, resetAuth } from '../test/authMock';

const mockedSave = jest.mocked(saveProfile);
const mockedOpenSelfie = jest.mocked(openSelfie);

const QUESTION = {
  veins: 'In daylight, the veins on your inner wrist look mostly…',
  jewelry: 'Which metal looks better next to your skin?',
  hair: 'Your natural hair color, or what it was',
  eyes: 'Your eye color',
  contrast: 'How much do your hair, skin and eyes stand out from each other?',
} as const;

const answer = (question: string, label: string) => within(screen.getByLabelText(question)).getByRole('radio', { name: label });

/** Dark brown hair and eyes, green veins, gold, some contrast: deep autumn. */
async function answerDeepAutumn(): Promise<void> {
  await fireEvent.press(answer(QUESTION.veins, 'Green or olive'));
  await fireEvent.press(answer(QUESTION.jewelry, 'Gold'));
  await fireEvent.press(answer(QUESTION.hair, 'Dark brown'));
  await fireEvent.press(answer(QUESTION.eyes, 'Dark brown or black'));
  await fireEvent.press(answer(QUESTION.contrast, 'Somewhat'));
}

const seeButton = () => screen.getByRole('button', { name: 'See your palette' });

beforeEach(() => {
  jest.clearAllMocks();
  mockCanSample = true;
  resetAuth();
  mockedSave.mockResolvedValue({ ok: true });
});

describe('the quiz', () => {
  test('without a season: the intro, the convention line, the selfie entry and five questions', async () => {
    await render(<PaletteScreen />);

    expect(screen.getByRole('header', { name: 'Your color palette' })).toBeOnTheScreen();
    expect(screen.getByText(/a style convention, not science/)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Start from a selfie' })).toBeOnTheScreen();
    for (const question of Object.values(QUESTION)) expect(screen.getByLabelText(question)).toHaveProp('accessibilityRole', 'radiogroup');
    expect(seeButton()).toBeDisabled();
  });

  test('the selfie button is said once: its explanation is the visible line under it, not a repeated hint', async () => {
    await render(<PaletteScreen />);
    const button = screen.getByRole('button', { name: 'Start from a selfie' });
    expect(button.props.accessibilityHint).toBeUndefined();
    expect(screen.getByText(/It suggests answers for you to check/)).toBeOnTheScreen();
  });

  test('See your palette waits for all five answers', async () => {
    await render(<PaletteScreen />);
    await fireEvent.press(answer(QUESTION.veins, 'Green or olive'));
    await fireEvent.press(answer(QUESTION.jewelry, 'Gold'));
    await fireEvent.press(answer(QUESTION.hair, 'Dark brown'));
    await fireEvent.press(answer(QUESTION.eyes, 'Dark brown or black'));
    expect(seeButton()).toBeDisabled();
    await fireEvent.press(answer(QUESTION.contrast, 'Somewhat'));
    expect(seeButton()).toBeEnabled();
  });

  test('an old build without the native sampling offers the quiz alone', async () => {
    mockCanSample = false;
    await render(<PaletteScreen />);
    expect(screen.queryByRole('button', { name: 'Start from a selfie' })).toBeNull();
    expect(screen.getByLabelText(QUESTION.veins)).toBeOnTheScreen();
  });
});

describe('saving', () => {
  test('saves only the season, then shows it with its 12 named colors', async () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await render(<PaletteScreen />);
    await answerDeepAutumn();
    await fireEvent.press(seeButton());

    await waitFor(() => {
      expect(screen.getByText('Deep autumn')).toBeOnTheScreen();
    });
    expect(mockedSave).toHaveBeenCalledWith('user-1', { color_season: 'deep_autumn' });
    expect(currentAuth().replaceProfileLocal).toHaveBeenCalledWith({ color_season: 'deep_autumn' });
    expect(announce).toHaveBeenCalledWith('Your palette: Deep autumn');
    const swatches = screen.getAllByTestId('palette-swatch');
    expect(swatches).toHaveLength(12);
    expect(swatches[0]?.props.accessibilityLabel).toBe('Espresso');
    expect(screen.getByText('Forest green')).toBeOnTheScreen();
    expect(screen.getByText(/a style convention, not science/)).toBeOnTheScreen();
  });

  test('a failed save keeps the answers and says why', async () => {
    mockedSave.mockResolvedValue({ ok: false, error: 'profile.error.network' });
    await render(<PaletteScreen />);
    await answerDeepAutumn();
    await fireEvent.press(seeButton());

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(answer(QUESTION.veins, 'Green or olive')).toBeChecked();
    expect(seeButton()).toBeEnabled();
    expect(currentAuth().replaceProfileLocal).not.toHaveBeenCalled();
  });
});

describe('a saved season', () => {
  beforeEach(() => {
    resetAuth({ profile: { color_season: 'cool_summer' } });
  });

  test('opens on the result, with Retake and Clear', async () => {
    await render(<PaletteScreen />);
    expect(screen.getByText('Cool summer')).toBeOnTheScreen();
    expect(screen.getAllByTestId('palette-swatch')).toHaveLength(12);
    expect(screen.getByRole('button', { name: 'Retake the quiz' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Clear' })).toBeOnTheScreen();
  });

  test('Retake opens an empty quiz and keeps the season until a new one is saved', async () => {
    await render(<PaletteScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Retake the quiz' }));
    expect(answer(QUESTION.veins, 'Green or olive')).not.toBeChecked();
    expect(seeButton()).toBeDisabled();
    expect(mockedSave).not.toHaveBeenCalled();
  });

  test('Clear asks first, then saves no season and shows the quiz', async () => {
    const alert = jest.spyOn(Alert, 'alert');
    await render(<PaletteScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));

    expect(alert).toHaveBeenCalledWith('Clear your palette?', expect.any(String), expect.any(Array));
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    expect(mockedSave).not.toHaveBeenCalled();
    buttons.find((button) => button.style === 'destructive')?.onPress?.();

    await waitFor(() => {
      expect(mockedSave).toHaveBeenCalledWith('user-1', { color_season: null });
    });
    expect(await screen.findByLabelText(QUESTION.veins)).toBeOnTheScreen();
    expect(currentAuth().replaceProfileLocal).toHaveBeenCalledWith({ color_season: null });
  });
});

describe('a failed clear', () => {
  test('keeps the result, says why, and leaves the shared profile alone', async () => {
    resetAuth({ profile: { color_season: 'cool_summer' } });
    mockedSave.mockResolvedValue({ ok: false, error: 'profile.error.network' });
    const alert = jest.spyOn(Alert, 'alert');
    await render(<PaletteScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear' }));
    const buttons = alert.mock.calls[0]?.[2] as AlertButton[];
    buttons.find((button) => button.style === 'destructive')?.onPress?.();

    expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
    expect(mockedSave).toHaveBeenCalledWith('user-1', { color_season: null });
    expect(screen.getByText('Cool summer')).toBeOnTheScreen();
    expect(screen.getAllByTestId('palette-swatch')).toHaveLength(12);
    expect(currentAuth().replaceProfileLocal).not.toHaveBeenCalled();
  });
});

describe('the selfie', () => {
  test('its suggestions prefill the answers, each marked; changing one drops its mark', async () => {
    mockedOpenSelfie.mockResolvedValue({ veins: 'blue', jewelry: 'silver', hair: 'black' });
    await render(<PaletteScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Start from a selfie' }));

    expect(await screen.findByText('Your selfie suggested some answers. Check each one.')).toBeOnTheScreen();
    expect(answer(QUESTION.veins, 'Blue or purple')).toBeChecked();
    expect(answer(QUESTION.hair, 'Black')).toBeChecked();
    expect(screen.getAllByText('Suggested from your selfie')).toHaveLength(3);

    await fireEvent.press(answer(QUESTION.veins, 'Green or olive'));
    expect(screen.getAllByText('Suggested from your selfie')).toHaveLength(2);
  });

  test('a selfie fills only the questions still open: an answer already picked stays, unmarked', async () => {
    mockedOpenSelfie.mockResolvedValue({ veins: 'green', jewelry: 'gold', hair: 'black' });
    await render(<PaletteScreen />);
    await fireEvent.press(answer(QUESTION.veins, 'Blue or purple'));
    await fireEvent.press(screen.getByRole('button', { name: 'Start from a selfie' }));

    expect(await screen.findByText('Your selfie suggested some answers. Check each one.')).toBeOnTheScreen();
    expect(answer(QUESTION.veins, 'Blue or purple')).toBeChecked();
    expect(answer(QUESTION.veins, 'Green or olive')).not.toBeChecked();
    expect(answer(QUESTION.jewelry, 'Gold')).toBeChecked();
    expect(screen.getAllByText('Suggested from your selfie')).toHaveLength(2);
  });

  test('a selfie whose suggestions were all answered already says the answers stay', async () => {
    mockedOpenSelfie.mockResolvedValue({ veins: 'green' });
    await render(<PaletteScreen />);
    await fireEvent.press(answer(QUESTION.veins, 'Blue or purple'));
    await fireEvent.press(screen.getByRole('button', { name: 'Start from a selfie' }));

    expect(await screen.findByText(/already answered what your selfie could suggest/)).toBeOnTheScreen();
    expect(answer(QUESTION.veins, 'Blue or purple')).toBeChecked();
    expect(screen.queryByText('Suggested from your selfie')).toBeNull();
  });

  test('a selfie that suggested nothing says so, and a closed camera changes nothing', async () => {
    mockedOpenSelfie.mockResolvedValueOnce({}).mockResolvedValueOnce(null);
    await render(<PaletteScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Start from a selfie' }));
    expect(await screen.findByText(/didn't suggest any answer/)).toBeOnTheScreen();

    await fireEvent.press(screen.getByRole('button', { name: 'Start from a selfie' }));
    expect(screen.queryByText('Suggested from your selfie')).toBeNull();
    expect(seeButton()).toBeDisabled();
  });
});
