// The links this phone made, per account in kv `pollLinks.v1.<userId>`, so "Share link" works again later.
import { kvGet, kvSet } from '../../lib/kv';
import { forgetPollToken, POLL_LINKS_KEEP, pollLinksKey, readPollToken, storePollToken } from '../pollStore';

const USER = 'user-1';
const token = (n: number): string => `AbCdEfGhIjKlMnOpQr${String(n).padStart(4, '0')}`;

test("keeps each poll's token under the account's key, in the <name>.<id> shape deletion clears", () => {
  expect(pollLinksKey(USER)).toBe('pollLinks.v1.user-1');
  storePollToken(USER, 'poll-1', token(1));
  expect(readPollToken(USER, 'poll-1')).toBe(token(1));
  expect(readPollToken('user-2', 'poll-1')).toBeNull();
  forgetPollToken(USER, 'poll-1');
  expect(readPollToken(USER, 'poll-1')).toBeNull();
});

test(`keeps only the newest ${String(POLL_LINKS_KEEP)}`, () => {
  for (let n = 0; n <= POLL_LINKS_KEEP; n += 1) storePollToken(USER, `poll-${String(n)}`, token(n));
  expect(readPollToken(USER, 'poll-0')).toBeNull();
  expect(readPollToken(USER, `poll-${String(POLL_LINKS_KEEP)}`)).toBe(token(POLL_LINKS_KEEP));
});

test('reads nothing from a stored value of another shape', () => {
  kvSet(pollLinksKey(USER), '{"poll-1": 7}');
  expect(readPollToken(USER, 'poll-1')).toBeNull();
  storePollToken(USER, 'poll-2', token(2));
  expect(kvGet(pollLinksKey(USER))).toBe(JSON.stringify([['poll-2', token(2)]]));
});
