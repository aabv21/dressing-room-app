import type { NativeCropRect } from '../../../modules/garment-cutout';
import { OVAL, REGIONS, sampleRects, toPhotoRect } from '../selfieFrame';

function expectRect(actual: NativeCropRect | undefined, expected: NativeCropRect): void {
  expect(actual?.x).toBeCloseTo(expected.x, 9);
  expect(actual?.y).toBeCloseTo(expected.y, 9);
  expect(actual?.width).toBeCloseTo(expected.width, 9);
  expect(actual?.height).toBeCloseTo(expected.height, 9);
}

const VIEWFINDER = { width: 300, height: 400 };
const rect = { x: 0.1, y: 0.2, width: 0.3, height: 0.4 };

test('the oval sits in the middle of the 3:4 viewfinder, head-shaped', () => {
  expect(OVAL).toEqual({ x: 0.2, y: 0.17, width: 0.6, height: 0.62 });
  expect(OVAL.x + OVAL.width / 2).toBeCloseTo(0.5, 9);
});

describe('toPhotoRect (the preview shows the whole photo, letterboxed: contain)', () => {
  test('a photo with the viewfinder’s shape fills it exactly: the rect is the same (iOS crops the photo to the preview)', () => {
    expectRect(toPhotoRect(rect, VIEWFINDER, { width: 3000, height: 4000 }), rect);
  });

  test('a taller photo is shown with bars left and right: the rect is measured on the narrower picture', () => {
    // 9:16 contained in 300 × 400 is 225 px wide, 37.5 px in from each side.
    expectRect(toPhotoRect(rect, VIEWFINDER, { width: 900, height: 1600 }), {
      x: (30 - 37.5) / 225,
      y: 0.2,
      width: 90 / 225,
      height: 0.4,
    });
  });

  test('a wider photo is shown with bars above and below', () => {
    // 4:3 landscape contained in 300 × 400 is 225 px tall, 87.5 px down from the top.
    expectRect(toPhotoRect(rect, VIEWFINDER, { width: 4000, height: 3000 }), {
      x: 0.1,
      y: (80 - 87.5) / 225,
      width: 0.3,
      height: 160 / 225,
    });
  });
});

describe('sampleRects', () => {
  const rects = sampleRects(VIEWFINDER, { width: 3000, height: 4000 });

  test('hair, left eye, right eye, left cheek, right cheek, placed inside the oval', () => {
    expect(rects).toHaveLength(5);
    const inOval = ({ x, y, width, height }: NativeCropRect): NativeCropRect => ({
      x: OVAL.x + x * OVAL.width,
      y: OVAL.y + y * OVAL.height,
      width: width * OVAL.width,
      height: height * OVAL.height,
    });
    expectRect(rects[0], inOval(REGIONS.hair));
    expectRect(rects[1], inOval(REGIONS.eyes[0]));
    expectRect(rects[2], inOval(REGIONS.eyes[1]));
    expectRect(rects[3], inOval(REGIONS.cheeks[0]));
    expectRect(rects[4], inOval(REGIONS.cheeks[1]));
    expectRect(rects[0], { x: 0.416, y: 0.1948, width: 0.168, height: 0.0496 });
  });

  test('the pairs mirror each other, so the front camera’s mirroring changes nothing', () => {
    for (const [left, right] of [
      [rects[1], rects[2]],
      [rects[3], rects[4]],
    ] as const) {
      expect((left?.x ?? 0) + (right?.x ?? 0) + (right?.width ?? 0)).toBeCloseTo(1, 9);
      expect(left?.y).toBeCloseTo(right?.y ?? -1, 9);
    }
    expect((rects[0]?.x ?? 0) * 2 + (rects[0]?.width ?? 0)).toBeCloseTo(1, 9);
  });

  test('every rect stays inside a photo of the viewfinder’s shape or a taller one (a wider one is clamped when sampled)', () => {
    for (const photo of [
      { width: 3000, height: 4000 },
      { width: 900, height: 1600 },
    ]) {
      for (const r of sampleRects(VIEWFINDER, photo)) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.width).toBeLessThanOrEqual(1);
        expect(r.y + r.height).toBeLessThanOrEqual(1);
      }
    }
  });
});
