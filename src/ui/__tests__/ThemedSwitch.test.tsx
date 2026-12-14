// The app's switches take its colors in both schemes, never Android's own teal thumb.
import { render, screen } from '@testing-library/react-native';

import { palettes } from '../theme';
import { ThemedSwitch } from '../ThemedSwitch';
import { SchemeOverride } from '../useTheme';

test.each(['light', 'dark'] as const)('in %s: a violet track when on, a track that holds 3:1 on the card when off, a white thumb', async (scheme) => {
  const c = scheme === 'dark' ? palettes.dark : palettes.light;

  await render(
    <SchemeOverride scheme={scheme}>
      <ThemedSwitch value onValueChange={jest.fn()} testID="switch" />
    </SchemeOverride>,
  );

  // React Native's Switch hands its colors to the native view as these props (iOS under Jest).
  const toggle = screen.getByTestId('switch');
  expect(toggle).toHaveProp('onTintColor', c.accent);
  expect(toggle).toHaveProp('tintColor', c.switchOff);
  expect(toggle).toHaveProp('thumbTintColor', c.onFill);
});
