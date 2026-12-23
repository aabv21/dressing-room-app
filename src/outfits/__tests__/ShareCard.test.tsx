// The outfit's share image is a picture: it keeps the light palette whatever the phone's scheme.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { I18nProvider } from '../../i18n/I18nProvider';
import { garment } from '../../test/garmentFixture';
import { palettes } from '../../ui/theme';
import { ShareCard } from '../ShareCard';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: () => 'dark' }));

test('under a dark phone the card still renders with the light palette', async () => {
  const shirt = garment({ id: 'shirt', category: 'shirt' });
  await render(
    <I18nProvider>
      <ShareCard garments={[shirt]} thumbUrls={new Map()} score={82} onImageSettled={jest.fn()} />
    </I18nProvider>,
  );

  expect(StyleSheet.flatten(screen.getByTestId('share-card').props.style)).toMatchObject({ backgroundColor: palettes.light.thumbFill });
  expect(StyleSheet.flatten(screen.getByText('82').props.style)).toMatchObject({ color: palettes.light.accentText });
});
