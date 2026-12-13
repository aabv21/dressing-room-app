// "Several from one photo": one photo from the camera or the library, the pieces Claude found as boxes to
// tick, untick or adjust (or boxes drawn by hand when it can't help), and each kept box cropped and queued.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`); see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above; see src/test/gestureHandlerMock.tsx
jest.mock('react-native-gesture-handler', () => require('../test/gestureHandlerMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    fn(...args);
  },
}));

// The real `usePreventRemove` listens to the navigator's `beforeRemove`; the mock keeps the latest callback
// so a test can play "the user tried to leave", as in camera.test.tsx.
let mockPreventRemoveCallback: ((options: { repeat: () => void }) => void) | undefined;
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: () => true,
  usePreventRemove: (preventRemove: boolean, callback?: (options: { repeat: () => void }) => void) => {
    mockPreventRemoveCallback = preventRemove ? callback : undefined;
    return () => {
      mockPreventRemoveCallback = undefined;
    };
  },
}));
jest.mock('expo-image-picker', () => ({
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
  requestCameraPermissionsAsync: jest.fn(),
}));
jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-12' }));
jest.mock('../closet/photoEdit/renderEdit', () => ({ makePreview: jest.fn() }));
jest.mock('../closet/photoEdit/nativeCrop', () => ({ canCropNatively: jest.fn(() => true), cropNatively: jest.fn() }));
jest.mock('../closet/findGarments/findGarmentsClient', () => ({ detectGarments: jest.fn() }));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn(), prepareDetectionPhoto: jest.fn() }));
jest.mock('../closet/photoCache', () => ({ isCacheCopy: (uri: string) => uri.startsWith('file:///cache/') }));
const mockEnqueue = jest.fn((photos: readonly unknown[]) => photos.length);
jest.mock('../closet/UploadQueueProvider', () => ({ useUploadQueue: () => ({ enqueue: mockEnqueue }) }));

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Alert, type AlertButton } from 'react-native';

import FindGarmentsScreen from '../app/find-garments';
import { boxToRect, padRect } from '../closet/findGarments/boxes';
import { detectGarments } from '../closet/findGarments/findGarmentsClient';
import { CROP_TARGET } from '../closet/photoEdit/cropRect';
import { canCropNatively, cropNatively } from '../closet/photoEdit/nativeCrop';
import { makePreview } from '../closet/photoEdit/renderEdit';
import { deletePhoto, prepareDetectionPhoto } from '../closet/upload/preparePhoto';
import type { DetectedGarment } from '../../supabase/functions/_shared/detection.ts';
import { forgetQuota } from '../quota/quotaStore';

/** The picker's own copy of a gallery photo, in the app's cache. */
const LIBRARY = 'file:///cache/ImagePicker/outfit.jpg';
/** A picker that hands back the gallery's own file: never the app's to delete. */
const ORIGINAL = 'file:///storage/emulated/0/DCIM/Camera/outfit.jpg';
const SHOT = 'file:///cache/ImagePicker/shot.jpg';
const PREVIEW = { uri: 'file:///cache/garment-cutout/preview.jpg', width: 768, height: 1024 };

const SHIRT: DetectedGarment = { category: 'shirt', box: [250, 100, 750, 400], confidence: 'high' };
const JEANS: DetectedGarment = { category: 'jeans', box: [300, 420, 700, 850], confidence: 'medium' };
const WATCH: DetectedGarment = { category: 'watch', box: [50, 600, 120, 680], confidence: 'low' };

const mockedDetect = jest.mocked(detectGarments);
const mockedCrop = jest.mocked(cropNatively);

let cropCount = 0;

beforeEach(() => {
  jest.clearAllMocks();
  forgetQuota();
  mockPreventRemoveCallback = undefined;
  cropCount = 0;
  jest.mocked(canCropNatively).mockReturnValue(true);
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: LIBRARY }] } as ImagePicker.ImagePickerResult);
  jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({ canceled: false, assets: [{ uri: SHOT }] } as ImagePicker.ImagePickerResult);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: true } as ImagePicker.CameraPermissionResponse);
  jest.mocked(makePreview).mockResolvedValue(PREVIEW);
  jest.mocked(prepareDetectionPhoto).mockResolvedValue('UklGRg==');
  mockedDetect.mockResolvedValue({ ok: true, result: { garments: [SHIRT, JEANS, WATCH] } });
  mockedCrop.mockImplementation(() => {
    cropCount += 1;
    return Promise.resolve({ uri: `file:///cache/garment-cutout/crop-${String(cropCount)}.jpg`, width: 800, height: 900 });
  });
});

async function settle(): Promise<void> {
  await act(async () => {
    for (let n = 0; n < 6; n += 1) await Promise.resolve();
  });
}

async function openWith(source: 'From gallery' | 'Take a photo' = 'From gallery'): Promise<void> {
  await render(<FindGarmentsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: source }));
  await settle();
}

const checkbox = (name: string) => screen.getByRole('checkbox', { name });

test('the intro offers the camera and the library, with the privacy line and the scans left', async () => {
  await render(<FindGarmentsScreen />);

  expect(screen.getByRole('header', { name: 'Several from one photo' })).toBeOnTheScreen();
  expect(screen.getByText(/Each piece gets a box/)).toBeOnTheScreen();
  expect(
    screen.getByText('The photo goes to Anthropic to find the pieces and the app never stores it; Anthropic handles it under its own retention rules. Only the pieces you add are kept.'),
  ).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Take a photo' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Close' })).toBeOnTheScreen();
});

test('detected pieces are listed top to bottom, low-confidence ones unticked, each keeping its background', async () => {
  await openWith();

  expect(makePreview).toHaveBeenCalledWith({ uri: LIBRARY, alpha: false });
  expect(prepareDetectionPhoto).toHaveBeenCalledWith(PREVIEW.uri);
  expect(mockedDetect).toHaveBeenCalledWith({ image: 'UklGRg==', date: '2026-12-12' });
  expect(screen.getByText("Found 3 pieces. Deselect what you don't want, or adjust a box.")).toBeOnTheScreen();
  expect(screen.getAllByRole('checkbox').map((box) => box.props.accessibilityLabel as string)).toEqual([
    'Add 1. Shirt',
    'Add 2. Jeans',
    'Add 3. Watch',
  ]);
  expect(checkbox('Add 1. Shirt')).toBeChecked();
  expect(checkbox('Add 2. Jeans')).toBeChecked();
  expect(checkbox('Add 3. Watch')).not.toBeChecked();
  for (const name of ['1. Shirt', '2. Jeans', '3. Watch']) {
    expect(screen.getByRole('switch', { name: `Remove the background of ${name}` })).not.toBeChecked();
  }
  expect(screen.getByRole('button', { name: 'Add 2 to closet' })).toBeEnabled();
});

test('adding crops each kept box from the source photo and queues it with its own background choice', async () => {
  await openWith();
  await fireEvent.press(screen.getByRole('switch', { name: 'Remove the background of 2. Jeans' }));

  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  // The fractions go to the native crop unchanged: it applies the photo's EXIF rotation itself.
  expect(mockedCrop.mock.calls).toEqual([
    [LIBRARY, padRect(boxToRect(SHIRT.box)), CROP_TARGET],
    [LIBRARY, padRect(boxToRect(JEANS.box)), CROP_TARGET],
  ]);
  expect(mockEnqueue).toHaveBeenCalledTimes(1);
  expect(mockEnqueue).toHaveBeenCalledWith([
    { uri: 'file:///cache/garment-cutout/crop-1.jpg', cutOut: false },
    { uri: 'file:///cache/garment-cutout/crop-2.jpg', cutOut: true },
  ]);
  expect(jest.mocked(deletePhoto).mock.calls.map(([uri]) => uri).sort()).toEqual([
    'file:///cache/ImagePicker/outfit.jpg',
    'file:///cache/garment-cutout/crop-1.jpg',
    'file:///cache/garment-cutout/crop-2.jpg',
    PREVIEW.uri,
  ]);
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(mockPreventRemoveCallback).toBeUndefined();
});

test('a camera shot is deleted once its pieces are queued', async () => {
  await openWith('Take a photo');
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  expect(ImagePicker.requestCameraPermissionsAsync).toHaveBeenCalled();
  expect(mockedCrop.mock.calls.map(([uri]) => uri)).toEqual([SHOT, SHOT]);
  expect(deletePhoto).toHaveBeenCalledWith(SHOT);
});

test('a gallery pick: the picker’s copy in the cache is deleted on leaving, an original outside it never is', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  const discardFromAlert = async (): Promise<void> => {
    await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
    await act(async () => {
      (alert.mock.calls.at(-1)?.[2] as AlertButton[] | undefined)?.find((button) => button.style === 'destructive')?.onPress?.();
      await Promise.resolve();
    });
  };
  const first = await render(<FindGarmentsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'From gallery' }));
  await settle();
  await discardFromAlert();
  expect(deletePhoto).toHaveBeenCalledWith(LIBRARY);
  await first.unmount();

  jest.mocked(deletePhoto).mockClear();
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: false, assets: [{ uri: ORIGINAL }] } as ImagePicker.ImagePickerResult);
  const second = await render(<FindGarmentsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'From gallery' }));
  await settle();
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();
  await second.unmount();
  expect(mockedCrop.mock.calls.map(([uri]) => uri)).toEqual([ORIGINAL, ORIGINAL]);
  expect(deletePhoto).not.toHaveBeenCalledWith(ORIGINAL);
});

test('a denied camera says so and stays on the intro', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.mocked(ImagePicker.requestCameraPermissionsAsync).mockResolvedValue({ granted: false } as ImagePicker.CameraPermissionResponse);

  await openWith('Take a photo');

  expect(alert).toHaveBeenCalledWith('Allow camera access in Settings to take a photo, or choose one from your gallery.');
  expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Take a photo' })).toBeOnTheScreen();
});

test('a canceled picker changes nothing', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });

  await openWith();

  expect(makePreview).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeOnTheScreen();
});

type Outcome = Awaited<ReturnType<typeof detectGarments>>;

test.each<[string, Outcome, string]>([
  ['none found', { ok: true, result: { garments: [] } }, "Couldn't spot any pieces. Add a box around each one."],
  ['offline', { ok: false, error: 'network' }, "You're offline, so the pieces can't be found for you. Add a box around each one."],
  ['over the quota', { ok: false, error: 'over_quota' }, "You've used today's photo scans. Add a box around each piece, or try again tomorrow."],
  ['unavailable', { ok: false, error: 'unavailable' }, "Couldn't find the pieces this time. Add a box around each one."],
  ['an answer this version can’t read', { ok: false, error: 'unknown' }, "Couldn't find the pieces this time. Add a box around each one."],
])('%s → boxes by hand, with its own copy', async (_name, outcome, copy) => {
  mockedDetect.mockResolvedValue(outcome);

  await openWith();

  expect(screen.getByText(copy)).toBeOnTheScreen();
  expect(screen.queryAllByRole('checkbox')).toEqual([]);
  expect(screen.getByRole('button', { name: 'Add a box' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Add 0 to closet' })).toBeDisabled();
});

test('a photo that can’t be encoded for the request falls back to boxes by hand, without a call', async () => {
  jest.mocked(prepareDetectionPhoto).mockRejectedValue(new Error('no base64'));

  await openWith();

  expect(mockedDetect).not.toHaveBeenCalled();
  expect(screen.getByText("Couldn't find the pieces this time. Add a box around each one.")).toBeOnTheScreen();
});

/** The crop canvas measures itself: a 300 × 400 stage fits the 3:4 preview exactly. */
async function layOutCanvas(): Promise<void> {
  await fireEvent(screen.getByTestId('crop-canvas'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 400 } } });
}

test('Add a box opens the crop on a new box; Done keeps it, Cancel drops it', async () => {
  mockedDetect.mockResolvedValue({ ok: false, error: 'network' });
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Add a box' }));
  expect(screen.getByRole('header', { name: 'Adjust the box' })).toBeOnTheScreen();
  expect(screen.getAllByRole('adjustable')).toHaveLength(8);
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryAllByRole('checkbox')).toEqual([]);

  await fireEvent.press(screen.getByRole('button', { name: 'Add a box' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  expect(checkbox('Add 1. Your box')).toBeChecked();
  expect(screen.getByRole('switch', { name: 'Remove the background of 1. Your box' })).not.toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Add 1 to closet' }));
  await settle();
  expect(mockedCrop).toHaveBeenCalledWith(LIBRARY, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, CROP_TARGET);
});

test('adjusting a detected box changes only that box', async () => {
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Adjust the box of 2. Jeans' }));
  await layOutCanvas();
  await fireEvent(screen.getByRole('adjustable', { name: 'Left edge' }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  const jeans = padRect(boxToRect(JEANS.box));
  const [shirtCall, jeansCall] = mockedCrop.mock.calls;
  expect(shirtCall?.[1]).toEqual(padRect(boxToRect(SHIRT.box)));
  expect(jeansCall?.[1].x).toBeCloseTo(jeans.x + 0.05);
  expect(jeansCall?.[1].width).toBeCloseTo(jeans.width - 0.05);
  expect(jeansCall?.[1].y).toBeCloseTo(jeans.y);
});

test('Cancel while adjusting keeps the box as it was', async () => {
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Adjust the box of 1. Shirt' }));
  await layOutCanvas();
  await fireEvent(screen.getByRole('adjustable', { name: 'Top edge' }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  expect(mockedCrop.mock.calls[0]?.[1]).toEqual(padRect(boxToRect(SHIRT.box)));
});

test('leaving while the pieces are being found drops the late answer and deletes the shot', async () => {
  let answer: (value: Awaited<ReturnType<typeof detectGarments>>) => void = () => undefined;
  mockedDetect.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await openWith('Take a photo');
  expect(screen.getByText('Finding the pieces…')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  const [title, message, buttons] = alert.mock.calls[0] ?? [];
  expect([title, message]).toEqual(['Discard this photo?', "Its pieces haven't been added to your closet yet."]);
  await act(async () => {
    (buttons as AlertButton[] | undefined)?.find((button) => button.style === 'destructive')?.onPress?.();
    await Promise.resolve();
  });
  answer({ ok: true, result: { garments: [SHIRT] } });
  await settle();

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(deletePhoto).toHaveBeenCalledWith(SHOT);
  expect(deletePhoto).toHaveBeenCalledWith(PREVIEW.uri);
  expect(screen.queryAllByRole('checkbox')).toEqual([]);
  expect(mockEnqueue).not.toHaveBeenCalled();
});

test('a back gesture with boxes on screen asks first', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await openWith();

  expect(mockPreventRemoveCallback).toBeDefined();
  const repeat = jest.fn();
  await act(async () => {
    mockPreventRemoveCallback?.({ repeat });
    await Promise.resolve();
  });
  const buttons = alert.mock.calls[0]?.[2];
  await act(async () => {
    buttons?.find((button) => button.style === 'destructive')?.onPress?.();
    await Promise.resolve();
  });

  expect(repeat).toHaveBeenCalledTimes(1);
  expect(deletePhoto).toHaveBeenCalledWith(PREVIEW.uri);
});

test('a crop that fails adds nothing and says so; Add works again', async () => {
  mockedCrop
    .mockResolvedValueOnce({ uri: 'file:///cache/garment-cutout/crop-a.jpg', width: 800, height: 900 })
    .mockRejectedValueOnce(new Error('decode failed'));
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  expect(mockEnqueue).not.toHaveBeenCalled();
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/garment-cutout/crop-a.jpg');
  expect(screen.getByText("Couldn't cut out the pieces. Try again.")).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();

  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();
  expect(mockEnqueue).toHaveBeenCalledTimes(1);
});

test('a double tap on Add queues once', async () => {
  await openWith();

  // Both presses land before React re-renders (Pressability's click path, as a screen reader's activation
  // takes), so only the hook's own guard can stop the second.
  const add = screen.getByRole('button', { name: 'Add 2 to closet' });
  const click = add.props.onClick as (event: unknown) => void;
  const event = { nativeEvent: {}, target: add, currentTarget: add, stopPropagation: () => undefined };
  await act(async () => {
    click(event);
    click(event);
    await Promise.resolve();
  });
  await settle();

  expect(mockedCrop).toHaveBeenCalledTimes(2);
  expect(mockEnqueue).toHaveBeenCalledTimes(1);
});

test('a queue that can’t store the crops says so, deletes them, and Add works again', async () => {
  mockEnqueue.mockImplementationOnce(() => {
    throw new Error('disk I/O error');
  });
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  expect(screen.getByText("Couldn't cut out the pieces. Try again.")).toBeOnTheScreen();
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/garment-cutout/crop-1.jpg');
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/garment-cutout/crop-2.jpg');
  expect(router.back).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Add 2 to closet' })).toBeEnabled();
});

test('while the pieces are being added, every box control is off', async () => {
  mockedCrop.mockReturnValue(new Promise(() => undefined));
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();

  expect(screen.getByRole('button', { name: 'Adding…' })).toBeDisabled();
  const cutOut = screen.getByRole('switch', { name: 'Remove the background of 1. Shirt' });
  expect(cutOut).toBeDisabled();
  await fireEvent.press(cutOut);
  expect(cutOut).not.toBeChecked();
  expect(checkbox('Add 1. Shirt')).toBeDisabled();
});

test('a box drawn by hand doesn’t change how many pieces were found', async () => {
  await openWith();

  await fireEvent.press(screen.getByRole('button', { name: 'Add a box' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  expect(screen.getAllByRole('checkbox')).toHaveLength(4);
  expect(screen.getByText("Found 3 pieces. Deselect what you don't want, or adjust a box.")).toBeOnTheScreen();
});

test('Android’s back while adjusting cancels the adjustment, not the photo', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await openWith();
  await fireEvent.press(screen.getByRole('button', { name: 'Adjust the box of 1. Shirt' }));
  await layOutCanvas();
  await fireEvent(screen.getByRole('adjustable', { name: 'Top edge' }), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

  const repeat = jest.fn();
  await act(async () => {
    mockPreventRemoveCallback?.({ repeat });
    await Promise.resolve();
  });

  expect(alert).not.toHaveBeenCalled();
  expect(repeat).not.toHaveBeenCalled();
  expect(screen.getByRole('header', { name: 'Several from one photo' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Add 2 to closet' }));
  await settle();
  expect(mockedCrop.mock.calls[0]?.[1]).toEqual(padRect(boxToRect(SHIRT.box)));
});

test('Add is disabled with every box unticked, and Add a box at 8 boxes', async () => {
  mockedDetect.mockResolvedValue({
    ok: true,
    result: { garments: Array.from({ length: 8 }, (_, index) => ({ ...SHIRT, box: [index * 100, 0, index * 100 + 90, 300] as const })) },
  });
  await openWith();

  expect(screen.getByRole('button', { name: 'Add a box' })).toBeDisabled();
  for (const box of screen.getAllByRole('checkbox')) await fireEvent.press(box);
  expect(screen.getByRole('button', { name: 'Add 0 to closet' })).toBeDisabled();
});

test('every box and switch has a label and a value', async () => {
  await openWith();

  expect(checkbox('Add 1. Shirt')).toHaveAccessibilityValue({ text: 'Top' });
  expect(checkbox('Add 2. Jeans')).toHaveAccessibilityValue({ text: 'Middle' });
  expect(checkbox('Add 3. Watch')).toHaveAccessibilityValue({ text: 'Left, maybe not a piece' });
  expect(screen.getByRole('switch', { name: 'Remove the background of 1. Shirt' })).toHaveProp(
    'accessibilityHint',
    'Off by default: on a worn piece it can cut out the person instead',
  );
  expect(screen.getByRole('button', { name: 'Adjust the box of 3. Watch' })).toBeOnTheScreen();
  expect(screen.getByLabelText('The photo, with a box around each piece')).toBeOnTheScreen();
});

test('a photo the phone can’t open says so and offers another', async () => {
  jest.mocked(makePreview).mockRejectedValueOnce(new Error('unreadable'));

  await openWith('Take a photo');

  expect(screen.getByText("Couldn't open this photo.")).toBeOnTheScreen();
  expect(mockedDetect).not.toHaveBeenCalled();
  expect(deletePhoto).toHaveBeenCalledWith(SHOT);
  await fireEvent.press(screen.getByRole('button', { name: 'Choose another photo' }));
  expect(screen.getByRole('button', { name: 'From gallery' })).toBeOnTheScreen();
});

test('a build without the native crop leaves at once', async () => {
  jest.mocked(canCropNatively).mockReturnValue(false);

  await render(<FindGarmentsScreen />);

  expect(router.back).toHaveBeenCalledTimes(1);
});
