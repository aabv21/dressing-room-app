// The wishlist screen's list and its three actions (docs/app.md#wishlist-srcwishlist).
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { recheckWishlistItem } from '../buyCheck/buyCheckClient';
import { signedPhotoUrls } from '../closet/garmentRepository';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import { pluralKey, useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import type { RequestError } from '../lib/requestResult';
import type { AiError } from '../outfits/aiClient';
import { pieceLabel } from '../outfits/outfitDisplay';
import { announceForAccessibility } from '../ui/a11y';
import { detailsFromWishlist } from './boughtDetails';
import { boughtItems, setBought } from './boughtItems';
import { sweepPendingSaves } from './pendingSaves';
import { downloadWishlistPhoto } from './wishlistPhoto';
import { isSaved, listWishlist, removeWishlistItem, wishlistPhotoPath, type WishlistItem } from './wishlistRepository';

/** `photo`: "I bought it" couldn't get the item's photo, so nothing was added. */
export type WishlistProblem =
  | { action: 'check'; error: AiError }
  | { action: 'buy'; error: 'photo' }
  | { action: 'remove'; error: RequestError };

export function problemText(problem: WishlistProblem, t: ReturnType<typeof useI18n>['t']): string {
  if (problem.action === 'buy') return t('wishlist.error.download');
  if (problem.action === 'remove') return t(`wishlist.error.${problem.error}`);
  return problem.error === 'over_quota' || problem.error === 'network' ? t(`buyCheck.error.${problem.error}`) : t('buyCheck.error.unknown');
}

export type Wishlist = {
  status: 'loading' | 'ready' | 'failed';
  items: readonly WishlistItem[];
  /** Signed thumbnails by item id. */
  thumbs: ReadonlyMap<string, string>;
  /** The item an action is running on; the others wait. */
  busy: string | null;
  /** In the closet's queue but still listed: only Remove is left. */
  bought: ReadonlySet<string>;
  /** The last action's error, shown on its item's card. */
  problem: { itemId: string; text: string } | null;
  /** About a piece whose card is gone: it went to the closet, or was removed on another device. */
  message: { tone: 'queued' | 'error'; text: string } | null;
  reload: () => void;
  checkAgain: (item: WishlistItem) => Promise<void>;
  buy: (item: WishlistItem) => Promise<void>;
  remove: (item: WishlistItem) => Promise<void>;
};

export function useWishlist(): Wishlist {
  const { t, locale } = useI18n();
  const { userId } = useAuth();
  const { enqueue } = useUploadQueue();
  const [status, setStatus] = useState<Wishlist['status']>('loading');
  const [items, setItems] = useState<readonly WishlistItem[]>([]);
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [bought, setBoughtIds] = useState<ReadonlySet<string>>(() => (userId === null ? new Set() : boughtItems(userId)));
  const [problem, setProblem] = useState<Wishlist['problem']>(null);
  const [message, setMessage] = useState<Wishlist['message']>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (userId !== null) void sweepPendingSaves(userId);
  }, [userId]);

  useEffect(() => {
    let mounted = true;
    const live = (): boolean => mounted;
    const load = async (): Promise<void> => {
      try {
        const listed = await listWishlist();
        if (!live()) return;
        setItems(listed);
        setStatus('ready');
        const pathOf = (item: WishlistItem): string => wishlistPhotoPath(item.user_id, item.id, 'thumb');
        // Without thumbnails the list still works, so a failed signing is no failure of the screen.
        const urls = await signedPhotoUrls(listed.map(pathOf)).catch(() => new Map<string, string>());
        if (!live()) return;
        setThumbs(
          new Map(
            listed.flatMap((item) => {
              const url = urls.get(pathOf(item));
              return url === undefined ? [] : [[item.id, url] as const];
            }),
          ),
        );
      } catch {
        if (!live()) return;
        setStatus('failed');
        announceForAccessibility(t('wishlist.error.load'));
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [attempt, t]);

  const reload = useCallback(() => {
    setStatus('loading');
    setAttempt((count) => count + 1);
  }, []);

  // The ref locks a second tap before the busy state renders.
  const lock = useRef(false);
  const run = useCallback(async (item: WishlistItem, action: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(item.id);
    setProblem(null);
    setMessage(null);
    try {
      await action();
    } finally {
      lock.current = false;
      setBusy(null);
    }
  }, []);

  const drop = useCallback((id: string) => {
    setItems((current) => current.filter((item) => item.id !== id));
  }, []);

  const report = useCallback(
    (item: WishlistItem, next: WishlistProblem) => {
      const text = problemText(next, t);
      setProblem({ itemId: item.id, text });
      announceForAccessibility(text);
    },
    [t],
  );
  const tell = useCallback((tone: 'queued' | 'error', text: string) => {
    setMessage({ tone, text });
    announceForAccessibility(text);
  }, []);
  const dropGone = useCallback(
    (item: WishlistItem) => {
      drop(item.id);
      tell('error', t('wishlist.gone', { piece: pieceLabel(item, t) }));
    },
    [drop, tell, t],
  );

  const mark = useCallback((owner: string, id: string, on: boolean) => {
    setBought(owner, id, on);
    setBoughtIds(boughtItems(owner));
  }, []);

  /** Null once the item has left the list, else why it hasn't. */
  const takeOff = useCallback(
    async (item: WishlistItem): Promise<RequestError | null> => {
      const result = await removeWishlistItem(item.user_id, item.id);
      if (!result.ok) return result.error;
      mark(item.user_id, item.id, false);
      drop(item.id);
      return null;
    },
    [drop, mark],
  );

  const checkAgain = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        const outcome = await recheckWishlistItem({ id: item.id, date: localDate(), language: locale });
        if (!outcome.ok) {
          if (outcome.error === 'not_found') dropGone(item);
          else report(item, { action: 'check', error: outcome.error });
          return;
        }
        const { verdict, newOutfits, duplicates } = outcome.result;
        const checked = { verdict, new_outfits: newOutfits, duplicate_ids: duplicates.map(({ id }) => id), checked_at: new Date().toISOString() };
        setItems((current) => current.map((other) => (other.id === item.id ? { ...other, ...checked } : other)));
        announceForAccessibility(`${t(`wishlist.verdict.${verdict}`)}. ${t(pluralKey('wishlist.outfits', newOutfits), { count: newOutfits })}`);
      }),
    [run, locale, dropGone, report, t],
  );

  const buy = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        const photo = await downloadWishlistPhoto(item).catch(() => undefined);
        // No photo to sign usually means the item went with it, on another phone.
        if (photo === null && (await isSaved(item.id)) === false) {
          dropGone(item);
          return;
        }
        if (photo === null || photo === undefined) {
          report(item, { action: 'buy', error: 'photo' });
          return;
        }
        // The queue copies the photo first; a copy that failed was alerted, and the item stays.
        const queued = enqueue([photo], detailsFromWishlist(item));
        deletePhoto(photo);
        if (queued === 0) return;
        // Marked before the removal, so the app dying in between can't add it twice either.
        mark(item.user_id, item.id, true);
        // Still listed, its card says so and offers only Remove.
        if ((await takeOff(item)) === null) tell('queued', t('wishlist.addedNotice'));
        else announceForAccessibility(t('wishlist.error.removeAfterAdd'));
      }),
    [run, enqueue, mark, takeOff, dropGone, report, tell, t],
  );

  const remove = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        const error = await takeOff(item);
        if (error !== null) report(item, { action: 'remove', error });
      }),
    [run, takeOff, report],
  );

  return { status, items, thumbs, busy, bought, problem, message, reload, checkAgain, buy, remove };
}
