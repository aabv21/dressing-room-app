// The color palette's selfie screen: the front camera with its oval, the on-device sampling through the real
// pipeline (only the native read and the file delete are mocked), and the photo deleted on every path.
import { Linking } from 'react-native';

type Picture = { uri: string; width: number; height: number };
let mockTakePictureAsync: jest.Mock<Promise<Picture>, [options?: unknown]>;
let mockPermissionState: { granted: boolean; status: string; canAskAgain: boolean } | null;
let mockCameraProps: Record<string, unknown> = {};
const mockRequestPermission = jest.fn();

jest.mock('expo-camera', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  const MockCameraView = React.forwardRef(function MockCameraView(
    props: Record<string, unknown>,
    ref: React.Ref<{ takePictureAsync: (options?: unknown) => Promise<Picture> }>,
  ) {
    mockCameraProps = props;
    React.useImperativeHandle(ref, () => ({ takePictureAsync: (options?: unknown) => mockTakePictureAsync(options) }));
    return null;
  });
  return { CameraView: MockCameraView, useCameraPermissions: () => [mockPermissionState, mockRequestPermission] };
});

jest.mock('expo-router', () => ({ router: { back: jest.fn() }, useIsFocused: () => true }));
jest.mock('../palette/selfieSession', () => ({ currentSelfieRequest: jest.fn(), finishSelfie: jest.fn() }));
jest.mock('../palette/colorSampling', () => ({ sampleColors: jest.fn() }));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';

import SelfieScreen from '../app/selfie';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { sampleColors } from '../palette/colorSampling';
import { currentSelfieRequest, finishSelfie } from '../palette/selfieSession';

const REQUEST = { openedAt: 1 };
const PICTURE: Picture = { uri: 'file:///cache/Camera/selfie.jpg', width: 3000, height: 4000 };
const rgb = (red: number, green: number, blue: number) => ({ red, green, blue });
const WARM_SELFIE = [rgb(25, 25, 25), rgb(70, 50, 40), rgb(70, 50, 40), rgb(233, 190, 160), rgb(233, 190, 160)];

const shutter = () => screen.getByRole('button', { name: 'Take the selfie' });

beforeEach(() => {
  jest.clearAllMocks();
  mockCameraProps = {};
  mockPermissionState = { granted: true, status: 'granted', canAskAgain: true };
  mockTakePictureAsync = jest.fn(() => Promise.resolve(PICTURE));
  jest.mocked(currentSelfieRequest).mockReturnValue(REQUEST);
  jest.mocked(sampleColors).mockResolvedValue(WARM_SELFIE);
});

test('without a held request (a deep link) it closes at once and opens no camera', async () => {
  jest.mocked(currentSelfieRequest).mockReturnValue(null);
  await render(<SelfieScreen />);
  expect(router.back).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Take the selfie' })).toBeNull();
});

test('the front camera, 4:3 on Android, no shutter animation; the hint and the privacy line; the oval hidden', async () => {
  await render(<SelfieScreen />);
  expect(mockCameraProps).toMatchObject({ facing: 'front', ratio: '4:3', active: true, animateShutter: false });
  expect(screen.getByText(/Fit your head in the oval/)).toBeOnTheScreen();
  expect(screen.getByText(/never leaves your phone/)).toBeOnTheScreen();
  // Decorative: hidden from screen readers, so only a query that includes hidden elements finds it.
  expect(screen.queryByTestId('selfie-oval')).toBeNull();
  expect(screen.getByTestId('selfie-oval', { includeHiddenElements: true }).props.importantForAccessibility).toBe('no-hide-descendants');
});

test('the shutter samples the selfie on the phone, hands back the suggestions, deletes the photo and closes', async () => {
  await render(<SelfieScreen />);
  await fireEvent.press(shutter());

  await waitFor(() => {
    expect(finishSelfie).toHaveBeenCalledWith(REQUEST, {
      veins: 'green',
      jewelry: 'gold',
      hair: 'black',
      eyes: 'dark_brown',
      contrast: 'high',
    });
  });
  expect(sampleColors).toHaveBeenCalledWith(PICTURE.uri, expect.any(Array));
  expect(deletePhoto).toHaveBeenCalledWith(PICTURE.uri);
  expect(router.back).toHaveBeenCalled();
});

test('a sampling failure says so, deletes the photo and keeps the shutter usable', async () => {
  jest.mocked(sampleColors).mockRejectedValue(new Error('Color sampling failed'));
  await render(<SelfieScreen />);
  await fireEvent.press(shutter());

  expect(await screen.findByText(/Couldn't read your colors/)).toBeOnTheScreen();
  expect(deletePhoto).toHaveBeenCalledWith(PICTURE.uri);
  expect(finishSelfie).not.toHaveBeenCalledWith(REQUEST, expect.objectContaining({}));
  expect(shutter()).toBeEnabled();
});

test('leaving while the capture is in flight still deletes the photo, and hands nothing back but null', async () => {
  let deliver: (picture: Picture) => void = () => undefined;
  mockTakePictureAsync = jest.fn(
    () =>
      new Promise<Picture>((resolve) => {
        deliver = resolve;
      }),
  );
  const { unmount } = await render(<SelfieScreen />);
  await fireEvent.press(shutter());
  await unmount();
  expect(finishSelfie).toHaveBeenCalledWith(REQUEST, null);

  await act(async () => {
    deliver(PICTURE);
    await Promise.resolve();
  });

  await waitFor(() => {
    expect(deletePhoto).toHaveBeenCalledWith(PICTURE.uri);
  });
  expect(jest.mocked(finishSelfie).mock.calls).toEqual([[REQUEST, null]]);
});

test('a double tap takes one selfie', async () => {
  await render(<SelfieScreen />);
  // Both presses land before React re-renders (Pressability's click path, as a screen reader's activation
  // takes), so only the screen's own guard can stop the second.
  const button = shutter();
  const click = button.props.onClick as (event: unknown) => void;
  const event = { nativeEvent: {}, target: button, currentTarget: button, stopPropagation: () => undefined };
  await act(async () => {
    click(event);
    click(event);
    await Promise.resolve();
  });
  await waitFor(() => {
    expect(finishSelfie).toHaveBeenCalled();
  });
  expect(mockTakePictureAsync).toHaveBeenCalledTimes(1);
});

test('Close hands back nothing', async () => {
  await render(<SelfieScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));
  expect(finishSelfie).toHaveBeenCalledWith(REQUEST, null);
  expect(router.back).toHaveBeenCalled();
  expect(mockTakePictureAsync).not.toHaveBeenCalled();
});

test('a denied camera offers Settings or the quiz alone', async () => {
  mockPermissionState = { granted: false, status: 'denied', canAskAgain: false };
  const openSettings = jest.spyOn(Linking, 'openSettings').mockResolvedValue();
  await render(<SelfieScreen />);

  expect(screen.getByText(/answer the quiz yourself/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
  expect(openSettings).toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Answer the quiz yourself' }));
  expect(finishSelfie).toHaveBeenCalledWith(REQUEST, null);
  expect(router.back).toHaveBeenCalled();
});
