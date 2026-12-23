// "Import a closet": each phase's copy and actions, with the flow itself (useClosetImport) mocked.
import { fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';

import type { ImportPhase } from '../account/useClosetImport';
import ImportScreen from '../app/import';

// Records whether the screen blocks leaving (the back gesture, hardware back) and what it does if tried.
const mockPrevent = { active: false, onAttempt: undefined as (() => void) | undefined };
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), canGoBack: jest.fn(() => true), replace: jest.fn() },
  usePreventRemove: (prevent: boolean, callback: () => void) => {
    mockPrevent.active = prevent;
    mockPrevent.onAttempt = prevent ? callback : undefined;
  },
}));
const mockFlow = { phase: { kind: 'idle' } as ImportPhase, choose: jest.fn(), start: jest.fn(), reset: jest.fn() };
jest.mock('../account/useClosetImport', () => ({ useClosetImport: () => mockFlow }));

function showing(phase: ImportPhase): void {
  mockFlow.phase = phase;
}

beforeEach(() => {
  jest.clearAllMocks();
  showing({ kind: 'idle' });
});

test('says what an import adds and what it leaves alone, and opens the picker', async () => {
  await render(<ImportScreen />);

  expect(screen.getByRole('header', { name: 'Import a closet' })).toBeOnTheScreen();
  expect(screen.getByText(/Nothing already here is replaced, your profile stays as it is, and it uses none of your AI uses/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Choose the .zip file' }));
  expect(mockFlow.choose).toHaveBeenCalledTimes(1);
});

test('lists what the file holds before anything is written, and imports on Import', async () => {
  showing({ kind: 'preview', counts: { garments: 3, outfits: 1, wears: 2, plans: 0, trips: 1, wishlist: 1, photos: 4 }, invalid: 2 });
  await render(<ImportScreen />);

  expect(screen.getByText('This file has:')).toBeOnTheScreen();
  for (const line of ['3 garments', '1 saved outfit', '2 outfits in your diary', '1 saved trip', '1 wishlist item', '4 with photos']) {
    expect(screen.getByText(line)).toBeOnTheScreen();
  }
  expect(screen.queryByText(/planned outfit/)).toBeNull();
  expect(screen.getByText("2 entries can't be imported and will be skipped.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Import' }));
  expect(mockFlow.start).toHaveBeenCalledTimes(1);
  await fireEvent.press(screen.getByRole('button', { name: 'Choose another file' }));
  expect(mockFlow.choose).toHaveBeenCalledTimes(1);
});

test('a file with nothing to import says so and offers no Import', async () => {
  showing({ kind: 'preview', counts: { garments: 0, outfits: 0, wears: 0, plans: 0, trips: 0, wishlist: 0, photos: 0 }, invalid: 0 });
  await render(<ImportScreen />);

  expect(screen.getByText('This file has nothing to import.')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
});

test('shows the progress while it imports, with nothing to press', async () => {
  showing({ kind: 'importing', done: 4, total: 12 });
  await render(<ImportScreen />);

  expect(screen.getByText('Importing (4 of 12)…')).toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Import' })).toBeNull();
});

test('while it imports, leaving is blocked: the back button is disabled and a back gesture stays', async () => {
  showing({ kind: 'importing', done: 4, total: 12 });
  await render(<ImportScreen />);

  expect(mockPrevent.active).toBe(true);
  expect(screen.getByRole('button', { name: 'Back' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  mockPrevent.onAttempt?.();
  expect(router.back).not.toHaveBeenCalled();
  expect(screen.getByText('Importing (4 of 12)…')).toBeOnTheScreen();
});

test('before and after an import, leaving is free', async () => {
  await render(<ImportScreen />);
  expect(mockPrevent.active).toBe(false);
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});

test('reports what was added, what was already there and what was skipped, and Done goes back', async () => {
  showing({ kind: 'done', report: { added: { garments: 3, outfits: 2, wears: 2, plans: 0, trips: 1, wishlist: 1 }, alreadyThere: 1, skipped: 2 } });
  await render(<ImportScreen />);

  expect(screen.getByText('Imported. Your photos keep uploading in the background.')).toBeOnTheScreen();
  expect(screen.getByText('3 garments')).toBeOnTheScreen();
  expect(screen.getByText('1 was already in this account, so it was left as it was.')).toBeOnTheScreen();
  expect(screen.getByText("2 couldn't be imported: unreadable, for a past day, over a list's limit or tied to a piece that wasn't imported.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Done' }));
  expect(router.back).toHaveBeenCalled();
});

test('a failure that can resume offers Import again; one about the file offers another file', async () => {
  showing({ kind: 'error', message: 'import.error.network', canRetry: true });
  const view = await render(<ImportScreen />);

  expect(screen.getByText("Couldn't finish the import. Check your internet and tap Import again: it picks up where it stopped.")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Import again' }));
  expect(mockFlow.start).toHaveBeenCalledTimes(1);

  showing({ kind: 'error', message: 'import.error.notExport', canRetry: false });
  await view.rerender(<ImportScreen />);
  expect(screen.getByText(/This isn't a Dressing Room export/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Choose another file' }));
  expect(mockFlow.choose).toHaveBeenCalledTimes(1);
});
