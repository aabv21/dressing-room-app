import { router } from 'expo-router';

import { currentEditRequest, finishEdit, openPhotoEditor, type EditRequest } from '../editSession';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const shot: EditRequest = { source: { uri: 'file:///cache/shot.jpg', alpha: false }, offerCutOut: false };
const stored: EditRequest = { source: { uri: 'file:///cache/garment.webp', alpha: true }, offerCutOut: true };

afterEach(() => {
  const held = currentEditRequest();
  if (held !== null) finishEdit(held, null);
  jest.mocked(router.push).mockClear();
});

test('opening holds the request in memory and pushes the editor, with no route param', async () => {
  const result = openPhotoEditor(shot);

  expect(currentEditRequest()).toBe(shot);
  expect(router.push).toHaveBeenCalledWith('/photo-edit');

  finishEdit(shot, { uri: 'file:///cache/edited.jpg', cutOut: false });
  await expect(result).resolves.toEqual({ uri: 'file:///cache/edited.jpg', cutOut: false });
  expect(currentEditRequest()).toBeNull();
});

test('a second open while one is held is refused: one editor, and the first keeps its request', async () => {
  const first = openPhotoEditor(shot);
  const second = openPhotoEditor(stored);

  await expect(second).resolves.toBeNull();
  expect(router.push).toHaveBeenCalledTimes(1);
  expect(currentEditRequest()).toBe(shot);
  finishEdit(shot, { uri: 'file:///cache/edited.jpg', cutOut: false });
  await expect(first).resolves.toEqual({ uri: 'file:///cache/edited.jpg', cutOut: false });
});

test('finishing a request that is no longer held changes nothing', async () => {
  const first = openPhotoEditor(shot);
  finishEdit(shot, null);
  await expect(first).resolves.toBeNull();
  const second = openPhotoEditor(stored);

  finishEdit(shot, { uri: 'file:///cache/late.jpg', cutOut: false });

  expect(currentEditRequest()).toBe(stored);
  finishEdit(stored, { uri: 'file:///cache/edited.png', cutOut: true });
  await expect(second).resolves.toEqual({ uri: 'file:///cache/edited.png', cutOut: true });
});

test('a request resolves once', async () => {
  const result = openPhotoEditor(shot);

  finishEdit(shot, null);
  finishEdit(shot, { uri: 'file:///cache/edited.jpg', cutOut: false });

  await expect(result).resolves.toBeNull();
});
