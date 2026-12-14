import { act, render, screen, within } from '@testing-library/react-native';
import { Keyboard, Platform, StyleSheet, Text } from 'react-native';
import type { KeyboardEvent } from 'react-native';

import { Screen, ScreenTitle } from '../Screen';
import { fonts, spacing, textScale } from '../theme';

// A notch: 47 pt of status bar.
jest.mock('react-native-safe-area-context', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- jest.mock()'s factory can only reference globals (incl. `require`)
  const actual = (require('react-native-safe-area-context/jest/mock') as { default: Record<string, unknown> }).default;
  return { ...actual, useSafeAreaInsets: () => ({ top: 47, right: 0, bottom: 34, left: 0 }) };
});

const originalOs = Platform.OS;

afterEach(() => {
  Platform.OS = originalOs;
});

test.each([
  ['ios', 'interactive'],
  ['android', 'on-drag'],
] as const)('on %s the content scrolls clear of the keyboard and a drag dismisses it', async (os, dismissMode) => {
  Platform.OS = os;
  await render(
    <Screen title="Your body" chrome="none">
      <Text>Hips</Text>
    </Screen>,
  );

  const scroll = screen.getByTestId('screen-scroll');
  // iOS insets the scroll view by the keyboard, so the last fields can scroll above it; a number
  // pad has no return key, so dragging the content is how the keyboard goes away.
  expect(scroll.props.automaticallyAdjustKeyboardInsets).toBe(true);
  expect(scroll.props.keyboardDismissMode).toBe(dismissMode);
});

// The clock sits halfway down the status bar, so a fade across the bar's own height left scrolled text half
// visible behind it: the scrim is solid under the bar and fades out in the content's top padding.
test('a status-bar scrim, solid under the status bar and fading below it, sits above scrolled content', async () => {
  await render(
    <Screen title="Profile">
      <Text>Body</Text>
    </Screen>,
  );

  const scrim = screen.getByTestId('status-scrim');
  expect(StyleSheet.flatten(scrim.props.style)).toMatchObject({ position: 'absolute', top: 0, height: 47 + spacing.md });
  const [solid, solidEnd, clear] = scrim.props.colors as unknown[];
  expect(solidEnd).toBe(solid);
  expect(clear).not.toBe(solid);
  expect(scrim.props.locations).toEqual([0, 47 / (47 + spacing.md), 1]);
  expect(scrim.props.pointerEvents).toBe('none');
});

test('Screen with chrome none and a cta renders the backdrop', async () => {
  await render(
    <Screen title="Your body" chrome="none" cta={{ primary: { label: 'Next', tone: 'commit', onPress: jest.fn() } }}>
      <Text>Hips</Text>
    </Screen>,
  );
  expect(screen.getByTestId('cta-backdrop')).toBeOnTheScreen();

  await render(
    <Screen title="Today" cta={{ primary: { label: 'Wear', tone: 'commit', onPress: jest.fn() } }}>
      <Text>Outfit</Text>
    </Screen>,
  );
  expect(screen.queryByTestId('cta-backdrop')).toBeNull();
});

test('the title shows as written, in the brand display face, and reads as a header', async () => {
  await render(
    <Screen title="Your body" chrome="none">
      <Text>Hips</Text>
    </Screen>,
  );
  const title = screen.getByRole('header', { name: 'Your body' });
  expect(title).toHaveTextContent('Your body', { exact: true });
  expect(screen.queryByText('YOUR BODY')).toBeNull();
  expect(StyleSheet.flatten(title.props.style)).toMatchObject(fonts.display);
});

test('the hero title keeps its line break and the display face, capped for large text', async () => {
  await render(<ScreenTitle title={'Dress\nwithout doubt'} variant="hero" />);
  const title = screen.getByRole('header', { name: 'Dress\nwithout doubt' });
  expect(title).toHaveTextContent('Dress\nwithout doubt', { exact: true });
  expect(StyleSheet.flatten(title.props.style)).toMatchObject(fonts.display);
  expect(title).toHaveProp('maxFontSizeMultiplier', textScale.hero);
});

// Beside a back chevron or an accessory, a long title wraps instead of pushing them off the row.
test('the title shrinks in a row, so a long one wraps', async () => {
  await render(<ScreenTitle title="Pregúntale a tu estilista" />);
  expect(StyleSheet.flatten(screen.getByRole('header').props.style)).toMatchObject({ flexShrink: 1 });
});

// Android draws edge to edge, so only the keyboard-avoiding view shrinks for the keyboard: an anchored
// button outside it stays at the bottom of the screen, under the keyboard. Riding above it is opt-in.
const KEYBOARD_EVENT: KeyboardEvent = { endCoordinates: { screenX: 0, screenY: 500, width: 400, height: 300 }, duration: 0, easing: 'keyboard' };

function goButton(): { primary: { label: string; tone: 'commit'; onPress: () => void } } {
  return { primary: { label: 'Go', tone: 'commit', onPress: jest.fn() } };
}

test('on Android a chrome-none screen keeps develop\'s layout unless it opts in: the button stays outside the avoiding view', async () => {
  Platform.OS = 'android';
  await render(
    <Screen title="Your body" chrome="none" cta={goButton()}>
      <Text>Shoe size</Text>
    </Screen>,
  );

  expect(within(screen.getByTestId('screen-keyboard-avoider')).queryByRole('button', { name: 'Go' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Go' })).toBeOnTheScreen();
});

test('opted in, on Android the button and its backdrop ride inside the keyboard-avoiding view', async () => {
  Platform.OS = 'android';
  await render(
    <Screen title="Sign in" chrome="none" ctaAboveKeyboard cta={goButton()}>
      <Text>Email</Text>
    </Screen>,
  );

  const avoider = screen.getByTestId('screen-keyboard-avoider');
  expect(within(avoider).getByRole('button', { name: 'Go' })).toBeOnTheScreen();
  expect(within(avoider).getByTestId('cta-backdrop')).toBeOnTheScreen();
});

test.each([
  ['ios', 'none'],
  ['android', 'tabs'],
] as const)('opted in on %s with chrome %s, the button stays outside it', async (os, chrome) => {
  Platform.OS = os;
  await render(
    <Screen title="Today" chrome={chrome} ctaAboveKeyboard cta={goButton()}>
      <Text>Outfit</Text>
    </Screen>,
  );

  expect(within(screen.getByTestId('screen-keyboard-avoider')).queryByRole('button', { name: 'Go' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Go' })).toBeOnTheScreen();
});

// Android scrolls a focused field only to the scroll view's bottom edge: with the button riding above the
// keyboard, that edge has to end above the button, or the field lands behind it.
test('opted in, while the Android keyboard is up the scroll view ends above the button', async () => {
  Platform.OS = 'android';
  const handlers = new Map<string, ((event: KeyboardEvent) => unknown)[]>();
  const listen = jest.spyOn(Keyboard, 'addListener').mockImplementation((event, handler) => {
    handlers.set(event, [...(handlers.get(event) ?? []), handler]);
    return { remove: jest.fn() };
  });
  try {
    await render(
      <Screen title="Sign in" chrome="none" ctaAboveKeyboard cta={goButton()}>
        <Text>Password</Text>
      </Screen>,
    );
    const scroll = (): ReturnType<typeof screen.getByTestId> => screen.getByTestId('screen-scroll');
    const contentBottom = (StyleSheet.flatten(scroll().props.contentContainerStyle) as { paddingBottom: number }).paddingBottom;
    expect((StyleSheet.flatten(scroll().props.style) as { marginBottom?: number }).marginBottom ?? 0).toBe(0);

    await act(async () => {
      for (const handler of handlers.get('keyboardDidShow') ?? []) handler(KEYBOARD_EVENT);
      await Promise.resolve();
    });
    expect((StyleSheet.flatten(scroll().props.style) as { marginBottom?: number }).marginBottom).toBe(contentBottom);

    await act(async () => {
      for (const handler of handlers.get('keyboardDidHide') ?? []) handler(KEYBOARD_EVENT);
      await Promise.resolve();
    });
    expect((StyleSheet.flatten(scroll().props.style) as { marginBottom?: number }).marginBottom ?? 0).toBe(0);
  } finally {
    listen.mockRestore();
  }
});
