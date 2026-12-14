// The poll's lines in both languages.
import { translate, type MessageKey } from '../../i18n';
import { percentOf, pollStateLine, votesText } from '../pollCopy';

const NOW = Date.parse('2026-12-14T12:00:00Z');
const at = (minutes: number): string => new Date(NOW + minutes * 60_000).toISOString();
const en = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('en', key, params);
const es = (key: MessageKey, params?: Readonly<Record<string, string | number>>): string => translate('es', key, params);

test.each([
  [{ expiresAt: at(320), closedAt: null }, 'Open · 5 h 20 min left', 'Abierta · quedan 5 h 20 min'],
  [{ expiresAt: at(120), closedAt: null }, 'Open · 2 h left', 'Abierta · quedan 2 h'],
  [{ expiresAt: at(12), closedAt: null }, 'Open · 12 min left', 'Abierta · quedan 12 min'],
  [{ expiresAt: at(-1), closedAt: null }, 'Ended', 'Terminada'],
  [{ expiresAt: at(60), closedAt: at(-5) }, 'Closed early', 'Cerrada antes de tiempo'],
])('%j reads %p', (poll, english, spanish) => {
  expect(pollStateLine(poll, NOW, en)).toBe(english);
  expect(pollStateLine(poll, NOW, es)).toBe(spanish);
});

test('votes spelled out, and shares in whole percents', () => {
  expect([0, 1, 7].map((n) => votesText(n, en))).toEqual(['0 votes', '1 vote', '7 votes']);
  expect([1, 7].map((n) => votesText(n, es))).toEqual(['1 voto', '7 votos']);
  expect([percentOf(3, 8), percentOf(5, 8), percentOf(0, 0)]).toEqual([38, 63, 0]);
});
