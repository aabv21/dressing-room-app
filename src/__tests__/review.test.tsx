// Mockup 02 screen 3: the review queue. Rendered directly with the closet, repository and profile
// seams mocked; the queue order and the asked fields themselves are covered by closetSelectors.test.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AccessibilityInfo, Alert, type AlertButton } from 'react-native';

import ReviewScreen from '../app/review';
import { usePendingPolling } from '../closet/ClosetProvider';
import { firstOutfitNoteKey } from '../closet/firstOutfitNote';
import { confirmReview, deleteGarment, type Garment } from '../closet/garmentRepository';
import { kvGet, kvRemove } from '../lib/kv';
import { garment } from '../test/garmentFixture';
import { fetchQuotaStatus } from '../quota/quotaClient';
import { formatResetTime } from '../quota/quotaRules';
import { forgetQuota } from '../quota/quotaStore';
import { quotaStatus } from '../test/quotaFixture';

// eslint-disable-next-line @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-return -- jest.mock()'s factory can only reference globals (incl. `require`)
jest.mock('../quota/quotaClient', () => require('../test/quotaClientMock'));
jest.mock('expo-router', () => ({
  router: { back: jest.fn(), replace: jest.fn(), dismissTo: jest.fn(), canGoBack: jest.fn(() => true) },
  useIsFocused: jest.fn(() => true),
}));

const mockCloset: { garments: Garment[]; listeners: Set<() => void> } = { garments: [], listeners: new Set() };
/** Changes the closet under the open screen, as the provider does. */
async function closetBecomes(garments: Garment[]): Promise<void> {
  await act(async () => {
    mockCloset.garments = garments;
    for (const changed of mockCloset.listeners) changed();
    await Promise.resolve();
  });
}
const mockReplaceLocal = jest.fn();
const mockRemoveLocal = jest.fn<undefined, [string]>();
jest.mock('../closet/ClosetProvider', () => ({
  useCloset: () => ({
    garments: jest.requireActual<typeof import('react')>('react').useSyncExternalStore(
      (changed) => {
        mockCloset.listeners.add(changed);
        return () => mockCloset.listeners.delete(changed);
      },
      () => mockCloset.garments,
    ),
    thumbUrls: new Map(),
    status: 'ready',
    refresh: () => Promise.resolve(),
    replaceLocal: mockReplaceLocal,
    removeLocal: mockRemoveLocal,
  }),
  usePendingPolling: jest.fn(),
}));

jest.mock('../closet/garmentRepository', () => ({
  confirmReview: jest.fn(),
  deleteGarment: jest.fn(),
  garmentPhotoPath: (userId: string, id: string, variant: string) => `${userId}/${id}/${variant}.webp`,
  signedPhotoUrls: jest.fn((paths: string[]) => Promise.resolve(new Map(paths.map((path) => [path, `https://signed/${path}`])))),
}));

jest.mock('../auth/AuthProvider', () => ({
  useAuth: () => ({ userId: 'user-1' }),
}));

jest.mock('../profile/profileRepository', () => ({
  getProfile: jest.fn(() => Promise.resolve({ clothing_type: 'everything' })),
}));

const mockedConfirmReview = jest.mocked(confirmReview);

/** What the AI's `low-confidence` fixture leaves: everything filled, formality doubted. */
function extracted(id: string, minute: number, overrides: Partial<Garment> = {}): Garment {
  return garment({
    id,
    created_at: `2026-11-08T12:0${String(minute)}:00.000Z`,
    extraction_status: 'done',
    category: 'jeans',
    colors: ['navy', 'light_blue'],
    pattern: 'solid',
    material: 'denim',
    formality: 2,
    seasons: ['spring', 'autumn', 'winter'],
    warmth: 2,
    fit: 'regular',
    occasions: ['university', 'going_out', 'home'],
    uncertain_fields: ['formality'],
    ...overrides,
  });
}

function three(): Garment[] {
  return [extracted('g-1', 1), extracted('g-2', 2, { category: 't_shirt' }), extracted('g-3', 3, { category: 'dress' })];
}

beforeEach(() => {
  forgetQuota();
  jest.mocked(fetchQuotaStatus).mockReset().mockReturnValue(new Promise(() => undefined));
  jest.clearAllMocks();
  mockCloset.garments = [];
});

async function renderReview(): Promise<void> {
  await render(<ReviewScreen />);
  // Let the photo signing and the profile read settle.
  await waitFor(() => {
    expect(screen.getByLabelText('Garment photo')).toBeOnTheScreen();
  });
}

test('3 queued shows "1 of 3", with the title, and polls while focused', async () => {
  mockCloset.garments = three();
  await renderReview();

  expect(screen.getByRole('header', { name: 'Review' })).toBeOnTheScreen();
  expect(screen.getByText('1 of 3')).toBeOnTheScreen();
  expect(usePendingPolling).toHaveBeenCalledWith(true);
});

test('only the doubted field is asked; the rest show confirmed', async () => {
  mockCloset.garments = three();
  await renderReview();

  expect(screen.getByText("The AI isn't sure: is it casual or formal?")).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Casual' })).toBeChecked();
  expect(screen.getByRole('button', { name: 'Category · Jeans' })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Color · Navy, Light blue' })).toBeOnTheScreen();
  expect(screen.queryByText(/isn't sure: what is it/)).not.toBeOnTheScreen();
});

test('the full photo is signed and cached by photo version', async () => {
  mockCloset.garments = [extracted('g-1', 1, { photo_version: 4 })];
  await renderReview();

  const photo = screen.getByLabelText('Garment photo');
  // expo-image's host view receives the source normalized to a list.
  expect(photo.props.source).toEqual([
    expect.objectContaining({ uri: 'https://signed/user-1/g-1/full.webp', cacheKey: 'g-1:full:4' }),
  ]);
});

test('Skip moves to "2 of 3", and Skip on the last wraps to "1 of 3"', async () => {
  mockCloset.garments = three();
  await renderReview();

  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('2 of 3')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Category · T-shirt' })).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('3 of 3')).toBeOnTheScreen();

  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByText('1 of 3')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Category · Jeans' })).toBeOnTheScreen();
});

test('Confirm saves the edited values, applies them locally and moves on', async () => {
  mockCloset.garments = three();
  mockedConfirmReview.mockResolvedValue({ ok: true });
  await renderReview();

  await fireEvent.press(screen.getByRole('radio', { name: 'Formal' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));

  expect(mockedConfirmReview).toHaveBeenCalledWith('g-1', {
    category: 'jeans',
    colors: ['navy', 'light_blue'],
    pattern: 'solid',
    material: 'denim',
    formality: 4,
    seasons: ['spring', 'autumn', 'winter'],
    warmth: 2,
    fit: 'regular',
    occasions: ['university', 'going_out', 'home'],
  });
  await waitFor(() => {
    expect(screen.getByText('2 of 3')).toBeOnTheScreen();
  });
  expect(mockReplaceLocal).toHaveBeenCalledWith(
    expect.objectContaining({ id: 'g-1', formality: 4, reviewed_at: expect.any(String) as unknown }),
  );
  expect(screen.getByRole('button', { name: 'Category · T-shirt' })).toBeOnTheScreen();
});

test('a confirmed row can be edited in place', async () => {
  mockCloset.garments = three();
  mockedConfirmReview.mockResolvedValue({ ok: true });
  await renderReview();

  await fireEvent.press(screen.getByRole('button', { name: 'Category · Jeans' }));
  await fireEvent.press(screen.getByRole('radio', { name: 'Shorts' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));

  expect(mockedConfirmReview).toHaveBeenCalledWith('g-1', expect.objectContaining({ category: 'shorts' }));
});

test('a failed read asks the basics, and Confirm stays disabled until there is a category', async () => {
  mockCloset.garments = [garment({ id: 'g-1', extraction_status: 'failed' })];
  mockedConfirmReview.mockResolvedValue({ ok: true });
  await renderReview();

  expect(screen.getByText("This photo couldn't be read. Fill in the basics.")).toBeOnTheScreen();
  expect(screen.getByText("The AI isn't sure: what is it?")).toBeOnTheScreen();
  const confirm = screen.getByRole('button', { name: 'Confirm' });
  expect(confirm).toBeDisabled();

  await fireEvent.press(screen.getByRole('radio', { name: 'Hoodie' }));

  expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
});

type HostNode = { type: unknown; parent: HostNode | null };

function insideScrollView(node: HostNode): boolean {
  for (let current = node.parent; current !== null; current = current.parent) {
    if (current.type === 'RCTScrollView') {
      return true;
    }
  }
  return false;
}

test('a network error shows the message by the buttons, announces it and keeps the values', async () => {
  const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  mockCloset.garments = three();
  mockedConfirmReview.mockResolvedValue({ ok: false, error: 'network' });
  await renderReview();

  await fireEvent.press(screen.getByRole('radio', { name: 'Both' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));

  const message = await screen.findByText("Couldn't save. Check your internet and try again.");
  expect(message).toBeOnTheScreen();
  // In the anchored CTA zone (always visible), not at the end of the scrolling form.
  expect(insideScrollView(message as unknown as HostNode)).toBe(false);
  expect(insideScrollView(screen.getByRole('radio', { name: 'Both' }) as unknown as HostNode)).toBe(true);
  expect(announce).toHaveBeenCalledWith("Couldn't save. Check your internet and try again.");
  expect(screen.getByRole('radio', { name: 'Both' })).toBeChecked();
  expect(screen.getByText('1 of 3')).toBeOnTheScreen();
  expect(mockReplaceLocal).not.toHaveBeenCalled();
  announce.mockRestore();
});

test('an older garment joining the queue keeps the card on screen and its draft', async () => {
  mockCloset.garments = three();
  await renderReview();
  await fireEvent.press(screen.getByRole('radio', { name: 'Formal' }));

  // Polling brings in a garment created before the one on screen (e.g. its extraction just finished).
  mockCloset.garments = [extracted('g-0', 0, { category: 'skirt' }), ...three()];
  await screen.rerender(<ReviewScreen />);

  expect(screen.getByRole('button', { name: 'Category · Jeans' })).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Formal' })).toBeChecked();
  expect(screen.getByText('2 of 4')).toBeOnTheScreen();
});

test('the garment on screen removed elsewhere moves to the next one by position', async () => {
  mockCloset.garments = three();
  await renderReview();
  await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
  expect(screen.getByRole('button', { name: 'Category · T-shirt' })).toBeOnTheScreen();

  // g-2 (on screen) is deleted elsewhere while an older garment joins: the next is g-3, not g-1.
  mockCloset.garments = [extracted('g-0', 0, { category: 'skirt' }), extracted('g-1', 1), extracted('g-3', 3, { category: 'dress' })];
  await screen.rerender(<ReviewScreen />);
  expect(screen.getByRole('button', { name: 'Category · Dress' })).toBeOnTheScreen();
  expect(screen.getByText('3 of 3')).toBeOnTheScreen();

  // The last one gone too: wraps to the first, never an out-of-range index.
  mockCloset.garments = [extracted('g-0', 0, { category: 'skirt' }), extracted('g-1', 1)];
  await screen.rerender(<ReviewScreen />);
  expect(screen.getByRole('button', { name: 'Category · Skirt' })).toBeOnTheScreen();
  expect(screen.getByText('1 of 2')).toBeOnTheScreen();
});

test('a doubted category offers every category, not only its slot', async () => {
  mockCloset.garments = [extracted('g-1', 1, { uncertain_fields: ['category'] })];
  await renderReview();

  expect(screen.getByText("The AI isn't sure: what is it?")).toBeOnTheScreen();
  expect(screen.getByRole('radio', { name: 'Jeans' })).toBeChecked();
  expect(screen.getByRole('radio', { name: 'T-shirt' })).toBeOnTheScreen();
});

test('over quota shows its notice', async () => {
  mockCloset.garments = [garment({ id: 'g-1', extraction_status: 'over_quota' })];
  await renderReview();

  expect(screen.getByText("Today's AI limit is reached; it renews tomorrow. Fill in the basics.")).toBeOnTheScreen();
});

test("an empty queue shows the caught-up state, whose button goes back", async () => {
  mockCloset.garments = [extracted('g-1', 1, { reviewed_at: '2026-11-08T12:30:00.000Z' })];
  await render(<ReviewScreen />);

  expect(screen.getByText("You're all caught up")).toBeOnTheScreen();
  await fireEvent.press(screen.getByRole('button', { name: 'Back to closet' }));
  expect(router.back).toHaveBeenCalled();
  expect(router.replace).not.toHaveBeenCalled();
});

describe('caught up with a closet that makes an outfit', () => {
  const reviewed = { extraction_status: 'done', reviewed_at: '2026-11-08T12:30:00.000Z' } as const;
  const outfitCloset = (): Garment[] => [
    garment({ ...reviewed, id: 'top', category: 't_shirt' }),
    garment({ ...reviewed, id: 'bottom', category: 'jeans' }),
    garment({ ...reviewed, id: 'shoes', category: 'sneakers' }),
  ];

  beforeEach(() => {
    kvRemove(firstOutfitNoteKey('user-1'));
  });

  test('offers Today first, and marks the closet note as seen', async () => {
    mockCloset.garments = outfitCloset();
    await render(<ReviewScreen />);

    expect(screen.getByText('Today has an outfit ready for you.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: "See today's outfit" }));
    expect(router.dismissTo).toHaveBeenCalledWith('/');
    expect(kvGet(firstOutfitNoteKey('user-1'))).toBe('done');
  });

  test('keeps "Back to closet" as the second button', async () => {
    mockCloset.garments = outfitCloset();
    await render(<ReviewScreen />);

    await fireEvent.press(screen.getByRole('button', { name: 'Back to closet' }));
    expect(router.back).toHaveBeenCalled();
    expect(router.dismissTo).not.toHaveBeenCalled();
  });

  test('a donated pair of shoes leaves the closet without an outfit: only "Back to closet"', async () => {
    mockCloset.garments = outfitCloset().map((g) => (g.id === 'shoes' ? { ...g, status: 'donated' } : g));
    await render(<ReviewScreen />);

    expect(screen.getByText("You're all caught up")).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: "See today's outfit" })).not.toBeOnTheScreen();
    expect(screen.getByText('New garments show up here once the AI has read them.')).toBeOnTheScreen();
  });
});

test('a deep-linked caught-up screen with no history lands on the closet', async () => {
  jest.mocked(router.canGoBack).mockReturnValueOnce(false);
  mockCloset.garments = [extracted('g-1', 1, { reviewed_at: '2026-11-08T12:30:00.000Z' })];
  await render(<ReviewScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Back to closet' }));
  expect(router.replace).toHaveBeenCalledWith('/closet');
  expect(router.back).not.toHaveBeenCalled();
});

describe('confirming the garments the AI was sure of', () => {
  // Different pieces: two alike would be a likely duplicate, which the batch leaves out.
  const CATEGORIES = ['jeans', 't_shirt', 'dress', 'coat', 'skirt', 'boots'] as const;
  const sureOne = (id: string, minute: number): Garment =>
    extracted(id, minute, { uncertain_fields: [], category: CATEGORIES.at(minute % CATEGORIES.length) ?? 'jeans' });

  test('confirms them in one tap, in order, then shows the doubted one', async () => {
    mockCloset.garments = [sureOne('s-1', 1), sureOne('s-2', 2), extracted('d-1', 3), sureOne('s-3', 4)];
    mockedConfirmReview.mockResolvedValue({ ok: true });
    await renderReview();

    // The card on screen (s-1) stays out of the batch, so an edit on it can't be overwritten.
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm the 2 the AI was sure of' }));

    await waitFor(() => {
      expect(mockedConfirmReview).toHaveBeenCalledTimes(2);
    });
    expect(mockedConfirmReview.mock.calls.map((call) => call[0])).toEqual(['s-2', 's-3']);
    expect(screen.queryByRole('button', { name: /AI was sure of/ })).not.toBeOnTheScreen();
  });

  test('the bulk button is disabled while the card is saving', async () => {
    mockCloset.garments = [sureOne('s-1', 1), sureOne('s-2', 2), sureOne('s-3', 3)];
    mockedConfirmReview.mockImplementation(() => new Promise(() => undefined));
    await renderReview();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    expect(screen.getByRole('button', { name: 'Confirm the 2 the AI was sure of' })).toBeDisabled();
  });

  test('a double tap on the bulk button starts one loop', async () => {
    mockCloset.garments = [sureOne('s-1', 1), sureOne('s-2', 2), sureOne('s-3', 3)];
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedConfirmReview.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mockedConfirmReview.mockResolvedValue({ ok: true });
    await renderReview();

    const bulk = screen.getByRole('button', { name: 'Confirm the 2 the AI was sure of' });
    // Both taps land before the disabled state renders.
    await act(async () => {
      void fireEvent.press(bulk);
      void fireEvent.press(bulk);
      await Promise.resolve();
    });
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockedConfirmReview).toHaveBeenCalledTimes(2);
    });
    expect(mockedConfirmReview.mock.calls.map((call) => call[0])).toEqual(['s-2', 's-3']);
  });

  test('a loop that ends after the screen is gone announces nothing', async () => {
    mockCloset.garments = [sureOne('s-1', 1), sureOne('s-2', 2), sureOne('s-3', 3)];
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedConfirmReview.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mockedConfirmReview.mockResolvedValue({ ok: true });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await render(<ReviewScreen />);
    await waitFor(() => {
      expect(screen.getByLabelText('Garment photo')).toBeOnTheScreen();
    });

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm the 2 the AI was sure of' }));
    await screen.unmount();
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });

    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
  });

  test('leaving mid-loop still confirms every garment, quietly', async () => {
    mockCloset.garments = [sureOne('s-0', 0), sureOne('s-1', 1), sureOne('s-2', 2), sureOne('s-3', 3)];
    let finish: (value: { ok: true }) => void = () => undefined;
    mockedConfirmReview.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mockedConfirmReview.mockResolvedValue({ ok: true });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    await renderReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm the 3 the AI was sure of' }));
    await screen.unmount();
    await act(async () => {
      finish({ ok: true });
      await Promise.resolve();
    });

    await waitFor(() => {
      expect(mockedConfirmReview.mock.calls.map((call) => call[0])).toEqual(['s-1', 's-2', 's-3']);
    });
    await waitFor(() => {
      expect(mockReplaceLocal).toHaveBeenCalledTimes(3);
    });
    expect(announce).not.toHaveBeenCalled();
    announce.mockRestore();
  });

  test('one sure garment gets no bulk button', async () => {
    mockCloset.garments = [sureOne('s-1', 1), extracted('d-1', 2)];
    await renderReview();
    expect(screen.queryByRole('button', { name: /AI was sure of/ })).not.toBeOnTheScreen();
  });

  test('a failure stops the loop: what was saved stays, the rest stays queued, and it says so', async () => {
    mockCloset.garments = [sureOne('s-0', 0), sureOne('s-1', 1), sureOne('s-2', 2), sureOne('s-3', 3)];
    mockedConfirmReview.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: 'network' });
    await renderReview();

    await fireEvent.press(screen.getByRole('button', { name: 'Confirm the 3 the AI was sure of' }));

    expect(await screen.findByText("Some couldn't be saved. The rest are still here.")).toBeOnTheScreen();
    expect(mockedConfirmReview).toHaveBeenCalledTimes(2);
    expect(mockReplaceLocal).toHaveBeenCalledTimes(1);
    expect(screen.getByText('2 of 4')).toBeOnTheScreen();

    // Confirming a card afterwards clears the stale error.
    mockedConfirmReview.mockResolvedValue({ ok: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    await waitFor(() => {
      expect(screen.queryByText("Some couldn't be saved. The rest are still here.")).not.toBeOnTheScreen();
    });
  });
});

test('the card has a back button that leaves to the closet', async () => {
  mockCloset.garments = three();
  await renderReview();

  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});

test('with nothing left, the back button still leaves to the closet, even from a deep link', async () => {
  jest.mocked(router.canGoBack).mockReturnValueOnce(false);
  await render(<ReviewScreen />);

  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.replace).toHaveBeenCalledWith('/closet');
});

test('over quota says when photo readings reset, in local time, once the server says', async () => {
  jest.mocked(fetchQuotaStatus).mockResolvedValue(quotaStatus({ extraction: { used: 100, limit: 100, resetsAt: '2026-12-12T00:00:00+00:00' } }));
  mockCloset.garments = [garment({ id: 'g-1', extraction_status: 'over_quota' })];
  await renderReview();

  const time = formatResetTime('2026-12-12T00:00:00+00:00', 'en');
  expect(await screen.findByText(`Today's photo readings are used up; they reset at ${time}. Fill in the basics.`)).toBeOnTheScreen();
});

describe('a likely duplicate', () => {
  const owned = (overrides: Partial<Garment> = {}): Garment => extracted('owned', 0, { reviewed_at: '2026-11-08T12:30:00Z', ...overrides });
  const NOTE = 'Looks like your Jeans · Navy';

  test('is noted on the new upload, and "It\'s a different piece" puts the note away', async () => {
    mockCloset.garments = [owned(), extracted('g-1', 1)];
    await renderReview();
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    await fireEvent.press(screen.getByRole('button', { name: "It's a different piece" }));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(deleteGarment).not.toHaveBeenCalled();
  });

  test('is deleted only after "Delete this one" is confirmed, and only the new upload', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    jest.mocked(deleteGarment).mockResolvedValue({ ok: true });
    mockCloset.garments = [owned(), extracted('g-1', 1)];
    await renderReview();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete this one' }));
    expect(deleteGarment).not.toHaveBeenCalled();
    const buttons: AlertButton[] = alert.mock.calls[0]?.[2] ?? [];
    await act(async () => {
      buttons.find(({ style }) => style === 'destructive')?.onPress?.();
      await Promise.resolve();
    });
    expect(deleteGarment).toHaveBeenCalledTimes(1);
    expect(deleteGarment).toHaveBeenCalledWith('user-1', 'g-1');
    expect(mockRemoveLocal).toHaveBeenCalledWith('g-1');
    alert.mockRestore();
  });

  test('of two photos of one piece, only the later card has the note', async () => {
    mockCloset.garments = [extracted('g-1', 1), extracted('g-2', 2)];
    await renderReview();
    expect(screen.queryByText(NOTE)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
  });

  test('is never confirmed in the batch, where its note would go unseen', async () => {
    const sure = { uncertain_fields: [] };
    mockCloset.garments = [
      owned(),
      extracted('g-1', 1, { category: 'dress' }),
      extracted('g-2', 2, { ...sure, category: 't_shirt' }),
      extracted('g-3', 3, { ...sure, category: 'coat' }),
      extracted('g-4', 4, sure),
    ];
    await renderReview();
    expect(screen.getByText('Confirm the 2 the AI was sure of')).toBeOnTheScreen();
  });

  /** Presses "Delete this one" and confirms. */
  async function deleteThisOne(): Promise<void> {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_title, _message, buttons?: AlertButton[]) => {
      buttons?.find(({ style }) => style === 'destructive')?.onPress?.();
    });
    await fireEvent.press(screen.getByRole('button', { name: 'Delete this one' }));
    alert.mockRestore();
  }

  test('once deleted, Review moves on to the next card', async () => {
    jest.mocked(deleteGarment).mockResolvedValue({ ok: true });
    mockRemoveLocal.mockImplementation((id) => {
      mockCloset.garments = mockCloset.garments.filter((g) => g.id !== id);
      for (const changed of mockCloset.listeners) changed();
      return undefined;
    });
    mockCloset.garments = [extracted('g-1', 1), extracted('g-2', 2), extracted('g-3', 3, { category: 'dress' })];
    await renderReview();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
    await deleteThisOne();
    expect(deleteGarment).toHaveBeenCalledWith('user-1', 'g-2');
    expect(screen.getByRole('button', { name: 'Category · Dress' })).toBeOnTheScreen();
    expect(screen.getByText('2 of 2')).toBeOnTheScreen();
    expect(screen.queryByText(NOTE)).toBeNull();
    mockRemoveLocal.mockReset();
  });

  const others = (): Garment[] => [extracted('s-1', 5, { uncertain_fields: [], category: 'skirt' }), extracted('s-2', 6, { uncertain_fields: [], category: 'coat' })];

  test('while it is being deleted, nothing else can be decided; a failure is announced', async () => {
    const announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    let finish: (value: { ok: false; error: 'network' }) => void = () => undefined;
    jest.mocked(deleteGarment).mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    mockCloset.garments = [owned(), extracted('g-1', 1), ...others()];
    await renderReview();
    await deleteThisOne();
    for (const name of ['Confirm', 'Skip', 'Confirm the 2 the AI was sure of', "It's a different piece", 'Delete this one']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
    await act(async () => {
      finish({ ok: false, error: 'network' });
      await Promise.resolve();
    });
    expect(announced).toHaveBeenCalledWith("Couldn't delete. Check your internet and try again.");
    expect(screen.getByRole('button', { name: 'Confirm' })).toBeEnabled();
    announced.mockRestore();
  });

  test('its buttons wait while the card is being confirmed', async () => {
    mockedConfirmReview.mockReturnValue(new Promise(() => undefined));
    mockCloset.garments = [owned(), extracted('g-1', 1)];
    await renderReview();
    await fireEvent.press(screen.getByRole('button', { name: 'Confirm' }));
    expect(screen.getByRole('button', { name: "It's a different piece" })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Delete this one' })).toBeDisabled();
  });

  test('the later photo confirmed first: the earlier one gets the note once read, and stays out of the batch', async () => {
    const later = extracted('g-2', 2, { reviewed_at: '2026-11-08T12:05:00Z' });
    const current = extracted('c-1', 0, { category: 'dress' });
    const earlier = (overrides: Partial<Garment>): Garment => extracted('g-1', 1, { uncertain_fields: [], ...overrides });
    mockCloset.garments = [current, earlier({ extraction_status: 'pending', category: null, created_at: new Date().toISOString() }), later, ...others()];
    await renderReview();
    expect(screen.getByText('Confirm the 2 the AI was sure of')).toBeOnTheScreen();
    await closetBecomes([current, earlier({ updated_at: '2026-11-08T12:06:00Z' }), later, ...others()]);
    expect(screen.getByText('Confirm the 2 the AI was sure of')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Skip' }));
    expect(screen.getByText(NOTE)).toBeOnTheScreen();
  });

  test('the same jeans in another fabric get no note, and the batch takes them', async () => {
    mockCloset.garments = [owned({ material: 'cotton' }), extracted('c-1', 1, { category: 'dress' }), extracted('g-1', 2, { uncertain_fields: [] }), ...others()];
    await renderReview();
    expect(screen.getByText('Confirm the 3 the AI was sure of')).toBeOnTheScreen();
  });
});
