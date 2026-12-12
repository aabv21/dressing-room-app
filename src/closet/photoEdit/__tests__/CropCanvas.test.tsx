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

async function renderCanvas(rect: CropRect, onChange: OnChange = jest.fn<undefined, [CropRect]>()): Promise<OnChange> {
  await render(<CropCanvas uri="file:///photo.jpg" aspect={1} rect={rect} onChange={onChange} testID="crop" />);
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

test('a drag on a zoomed photo moves the edge by what the finger covered on the photo', async () => {
  const onChange = await renderCanvas(FULL_RECT);

  await act(() => {
    // Twice the size, around the canvas center.
    playGesture('crop-zoom', [{ scale: 2, focalX: 122, focalY: 122 }], { scale: 1, focalX: 122, focalY: 122 });
  });
  await act(() => {
    playGesture('crop-handle-left', [{ translationX: 40, translationY: 0 }]);
  });

  expectRect(onChange.mock.calls[0]?.[0], { x: 0.1, y: 0, width: 0.9, height: 1 });
});
