import { fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, StyleSheet } from 'react-native';

// iOS draws Apple's own native button; under Jest it stands in as a plain pressable with the same name.
jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationButton: (props: { onPress: () => void }) => {
    const { Pressable, Text } = jest.requireActual<typeof import('react-native')>('react-native');
    return (
      <Pressable accessibilityRole="button" accessibilityLabel="Continue with Apple" testID="native-apple-button" onPress={props.onPress}>
        <Text>Continue with Apple</Text>
      </Pressable>
    );
  },
  AppleAuthenticationButtonType: { CONTINUE: 1 },
  AppleAuthenticationButtonStyle: { BLACK: 2 },
}));

import { I18nProvider } from '../../i18n/I18nProvider';
import { kvRemove, kvSet } from '../../lib/kv';
import { SocialButton } from '../SocialButton';
import { palettes, fonts, fontSizes, layout } from '../theme';

const ORIGINAL_OS = Platform.OS;

afterEach(() => {
  Platform.OS = ORIGINAL_OS;
  kvRemove('locale-preference');
});

async function renderApple(onPress: () => void = jest.fn(), disabled = false): Promise<void> {
  await render(
    <I18nProvider>
      <SocialButton provider="apple" onPress={onPress} disabled={disabled} />
    </I18nProvider>,
  );
}

describe('the Apple button on Android', () => {
  beforeEach(() => {
    Platform.OS = 'android';
  });

  test("is Apple's black style: the logo and Apple's title in the button face, white on black, a full 48 pt pill", async () => {
    await renderApple();

    const button = screen.getByRole('button', { name: 'Continue with Apple' });
    expect(screen.queryByTestId('native-apple-button')).toBeNull();
    expect(StyleSheet.flatten(button.props.style)).toMatchObject({ backgroundColor: palettes.light.appleFill, minHeight: layout.ctaHeight });
    expect(layout.ctaHeight).toBeGreaterThanOrEqual(layout.minHitTarget);
    // Decorative: hidden from screen readers, which read the label.
    expect(screen.queryByTestId('apple-logo')).toBeNull();
    expect(screen.getByTestId('apple-logo', { includeHiddenElements: true })).toBeTruthy();
    expect(StyleSheet.flatten(screen.getByText('Continue with Apple').props.style)).toMatchObject({
      ...fonts.button,
      fontSize: fontSizes.appleTitle,
      color: palettes.light.onAppleFill,
    });
  });

  test('speaks Spanish when the app does', async () => {
    kvSet('locale-preference', 'es');
    await renderApple();

    expect(screen.getByRole('button', { name: 'Continuar con Apple' })).toBeTruthy();
  });

  test('calls onPress', async () => {
    const onPress = jest.fn();
    await renderApple(onPress);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue with Apple' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  test('does nothing while disabled, and says so', async () => {
    const blocked = jest.fn();
    await renderApple(blocked, true);
    const button = screen.getByRole('button', { name: 'Continue with Apple' });
    expect(button.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(button);
    expect(blocked).not.toHaveBeenCalled();
  });
});

test("iOS keeps Apple's native button", async () => {
  Platform.OS = 'ios';
  await renderApple();

  expect(screen.getByTestId('native-apple-button')).toBeTruthy();
  expect(screen.queryByTestId('apple-logo', { includeHiddenElements: true })).toBeNull();
});
