// The crop canvas: eight handles a screen reader can adjust, and gestures that commit one rect each.
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`); see src/test/reanimatedMock.ts's module doc
jest.mock('react-native-reanimated', () => require('../../../test/reanimatedMock'));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- same as above; see src/test/gestureHandlerMock.tsx
jest.mock('react-native-gesture-handler', () => require('../../../test/gestureHandlerMock'));
// The UI-thread hop back to React is a plain call under Jest.
jest.mock('react-native-worklets', () => ({
  scheduleOnRN: (fn: (...args: unknown[]) => void, ...args: unknown[]) => {
    fn(...args);
  },
}));

import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';

import { playGesture } from '../../../test/gestureHandlerMock';
import { CropCanvas } from '../CropCanvas';
import { FULL_RECT, type CropRect } from '../cropRect';

function expectRect(rect: CropRect | undefined, expected: CropRect): void {
  if (rect === undefined) throw new Error('no rect committed');
  expect(rect.x).toBeCloseTo(expected.x, 6);
  expect(rect.y).toBeCloseTo(expected.y, 6);
  expect(rect.width).toBeCloseTo(expected.width, 6);
  expect(rect.height).toBeCloseTo(expected.height, 6);
}

type OnChange = jest.Mock<undefined, [CropRect]>;

async function renderCanvas(
  rect: CropRect,
  onChange: OnChange = jest.fn<undefined, [CropRect]>(),
  transparent = false,
): Promise<OnChange> {
  await render(<CropCanvas uri="file:///photo.jpg" aspect={1} rect={rect} onChange={onChange} transparent={transparent} testID="crop" />);
  // A 244 × 244 canvas: past the handles' 22 pt inset, the square photo is 200 pt, so a point is 1/200 of it.
  await fireEvent(screen.getByTestId('crop'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 244, height: 244 } } });
  return onChange;
}

test('every handle is an adjustable control with a label and how much it cuts', async () => {
  await renderCanvas({ x: 0.1, y: 0.2, width: 0.5, height: 0.6 });

  expect(screen.getAllByRole('adjustable')).toHaveLength(8);
  expect(screen.getByLabelText('Top left corner')).toHaveAccessibilityValue({ text: '10% off the left, 20% off the top' });
  expect(screen.getByLabelText('Right edge')).toHaveAccessibilityValue({ text: '40% off the right' });
  expect(screen.getByLabelText('Bottom edge')).toHaveAccessibilityValue({ text: '20% off the bottom' });
  expect(screen.getByLabelText('The photo to crop')).toBeOnTheScreen();
});

test('increment cuts more on that side, decrement less', async () => {
  const onChange = await renderCanvas({ x: 0.1, y: 0.2, width: 0.5, height: 0.6 });

  await fireEvent(screen.getByLabelText('Left edge'), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
  expect(onChange).toHaveBeenCalledTimes(1);
  expectRect(onChange.mock.calls[0]?.[0], { x: 0.15, y: 0.2, width: 0.45, height: 0.6 });

  await fireEvent(screen.getByLabelText('Top edge'), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
  expectRect(onChange.mock.calls[1]?.[0], { x: 0.1, y: 0.15, width: 0.5, height: 0.65 });
});

test('a finished handle drag commits one rect', async () => {
  const onChange = await renderCanvas(FULL_RECT);

  await act(() => {
    playGesture('crop-handle-bottomRight', [
      { translationX: -10, translationY: -20 },
      { translationX: -20, translationY: -40 },
    ]);
  });

  expect(onChange).toHaveBeenCalledTimes(1);
  expectRect(onChange.mock.calls[0]?.[0], { x: 0, y: 0, width: 0.9, height: 0.8 });
});

test('dragging the crop area moves it, never off the photo', async () => {
  const onChange = await renderCanvas({ x: 0.1, y: 0.1, width: 0.5, height: 0.5 });

  await act(() => {
    playGesture('crop-area', [{ translationX: 200, translationY: 20 }]);
  });

  expectRect(onChange.mock.calls[0]?.[0], { x: 0.5, y: 0.2, width: 0.5, height: 0.5 });
});

/** A handle's box on the canvas, from its animated position. */
function handleBox(label: string): { left: number; top: number } {
  return StyleSheet.flatten(screen.getByLabelText(label).props.style as object) as { left: number; top: number };
}

test('pinching in on the whole photo keeps the box: the crop becomes what shows, every handle on the canvas', async () => {
  const onChange = await renderCanvas(FULL_RECT);

  await act(() => {
    // Twice the size, around the canvas center.
    playGesture('crop-zoom', [{ scale: 2, focalX: 122, focalY: 122 }], { scale: 1, focalX: 122, focalY: 122 });
  });

  expectRect(onChange.mock.calls[0]?.[0], { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  for (const label of ['Top left corner', 'Bottom right corner', 'Left edge', 'Bottom edge']) {
    const box = handleBox(label);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.left + 44).toBeLessThanOrEqual(244);
    expect(box.top + 44).toBeLessThanOrEqual(244);
  }
});

test('a drag on a zoomed photo moves the edge by what the finger covered on the photo, never past what shows', async () => {
  const onChange = await renderCanvas(FULL_RECT);
  await act(() => {
    playGesture('crop-zoom', [{ scale: 2, focalX: 122, focalY: 122 }], { scale: 1, focalX: 122, focalY: 122 });
  });

  await act(() => {
    playGesture('crop-handle-left', [{ translationX: 40, translationY: 0 }]);
  });
  expectRect(onChange.mock.calls[1]?.[0], { x: 0.35, y: 0.25, width: 0.4, height: 0.5 });

  await act(() => {
    playGesture('crop-handle-left', [{ translationX: -400, translationY: 0 }]);
  });
  expectRect(onChange.mock.calls[2]?.[0], { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
});

test('a double tap zooms 2× around the tap and back out, the box staying put (one finger, no pinch)', async () => {
  const onChange = await renderCanvas(FULL_RECT);

  await act(() => {
    playGesture('crop-double-tap', [], { x: 122, y: 122 });
  });
  expectRect(onChange.mock.calls[0]?.[0], { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });

  await act(() => {
    playGesture('crop-double-tap', [], { x: 50, y: 50 });
  });
  expectRect(onChange.mock.calls[1]?.[0], FULL_RECT);
});

test('a photo that may be transparent sits on the checkerboard; an opaque one does not', async () => {
  await renderCanvas(FULL_RECT, jest.fn<undefined, [CropRect]>(), true);
  expect(screen.getByTestId('crop-checkerboard')).toBeOnTheScreen();

  await renderCanvas(FULL_RECT);
  expect(screen.queryByTestId('crop-checkerboard')).not.toBeOnTheScreen();
});
