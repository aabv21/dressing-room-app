// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`), not a module-scoped import
jest.mock('../../auth/AuthProvider', () => require('../../test/authMock'));
const mockCloset: { garments: Garment[]; thumbUrls: Map<string, string> } = { garments: [], thumbUrls: new Map() };
jest.mock('../../closet/ClosetProvider', () => ({ useCloset: () => mockCloset }));
const mockPublish = jest.fn<Promise<void>, [PublishInput]>(() => Promise.resolve());
jest.mock('../outfitWidgetStore', () => ({ publishOutfitWidget: (input: PublishInput) => mockPublish(input) }));
let mockResume: () => void = () => undefined;
jest.mock('../../lib/useOnResume', () => ({
  useOnResume: (callback: () => void) => {
    mockResume = callback;
  },
}));

import { act, renderHook } from '@testing-library/react-native';

import type { Garment } from '../../closet/garmentRepository';
import { resetAuth, setAuth } from '../../test/authMock';
import { garment } from '../../test/garmentFixture';
import type { PublishInput } from '../outfitWidgetStore';
import { useOutfitWidget } from '../useOutfitWidget';

const SUNNY = { tempC: 24, condition: 'clear', band: 'mild', rain: false } as const;
const top = garment({ id: 'top', category: 'blouse', colors: ['white'], photo_version: 3 });
const shoes = garment({ id: 'shoes', category: 'sneakers', colors: ['black'] });

type Input = Parameters<typeof useOutfitWidget>[0];
const today = (overrides: Partial<Input> = {}): Input => ({
  day: '2026-12-14',
  outfit: { garmentIds: ['top', 'shoes'] },
  worn: false,
  weather: SUNNY,
  ...overrides,
});

beforeEach(() => {
  resetAuth();
  mockCloset.garments = [top, shoes];
  mockCloset.thumbUrls = new Map([
    ['top', 'https://signed/top'],
    ['shoes', 'https://signed/shoes'],
  ]);
  mockPublish.mockClear();
  mockResume = () => undefined;
});

test("Today's outfit goes to the widget once, with what its copies and text need", async () => {
  const { rerender } = await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today() });
  await rerender(today());

  expect(mockPublish).toHaveBeenCalledTimes(1);
  expect(mockPublish).toHaveBeenCalledWith({
    userId: 'user-1',
    day: '2026-12-14',
    locale: 'en',
    weather: SUNNY,
    worn: false,
    pieces: [
      { id: 'top', category: 'blouse', colors: ['white'], photoVersion: 3, thumbUrl: 'https://signed/top' },
      { id: 'shoes', category: 'sneakers', colors: ['black'], photoVersion: 1, thumbUrl: 'https://signed/shoes' },
    ],
  });
});

test("\"I'll wear it\" writes the worn outfit again", async () => {
  const { rerender } = await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today() });
  await rerender(today({ worn: true }));

  expect(mockPublish).toHaveBeenCalledTimes(2);
  expect(mockPublish.mock.lastCall?.[0].worn).toBe(true);
});

test("a thumbnail that arrives writes again, a re-signed one doesn't", async () => {
  mockCloset.thumbUrls = new Map([['top', 'https://signed/top']]);
  const { rerender } = await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today() });
  mockCloset.thumbUrls = new Map([
    ['top', 'https://signed/top'],
    ['shoes', 'https://signed/shoes'],
  ]);
  await rerender(today());
  mockCloset.thumbUrls = new Map([
    ['top', 'https://signed/top?again'],
    ['shoes', 'https://signed/shoes?again'],
  ]);
  await rerender(today());

  expect(mockPublish).toHaveBeenCalledTimes(2);
});

test('returning to the foreground writes the latest outfit again', async () => {
  await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today() });
  await act(() => {
    mockResume();
  });

  expect(mockPublish).toHaveBeenCalledTimes(2);
});

test('a Today that settled with no outfit writes the empty state: no piece at all', async () => {
  await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today({ outfit: null }) });

  expect(mockPublish).toHaveBeenCalledTimes(1);
  expect(mockPublish.mock.lastCall?.[0]).toMatchObject({ userId: 'user-1', pieces: [], worn: false });
});

test('nothing is written while Today is still loading or once signed out, not even on resume', async () => {
  const { rerender } = await renderHook((input: Input) => {
    useOutfitWidget(input);
  }, { initialProps: today({ outfit: undefined }) });
  await act(() => {
    mockResume();
  });
  await act(() => {
    setAuth({ userId: null, status: 'signedOut' });
  });
  await rerender(today());
  await act(() => {
    mockResume();
  });

  expect(mockPublish).not.toHaveBeenCalled();
});
