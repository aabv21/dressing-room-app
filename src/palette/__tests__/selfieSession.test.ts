import { router } from 'expo-router';

import { currentSelfieRequest, finishSelfie, openSelfie } from '../selfieSession';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

afterEach(() => {
  const held = currentSelfieRequest();
  if (held !== null) finishSelfie(held, null);
  jest.mocked(router.push).mockClear();
});

test('opening holds a request in memory and pushes the selfie screen, with no route param', async () => {
  const result = openSelfie();

  const request = currentSelfieRequest();
  expect(request).not.toBeNull();
  expect(router.push).toHaveBeenCalledWith('/selfie');

  if (request !== null) finishSelfie(request, { hair: 'black' });
  await expect(result).resolves.toEqual({ hair: 'black' });
  expect(currentSelfieRequest()).toBeNull();
});

test('a second open while one is held is refused: one camera, and the first keeps its request', async () => {
  const first = openSelfie();
  const held = currentSelfieRequest();
  await expect(openSelfie()).resolves.toBeNull();
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(currentSelfieRequest()).toBe(held);

  if (held !== null) finishSelfie(held, { contrast: 'low' });
  await expect(first).resolves.toEqual({ contrast: 'low' });
});

test('finishing a request that is no longer held changes nothing', async () => {
  const first = openSelfie();
  const stale = currentSelfieRequest();
  if (stale !== null) finishSelfie(stale, null);
  await expect(first).resolves.toBeNull();
  const second = openSelfie();
  const current = currentSelfieRequest();

  if (stale !== null) finishSelfie(stale, { hair: 'red' });

  expect(currentSelfieRequest()).toBe(current);
  if (current !== null) finishSelfie(current, { eyes: 'green' });
  await expect(second).resolves.toEqual({ eyes: 'green' });
});
