// A missing photo keeps its square with a shirt icon, which has to show on the tile in either scheme.
import { render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { contrast } from '../../test/contrast';
import { garment } from '../../test/garmentFixture';
import { palettes } from '../../ui/theme';
import { SchemeOverride } from '../../ui/useTheme';
import { RecapPhoto } from '../RecapPhoto';

test.each(['light', 'dark'] as const)('in %s, the placeholder icon holds 3:1 on its tile', async (scheme) => {
  const shirt = garment({ id: 'shirt', category: 'shirt' });
  await render(
    <SchemeOverride scheme={scheme}>
      <RecapPhoto garment={shirt} uri={undefined} size={64} />
    </SchemeOverride>,
  );

  const tile = StyleSheet.flatten(screen.getByTestId('recap-photo-shirt').props.style) as { backgroundColor: string };
  const icon = screen.getByTestId('recap-placeholder-shirt', { includeHiddenElements: true }).props as { stroke: string };
  expect(contrast(icon.stroke, tile.backgroundColor)).toBeGreaterThanOrEqual(3);
  expect(tile.backgroundColor).toBe((scheme === 'dark' ? palettes.dark : palettes.light).thumbFill);
});
