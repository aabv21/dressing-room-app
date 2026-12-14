// The photo editor route: crop with labeled handles, color sliders on a build that has them, the cut-out
// choice for a stored photo, Reset, and Done or leaving handing the result back to whoever opened it.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`); see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../test/reanimatedMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above; see src/test/gestureHandlerMock.tsx
jest.mock('react-native-gesture-handler', () => require('../test/gestureHandlerMock'));
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    fn(...args);
  },
}));
jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn(), canGoBack: jest.fn(() => true) },
}));
jest.mock('../closet/photoEdit/renderEdit', () => ({
  makePreview: jest.fn(),
  cropPreview: jest.fn(),
  renderEdit: jest.fn(),
}));
jest.mock('../closet/photoEdit/colorFix', () => ({
  ...jest.requireActual<typeof import('../closet/photoEdit/colorFix')>('../closet/photoEdit/colorFix'),
  canFixColor: jest.fn(() => true),
  adjustPhoto: jest.fn(),
}));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { StyleSheet } from 'react-native';

import PhotoEditScreen from '../app/photo-edit';
import { adjustPhoto, canFixColor } from '../closet/photoEdit/colorFix';
import { currentEditRequest, finishEdit, openPhotoEditor, type EditRequest, type EditResult } from '../closet/photoEdit/editSession';
import { cropPreview, makePreview, renderEdit } from '../closet/photoEdit/renderEdit';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { palettes, layout } from '../ui/theme';

const SHOT: EditRequest = { source: { uri: 'file:///cache/shot.jpg', alpha: false }, offerCutOut: false };
const STORED: EditRequest = { source: { uri: 'file:///cache/garment-edit-g-1.webp', alpha: true }, offerCutOut: true };

let result: Promise<EditResult | null>;

async function openEditor(request: EditRequest = SHOT): Promise<void> {
  result = openPhotoEditor(request);
  await render(<PhotoEditScreen />);
  await act(async () => {
    await Promise.resolve();
  });
  // The crop canvas measures itself: a 300 × 225 stage fits the 4:3 preview exactly.
  const canvas = screen.queryByTestId('crop-canvas');
  if (canvas !== null) await fireEvent(canvas, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 300, height: 225 } } });
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(canFixColor).mockReturnValue(true);
  jest.mocked(makePreview).mockResolvedValue({ uri: 'file:///cache/preview.jpg', width: 1024, height: 768 });
  jest.mocked(cropPreview).mockImplementation((preview) => Promise.resolve(preview.uri));
  jest.mocked(renderEdit).mockResolvedValue('file:///cache/edit.jpg');
  jest.mocked(adjustPhoto).mockResolvedValue('file:///cache/garment-cutout/preview-fixed.jpg');
});

afterEach(() => {
  const held = currentEditRequest();
  if (held !== null) finishEdit(held, null);
});

test('the photo opens on a small copy, with every control labeled', async () => {
  await openEditor();

  expect(makePreview).toHaveBeenCalledWith(SHOT.source);
  expect(screen.getByRole('header', { name: 'Edit photo' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Cancel' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Reset' })).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Crop' })).toBeOnTheScreen();
  expect(screen.getAllByRole('adjustable')).toHaveLength(8);

  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));

  expect(screen.getByLabelText('Warmth')).toHaveAccessibilityValue({ min: -100, max: 100, now: 0, text: 'Neutral' });
  expect(screen.getByLabelText('Tint')).toHaveAccessibilityValue({ text: 'Neutral' });
  expect(screen.getByLabelText('Exposure')).toHaveAccessibilityValue({ text: 'Neutral' });
  expect(screen.getByRole('switch', { name: 'Auto white balance' })).toBeOnTheScreen();
  // The end-to-end flow taps the switch itself, not its row's text.
  expect(screen.getByTestId('photo-edit-auto')).toHaveProp('accessibilityLabel', 'Auto white balance');
});

test('an old build has no color tab, only the crop', async () => {
  jest.mocked(canFixColor).mockReturnValue(false);
  await openEditor();

  expect(screen.queryByRole('tab', { name: 'Color' })).not.toBeOnTheScreen();
  expect(screen.queryByLabelText('Warmth')).not.toBeOnTheScreen();
  expect(screen.getAllByRole('adjustable')).toHaveLength(8);
});

test('a color change previews on the cropped copy and reads its value', async () => {
  await openEditor();
  await fireEvent(screen.getByLabelText('Right edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  jest.mocked(cropPreview).mockResolvedValue('file:///cache/preview-crop.jpg');
  jest.useFakeTimers();

  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));
  await fireEvent(screen.getByLabelText('Warmth'), 'valueChange', 30);
  await act(async () => {
    jest.advanceTimersByTime(200);
    await Promise.resolve();
  });
  jest.useRealTimers();

  expect(cropPreview).toHaveBeenCalledWith(
    { uri: 'file:///cache/preview.jpg', width: 1024, height: 768 },
    expect.objectContaining({ width: expect.closeTo(0.95, 6) as number }),
    false,
  );
  expect(adjustPhoto).toHaveBeenCalledWith('file:///cache/preview-crop.jpg', { warmth: 0.3, tint: 0, exposure: 0, auto: false });
  expect(screen.getByLabelText('Warmth')).toHaveAccessibilityValue({ now: 30, text: 'Warmer, 30' });
});

test('a slider at rest asks for one color fix, not one per render', async () => {
  await openEditor();
  jest.useFakeTimers();

  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));
  await fireEvent(screen.getByLabelText('Exposure'), 'valueChange', -40);
  for (let step = 0; step < 10; step += 1) {
    await act(async () => {
      jest.advanceTimersByTime(200);
      await Promise.resolve();
    });
  }
  jest.useRealTimers();

  expect(adjustPhoto).toHaveBeenCalledTimes(1);
  expect(adjustPhoto).toHaveBeenCalledWith('file:///cache/preview.jpg', { warmth: 0, tint: 0, exposure: -0.4, auto: false });
});

test('each switch row is one 44 pt control: its label toggles it too', async () => {
  await openEditor();
  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));
  const auto = screen.getByRole('switch', { name: 'Auto white balance' });

  expect(auto).not.toBeChecked();
  expect((StyleSheet.flatten(auto.props.style as object) as { minHeight?: number }).minHeight).toBeGreaterThanOrEqual(layout.minHitTarget);
  await fireEvent.press(screen.getByText('Takes out a yellow or blue cast'));
  expect(auto).toBeChecked();
});

test('the sliders are bipolar (no fill from the left), seek on a tap on iOS, and the switch is themed', async () => {
  await openEditor();
  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));

  for (const label of ['Warmth', 'Tint', 'Exposure']) {
    const slider = screen.getByLabelText(label);
    expect(slider.props.minimumTrackTintColor).toBe(slider.props.maximumTrackTintColor as string);
    expect(slider).toHaveProp('tapToSeek', true);
  }
  // React Native's Switch hands its colors to the native view as these props (iOS under Jest).
  const toggle = screen.getByTestId('photo-edit-auto-switch', { includeHiddenElements: true });
  expect(toggle).toHaveProp('thumbTintColor', palettes.light.onFill);
  expect(toggle).toHaveProp('onTintColor', palettes.light.accentBright);
  expect(toggle).toHaveProp('tintColor', palettes.light.nightTrack);
});

// The editor is dark whatever the phone shows, so its shared controls take the dark palette on a light phone too.
test('on a light phone the editor still draws its tabs in the dark palette', async () => {
  await openEditor(STORED);

  expect(StyleSheet.flatten(screen.getByRole('tab', { name: 'Crop' }).props.style)).toMatchObject({ backgroundColor: palettes.dark.selected });
});

test('a photo that may be transparent sits on the checkerboard, in both tabs', async () => {
  await openEditor(STORED);
  expect(screen.getByTestId('crop-checkerboard')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));
  expect(screen.getByTestId('color-checkerboard')).toBeOnTheScreen();
});

test('a color preview that fails says so without promising Done will work', async () => {
  jest.mocked(adjustPhoto).mockRejectedValue(new Error('decode failed'));
  await openEditor();
  jest.useFakeTimers();
  await fireEvent.press(screen.getByRole('tab', { name: 'Color' }));
  await fireEvent(screen.getByLabelText('Tint'), 'valueChange', -20);
  await act(async () => {
    jest.advanceTimersByTime(200);
    await Promise.resolve();
  });
  jest.useRealTimers();

  expect(screen.getByText("Couldn't preview this change. Try again, or Reset.")).toBeOnTheScreen();
});

test('Reset puts the crop and the colors back', async () => {
  await openEditor();
  await fireEvent(screen.getByLabelText('Left edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(screen.getByLabelText('Left edge')).toHaveAccessibilityValue({ text: '5% off the left' });

  await fireEvent.press(screen.getByRole('button', { name: 'Reset' }));

  expect(screen.getByLabelText('Left edge')).toHaveAccessibilityValue({ text: '0% off the left' });
  expect(screen.getByRole('button', { name: 'Reset' })).toBeDisabled();
});

test('Done renders the edit at full size and hands it back', async () => {
  await openEditor();
  await fireEvent(screen.getByLabelText('Top edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  await expect(result).resolves.toEqual({ uri: 'file:///cache/edit.jpg', cutOut: false });
  expect(renderEdit).toHaveBeenCalledWith(
    SHOT.source,
    { crop: expect.objectContaining({ y: expect.closeTo(0.05, 6) as number }) as object, color: { warmth: 0, tint: 0, exposure: 0, auto: false } },
    1024 / 768,
  );
  expect(router.back).toHaveBeenCalledTimes(1);
});

test('Done with nothing changed hands back the photo itself', async () => {
  jest.mocked(renderEdit).mockResolvedValue(null);
  await openEditor();

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  await expect(result).resolves.toEqual({ uri: 'file:///cache/shot.jpg', cutOut: false });
});

test('a stored photo offers its cut-out again, and the choice travels with Done', async () => {
  await openEditor(STORED);
  const cutOut = screen.getByRole('switch', { name: 'Remove the background again' });
  expect(cutOut).not.toBeChecked();

  await fireEvent.press(cutOut);
  expect(cutOut).toBeChecked();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  await expect(result).resolves.toEqual({ uri: 'file:///cache/edit.jpg', cutOut: true });
});

test('a camera shot never offers the cut-out choice', async () => {
  await openEditor(SHOT);

  expect(screen.queryByRole('switch', { name: 'Remove the background again' })).not.toBeOnTheScreen();
});

test('a failed save says so and stays open', async () => {
  jest.mocked(renderEdit).mockRejectedValue(new Error('out of memory'));
  await openEditor();

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));

  expect(screen.getByText("Couldn't save the edit. Try again.")).toBeOnTheScreen();
  expect(router.back).not.toHaveBeenCalled();
  expect(currentEditRequest()).toBe(SHOT);
});

test('a photo that cannot be opened says so, and Close hands back nothing', async () => {
  jest.mocked(makePreview).mockRejectedValue(new Error('unreadable'));
  await openEditor();

  expect(screen.getByText("Couldn't open this photo.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Close' }));

  await expect(result).resolves.toBeNull();
});

test('Cancel, or leaving any other way, hands back nothing and deletes the working copies', async () => {
  await openEditor();
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await expect(result).resolves.toBeNull();
  expect(router.back).toHaveBeenCalledTimes(1);

  await openEditor();
  await screen.unmount();
  await expect(result).resolves.toBeNull();
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/preview.jpg');
});

test('Cancel while saving leaves once, and the late render is deleted', async () => {
  let finishRender: ((uri: string) => void) | undefined;
  jest.mocked(renderEdit).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishRender = resolve;
      }),
  );
  await openEditor();
  await fireEvent(screen.getByLabelText('Left edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await expect(result).resolves.toBeNull();
  await screen.unmount();
  await act(async () => {
    finishRender?.('file:///cache/late-edit.jpg');
    await Promise.resolve();
  });

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/late-edit.jpg');
});

test('a render that lands after Cancel, before the screen is gone, is deleted, not handed back', async () => {
  let finishRender: ((uri: string) => void) | undefined;
  jest.mocked(renderEdit).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishRender = resolve;
      }),
  );
  await openEditor();
  await fireEvent(screen.getByLabelText('Left edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });

  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
  await act(async () => {
    finishRender?.('file:///cache/late-edit.jpg');
    await Promise.resolve();
  });

  await expect(result).resolves.toBeNull();
  expect(router.back).toHaveBeenCalledTimes(1);
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/late-edit.jpg');
});

test('a working copy that arrives after the editor closed is deleted too', async () => {
  let finishPreview: ((preview: { uri: string; width: number; height: number }) => void) | undefined;
  jest.mocked(makePreview).mockImplementation(
    () =>
      new Promise((resolve) => {
        finishPreview = resolve;
      }),
  );
  await openEditor();
  await screen.unmount();

  await act(async () => {
    finishPreview?.({ uri: 'file:///cache/late-preview.jpg', width: 1024, height: 768 });
    await Promise.resolve();
  });

  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/late-preview.jpg');
});

test('a deep link with nothing to edit leaves at once', async () => {
  await render(<PhotoEditScreen />);

  expect(router.back).toHaveBeenCalledTimes(1);
  expect(makePreview).not.toHaveBeenCalled();
});
