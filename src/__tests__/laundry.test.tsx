// Laundry day: the garments in the laundry with a "Washed" switch each and "All washed". Rendered
// directly with the closet and the repository mocked; the reset itself is the server's (pgTAP).
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo } from 'react-native';

import LaundryScreen from '../app/laundry';
import { updateGarments, type Garment } from '../closet/garmentRepository';
import { garment } from '../test/garmentFixture';

jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));

const mockCloset: { garments: Garment[] } = { garments: [] };
const mockPatchLocal = jest.fn((ids: readonly string[], patch: Partial<Garment>) => {
  mockCloset.garments = mockCloset.garments.map((g) => (ids.includes(g.id) ? { ...g, ...patch } : g));
});
const mockRefresh = jest.fn(() => Promise.resolve());
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: new Map<string, string>(),
    status: 'ready',
    refresh: mockRefresh,
    patchLocal: mockPatchLocal,
  }),
}));
jest.mock('../closet/garmentRepository', () => ({ updateGarments: jest.fn() }));

const mockedUpdate = jest.mocked(updateGarments);

const JEANS = garment({ id: 'jeans', category: 'jeans', colors: ['blue'], status: 'laundry', extraction_status: 'done' });
const TEE = garment({ id: 'tee', category: 't_shirt', colors: ['white'], status: 'laundry', extraction_status: 'done' });
const SHOES = garment({ id: 'shoes', category: 'sneakers', colors: ['white'], extraction_status: 'done' });

beforeEach(() => {
  jest.clearAllMocks();
  mockCloset.garments = [JEANS, TEE, SHOES];
  mockedUpdate.mockImplementation((ids) => Promise.resolve({ done: [...ids], failed: [], error: null }));
});

test('lists what is in the laundry, each with a "Washed" switch off', async () => {
  await render(<LaundryScreen />);

  expect(screen.getByRole('header', { name: 'Laundry day' })).toBeOnTheScreen();
  expect(screen.getByRole('switch', { name: 'Jeans · Blue is washed' })).not.toBeChecked();
  expect(screen.getByRole('switch', { name: 'T-shirt · White is washed' })).not.toBeChecked();
  expect(screen.queryByText(/Sneakers/)).not.toBeOnTheScreen();
});

test('a switch puts one garment back, and stays listed so it can be switched off again', async () => {
  const view = await render(<LaundryScreen />);

  await fireEvent(screen.getByRole('switch', { name: 'Jeans · Blue is washed' }), 'valueChange', true);
  await waitFor(() => {
    expect(mockedUpdate).toHaveBeenCalledWith(['jeans'], { status: 'available' });
  });
  expect(mockPatchLocal).toHaveBeenCalledWith(['jeans'], { status: 'available' });
  await view.rerender(<LaundryScreen />);
  expect(screen.getByRole('switch', { name: 'Jeans · Blue is washed' })).toBeChecked();

  await fireEvent(screen.getByRole('switch', { name: 'Jeans · Blue is washed' }), 'valueChange', false);
  await waitFor(() => {
    expect(mockedUpdate).toHaveBeenLastCalledWith(['jeans'], { status: 'laundry' });
  });
});

test('"All washed" puts the rest back in one write, says so and leaves', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  await render(<LaundryScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'All washed' }));

  await waitFor(() => {
    expect(router.back).toHaveBeenCalledTimes(1);
  });
  expect(mockedUpdate).toHaveBeenCalledTimes(1);
  expect(mockedUpdate).toHaveBeenCalledWith(['jeans', 'tee'], { status: 'available' });
  expect(mockRefresh).toHaveBeenCalled();
  expect(announce).toHaveBeenCalledWith('2 pieces back in your closet.');
});

test('a partial failure says how many and stays', async () => {
  mockedUpdate.mockResolvedValue({ done: ['jeans'], failed: ['tee'], error: 'unknown' });
  await render(<LaundryScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'All washed' }));

  expect(await screen.findByText("1 of 2 couldn't be saved. Try again.")).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();
});

test('offline, the switch goes back and the network message shows', async () => {
  mockedUpdate.mockResolvedValue({ done: [], failed: ['tee'], error: 'network' });
  await render(<LaundryScreen />);

  await fireEvent(screen.getByRole('switch', { name: 'T-shirt · White is washed' }), 'valueChange', true);

  expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
  expect(screen.getByRole('switch', { name: 'T-shirt · White is washed' })).not.toBeChecked();
});

test('with nothing in the laundry it says so and "All washed" is off', async () => {
  mockCloset.garments = [SHOES];
  await render(<LaundryScreen />);

  expect(screen.getByText('Nothing in the laundry.')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'All washed' })).toBeDisabled();
});
