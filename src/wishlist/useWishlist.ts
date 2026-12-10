// The wishlist screen's list and its three actions (docs/app.md#wishlist-srcwishlist).
import { useCallback, useEffect, useRef, useState } from 'react';

import { useAuth } from '../auth/AuthProvider';
import { recheckWishlistItem } from '../buyCheck/buyCheckClient';
import { signedPhotoUrls } from '../closet/garmentRepository';
import { deletePhoto } from '../closet/upload/preparePhoto';
import { useUploadQueue } from '../closet/UploadQueueProvider';
import { useI18n } from '../i18n';
import { localDate } from '../lib/localDate';
import type { RequestError } from '../lib/requestResult';
import type { AiError } from '../outfits/aiClient';
import { detailsFromWishlist } from './boughtDetails';
import { boughtItems, setBought } from './boughtItems';
import { downloadWishlistPhoto } from './wishlistPhoto';
import { listWishlist, removeWishlistItem, wishlistPhotoPath, type WishlistItem } from './wishlistRepository';

/** `photo`: "I bought it" couldn't get the item's photo, so nothing was added. */
export type WishlistProblem =
  | { action: 'check'; error: AiError }
  | { action: 'buy'; error: 'photo' }
  | { action: 'remove'; error: RequestError };

export type Wishlist = {
  status: 'loading' | 'ready' | 'failed';
  items: readonly WishlistItem[];
  /** Signed thumbnails by item id. */
  thumbs: ReadonlyMap<string, string>;
  /** The item an action is running on; the others wait. */
  busy: string | null;
  /** In the closet's queue but still listed: only Remove is left. */
  bought: ReadonlySet<string>;
  problem: WishlistProblem | null;
  /** The last action added a piece to the closet. */
  added: boolean;
  reload: () => void;
  checkAgain: (item: WishlistItem) => Promise<void>;
  buy: (item: WishlistItem) => Promise<void>;
  remove: (item: WishlistItem) => Promise<void>;
};

export function useWishlist(): Wishlist {
  const { locale } = useI18n();
  const { userId } = useAuth();
  const { enqueue } = useUploadQueue();
  const [status, setStatus] = useState<Wishlist['status']>('loading');
  const [items, setItems] = useState<readonly WishlistItem[]>([]);
  const [thumbs, setThumbs] = useState<ReadonlyMap<string, string>>(new Map());
  const [busy, setBusy] = useState<string | null>(null);
  const [bought, setBoughtIds] = useState<ReadonlySet<string>>(() => (userId === null ? new Set() : boughtItems(userId)));
  const [problem, setProblem] = useState<WishlistProblem | null>(null);
  const [added, setAdded] = useState(false);
  const [attempt, setAttempt] = useState(0);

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
        if (live()) setStatus('failed');
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, [attempt]);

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
    setAdded(false);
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

  const mark = useCallback((owner: string, id: string, on: boolean) => {
    setBought(owner, id, on);
    setBoughtIds(boughtItems(owner));
  }, []);

  /** True once the item has left the list. */
  const takeOff = useCallback(
    async (item: WishlistItem): Promise<boolean> => {
      const result = await removeWishlistItem(item.user_id, item.id);
      if (!result.ok) {
        setProblem({ action: 'remove', error: result.error });
        return false;
      }
      mark(item.user_id, item.id, false);
      drop(item.id);
      return true;
    },
    [drop, mark],
  );

  const checkAgain = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        const outcome = await recheckWishlistItem({ id: item.id, date: localDate(), language: locale });
        if (!outcome.ok) {
          // Removed on another phone.
          if (outcome.error === 'not_found') drop(item.id);
          else setProblem({ action: 'check', error: outcome.error });
          return;
        }
        const { verdict, newOutfits, duplicates } = outcome.result;
        const checked = { verdict, new_outfits: newOutfits, duplicate_ids: duplicates.map(({ id }) => id), checked_at: new Date().toISOString() };
        setItems((current) => current.map((other) => (other.id === item.id ? { ...other, ...checked } : other)));
      }),
    [run, locale, drop],
  );

  const buy = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        let photo: string;
        try {
          photo = await downloadWishlistPhoto(item);
        } catch {
          setProblem({ action: 'buy', error: 'photo' });
          return;
        }
        // The queue copies the photo first; a copy that failed was alerted, and the item stays.
        const queued = enqueue([photo], detailsFromWishlist(item));
        deletePhoto(photo);
        if (queued === 0) return;
        // Marked before the removal, so the app dying in between can't add it twice either.
        mark(item.user_id, item.id, true);
        if (await takeOff(item)) setAdded(true);
        else setProblem(null);
      }),
    [run, enqueue, mark, takeOff],
  );

  const remove = useCallback(
    (item: WishlistItem) =>
      run(item, async () => {
        await takeOff(item);
      }),
    [run, takeOff],
  );

  return { status, items, thumbs, busy, bought, problem, added, reload, checkAgain, buy, remove };
}
