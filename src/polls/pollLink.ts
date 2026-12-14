// The link a poll is shared as: the public page on GitHub Pages, with the token in the fragment so it never
// reaches a server log or a referrer (docs/red-team.md#polls-by-link).
import { POLL_TOKEN } from '../../supabase/functions/_shared/pollRules.ts';

export const POLL_PAGE_URL = 'https://aabv21.github.io/dressing-room-app/poll/';

export function pollUrl(token: string): string {
  return `${POLL_PAGE_URL}#${token}`;
}

export function isPollToken(value: string): boolean {
  return POLL_TOKEN.test(value);
}
