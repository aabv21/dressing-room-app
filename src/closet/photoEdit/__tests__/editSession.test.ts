import { router } from 'expo-router';

import { currentEditRequest, finishEdit, openPhotoEditor, type EditRequest } from '../editSession';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

const shot: EditRequest = { source: { uri: 'file:///cache/shot.jpg', alpha: false }, offerCutOut: false };
const stored: EditRequest = { source: { uri: 'file:///cache/garment.webp', alpha: true }, offerCutOut: true };

afterEach(() => {
  const held = currentEditRequest();
  if (held !== null) finishEdit(held, null);
});

test('opening holds the request in memory and pushes the editor, with no route param', async () => {
  const result = openPhotoEditor(shot);

  expect(currentEditRequest()).toBe(shot);
  expect(router.push).toHaveBeenCalledWith('/photo-edit');

  finishEdit(shot, { uri: 'file:///cache/edited.jpg', cutOut: false });
  await expect(result).resolves.toEqual({ uri: 'file:///cache/edited.jpg', cutOut: false });
  expect(currentEditRequest()).toBeNull();
});

test('a second open cancels the first', async () => {
  const first = openPhotoEditor(shot);
  const second = openPhotoEditor(stored);

  await expect(first).resolves.toBeNull();
  expect(currentEditRequest()).toBe(stored);
  finishEdit(stored, null);
  await expect(second).resolves.toBeNull();
});

test('finishing a request that is no longer held changes nothing', async () => {
  void openPhotoEditor(shot);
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
