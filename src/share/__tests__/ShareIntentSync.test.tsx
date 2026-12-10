// A share from another app opens the add flow and waits there: a text on the link screen, an image on
// a preview with Add and Cancel. Nothing from outside the app is queued by the share itself.
import { act, render } from '@testing-library/react-native';
import { router } from 'expo-router';

import { takeHeldImage, takeHeldText } from '../heldShare';
import { addShareListener, takeIncomingShare, type IncomingShare } from '../incomingShare';
import { ShareIntentSync } from '../ShareIntentSync';

jest.mock('expo-router', () => ({ router: { push: jest.fn(), navigate: jest.fn() } }));
jest.mock('../incomingShare', () => ({ takeIncomingShare: jest.fn(), addShareListener: jest.fn() }));
jest.mock('../../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));
const mockEnqueue = jest.fn();
jest.mock('../../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

const mockedTake = jest.mocked(takeIncomingShare);
let onShare: (() => void) | null = null;
const stopListening = jest.fn();

function pending(...shares: (IncomingShare | null)[]): void {
  for (const share of shares) mockedTake.mockResolvedValueOnce(share);
  mockedTake.mockResolvedValue(null);
}

/** Lets the read and the routing after it settle. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  takeHeldText();
  takeHeldImage();
  mockedTake.mockReset().mockResolvedValue(null);
  jest.mocked(addShareListener).mockImplementation((listener) => {
    onShare = listener;
    return stopListening;
  });
});

test('a shared link opens the link screen, which takes its text', async () => {
  pending({ kind: 'text', text: 'Mira esto https://shop.example/p/1' });
  await render(<ShareIntentSync />);
  await settle();

  expect(router.push).toHaveBeenCalledWith('/add-link');
  expect(takeHeldText()).toBe('Mira esto https://shop.example/p/1');
});

test('a shared image waits for confirmation: nothing is queued, the preview opens with it', async () => {
  pending({ kind: 'image', uri: 'file:///cache/share-1.png' });
  await render(<ShareIntentSync />);
  await settle();

  expect(router.push).toHaveBeenCalledWith('/add-shared');
  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(takeHeldImage()).toBe('file:///cache/share-1.png');
});

test('nothing pending opens nothing', async () => {
  await render(<ShareIntentSync />);
  await settle();

  expect(router.push).not.toHaveBeenCalled();
});

test('a share while the app is open is taken when the module says so', async () => {
  await render(<ShareIntentSync />);
  await settle();
  pending({ kind: 'text', text: 'https://shop.example/p/2' });

  await act(() => {
    onShare?.();
  });
  await settle();

  expect(router.push).toHaveBeenCalledWith('/add-link');
});

test('a share that arrives while another is being read is read right after it', async () => {
  let first: (share: IncomingShare | null) => void = () => undefined;
  mockedTake.mockReturnValueOnce(new Promise((done) => (first = done))).mockResolvedValueOnce({ kind: 'text', text: 'https://shop.example/p/5' });
  await render(<ShareIntentSync />);

  await act(() => {
    onShare?.();
  });
  first(null);
  await settle();

  expect(mockedTake).toHaveBeenCalledTimes(2);
  expect(router.push).toHaveBeenCalledWith('/add-link');
});

test('a share still being read when the sync mounts again is opened once, not lost', async () => {
  let resolve: (share: IncomingShare | null) => void = () => undefined;
  mockedTake.mockReturnValueOnce(new Promise((done) => (resolve = done)));
  const first = await render(<ShareIntentSync />);
  await first.unmount();
  await render(<ShareIntentSync />);

  resolve({ kind: 'text', text: 'https://shop.example/p/3' });
  await settle();

  expect(router.push).toHaveBeenCalledTimes(1);
  expect(router.push).toHaveBeenCalledWith('/add-link');
});

test('a share read just as the sync went away (a sign-out) is opened at its next mount', async () => {
  let resolve: (share: IncomingShare | null) => void = () => undefined;
  mockedTake.mockReturnValueOnce(new Promise((done) => (resolve = done)));
  const { unmount } = await render(<ShareIntentSync />);
  await unmount();
  resolve({ kind: 'image', uri: 'file:///cache/share-4.png' });
  await settle();
  expect(router.push).not.toHaveBeenCalled();
  expect(stopListening).toHaveBeenCalledTimes(1);

  await render(<ShareIntentSync />);
  await settle();

  expect(router.push).toHaveBeenCalledWith('/add-shared');
});
