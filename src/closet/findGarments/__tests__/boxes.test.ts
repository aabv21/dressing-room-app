// The boxes of "Several from one photo": detected boxes as padded fractions, manual boxes, and where each sits.
import { BOX_PADDING, boxesFromDetection, boxToRect, manualBox, MAX_BOXES, padRect, whereOf } from '../boxes';

test('a box in 0–1000 becomes fractions of the photo', () => {
  expect(boxToRect([100, 250, 600, 750])).toEqual({ x: 0.1, y: 0.25, width: 0.5, height: 0.5 });
});

test('padding grows each side by 6% of the box, and stops at the photo’s edges', () => {
  expect(BOX_PADDING).toBe(0.06);
  const padded = padRect({ x: 0.2, y: 0.3, width: 0.5, height: 0.25 });
  expect(padded.x).toBeCloseTo(0.17);
  expect(padded.y).toBeCloseTo(0.285);
  expect(padded.width).toBeCloseTo(0.56);
  expect(padded.height).toBeCloseTo(0.28);
  const atEdges = padRect({ x: 0, y: 0.01, width: 1, height: 0.99 });
  expect(atEdges).toEqual({ x: 0, y: 0, width: 1, height: 1 });
});

test('detected boxes keep their order, padded; low confidence starts unticked; every box keeps its background', () => {
  const boxes = boxesFromDetection([
    { category: 'shirt', box: [200, 100, 800, 500], confidence: 'high' },
    { category: 'jeans', box: [250, 450, 750, 900], confidence: 'medium' },
    { category: 'watch', box: [50, 600, 120, 680], confidence: 'low' },
  ]);
  expect(boxes.map((box) => [box.id, box.category, box.confidence, box.keep, box.cutOut])).toEqual([
    ['d1', 'shirt', 'high', true, false],
    ['d2', 'jeans', 'medium', true, false],
    ['d3', 'watch', 'low', false, false],
  ]);
  expect(boxes[0]?.rect).toEqual(padRect(boxToRect([200, 100, 800, 500])));
});

test('a manual box sits in the middle, ticked, keeping its background, with no category', () => {
  expect(manualBox(3)).toEqual({
    id: 'm3',
    rect: { x: 0.25, y: 0.25, width: 0.5, height: 0.5 },
    category: null,
    confidence: null,
    keep: true,
    cutOut: false,
  });
  expect(MAX_BOXES).toBe(8);
});

test.each([
  [{ x: 0, y: 0, width: 0.3, height: 0.3 }, 'top.left'],
  [{ x: 0.35, y: 0, width: 0.3, height: 0.2 }, 'top.center'],
  [{ x: 0.7, y: 0.1, width: 0.3, height: 0.1 }, 'top.right'],
  [{ x: 0, y: 0.4, width: 0.2, height: 0.2 }, 'middle.left'],
  [{ x: 0.25, y: 0.25, width: 0.5, height: 0.5 }, 'middle.center'],
  [{ x: 0.8, y: 0.4, width: 0.2, height: 0.2 }, 'middle.right'],
  [{ x: 0, y: 0.8, width: 0.2, height: 0.2 }, 'bottom.left'],
  [{ x: 0.3, y: 0.75, width: 0.4, height: 0.25 }, 'bottom.center'],
  [{ x: 0.7, y: 0.7, width: 0.3, height: 0.3 }, 'bottom.right'],
] as const)('whereOf(%o) is %s: the third its centre falls in', (rect, where) => {
  expect(whereOf(rect)).toBe(where);
});
