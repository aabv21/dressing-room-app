// The tokens of the polls this phone made, per account in kv `pollLinks.v1.<userId>` (the `<name>.<id>` shape, so
// account deletion clears it): the server keeps only a hash, so "Share link" works only where the poll was made.
import { kvGet, kvSet, parseJson } from '../lib/kv';
import { isPollToken } from './pollLink';

/** Polls last at most three days; the newest 50 cover any real use. */
export const POLL_LINKS_KEEP = 50;

type Links = [string, string][];

export function pollLinksKey(userId: string): string {
  return `pollLinks.v1.${userId}`;
}

const isLinks = (value: unknown): value is Links =>
  Array.isArray(value) &&
  value.every(
    (entry: unknown) => Array.isArray(entry) && entry.length === 2 && typeof entry[0] === 'string' && typeof entry[1] === 'string' && isPollToken(entry[1]),
  );

function readLinks(userId: string): Links {
  return parseJson(kvGet(pollLinksKey(userId)), isLinks) ?? [];
}

export function readPollToken(userId: string, pollId: string): string | null {
  return readLinks(userId).find(([id]) => id === pollId)?.[1] ?? null;
}

/** Newest last; past `POLL_LINKS_KEEP` the oldest goes. */
export function storePollToken(userId: string, pollId: string, token: string): void {
  const links = [...readLinks(userId).filter(([id]) => id !== pollId), [pollId, token] as [string, string]];
  kvSet(pollLinksKey(userId), JSON.stringify(links.slice(-POLL_LINKS_KEEP)));
}

export function forgetPollToken(userId: string, pollId: string): void {
  kvSet(pollLinksKey(userId), JSON.stringify(readLinks(userId).filter(([id]) => id !== pollId)));
}
