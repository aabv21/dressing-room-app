// The field's native parts follow the scheme: the placeholder, and on iOS the keyboard.
import { render, screen } from '@testing-library/react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { TextField } from '../TextField';
import { palettes } from '../theme';

const mockScheme = jest.fn<'light' | 'dark', []>(() => 'light');
jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => mockScheme() }));

test.each(['light', 'dark'] as const)('in %s, the placeholder and the keyboard take the scheme', async (scheme) => {
  mockScheme.mockReturnValue(scheme);

  await render(
    <I18nProvider>
      <TextField label="City" value="" onChangeText={jest.fn()} />
    </I18nProvider>,
  );

  const input = screen.getByPlaceholderText('City');
  expect(input).toHaveProp('placeholderTextColor', (scheme === 'dark' ? palettes.dark : palettes.light).muted);
  expect(input).toHaveProp('keyboardAppearance', scheme);
});
