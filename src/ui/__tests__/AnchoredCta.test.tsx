import { fireEvent, render, screen } from '@testing-library/react-native';
import { Check, Shuffle } from 'lucide-react-native';
import { Platform, processColor, StyleSheet, Text } from 'react-native';

import { AnchoredCta } from '../AnchoredCta';
import { fonts, palettes } from '../theme';

test('renders primary and secondary as accessible buttons and fires presses', async () => {
  const wear = jest.fn();
  const another = jest.fn();
  await render(
    <AnchoredCta
      primary={{ label: 'Me lo pongo', tone: 'commit', icon: Check, onPress: wear }}
      secondary={{ label: 'Otro', tone: 'ghost', icon: Shuffle, onPress: another }}
    />,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Me lo pongo' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Otro' }));
  expect(wear).toHaveBeenCalledTimes(1);
  expect(another).toHaveBeenCalledTimes(1);
});

test('a disabled action exposes disabled state and ignores presses', async () => {
  const onPress = jest.fn();
  await render(<AnchoredCta primary={{ label: '¿Cómo se ve?', tone: 'ai', onPress, disabled: true }} />);
  const button = screen.getByRole('button', { name: '¿Cómo se ve?' });
  expect(button).toBeDisabled();
  await fireEvent.press(button);
  expect(onPress).not.toHaveBeenCalled();
});

test('button labels grow with the text size up to a cap, so the anchored zone never covers the content', async () => {
  await render(
    <AnchoredCta
      primary={{ label: 'Me lo pongo', tone: 'commit', onPress: jest.fn() }}
      secondary={{ label: 'Otro', tone: 'ghost', onPress: jest.fn() }}
    />,
  );
  expect(screen.getByText('Me lo pongo')).toHaveProp('maxFontSizeMultiplier', 1.5);
  expect(screen.getByText('Otro')).toHaveProp('maxFontSizeMultiplier', 1.5);
});

test('the fade behind the buttons is lavender by default and near-black over a dark screen', async () => {
  const onPress = jest.fn();
  await render(<AnchoredCta primary={{ label: 'Done', tone: 'ai', onPress }} />);
  expect(screen.getByTestId('cta-fade').props.colors).toEqual(['rgba(235,227,255,0)', '#ebe3ff'].map((c) => processColor(c)));

  await render(<AnchoredCta primary={{ label: 'Done', tone: 'ai', onPress }} surface="dark" />);
  expect(screen.getByTestId('cta-fade').props.colors).toEqual(['rgba(14,13,18,0)', '#0e0d12'].map((c) => processColor(c)));
});

test('the opaque CTA zone absorbs taps: a touch guard covers the solid part of the fade', async () => {
  const onPress = jest.fn();
  await render(<AnchoredCta primary={{ label: 'Done', tone: 'ai', onPress }} />);
  const guard = screen.getByTestId('cta-touch-guard');
  expect(guard.props.pointerEvents).toBeUndefined();
  expect(StyleSheet.flatten(guard.props.style)).toMatchObject({ position: 'absolute', top: '45%', bottom: 0 });

  await render(<AnchoredCta primary={{ label: 'Done', tone: 'ai', onPress }} surface="dark" />);
  expect(StyleSheet.flatten(screen.getByTestId('cta-touch-guard').props.style)).toMatchObject({ top: '40%' });
});

test('the notice slot shows its content above the buttons', async () => {
  await render(
    <AnchoredCta primary={{ label: 'Save', tone: 'commit', onPress: jest.fn() }} notice={<Text>Couldn't save.</Text>} />,
  );
  expect(screen.getByText("Couldn't save.")).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Save' })).toBeOnTheScreen();
});

test('a commit press is a light haptic and still runs the action; a ghost press is a selection tick', async () => {
  const Haptics = jest.requireMock<typeof import('expo-haptics')>('expo-haptics');
  jest.mocked(Haptics.impactAsync).mockClear();
  jest.mocked(Haptics.selectionAsync).mockClear();
  const wear = jest.fn();
  await render(
    <AnchoredCta
      primary={{ label: 'Me lo pongo', tone: 'commit', onPress: wear }}
      secondary={{ label: 'Otro', tone: 'ghost', onPress: jest.fn() }}
    />,
  );
  await fireEvent.press(screen.getByRole('button', { name: 'Me lo pongo' }));
  expect(Haptics.impactAsync).toHaveBeenCalledTimes(1);
  expect(wear).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Otro' }));
  expect(Haptics.selectionAsync).toHaveBeenCalledTimes(1);
});

test('the AI gradient button draws its Android ripple above the gradient, which would hide it', async () => {
  const os = Platform.OS;
  Platform.OS = 'android';
  try {
    await render(<AnchoredCta primary={{ label: '¿Cómo se ve?', tone: 'ai', onPress: jest.fn() }} />);

    const button = screen.getByRole('button', { name: '¿Cómo se ve?' });
    expect(button.props.nativeForegroundAndroid).toEqual(expect.objectContaining({ type: 'RippleAndroid' }));
    expect(button.props.nativeBackgroundAndroid).toBeUndefined();
  } finally {
    Platform.OS = os;
  }
});

// The brand face runs wider than the system one, so a Spanish label wraps more often: it stays centered.
test('both labels take the brand button face, centered when they wrap', async () => {
  await render(
    <AnchoredCta
      primary={{ label: 'Me lo pongo', tone: 'commit', onPress: jest.fn() }}
      secondary={{ label: 'Otro', tone: 'ghost', onPress: jest.fn() }}
    />,
  );
  expect(StyleSheet.flatten(screen.getByText('Me lo pongo').props.style)).toMatchObject({ ...fonts.button, textAlign: 'center' });
  expect(StyleSheet.flatten(screen.getByText('Otro').props.style)).toMatchObject({ ...fonts.button, textAlign: 'center' });
});

// Content scrolled under the zone shows through a translucent button (a disabled one, or the ghost's glass)
// where the fade isn't solid yet, so each button sits on the screen's own last stop.
test.each([
  ['light', undefined, palettes.light.gradients.background[2]],
  ['dark', 'dark', palettes.light.night],
] as const)('each button sits on an opaque underlay of the %s surface', async (_name, surface, underlay) => {
  await render(
    <AnchoredCta
      {...(surface === undefined ? {} : { surface })}
      primary={{ label: 'Save', tone: 'commit', onPress: jest.fn(), disabled: true }}
      secondary={{ label: 'Replace', tone: 'ghost', onPress: jest.fn() }}
    />,
  );

  const underlays = screen.getAllByTestId('cta-underlay');
  expect(underlays).toHaveLength(2);
  for (const view of underlays) expect(StyleSheet.flatten(view.props.style)).toMatchObject({ backgroundColor: underlay });
});
