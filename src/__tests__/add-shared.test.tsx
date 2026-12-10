// A photo shared from another app: shown first, added only on "Add to closet", its cache copy deleted
// whichever way the screen goes.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import AddSharedScreen from '../app/add-shared';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { holdShare, takeHeldImage } from '../share/heldShare';

jest.mock('expo-router', () => ({ router: { back: jest.fn(), navigate: jest.fn() } }));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));
const mockEnqueue = jest.fn<number, [readonly string[]]>();
jest.mock('../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

const SHARED = 'file:///cache/share-1.png';

beforeEach(() => {
  jest.clearAllMocks();
  takeHeldImage();
  holdShare({ kind: 'image', uri: SHARED });
  mockEnqueue.mockReturnValue(1);
});

test('shows the shared photo and queues nothing until Add', async () => {
  await render(<AddSharedScreen />);

  expect(screen.getByLabelText('The shared photo')).toBeTruthy();
  expect(screen.getByText('Add this photo to your closet? Dressing Room removes its background and reads the garment like any photo.')).toBeTruthy();
  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(deletePhoto).not.toHaveBeenCalled();
});

test('Add to closet queues it, deletes the cache copy and returns to the closet', async () => {
  await render(<AddSharedScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Add to closet' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add to closet' }));

  expect(mockEnqueue).toHaveBeenCalledTimes(1);
  expect(mockEnqueue).toHaveBeenCalledWith([SHARED]);
  expect(deletePhoto).toHaveBeenCalledWith(SHARED);
  expect(router.navigate).toHaveBeenCalledWith('/closet');
});

test('Cancel goes back without queuing, and leaving deletes the copy', async () => {
  const { unmount } = await render(<AddSharedScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(router.back).toHaveBeenCalledTimes(1);
  await unmount();

  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(deletePhoto).toHaveBeenCalledWith(SHARED);
});

test('a photo the queue could not copy (already alerted) stays for another try', async () => {
  mockEnqueue.mockReturnValue(0);
  await render(<AddSharedScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Add to closet' }));

  expect(deletePhoto).not.toHaveBeenCalled();
  expect(router.navigate).not.toHaveBeenCalled();
});

test('opened with no shared photo (a link to the screen) adds nothing', async () => {
  takeHeldImage();
  await render(<AddSharedScreen />);

  expect(screen.getByText("There's no shared photo to add.")).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Add to closet' })).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalledTimes(1);
});
