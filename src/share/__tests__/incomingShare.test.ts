// What the share-intent module hands over, checked before the app acts on it.
import { addShareListener, SHARED_TEXT_MAX, takeIncomingShare } from '../incomingShare';

type Native = { takePendingShare: jest.Mock; addListener: jest.Mock };
const mockNative: { current: Native | null } = { current: null };
jest.mock('../../../modules/share-intent', () => ({
  __esModule: true,
  get default() {
    return mockNative.current;
  },
}));

function native(answer: unknown): Native {
  return { takePendingShare: jest.fn(() => Promise.resolve(answer)), addListener: jest.fn(() => ({ remove: jest.fn() })) };
}

beforeEach(() => {
  mockNative.current = null;
});

test('without the module (iOS, Expo Go, an older APK) there is never a share', async () => {
  await expect(takeIncomingShare()).resolves.toBeNull();
  expect(addShareListener(() => undefined)).toEqual(expect.any(Function));
});

test('a shared text', async () => {
  mockNative.current = native({ kind: 'text', text: 'Mira https://shop.example/p/1' });
  await expect(takeIncomingShare()).resolves.toEqual({ kind: 'text', text: 'Mira https://shop.example/p/1' });
});

test('a text over the cap is cut', async () => {
  mockNative.current = native({ kind: 'text', text: 'x'.repeat(SHARED_TEXT_MAX + 50) });
  await expect(takeIncomingShare()).resolves.toEqual({ kind: 'text', text: 'x'.repeat(SHARED_TEXT_MAX) });
  expect(SHARED_TEXT_MAX).toBe(2_000);
});

test('a shared image copied into the cache', async () => {
  mockNative.current = native({ kind: 'image', uri: 'file:///data/user/0/app/cache/share-1.png' });
  await expect(takeIncomingShare()).resolves.toEqual({ kind: 'image', uri: 'file:///data/user/0/app/cache/share-1.png' });
});

test.each([
  ['nothing pending', null],
  ['a blank text', { kind: 'text', text: '   ' }],
  ['an image that is not a local file', { kind: 'image', uri: 'content://media/external/images/1' }],
  ['an unknown kind', { kind: 'video', uri: 'file:///x.mp4' }],
  ['a malformed answer', 'text'],
])('%s is no share', async (_label, answer) => {
  mockNative.current = native(answer);
  await expect(takeIncomingShare()).resolves.toBeNull();
});

test('a module that fails is no share', async () => {
  mockNative.current = { takePendingShare: jest.fn(() => Promise.reject(new Error('ReactContextLost'))), addListener: jest.fn() };
  await expect(takeIncomingShare()).resolves.toBeNull();
});

test('the listener subscribes to onShare and its cleanup removes it', () => {
  const remove = jest.fn();
  mockNative.current = { takePendingShare: jest.fn(), addListener: jest.fn(() => ({ remove })) };
  const listener = jest.fn();

  const stop = addShareListener(listener);

  expect(mockNative.current.addListener).toHaveBeenCalledWith('onShare', listener);
  stop();
  expect(remove).toHaveBeenCalledTimes(1);
});
