import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';

import { kvGet, kvRemove } from '../../lib/kv';
import { garment } from '../../test/garmentFixture';
import { updateGarments, type Garment } from '../garmentRepository';
import { LaundryNote } from '../LaundryNote';
import { laundryNoteKey } from '../laundryNoteFlag';

const mockAuth = { userId: 'user-1' as string | null };
jest.mock('../../auth/AuthProvider', () => ({ useAuth: () => mockAuth }));
const mockCloset: { garments: Garment[] } = { garments: [] };
const mockPatchLocal = jest.fn();
jest.mock('../ClosetProvider', () => ({
  useCloset: () => ({ garments: mockCloset.garments, patchLocal: mockPatchLocal, refresh: () => Promise.resolve() }),
}));
jest.mock('../garmentRepository', () => ({ updateGarments: jest.fn() }));
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 };
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}));

const mockedUpdate = jest.mocked(updateGarments);

const MOVED = garment({ id: 'tee', category: 't_shirt', colors: ['white'], status: 'laundry', laundry_wear_id: 'wear-1' });
const BY_HAND = garment({ id: 'jeans', category: 'jeans', colors: ['blue'], status: 'laundry' });

beforeEach(() => {
  jest.clearAllMocks();
  mockAuth.userId = 'user-1';
  mockWindow.fontScale = 1;
  mockCloset.garments = [MOVED, BY_HAND];
  kvRemove(laundryNoteKey('user-1'));
  kvRemove(laundryNoteKey('user-2'));
  mockedUpdate.mockImplementation((ids) => Promise.resolve({ done: [...ids], failed: [], error: null }));
});

test('nothing shows until a wear has moved something to the laundry', async () => {
  mockCloset.garments = [BY_HAND];
  await render(<LaundryNote />);

  expect(screen.queryByText(/Worn enough to wash/)).not.toBeOnTheScreen();
});

test('the first automatic move explains itself and where to change it', async () => {
  await render(<LaundryNote />);

  expect(
    screen.getByText('Worn enough to wash: T-shirt · White went to the laundry. You can change this in Profile.'),
  ).toBeOnTheScreen();
});

test('"Got it" hides it for good', async () => {
  const view = await render(<LaundryNote />);

  await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));

  expect(kvGet(laundryNoteKey('user-1'))).toBe('done');
  expect(screen.queryByText(/Worn enough to wash/)).not.toBeOnTheScreen();
  await view.rerender(<LaundryNote />);
  expect(screen.queryByText(/Worn enough to wash/)).not.toBeOnTheScreen();
});

test('"Undo the move" puts the moved garments back, then hides it for good', async () => {
  await render(<LaundryNote />);

  await fireEvent.press(screen.getByRole('button', { name: 'Undo the move' }));

  await waitFor(() => {
    expect(kvGet(laundryNoteKey('user-1'))).toBe('done');
  });
  expect(mockedUpdate).toHaveBeenCalledWith(['tee'], { status: 'available' });
  expect(mockPatchLocal).toHaveBeenCalledWith(['tee'], { status: 'available' });
});

test('a failed undo says so and keeps the note', async () => {
  mockedUpdate.mockResolvedValue({ done: [], failed: ['tee'], error: 'network' });
  await render(<LaundryNote />);

  await fireEvent.press(screen.getByRole('button', { name: 'Undo the move' }));

  expect(await screen.findByText("Couldn't save. Check your internet and try again.")).toBeOnTheScreen();
  expect(kvGet(laundryNoteKey('user-1'))).toBeNull();
  expect(screen.getByRole('button', { name: 'Got it' })).toBeOnTheScreen();
});

test("each account answers it once: another user's answer doesn't hide it", async () => {
  mockAuth.userId = 'user-2';
  const view = await render(<LaundryNote />);
  await fireEvent.press(screen.getByRole('button', { name: 'Got it' }));

  mockAuth.userId = 'user-1';
  await view.rerender(<LaundryNote />);
  expect(screen.getByRole('button', { name: 'Got it' })).toBeOnTheScreen();
});

test('its buttons wrap at the default text size and stack at a large one', async () => {
  const view = await render(<LaundryNote />);
  expect(screen.getByTestId('laundry-note-buttons')).toHaveStyle({ flexDirection: 'row', flexWrap: 'wrap' });

  mockWindow.fontScale = 3.1;
  await view.rerender(<LaundryNote />);
  expect(screen.getByTestId('laundry-note-buttons')).toHaveStyle({ flexDirection: 'column' });
  expect(screen.getByRole('button', { name: 'Got it' })).toBeOnTheScreen();
});
