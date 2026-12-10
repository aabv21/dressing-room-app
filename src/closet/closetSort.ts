// The Items sort orders and the one each user last chose (kv `closetSort.<userId>`).
import { useCallback, useState } from 'react';

import { kvGet, kvSet } from '../lib/kv';
import { GARMENT_CATEGORIES, GARMENT_COLORS } from './catalog';
import type { Garment } from './garmentRepository';

export const CLOSET_SORTS = ['newest', 'oldest', 'mostWorn', 'longestUnworn', 'color', 'category'] as const;
export type ClosetSort = (typeof CLOSET_SORTS)[number];

export function closetSortKey(userId: string): string {
  return `closetSort.${userId}`;
}

export function readClosetSort(userId: string): ClosetSort {
  const stored = kvGet(closetSortKey(userId));
  return CLOSET_SORTS.find((sort) => sort === stored) ?? 'newest';
}

export function writeClosetSort(userId: string, sort: ClosetSort): void {
  kvSet(closetSortKey(userId), sort);
}

type Compare = (a: Garment, b: Garment) => number;

const time = (iso: string | null): number => (iso === null ? Number.NEGATIVE_INFINITY : Date.parse(iso));
const newestFirst: Compare = (a, b) => time(b.created_at) - time(a.created_at);
/** Positions in a catalog list; a missing value sorts after every present one. */
const rank = (index: number): number => (index === -1 ? Number.POSITIVE_INFINITY : index);
const colorRank = (g: Garment): number => {
  const first = g.colors[0];
  return first === undefined ? Number.POSITIVE_INFINITY : rank(GARMENT_COLORS.indexOf(first));
};
const categoryRank = (g: Garment): number => (g.category === null ? Number.POSITIVE_INFINITY : rank(GARMENT_CATEGORIES.indexOf(g.category)));
/** Infinity minus Infinity is NaN, so equal values are compared first. */
const byNumber = (a: number, b: number): number => (a === b ? 0 : a - b);
/** How long it has gone unworn: since its last wear, or since it was added when never worn. */
const unwornSince = (g: Garment): number => time(g.last_worn_at ?? g.created_at);

function compareFor(sort: ClosetSort): Compare {
  switch (sort) {
    case 'newest':
      return newestFirst;
    case 'oldest':
      return (a, b) => -newestFirst(a, b);
    case 'mostWorn':
      return (a, b) => b.wear_count - a.wear_count || byNumber(time(b.last_worn_at), time(a.last_worn_at)) || newestFirst(a, b);
    case 'longestUnworn':
      return (a, b) => unwornSince(a) - unwornSince(b) || a.wear_count - b.wear_count || newestFirst(a, b);
    case 'color':
      return (a, b) => byNumber(colorRank(a), colorRank(b)) || newestFirst(a, b);
    case 'category':
      return (a, b) => byNumber(categoryRank(a), categoryRank(b)) || newestFirst(a, b);
  }
}

/** A sorted copy; ties fall back to newest first. */
export function sortGarments(garments: readonly Garment[], sort: ClosetSort): Garment[] {
  return [...garments].sort(compareFor(sort));
}

/** The user's sort, read once per user and stored on every change. */
export function useClosetSort(userId: string | null): [ClosetSort, (next: ClosetSort) => void] {
  const [state, setState] = useState(() => ({ userId, sort: userId === null ? ('newest' as const) : readClosetSort(userId) }));
  const sort = state.userId === userId ? state.sort : userId === null ? 'newest' : readClosetSort(userId);
  const choose = useCallback(
    (next: ClosetSort) => {
      if (userId !== null) writeClosetSort(userId, next);
      setState({ userId, sort: next });
    },
    [userId],
  );
  return [sort, choose];
}
