import {
  CROP_HANDLES,
  doubleTapView,
  rectFromScreen,
  snapBox,
  visibleRect,
  cropDecodeSide,
  cutOff,
  fitFrame,
  FULL_RECT,
  handlePoint,
  IDENTITY_VIEW,
  isFullRect,
  MAX_ZOOM,
  MIN_CROP,
  moveRect,
  nudgeHandle,
  pinchView,
  rectOnScreen,
  resizeRect,
  toPixelRect,
  type CropRect,
} from '../cropRect';

function expectRect(actual: CropRect, expected: CropRect): void {
  expect(actual.x).toBeCloseTo(expected.x, 6);
  expect(actual.y).toBeCloseTo(expected.y, 6);
  expect(actual.width).toBeCloseTo(expected.width, 6);
  expect(actual.height).toBeCloseTo(expected.height, 6);
}

describe('resizeRect', () => {
  test('moves only the dragged corner', () => {
    expectRect(resizeRect(FULL_RECT, 'topLeft', 0.2, 0.1), { x: 0.2, y: 0.1, width: 0.8, height: 0.9 });
    expectRect(resizeRect(FULL_RECT, 'bottomRight', -0.1, -0.2), { x: 0, y: 0, width: 0.9, height: 0.8 });
  });

  test('an edge ignores the other axis', () => {
    expectRect(resizeRect(FULL_RECT, 'top', 0.3, 0.25), { x: 0, y: 0.25, width: 1, height: 0.75 });
    expectRect(resizeRect(FULL_RECT, 'right', -0.4, 0.5), { x: 0, y: 0, width: 0.6, height: 1 });
  });

  test('never goes past the image or below the minimum', () => {
    expectRect(resizeRect(FULL_RECT, 'left', -0.3, 0), FULL_RECT);
    expect(resizeRect(FULL_RECT, 'right', -2, 0).width).toBeCloseTo(MIN_CROP, 6);
    const squeezed = resizeRect({ x: 0.2, y: 0.2, width: 0.5, height: 0.5 }, 'bottomLeft', 0.9, -0.9);
    expectRect(squeezed, { x: 0.7 - MIN_CROP, y: 0.2, width: MIN_CROP, height: MIN_CROP });
  });
});

describe('a box that starts smaller than MIN_CROP (a detected watch or sunglasses)', () => {
  const watch = { x: 0.05, y: 0.6, width: 0.07, height: 0.08 };

  test('a small drag moves only the dragged edge: the box never jumps to the minimum', () => {
    expectRect(resizeRect(watch, 'right', 0.01, 0), { x: 0.05, y: 0.6, width: 0.08, height: 0.08 });
    expectRect(resizeRect(watch, 'top', 0, -0.01), { x: 0.05, y: 0.59, width: 0.07, height: 0.09 });
  });

  test('it can’t be squeezed below its own size, and a box at least MIN_CROP keeps MIN_CROP as its floor', () => {
    expectRect(resizeRect(watch, 'right', -0.5, 0), watch);
    expectRect(resizeRect(watch, 'bottomRight', -0.5, -0.5), watch);
    expect(resizeRect({ x: 0, y: 0, width: 0.5, height: 0.5 }, 'right', -2, 0).width).toBeCloseTo(MIN_CROP, 6);
  });
});

test('moveRect keeps the rect inside the image', () => {
  expectRect(moveRect({ x: 0.5, y: 0.5, width: 0.4, height: 0.4 }, 0.5, -1), { x: 0.6, y: 0, width: 0.4, height: 0.4 });
  expectRect(moveRect({ x: 0.2, y: 0.3, width: 0.4, height: 0.4 }, 0.1, 0.1), { x: 0.3, y: 0.4, width: 0.4, height: 0.4 });
});

describe('nudgeHandle', () => {
  test('cuts more, or less, on the sides the handle holds', () => {
    const cut = nudgeHandle(FULL_RECT, 'bottomRight', 1);
    expectRect(cut, { x: 0, y: 0, width: 0.95, height: 0.95 });
    expectRect(nudgeHandle(cut, 'bottomRight', -1), FULL_RECT);
    expectRect(nudgeHandle(FULL_RECT, 'left', 1), { x: 0.05, y: 0, width: 0.95, height: 1 });
  });

  test('can never cut less than nothing', () => {
    expectRect(nudgeHandle(FULL_RECT, 'left', -1), FULL_RECT);
    expectRect(nudgeHandle(FULL_RECT, 'topRight', -1), FULL_RECT);
  });

  test('every handle has a direction', () => {
    for (const handle of CROP_HANDLES) {
      expect(isFullRect(nudgeHandle(FULL_RECT, handle, 1))).toBe(false);
    }
  });
});

test('cutOff reads what each side loses', () => {
  const sides = cutOff({ x: 0.1, y: 0.2, width: 0.5, height: 0.6 });
  expect(sides.left).toBeCloseTo(0.1, 6);
  expect(sides.top).toBeCloseTo(0.2, 6);
  expect(sides.right).toBeCloseTo(0.4, 6);
  expect(sides.bottom).toBeCloseTo(0.2, 6);
});

test('isFullRect tolerates float noise only', () => {
  expect(isFullRect({ x: 0.0001, y: 0, width: 0.9999, height: 1 })).toBe(true);
  expect(isFullRect({ x: 0.01, y: 0, width: 0.99, height: 1 })).toBe(false);
});

describe('toPixelRect', () => {
  test('stays inside the bitmap after rounding', () => {
    const rect = toPixelRect({ x: 0.3333, y: 0.6667, width: 0.6667, height: 0.3333 }, 1001, 751);
    for (const value of Object.values(rect)) expect(Number.isInteger(value)).toBe(true);
    expect(rect.originX + rect.width).toBeLessThanOrEqual(1001);
    expect(rect.originY + rect.height).toBeLessThanOrEqual(751);
    expect(rect.originX).toBe(334);
    expect(rect.originY).toBe(501);
  });

  test('keeps at least one pixel', () => {
    const rect = toPixelRect({ x: 0.9999, y: 0.5, width: 0.0001, height: 0.0001 }, 100, 100);
    expect(rect.width).toBe(1);
    expect(rect.height).toBe(1);
    expect(rect.originX + rect.width).toBeLessThanOrEqual(100);
  });

  test('the full rect is the whole bitmap', () => {
    expect(toPixelRect(FULL_RECT, 640, 480)).toEqual({ originX: 0, originY: 0, width: 640, height: 480 });
  });
});

test('fitFrame keeps an inset free on every side, for the handles', () => {
  expect(fitFrame({ width: 400, height: 300 }, 0.75, 20)).toEqual({ left: 102.5, top: 20, width: 195, height: 260 });
});

test('fitFrame centers a portrait image in a landscape box', () => {
  expect(fitFrame({ width: 400, height: 300 }, 0.75)).toEqual({ left: 87.5, top: 0, width: 225, height: 300 });
  expect(fitFrame({ width: 300, height: 400 }, 1.5)).toEqual({ left: 0, top: 100, width: 300, height: 200 });
});

describe('pinchView', () => {
  const frame = { left: 0, top: 0, width: 200, height: 100 };

  test('zooms around the focal point', () => {
    expect(pinchView(IDENTITY_VIEW, { x: 100, y: 50 }, { x: 100, y: 50 }, 2, frame)).toEqual({ scale: 2, x: -100, y: -50 });
  });

  test('a moving focal pans the zoomed photo', () => {
    expect(pinchView(IDENTITY_VIEW, { x: 100, y: 50 }, { x: 130, y: 50 }, 2, frame)).toEqual({ scale: 2, x: -70, y: -50 });
  });

  test('stays between the whole photo and the maximum zoom', () => {
    expect(pinchView(IDENTITY_VIEW, { x: 100, y: 50 }, { x: 100, y: 50 }, 10, frame).scale).toBe(MAX_ZOOM);
    expect(pinchView(IDENTITY_VIEW, { x: 100, y: 50 }, { x: 100, y: 50 }, 0.5, frame)).toEqual(IDENTITY_VIEW);
    // Panned past the photo's edge: the photo keeps covering its frame.
    expect(pinchView(IDENTITY_VIEW, { x: 100, y: 50 }, { x: 400, y: 50 }, 2, frame).x).toBe(0);
  });
});

test('rectOnScreen maps the crop through the zoom', () => {
  expect(
    rectOnScreen({ x: 0.5, y: 0.5, width: 0.25, height: 0.25 }, { scale: 2, x: -100, y: -50 }, { left: 10, top: 20, width: 200, height: 100 }),
  ).toEqual({ left: 110, top: 70, width: 100, height: 50 });
});

test('handlePoint puts corners on corners and edges at their middle', () => {
  const frame = { left: 10, top: 20, width: 100, height: 50 };
  expect(handlePoint(frame, 'topLeft')).toEqual({ x: 10, y: 20 });
  expect(handlePoint(frame, 'bottomRight')).toEqual({ x: 110, y: 70 });
  expect(handlePoint(frame, 'top')).toEqual({ x: 60, y: 20 });
  expect(handlePoint(frame, 'left')).toEqual({ x: 10, y: 45 });
});

describe('cropDecodeSide', () => {
  test('a crop of the whole photo decodes at the cut-out size', () => {
    expect(cropDecodeSide(FULL_RECT, 4 / 3)).toBe(2048);
  });

  test('a smaller crop decodes larger so it keeps its pixels', () => {
    expect(cropDecodeSide({ x: 0, y: 0, width: 0.5, height: 1 }, 4 / 3)).toBe(2731);
  });

  test('never decodes past 4096 px', () => {
    expect(cropDecodeSide({ x: 0, y: 0, width: 0.25, height: 0.25 }, 4 / 3)).toBe(4096);
  });
});

describe('a zoomed crop', () => {
  const frame = { left: 0, top: 0, width: 200, height: 100 };
  const zoomed = { scale: 2, x: -100, y: -50 };

  test('the visible part of the photo is the whole of it unzoomed, its middle at 2×', () => {
    expect(visibleRect(IDENTITY_VIEW, frame)).toEqual(FULL_RECT);
    expectRect(visibleRect(zoomed, frame), { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
  });

  test('rectFromScreen undoes rectOnScreen, and clips to the photo', () => {
    const rect = { x: 0.3, y: 0.35, width: 0.3, height: 0.2 };
    expectRect(rectFromScreen(rectOnScreen(rect, zoomed, frame), zoomed, frame), rect);
    expectRect(rectFromScreen({ left: -50, top: -20, width: 400, height: 300 }, IDENTITY_VIEW, frame), FULL_RECT);
  });

  test('zooming 2× on the whole photo keeps the box on screen: the crop becomes the visible middle', () => {
    const rect = rectFromScreen(rectOnScreen(FULL_RECT, IDENTITY_VIEW, frame), zoomed, frame);
    expectRect(rect, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    // Every handle stays on the canvas: the crop's box is still the frame.
    expect(rectOnScreen(rect, zoomed, frame)).toEqual(frame);
  });

  test('a handle stops at the edge of what is visible', () => {
    const bounds = visibleRect(zoomed, frame);
    const start = { x: 0.25, y: 0.25, width: 0.5, height: 0.5 };
    expectRect(resizeRect(start, 'left', -0.3, 0, bounds), start);
    expectRect(moveRect({ x: 0.3, y: 0.3, width: 0.2, height: 0.2 }, 0.5, 0.5, bounds), { x: 0.55, y: 0.55, width: 0.2, height: 0.2 });
  });

  test('a double tap zooms 2× around the tap, and back out', () => {
    expect(doubleTapView(IDENTITY_VIEW, { x: 100, y: 50 }, frame)).toEqual(zoomed);
    expect(doubleTapView(zoomed, { x: 10, y: 10 }, frame)).toEqual(IDENTITY_VIEW);
  });
});

test('snapBox puts every edge on a device pixel, so the scrim panes meet without a seam', () => {
  const box = snapBox({ left: 10.2, top: 20.3333, width: 100.4, height: 50.25 }, 3);
  for (const edge of [box.left, box.top, box.left + box.width, box.top + box.height]) {
    expect(Math.abs(edge * 3 - Math.round(edge * 3))).toBeLessThan(1e-9);
  }
  expect(box.left).toBeCloseTo(10.3333, 3);
  expect(box.left + box.width).toBeCloseTo(110.6667, 3);
});
