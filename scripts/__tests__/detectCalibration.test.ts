/** @jest-environment node */
// scripts/__tests__/detectCalibration.test.ts
import { readFileSync } from 'node:fs';

import type { DetectedGarment } from '../../supabase/functions/_shared/detection.ts';
import {
  collectDetections,
  detectWithFunction,
  type DetectLabel,
  formatDetectReport,
  matchBoxes,
  parseDetectAnswers,
  parseDetectLabels,
  runDetectEval,
  scoreDetections,
  signInWithPassword,
} from '../detectCalibration.ts';


const read = (name: string): string => readFileSync(new URL(`../../calibration/${name}`, import.meta.url), 'utf8');
const LABELS = read('example.detect-labels.json');
const ANSWERS = read('example.detect-answers.json');

const found = (category: DetectedGarment['category'], box: DetectedGarment['box'], confidence: DetectedGarment['confidence'] = 'high'): DetectedGarment => ({
  category,
  box,
  confidence,
});

describe('matching boxes', () => {
  test('greedy by overlap and one to one: each labeled box takes the best free found box', () => {
    const labeled = [
      { category: 'shirt', box: [0, 0, 500, 500] },
      { category: 'jeans', box: [0, 450, 500, 1000] },
    ] as const;
    const pairs = matchBoxes(labeled, [found('jeans', [0, 460, 500, 1000]), found('shirt', [0, 0, 500, 480]), found('shirt', [0, 0, 500, 500])]);
    expect(pairs.map(({ labeled: l, found: f }) => [l, f])).toEqual([
      [0, 2],
      [1, 0],
    ]);
    expect(pairs[0]?.iou).toBe(1);
  });

  test('an overlap under 0.5 is a miss', () => {
    expect(matchBoxes([{ category: 'shirt', box: [0, 0, 100, 100] }], [found('shirt', [50, 0, 150, 100])])).toEqual([]);
  });
});

describe('scoring', () => {
  test('scores the fictional examples: precision, recall, mean overlap and category hits', () => {
    const labels = parseDetectLabels(LABELS);
    const answers = parseDetectAnswers(ANSWERS);
    if ('error' in labels || 'error' in answers) throw new Error('example files must parse');
    const report = scoreDetections(labels.entries, answers.answers);
    if ('error' in report) throw new Error('every example has an answer');

    expect(report.photos.map(({ id, labeled, found: f, matched, categoryHits }) => [id, labeled, f, matched, categoryHits])).toEqual([
      ['example-jeans', 1, 1, 1, 1],
      ['example-t-shirt', 1, 1, 1, 0],
      ['example-shirt', 1, 2, 1, 1],
      ['example-sneakers', 1, 0, 0, 0],
    ]);
    expect(report.totals).toMatchObject({ labeled: 4, found: 4, matched: 3, categoryHits: 2, precision: 0.75, recall: 0.75 });
    expect(report.totals.meanIoU).toBeCloseTo((198660 / 210800 + 345100 / 360600 + 1) / 3);
    expect(report.totals.categoryAccuracy).toBeCloseTo(2 / 3);
  });

  test('a matched box with another category is a hit for the box, a miss for the category', () => {
    const report = scoreDetections(
      [{ id: 'a', photo: 'a.jpg', boxes: [{ category: 't_shirt', box: [0, 0, 500, 500] }] }],
      new Map([['a', [found('shirt', [0, 0, 500, 500])]]]),
    );
    expect('error' in report ? report : report.totals).toMatchObject({ matched: 1, categoryHits: 0, categoryAccuracy: 0 });
  });

  test('nothing found leaves precision and the mean overlap undefined, never NaN', () => {
    const report = scoreDetections([{ id: 'a', photo: 'a.jpg', boxes: [{ category: 'shirt', box: [0, 0, 500, 500] }] }], new Map([['a', []]]));
    expect('error' in report ? report : report.totals).toMatchObject({ precision: null, recall: 0, meanIoU: null, categoryAccuracy: null });
  });

  test('a labeled photo without an answer is listed', () => {
    const report = scoreDetections([{ id: 'a', photo: 'a.jpg', boxes: [] }, { id: 'b', photo: 'b.jpg', boxes: [] }], new Map([['a', []]]));
    expect(report).toEqual({ error: 'missing_answers', ids: ['b'] });
  });
});

describe('the report', () => {
  test('a Markdown table per photo, then the totals', () => {
    const labels = parseDetectLabels(LABELS);
    const answers = parseDetectAnswers(ANSWERS);
    if ('error' in labels || 'error' in answers) throw new Error('example files must parse');
    const report = scoreDetections(labels.entries, answers.answers);
    if ('error' in report) throw new Error('every example has an answer');
    const text = formatDetectReport(report);
    expect(text).toContain('| Photo | Labeled | Found | Matched | Mean overlap | Category hits |');
    expect(text).toContain('| example-t-shirt | 1 | 1 | 1 | 0.96 | 0 of 1 |');
    expect(text).toContain('| example-sneakers | 1 | 0 | 0 | n/a | 0 of 0 |');
    expect(text).toContain('Precision 0.75 (3 of 4 found boxes match a labeled piece)');
    expect(text).toContain('recall 0.75 (3 of 4 labeled pieces found)');
    expect(text).toContain('category hits 2 of 3');
  });

  test('runDetectEval prints the report and exits 0', () => {
    expect(runDetectEval(LABELS, ANSWERS)).toMatchObject({ code: 0, stderr: '' });
  });

  test('runDetectEval: missing answers exit 2 with their ids; a malformed file exits 1', () => {
    const missing = runDetectEval(LABELS, '{}');
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('Missing answers: example-jeans, example-t-shirt, example-shirt, example-sneakers');
    expect(runDetectEval('[', ANSWERS).code).toBe(1);
    expect(runDetectEval(LABELS, '[]').code).toBe(1);
  });

  test('no labeled photo is not enough data: exit 2', () => {
    expect(runDetectEval('[]', '{}')).toMatchObject({ code: 2, stderr: expect.stringContaining('Not enough data') as unknown });
  });
});

describe('the files', () => {
  test.each([
    ['not JSON', '{', 'not valid JSON'],
    ['not a list', '{}', 'JSON array'],
    ['no id', '[{"photo":"a.jpg","boxes":[]}]', 'entry 1 has no id'],
    ['a repeated id', '[{"id":"a","photo":"a.jpg","boxes":[]},{"id":"a","photo":"b.jpg","boxes":[]}]', 'repeats the id a'],
    ['no photo', '[{"id":"a","boxes":[]}]', 'a has no photo'],
    ['a box that isn’t 4 numbers in 0–1000', '[{"id":"a","photo":"a.jpg","boxes":[{"category":"shirt","box":[0,0,1200,500]}]}]', 'a box 1'],
    ['corners in reverse', '[{"id":"a","photo":"a.jpg","boxes":[{"category":"shirt","box":[500,0,100,500]}]}]', 'a box 1'],
    ['an unknown category', '[{"id":"a","photo":"a.jpg","boxes":[{"category":"cape","box":[0,0,100,100]}]}]', 'a box 1'],
  ])('a labels file with %s is refused, naming where', (_name, text, detail) => {
    const parsed = parseDetectLabels(text);
    expect('error' in parsed && parsed.detail).toContain(detail);
  });

  test('an answers file must map ids to lists of found boxes', () => {
    expect(parseDetectAnswers('[]')).toMatchObject({ error: 'malformed_answers' });
    expect(parseDetectAnswers('{"a":[{"category":"cape","box":[0,0,100,100],"confidence":"high"}]}')).toMatchObject({ error: 'malformed_answers' });
    const parsed = parseDetectAnswers('{"a":[]}');
    expect('error' in parsed ? parsed : [...parsed.answers.keys()]).toEqual(['a']);
  });
});

describe('collecting', () => {
  const entries: DetectLabel[] = [
    { id: 'a', photo: 'a.jpg', boxes: [] },
    { id: 'b', photo: 'b.jpg', boxes: [] },
    { id: 'c', photo: 'c.jpg', boxes: [] },
  ];

  test('asks only for photos without an answer, keeps the ones it has, and lists the ones that failed', async () => {
    const asked: string[] = [];
    const result = await collectDetections(entries, new Map([['a', [found('shirt', [0, 0, 100, 100])]]]), (entry) => {
      asked.push(entry.id);
      return Promise.resolve(entry.id === 'c' ? null : [found('jeans', [0, 0, 200, 200])]);
    });
    expect(asked).toEqual(['b', 'c']);
    expect(result.added).toEqual(['b']);
    expect(result.failed).toEqual(['c']);
    expect([...result.answers.keys()]).toEqual(['a', 'b']);
  });

  test('stops at the day’s quota, keeping what it collected', async () => {
    const result = await collectDetections(entries, new Map(), (entry) => Promise.resolve(entry.id === 'a' ? [] : 'over_quota'));
    expect(result).toMatchObject({ added: ['a'], failed: [], overQuota: true });
  });
});

describe('the function call', () => {
  const ENV = { supabaseUrl: 'http://supabase.test', anonKey: 'anon-test' };

  /** A fetch that answers `response` and records each call. */
  function recordingFetch(response: () => Response) {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = ((url: string, init: RequestInit = {}) => {
      calls.push({ url, init });
      return Promise.resolve(response());
    }) as unknown as typeof fetch;
    return { fetchFn, calls };
  }

  const bodyOf = (init: RequestInit | undefined): unknown => JSON.parse(typeof init?.body === 'string' ? init.body : '{}');

  test('signs in with the password grant and answers the access token', async () => {
    const { fetchFn, calls } = recordingFetch(() => new Response(JSON.stringify({ access_token: 'token-1' }), { status: 200 }));
    expect(await signInWithPassword(fetchFn, ENV, 'owner@example.com', 'secret')).toBe('token-1');
    expect(calls[0]?.url).toBe('http://supabase.test/auth/v1/token?grant_type=password');
    expect(new Headers(calls[0]?.init.headers).get('apikey')).toBe('anon-test');
    expect(bodyOf(calls[0]?.init)).toEqual({ email: 'owner@example.com', password: 'secret' });
  });

  test('a refused sign-in throws with its status, never the password', async () => {
    const { fetchFn } = recordingFetch(() => new Response('{"error":"invalid_grant"}', { status: 400 }));
    const error = await signInWithPassword(fetchFn, ENV, 'owner@example.com', 'secret').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe('sign-in failed (HTTP 400)');
  });

  test('posts the photo to detect-garments as the user and answers its boxes', async () => {
    const body = { garments: [found('jeans', [100, 100, 400, 900])] };
    const { fetchFn, calls } = recordingFetch(() => new Response(JSON.stringify(body), { status: 200 }));
    expect(await detectWithFunction(fetchFn, ENV, 'token-1', 'UklGRg==', '2026-12-12')).toEqual(body.garments);
    expect(calls[0]?.url).toBe('http://supabase.test/functions/v1/detect-garments');
    expect(new Headers(calls[0]?.init.headers).get('authorization')).toBe('Bearer token-1');
    expect(bodyOf(calls[0]?.init)).toEqual({ image: 'UklGRg==', mediaType: 'image/webp', date: '2026-12-12' });
  });

  test.each([
    ['a 429', () => new Response('{"error":"over_quota"}', { status: 429 }), 'over_quota'],
    ['a 503', () => new Response('{"error":"analysis_unavailable"}', { status: 503 }), null],
    ['an answer of another shape', () => new Response('{"garments":[{"category":"cape"}]}', { status: 200 }), null],
  ] as const)('%s answers %s', async (_name, response, expected) => {
    const { fetchFn } = recordingFetch(response);
    expect(await detectWithFunction(fetchFn, ENV, 'token-1', 'UklGRg==', '2026-12-12')).toBe(expected);
  });
});
