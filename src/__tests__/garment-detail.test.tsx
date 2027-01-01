// The garment detail screen: edit any attribute, brand, size and notes, change the status, replace the
// photo, delete; and its history (last worn, times worn, diary days, outfits it's in). Rendered
// directly with the closet, queue, repository, history and profile seams mocked.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { Alert, type AlertButton } from 'react-native';

import GarmentDetailScreen from '../app/garment/[id]';
import { usePendingPolling } from '../closet/ClosetProvider';
import { downloadGarmentPhoto } from '../closet/garmentPhotoFile';
import { garmentWearSummary } from '../closet/garmentWears';
import { openPhotoEditor } from '../closet/photoEdit/editSession';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { deleteGarment, updateGarment, type Garment } from '../closet/garmentRepository';
import { I18nProvider } from '../i18n/I18nProvider';
import { kvRemove, kvSet } from '../lib/kv';
import { listSavedOutfits } from '../outfits/savedOutfits';
import { plansKey } from '../planner/planCache';
import { garment } from '../test/garmentFixture';
import { HOUSEHOLD_OFF, mockHousehold } from '../test/householdProviderMock';

const mockParams: { id: string } = { id: 'g-1' };
// The latest `usePreventRemove` pair; `attemptRemove()` plays a back press, gesture or swipe (camera.test's pattern).
let mockPreventRemoveCallback: ((options: { repeat: () => void }) => void) | undefined;
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  useLocalSearchParams: () => mockParams,
  useIsFocused: jest.fn(() => true),
  usePreventRemove: (preventRemove: boolean, callback?: (options: { repeat: () => void }) => void) => {
    mockPreventRemoveCallback = preventRemove ? callback : undefined;
    return () => {
      mockPreventRemoveCallback = undefined;
    };
  },
}));

/** A removal attempt; returns whether the screen blocked it. */
function attemptRemove(repeat: () => void = jest.fn()): boolean {
  if (mockPreventRemoveCallback === undefined) return false;
  mockPreventRemoveCallback({ repeat });
  return true;
}

const mockCloset: { garments: Garment[]; status: 'loading' | 'ready' | 'offline' } = { garments: [], status: 'ready' };
const mockReplaceLocal = jest.fn();
const mockRemoveLocal = jest.fn();
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: mockCloset.garments,
    thumbUrls: new Map(),
    status: mockCloset.status,
    refresh: () => Promise.resolve(),
    replaceLocal: mockReplaceLocal,
    removeLocal: mockRemoveLocal,
  }),
  usePendingPolling: jest.fn(),
}));

const mockQueue = { pending: 0, failed: 0 };
const mockEnqueueReplacement = jest.fn();
jest.mock('../closet/UploadQueueProvider', () => ({
  useUploadQueue: () => ({
    pending: mockQueue.pending,
    failed: mockQueue.failed,
    enqueue: jest.fn(),
    enqueueReplacement: mockEnqueueReplacement,
    retryFailed: jest.fn(),
    discardFailed: jest.fn(),
  }),
}));

jest.mock('../closet/garmentRepository', () => ({
  updateGarment: jest.fn(),
  deleteGarment: jest.fn(),
  garmentPhotoPath: (userId: string, id: string, variant: string) => `${userId}/${id}/${variant}.webp`,
  signedPhotoUrls: jest.fn((paths: string[]) => Promise.resolve(new Map(paths.map((path) => [path, `https://signed/${path}`])))),
}));

jest.mock('expo-image-picker', () => ({
  launchImageLibraryAsync: jest.fn(),
}));

jest.mock('../closet/photoEdit/editSession', () => ({ openPhotoEditor: jest.fn() }));
jest.mock('../closet/garmentPhotoFile', () => ({ downloadGarmentPhoto: jest.fn() }));
jest.mock('../closet/upload/preparePhoto', () => ({ deletePhoto: jest.fn() }));

jest.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ userId: 'user-1' }),
}));
// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../household/HouseholdProvider', () => require('../test/householdProviderMock'));

jest.mock('../lib/localDate', () => ({ localDate: () => '2026-12-10' }));
jest.mock('../closet/garmentWears', () => ({ garmentWearSummary: jest.fn() }));
jest.mock('../outfits/savedOutfits', () => ({ listSavedOutfits: jest.fn() }));

jest.mock('../profile/profileRepository', () => ({
  getProfile: jest.fn(() => Promise.resolve({ clothing_type: 'everything' })),
}));

const mockedUpdateGarment = jest.mocked(updateGarment);
const mockedDeleteGarment = jest.mocked(deleteGarment);
const mockedCanGoBack = jest.mocked(router.canGoBack);
const mockedSummary = jest.mocked(garmentWearSummary);
const mockedSaved = jest.mocked(listSavedOutfits);

function jeans(overrides: Partial<Garment> = {}): Garment {
  return garment({
    id: 'g-1',
    extraction_status: 'done',
    reviewed_at: '2026-11-08T12:30:00.000Z',
    category: 'jeans',
    colors: ['navy'],
    pattern: 'solid',
    material: 'denim',
    formality: 2,
    seasons: ['spring', 'autumn'],
    warmth: 2,
    fit: 'regular',
    occasions: ['university'],
    wear_count: 3,
    photo_version: 2,
    ...overrides,
  });
}

const NETWORK_ERROR = "Couldn't save. Check your internet and try again.";

// The same day as `localDate` above: a saved date shows its year once the real year is another.
beforeAll(() => {
  jest.useFakeTimers({
    now: new Date(2026, 11, 10, 10, 0),
    doNotFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate', 'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'],
  });
});

beforeEach(() => {
  jest.clearAllMocks();
  mockHousehold.current = HOUSEHOLD_OFF;
  mockParams.id = 'g-1';
  mockCloset.garments = [jeans()];
  mockCloset.status = 'ready';
  mockQueue.pending = 0;
  mockQueue.failed = 0;
  mockedCanGoBack.mockReturnValue(true);
  mockedSummary.mockResolvedValue({ days: [], thisMonth: 0 });
  mockedSaved.mockResolvedValue([]);
  kvRemove(plansKey('user-1'));
});

async function renderDetail(): Promise<void> {
  await render(<GarmentDetailScreen />);
  // Let the photo signing and the profile read settle.
  await waitFor(() => {
    expect(screen.getByLabelText('Garment photo')).toBeOnTheScreen();
  });
}

/** Stubs `Alert.alert` and presses its destructive button. */
function confirmEveryAlert(): jest.SpyInstance {
  return jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons?: AlertButton[]) => {
    buttons?.find((button) => button.style === 'destructive')?.onPress?.();
  });
}

test('shows the garment: title, full photo cached by version, wear count and status', async () => {
  await renderDetail();

  expect(screen.getByRole('header', { name: 'Jeans' })).toBeOnTheScreen();
  expect(screen.getByLabelText('Garment photo').props.source).toEqual([
    expect.objectContaining({ uri: 'https://signed/user-1/g-1/full.webp', cacheKey: 'g-1:full:2' }),
  ]);
  expect(screen.getByText('3 wears')).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Available' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'Solid' })).toBeChecked();
});

test('editing the pattern and saving sends only the changed field', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: true });
  await renderDetail();

  await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  await waitFor(() => {
    expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), pattern: 'striped' });
  });
  expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { pattern: 'striped' });
});

test('Save is disabled until a value differs from the stored one', async () => {
  await renderDetail();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

  await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();

  // Back to the stored value: nothing to save again.
  await fireEvent.press(screen.getByRole('radio', { name: 'Solid' }));
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
});

test('a network error keeps the edited value and shows the message', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: false, error: 'network' });
  await renderDetail();

  await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

  expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Striped' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  expect(mockReplaceLocal).not.toHaveBeenCalled();
});

test('choosing "In the laundry" saves the status at once', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: true });
  await renderDetail();

  await fireEvent.press(screen.getByRole('radio', { name: 'In the laundry' }));

  expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { status: 'laundry' });
  expect(screen.getByRole('radio', { name: 'In the laundry' })).toBeChecked();
  await waitFor(() => {
    expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), status: 'laundry' });
  });
});

test('a status that fails to save reverts and shows the message', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: false, error: 'network' });
  await renderDetail();

  await fireEvent.press(screen.getByRole('radio', { name: 'In the laundry' }));

  expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Available' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'In the laundry' })).not.toBeChecked();
  expect(mockReplaceLocal).not.toHaveBeenCalled();
});

test('the "Use in suggestions" switch is on by default and saves suggest at once', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: true });
  await renderDetail();

  const toggle = screen.getByRole('switch', { name: 'Use in suggestions' });
  expect(toggle).toBeChecked();
  await fireEvent(toggle, 'valueChange', false);

  expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { suggest: false });
  await waitFor(() => {
    expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), suggest: false });
  });
  expect(screen.getByRole('switch', { name: 'Use in suggestions' })).not.toBeChecked();
});

describe('in a household', () => {
  const HOME = {
    id: 'h-1',
    name: 'Home',
    role: 'owner' as const,
    members: [
      { userId: 'user-1', displayName: 'Ana', role: 'owner' as const, joinedAt: '2026-12-01T10:00:00Z' },
      { userId: 'bea', displayName: 'Bea', role: 'member' as const, joinedAt: '2026-12-02T10:00:00Z' },
    ],
  };

  beforeEach(() => {
    mockHousehold.current = { ...HOUSEHOLD_OFF, enabled: true, household: HOME };
  });

  test('"Share with household" says what members see and saves the visibility at once', async () => {
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    await renderDetail();

    const toggle = screen.getByRole('switch', { name: 'Share with household' });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText('Your household sees this piece, its photo and details, notes and price included, and can borrow it.')).toBeOnTheScreen();
    await fireEvent(toggle, 'valueChange', true);

    expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { visibility: 'household' });
    await waitFor(() => {
      expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), visibility: 'household' });
    });
  });

  test('a sharing switch that fails to save reverts', async () => {
    mockCloset.garments = [jeans({ visibility: 'household' })];
    mockedUpdateGarment.mockResolvedValue({ ok: false, error: 'network' });
    await renderDetail();

    await fireEvent(screen.getByRole('switch', { name: 'Share with household' }), 'valueChange', false);

    expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
    expect(screen.getByRole('switch', { name: 'Share with household' })).toBeChecked();
  });

  test('a piece a member borrowed says who has it, and Available is how it comes back', async () => {
    mockCloset.garments = [jeans({ visibility: 'household', status: 'lent', lent_to: 'bea' })];
    await renderDetail();
    expect(screen.getByText('With Bea. Choose Available when it comes back.')).toBeOnTheScreen();
  });

  test('alone in the household the switch is there, so pieces are ready when someone joins', async () => {
    mockHousehold.current = { ...mockHousehold.current, household: { ...HOME, members: HOME.members.slice(0, 1) } };
    await renderDetail();
    expect(screen.getByRole('switch', { name: 'Share with household' })).toBeOnTheScreen();
  });
});

test('outside a household there is no sharing switch', async () => {
  await renderDetail();
  expect(screen.queryByRole('switch', { name: 'Share with household' })).toBeNull();
});

test('a row cached by an older build (no suggest field) shows the switch on', async () => {
  mockCloset.garments = [{ ...jeans(), suggest: undefined } as unknown as Garment];
  await renderDetail();

  expect(screen.getByRole('switch', { name: 'Use in suggestions' })).toBeChecked();
});

test('a garment taken out of suggestions can be put back', async () => {
  mockCloset.garments = [jeans({ suggest: false })];
  mockedUpdateGarment.mockResolvedValue({ ok: true });
  await renderDetail();

  const toggle = screen.getByRole('switch', { name: 'Use in suggestions' });
  expect(toggle).not.toBeChecked();
  await fireEvent(toggle, 'valueChange', true);

  expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { suggest: true });
});

test('a suggestions switch that fails to save reverts and shows the message', async () => {
  mockedUpdateGarment.mockResolvedValue({ ok: false, error: 'network' });
  await renderDetail();

  await fireEvent(screen.getByRole('switch', { name: 'Use in suggestions' }), 'valueChange', false);

  expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
  expect(screen.getByRole('switch', { name: 'Use in suggestions' })).toBeChecked();
  expect(mockReplaceLocal).not.toHaveBeenCalled();
});

test('the selected status can not be cleared', async () => {
  await renderDetail();

  await fireEvent.press(screen.getByRole('radio', { name: 'Available' }));

  expect(screen.getByRole('radio', { name: 'Available' })).toBeChecked();
  expect(mockedUpdateGarment).not.toHaveBeenCalled();
});

test('delete asks first, then deletes, drops the garment locally and goes back', async () => {
  const alert = confirmEveryAlert();
  mockedDeleteGarment.mockResolvedValue({ ok: true });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

  expect(alert).toHaveBeenCalledWith('Delete this garment?', expect.any(String), expect.any(Array));
  await waitFor(() => {
    expect(router.back).toHaveBeenCalled();
  });
  expect(mockedDeleteGarment).toHaveBeenCalledWith('user-1', 'g-1');
  expect(mockRemoveLocal).toHaveBeenCalledWith('g-1');
  alert.mockRestore();
});

test('a deep-linked delete with no history lands on the closet', async () => {
  const alert = confirmEveryAlert();
  mockedDeleteGarment.mockResolvedValue({ ok: true });
  mockedCanGoBack.mockReturnValue(false);
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

  await waitFor(() => {
    expect(router.replace).toHaveBeenCalledWith('/closet');
  });
  expect(router.back).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('cancelling the confirm deletes nothing', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

  expect(alert).toHaveBeenCalled();
  expect(mockedDeleteGarment).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('a failed delete keeps the screen and shows the message', async () => {
  const alert = confirmEveryAlert();
  mockedDeleteGarment.mockResolvedValue({ ok: false, error: 'network' });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

  expect(await screen.findByText("Couldn't delete. Check your internet and try again.")).toBeOnTheScreen();
  expect(screen.getByRole('header', { name: 'Jeans' })).toBeOnTheScreen();
  expect(mockRemoveLocal).not.toHaveBeenCalled();
  expect(router.back).not.toHaveBeenCalled();
  alert.mockRestore();
});

const STORED = 'file:///cache/garment-edit-g-1.webp';

test('Edit photo opens the stored photo in the editor and queues the edit as a replacement', async () => {
  jest.mocked(downloadGarmentPhoto).mockResolvedValue(STORED);
  jest.mocked(openPhotoEditor).mockResolvedValue({ uri: 'file:///cache/edit.png', cutOut: true });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit photo' }));

  await waitFor(() => {
    expect(mockEnqueueReplacement).toHaveBeenCalledWith('g-1', 'file:///cache/edit.png', { cutOut: true });
  });
  expect(downloadGarmentPhoto).toHaveBeenCalledWith(expect.objectContaining({ id: 'g-1', user_id: 'user-1' }));
  // The stored photo may already be a cut-out: transparent, and offered the cut-out again.
  expect(openPhotoEditor).toHaveBeenCalledWith({ source: { uri: STORED, alpha: true }, offerCutOut: true });
  expect(deletePhoto).toHaveBeenCalledWith(STORED);
  expect(deletePhoto).toHaveBeenCalledWith('file:///cache/edit.png');
});

test('a photo that cannot be downloaded says so and opens nothing', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  jest.mocked(downloadGarmentPhoto).mockRejectedValue(new Error('offline'));
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit photo' }));

  await waitFor(() => {
    expect(alert).toHaveBeenCalledWith("Couldn't load the photo. Check your internet and try again.");
  });
  expect(openPhotoEditor).not.toHaveBeenCalled();
  expect(mockEnqueueReplacement).not.toHaveBeenCalled();
});

test('a cancelled edit, or one that changed nothing, queues nothing', async () => {
  jest.mocked(downloadGarmentPhoto).mockResolvedValue(STORED);
  jest.mocked(openPhotoEditor).mockResolvedValueOnce(null).mockResolvedValueOnce({ uri: STORED, cutOut: false });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit photo' }));
  await waitFor(() => {
    expect(deletePhoto).toHaveBeenCalledTimes(1);
  });
  await fireEvent.press(screen.getByRole('button', { name: 'Edit photo' }));
  await waitFor(() => {
    expect(deletePhoto).toHaveBeenCalledTimes(2);
  });

  expect(mockEnqueueReplacement).not.toHaveBeenCalled();
  expect(deletePhoto).toHaveBeenNthCalledWith(2, STORED);
});

test('the stored photo kept as it is can still have its background removed again', async () => {
  jest.mocked(downloadGarmentPhoto).mockResolvedValue(STORED);
  jest.mocked(openPhotoEditor).mockResolvedValue({ uri: STORED, cutOut: true });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Edit photo' }));

  await waitFor(() => {
    expect(mockEnqueueReplacement).toHaveBeenCalledWith('g-1', STORED, { cutOut: true });
  });
});

test('Replace photo queues the picked photo as a replacement', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///new.jpg' }] as ImagePicker.ImagePickerAsset[],
  });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Replace photo' }));

  await waitFor(() => {
    expect(mockEnqueueReplacement).toHaveBeenCalledWith('g-1', 'file:///new.jpg');
  });
  expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalledWith({
    mediaTypes: ['images'],
    allowsMultipleSelection: false,
    quality: 1,
  });
});

test('a cancelled picker queues nothing', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({ canceled: true, assets: null });
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Replace photo' }));

  await waitFor(() => {
    expect(ImagePicker.launchImageLibraryAsync).toHaveBeenCalled();
  });
  expect(mockEnqueueReplacement).not.toHaveBeenCalled();
});

test("a failed photo replacement shows the failure, not 'replacing'", async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///new.jpg' }] as ImagePicker.ImagePickerAsset[],
  });
  mockQueue.pending = 1;
  await renderDetail();
  await fireEvent.press(screen.getByRole('button', { name: 'Replace photo' }));
  expect(await screen.findByText('Uploading the new photo…')).toBeOnTheScreen();

  // The upload gave up: it left the pending count for the failed one.
  mockQueue.pending = 0;
  mockQueue.failed = 1;
  await screen.rerender(<GarmentDetailScreen />);

  expect(screen.queryByText('Uploading the new photo…')).toBeNull();
  expect(screen.getByText("The new photo couldn't upload. Retry it from the closet.")).toBeOnTheScreen();
});

test('a picker failure shows the picker error', async () => {
  const alert = jest.spyOn(Alert, 'alert');
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockRejectedValue(new Error('no photo access'));
  await renderDetail();

  await fireEvent.press(screen.getByRole('button', { name: 'Replace photo' }));

  await waitFor(() => {
    expect(alert).toHaveBeenCalledWith("Couldn't open your photos. Try again.");
  });
  expect(mockEnqueueReplacement).not.toHaveBeenCalled();
  alert.mockRestore();
});

test('while the AI is still reading the photo, the editors are disabled and it polls', async () => {
  mockCloset.garments = [
    garment({ id: 'g-1', extraction_status: 'pending', created_at: new Date().toISOString() }),
  ];
  await renderDetail();

  expect(screen.getByText('Reading the photo…')).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Striped' })).toBeDisabled();
  expect(screen.getByRole('radio', { name: 'Hoodie' })).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  // A status change mid-read would make the extraction's guarded write-back skip, losing what the
  // AI read, so the status waits too.
  expect(screen.getByRole('radio', { name: 'Lent out' })).toBeDisabled();
  expect(usePendingPolling).toHaveBeenLastCalledWith(true);
});

test('a pending read over 10 minutes old counts as failed: the editors work', async () => {
  mockCloset.garments = [garment({ id: 'g-1', extraction_status: 'pending', created_at: '2020-01-01T00:00:00.000Z' })];
  await renderDetail();

  expect(screen.queryByText('Reading the photo…')).not.toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Striped' })).toBeEnabled();
  expect(usePendingPolling).toHaveBeenLastCalledWith(false);
});

test('an unknown id shows the not-found state, whose button goes back', async () => {
  mockParams.id = 'missing';
  await render(<GarmentDetailScreen />);

  expect(screen.getByRole('header', { name: 'This garment is no longer in your closet' })).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to closet' }));
  expect(router.back).toHaveBeenCalled();
});

test('an unknown id while the closet is still loading waits instead of saying not found', async () => {
  mockParams.id = 'missing';
  mockCloset.status = 'loading';
  await render(<GarmentDetailScreen />);

  expect(screen.queryByText('This garment is no longer in your closet')).not.toBeOnTheScreen();
  expect(screen.getByLabelText('Loading your closet')).toBeOnTheScreen();
});

type RequestResult = Awaited<ReturnType<typeof updateGarment>>;

function deferred(): { promise: Promise<RequestResult>; resolve: (result: RequestResult) => void } {
  let resolve: (result: RequestResult) => void = () => undefined;
  const promise = new Promise<RequestResult>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('category: required to save, and any category reachable in one tap', () => {
  test('clearing the category disables Save and shows a hint until one is picked', async () => {
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Jeans' }));

    expect(screen.getByText('Pick a category to save.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Shorts' }));
    expect(screen.queryByText('Pick a category to save.')).not.toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  test('a T-shirt can become a jacket in one tap: every category is offered', async () => {
    mockCloset.garments = [jeans({ category: 't_shirt' })];
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Jacket' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { category: 'jacket' });
  });
});

describe('saves never race', () => {
  test('a second status tap while one is saving is ignored, and the first one lands', async () => {
    const first = deferred();
    mockedUpdateGarment.mockReturnValueOnce(first.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'In the laundry' }));
    expect(screen.getByRole('radio', { name: 'Lent out' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Lent out' }));

    first.resolve({ ok: true });
    await waitFor(() => {
      expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), status: 'laundry' });
    });
    expect(mockedUpdateGarment).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('radio', { name: 'In the laundry' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Lent out' })).toBeEnabled();
  });

  test('a failed status save reverts to the last confirmed status, not the first one', async () => {
    mockedUpdateGarment.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: 'network' });
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'In the laundry' }));
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Lent out' })).toBeEnabled();
    });
    await fireEvent.press(screen.getByRole('radio', { name: 'Lent out' }));

    expect(await screen.findByText(NETWORK_ERROR)).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'In the laundry' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Lent out' })).not.toBeChecked();
  });

  test('delete is disabled while a save is in flight', async () => {
    const save = deferred();
    mockedUpdateGarment.mockReturnValueOnce(save.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('button', { name: 'Delete garment' })).toBeDisabled();

    save.resolve({ ok: true });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete garment' })).toBeEnabled();
    });
  });

  test('delete is disabled while a status save is in flight', async () => {
    const save = deferred();
    mockedUpdateGarment.mockReturnValueOnce(save.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Lent out' }));
    expect(screen.getByRole('button', { name: 'Delete garment' })).toBeDisabled();

    save.resolve({ ok: true });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Delete garment' })).toBeEnabled();
    });
  });

  test('while deleting, Save and the status chips are disabled', async () => {
    const alert = confirmEveryAlert();
    let finish: (result: RequestResult) => void = () => undefined;
    mockedDeleteGarment.mockReturnValueOnce(
      new Promise<RequestResult>((done) => {
        finish = done;
      }),
    );
    await renderDetail();
    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));

    await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(screen.getByRole('radio', { name: 'Lent out' })).toBeDisabled();
    finish({ ok: false, error: 'network' });
    expect(await screen.findByText("Couldn't delete. Check your internet and try again.")).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    alert.mockRestore();
  });

  test('a status save that resolves after the screen is gone applies nothing', async () => {
    const save = deferred();
    mockedUpdateGarment.mockReturnValueOnce(save.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'In the laundry' }));
    await screen.unmount();
    save.resolve({ ok: true });
    await Promise.resolve();

    expect(mockReplaceLocal).not.toHaveBeenCalled();
  });
});

describe('one save at a time (fix round 2)', () => {
  test('Save is disabled while a status save is in flight', async () => {
    const status = deferred();
    mockedUpdateGarment.mockReturnValueOnce(status.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Lent out' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();

    status.resolve({ ok: true });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });
  });

  test('the status chips are disabled while a field save is in flight', async () => {
    const save = deferred();
    mockedUpdateGarment.mockReturnValueOnce(save.promise);
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('radio', { name: 'Lent out' })).toBeDisabled();
    await fireEvent.press(screen.getByRole('radio', { name: 'Lent out' }));
    expect(mockedUpdateGarment).toHaveBeenCalledTimes(1);

    save.resolve({ ok: true });
    await waitFor(() => {
      expect(screen.getByRole('radio', { name: 'Lent out' })).toBeEnabled();
    });
  });
});

describe('donated: not offered by the status picker', () => {
  test('the status picker offers available, laundry and lent only', async () => {
    await renderDetail();

    expect(screen.getByRole('radio', { name: 'Available' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'In the laundry' })).toBeOnTheScreen();
    expect(screen.getByRole('radio', { name: 'Lent out' })).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: 'Donated' })).not.toBeOnTheScreen();
  });

  test('a donated garment shows a read-only "Donated" note instead of the picker', async () => {
    mockCloset.garments = [jeans({ status: 'donated' })];
    await renderDetail();

    expect(screen.getByText('Donated')).toBeOnTheScreen();
    expect(screen.queryByRole('radio', { name: 'Available' })).not.toBeOnTheScreen();
    expect(screen.queryByRole('radiogroup', { name: 'Status' })).not.toBeOnTheScreen();
  });
});

describe('leaving with unsaved edits', () => {
  test('an unchanged garment leaves without asking', async () => {
    await renderDetail();
    expect(attemptRemove()).toBe(false);
  });

  test('asks first: Keep editing stays, Discard leaves', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await renderDetail();
    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));

    const repeat = jest.fn();
    expect(attemptRemove(repeat)).toBe(true);
    expect(alert).toHaveBeenCalledWith('Discard your changes?', expect.any(String), expect.any(Array));
    const buttons = alert.mock.calls[0]?.[2] ?? [];
    buttons.find((button) => button.style === 'cancel')?.onPress?.();
    expect(repeat).not.toHaveBeenCalled();
    expect(buttons.find((button) => button.style === 'cancel')?.text).toBe('Keep editing');
    buttons.find((button) => button.style === 'destructive')?.onPress?.();
    expect(repeat).toHaveBeenCalledTimes(1);
    alert.mockRestore();
  });

  test('a delete turns the guard off, so leaving after it never asks', async () => {
    const alert = confirmEveryAlert();
    let finish: (result: { ok: true }) => void = () => undefined;
    mockedDeleteGarment.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await renderDetail();
    await fireEvent.press(screen.getByRole('radio', { name: 'Striped' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Delete garment' }));

    expect(attemptRemove()).toBe(false);
    finish({ ok: true });
    await waitFor(() => {
      expect(router.back).toHaveBeenCalled();
    });
    alert.mockRestore();
  });
});

describe('price and cost per wear', () => {
  test('a priced garment shows its price, its currency and the cost per wear', async () => {
    mockCloset.garments = [jeans({ price: 30, currency: 'USD', wear_count: 12 })];
    await renderDetail();

    expect(screen.getByLabelText('Price')).toHaveDisplayValue('30');
    expect(screen.getByRole('radio', { name: 'USD' })).toBeChecked();
    expect(screen.getByText('Cost per wear: $2.50 after 12 wears')).toBeOnTheScreen();
  });

  test('a row cached by an older build (no price fields) shows an empty price and no cost per wear', async () => {
    mockCloset.garments = [{ ...jeans(), price: undefined, currency: undefined } as unknown as Garment];
    await renderDetail();

    expect(screen.getByLabelText('Price')).toHaveDisplayValue('');
    expect(screen.queryByText(/^Cost per wear/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  test('a never-worn priced garment costs its price per wear', async () => {
    mockCloset.garments = [jeans({ price: 30, currency: 'USD', wear_count: 0 })];
    await renderDetail();

    expect(screen.getByText('Cost per wear: $30.00, never worn')).toBeOnTheScreen();
  });

  test('an unpriced garment shows no cost per wear and offers the common currencies', async () => {
    await renderDetail();

    expect(screen.queryByText(/^Cost per wear/)).toBeNull();
    for (const code of ['USD', 'COP', 'MXN', 'EUR', 'VES', 'ARS', 'CLP', 'PEN', 'BRL']) {
      expect(screen.getByRole('radio', { name: code })).toBeOnTheScreen();
    }
  });

  test("Save sends a typed price with the device's currency", async () => {
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Price'), '49,90');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans(), price: 49.9, currency: 'USD' });
    });
    expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { price: 49.9, currency: 'USD' });
  });

  test('a picked currency is saved with the price', async () => {
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Price'), '120.000');
    await fireEvent.press(screen.getByRole('radio', { name: 'COP' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { price: 120000, currency: 'COP' });
    });
  });

  test('changing only the currency of a priced garment saves both', async () => {
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    mockCloset.garments = [jeans({ price: 30, currency: 'USD' })];
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'EUR' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { price: 30, currency: 'EUR' });
    });
  });

  test('clearing the price clears the currency too', async () => {
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    mockCloset.garments = [jeans({ price: 30, currency: 'USD' })];
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Price'), '');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { price: null, currency: null });
    });
  });

  test('picking a currency with no price has nothing to save', async () => {
    await renderDetail();

    await fireEvent.press(screen.getByRole('radio', { name: 'COP' }));

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  test('a price that is not a number disables Save and says why', async () => {
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Price'), '12a');

    expect(screen.getByText('Enter a price like 49.90.')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  test('a typed price counts as an unsaved edit', async () => {
    await renderDetail();
    expect(attemptRemove()).toBe(false);

    await fireEvent.changeText(screen.getByLabelText('Price'), '10');

    expect(attemptRemove()).toBe(true);
  });

  test('in Spanish: the field, the decimal comma and the cost per wear', async () => {
    kvSet('locale-preference', 'es');
    mockCloset.garments = [jeans({ price: 30, currency: 'USD', wear_count: 12 })];
    try {
      await render(
        <I18nProvider>
          <GarmentDetailScreen />
        </I18nProvider>,
      );
      expect(await screen.findByLabelText('Precio')).toHaveDisplayValue('30');
      expect(screen.getByText(/^Costo por uso: 2,50\sUS\$ tras 12 usos$/)).toBeOnTheScreen();

      await fireEvent.changeText(screen.getByLabelText('Precio'), 'abc');
      expect(screen.getByText('Escribe un precio como 49,90.')).toBeOnTheScreen();
    } finally {
      kvSet('locale-preference', 'system');
    }
  });
});

describe('the history: last worn, times worn, diary days and outfits', () => {
  const worn = { wear_count: 30, last_worn_at: '2026-12-07T00:00:00+00:00' };

  test('shows when it was last worn, this month and all time, its diary days and the outfits it is in', async () => {
    mockCloset.garments = [jeans(worn)];
    mockedSummary.mockResolvedValue({ days: ['2026-12-07', '2026-12-03'], thisMonth: 14 });
    mockedSaved.mockResolvedValue([{ id: 'o-1', savedAt: '2026-12-03T15:00:00Z', score: null, garmentIds: ['g-1', 'g-2'], name: null, occasion: null }]);
    kvSet(plansKey('user-1'), JSON.stringify([{ id: 'p-1', day: '2026-12-11', garmentIds: ['g-1', 'g-3'], occasion: null }]));
    await renderDetail();

    expect(screen.getByText('3 days ago · December 7')).toBeOnTheScreen();
    expect(screen.getByText('All time: 30 wears')).toBeOnTheScreen();
    expect(await screen.findByText('This month: 14 wears')).toBeOnTheScreen();
    expect(mockedSummary).toHaveBeenCalledWith('g-1', '2026-12-01');
    const history = screen.getByTestId('garment-history');
    expect(within(history).getAllByRole('button').map((row) => row.props.accessibilityLabel as string)).toEqual([
      'Monday, December 7',
      'Thursday, December 3',
    ]);
    const outfits = await screen.findByTestId('garment-outfits');
    expect(await within(outfits).findByRole('button', { name: 'Saved December 3' })).toBeOnTheScreen();
    expect(within(outfits).getAllByRole('button').map((row) => row.props.accessibilityLabel as string)).toEqual([
      'Planned for Fri, Dec 11',
      'Saved December 3',
    ]);
  });

  test('a diary day opens the Diary on it; a planned day the planner; a saved outfit the Saved list', async () => {
    mockCloset.garments = [jeans(worn)];
    mockedSummary.mockResolvedValue({ days: ['2026-12-07'], thisMonth: 1 });
    mockedSaved.mockResolvedValue([{ id: 'o-1', savedAt: '2026-12-03T15:00:00Z', score: null, garmentIds: ['g-1', 'g-2'], name: null, occasion: null }]);
    kvSet(plansKey('user-1'), JSON.stringify([{ id: 'p-1', day: '2026-12-11', garmentIds: ['g-1', 'g-3'], occasion: null }]));
    await renderDetail();

    await fireEvent.press(await screen.findByRole('button', { name: 'Monday, December 7' }));
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/closet', params: { segment: 'diary', day: '2026-12-07' } });
    await fireEvent.press(screen.getByRole('button', { name: 'Planned for Fri, Dec 11' }));
    expect(router.push).toHaveBeenCalledWith({ pathname: '/plan', params: { day: '2026-12-11' } });
    await fireEvent.press(await screen.findByRole('button', { name: 'Saved December 3' }));
    expect(router.dismissTo).toHaveBeenCalledWith({ pathname: '/closet', params: { segment: 'saved' } });
  });

  test.each([
    ['2026-12-10T00:00:00+00:00', 'Today · December 10'],
    ['2026-12-09T00:00:00+00:00', 'Yesterday · December 9'],
  ])('last worn %s reads "%s"', async (lastWornAt, text) => {
    mockCloset.garments = [jeans({ wear_count: 4, last_worn_at: lastWornAt })];
    await renderDetail();

    expect(screen.getByText(text)).toBeOnTheScreen();
  });

  test('a never-worn piece says so, with nothing in the diary or in an outfit', async () => {
    mockCloset.garments = [jeans({ wear_count: 0, last_worn_at: null })];
    await renderDetail();

    expect(screen.getByText('All time: never worn')).toBeOnTheScreen();
    expect(await screen.findByText('Not in your diary yet.')).toBeOnTheScreen();
    expect(await screen.findByText('Not in a saved or planned outfit yet.')).toBeOnTheScreen();
  });

  test('offline, the diary days say they could not load', async () => {
    mockedSummary.mockRejectedValue(new Error('offline'));
    await renderDetail();

    expect(await screen.findByText("Couldn't load the wear history. Check your internet.")).toBeOnTheScreen();
  });
});

describe('brand, size and notes', () => {
  test('show the stored values, with their length limits', async () => {
    mockCloset.garments = [jeans({ brand: 'Levi’s', size: '32x34', notes: 'Hem taken up' })];
    await renderDetail();

    expect(screen.getByLabelText('Brand')).toHaveProp('value', 'Levi’s');
    expect(screen.getByLabelText('Brand')).toHaveProp('maxLength', 60);
    expect(screen.getByLabelText('Size')).toHaveProp('value', '32x34');
    expect(screen.getByLabelText('Size')).toHaveProp('maxLength', 20);
    expect(screen.getByLabelText('Notes')).toHaveProp('value', 'Hem taken up');
    expect(screen.getByLabelText('Notes')).toHaveProp('maxLength', 500);
    expect(screen.getByLabelText('Notes')).toHaveProp('multiline', true);
  });

  test('Save sends them trimmed, and a cleared field as null', async () => {
    mockCloset.garments = [jeans({ notes: 'Hem taken up' })];
    mockedUpdateGarment.mockResolvedValue({ ok: true });
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Brand'), '  Zara ');
    await fireEvent.changeText(screen.getByLabelText('Size'), 'M');
    await fireEvent.changeText(screen.getByLabelText('Notes'), '   ');
    await fireEvent.press(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(mockReplaceLocal).toHaveBeenCalledWith({ ...jeans({ notes: 'Hem taken up' }), brand: 'Zara', size: 'M', notes: null });
    });
    expect(mockedUpdateGarment).toHaveBeenCalledWith('g-1', { brand: 'Zara', size: 'M', notes: null });
  });

  test('typing the stored value again (or only spaces around it) has nothing to save', async () => {
    mockCloset.garments = [jeans({ brand: 'Zara' })];
    await renderDetail();

    await fireEvent.changeText(screen.getByLabelText('Brand'), ' Zara ');

    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

describe('selling the piece', () => {
  test('Sell it opens its listing', async () => {
    await renderDetail();
    await fireEvent.press(screen.getByRole('button', { name: 'Sell it' }));
    expect(router.push).toHaveBeenCalledWith('/sell/g-1');
  });

  test('a sold piece says so and can\'t be sold again', async () => {
    mockCloset.garments = [jeans({ status: 'donated', sold: true })];
    await renderDetail();
    expect(screen.getByText('Sold')).toBeOnTheScreen();
    expect(screen.queryByText('Donated')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Sell it' })).toBeNull();
  });

  test('a piece still being read waits: a draft needs its attributes', async () => {
    mockCloset.garments = [jeans({ extraction_status: 'pending', reviewed_at: null, created_at: new Date().toISOString() })];
    await renderDetail();
    expect(screen.getByRole('button', { name: 'Sell it' })).toBeDisabled();
  });
});
