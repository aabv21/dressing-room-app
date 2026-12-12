// Mock Jev, Open-Meteo (forecast, geocoding), Apple's token/revoke and Expo's push send, one server routed by
// path. It listens on every interface since the Edge Runtime calls from a container (docs/local-stack.md#mocks).

import { createServer, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

import type { MockReply } from './mockAnthropic';

export type { MockReply };

/** A Jev reply, or one computed from each request's parsed JSON body (`undefined` if it isn't JSON). */
export type JevReply = MockReply | ((body: unknown) => MockReply);

/** An Apple reply, or one computed from each request's form fields. */
export type AppleReply = MockReply | ((form: URLSearchParams) => MockReply);

/** An Expo push reply computed from each request's messages. */
export type ExpoPushReply = (messages: unknown[]) => MockReply;

export type MockServices = {
  /** Sets the reply for every following `POST /v1/systemone`, until changed again. */
  jev(next: JevReply): void;
  /** Sets the reply for every following `GET /v1/forecast` (Today's current weather or a trip's `dailyForecast`). */
  forecast(next: MockReply): void;
  /** Sets the reply for every following `GET /v1/search` (geocoding). */
  geocode(next: MockReply): void;
  /** Sets the reply for every following Apple `POST /auth/token` (the code exchange and the refresh-token check). */
  appleToken(next: AppleReply): void;
  /** Sets the reply for every following Apple `POST /auth/revoke`. */
  appleRevoke(next: AppleReply): void;
  /** Sets the reply for every following Expo `POST /--/api/v2/push/send`; null restores the default (an `ok` ticket each). */
  expoPush(next: ExpoPushReply | null): void;
  /** Every push message received so far, oldest first. */
  pushes(): unknown[];
  /** The form fields of every call so far on an Apple path (`/auth/token` or `/auth/revoke`), oldest first. */
  appleForms(path: string): URLSearchParams[];
  /** How many calls have arrived so far on `path` (any route above). */
  calls(path: string): number;
  close(): Promise<void>;
};

const JEV_PATH = '/v1/systemone';
const FORECAST_PATH = '/v1/forecast';
const GEOCODE_PATH = '/v1/search';
const APPLE_TOKEN_PATH = '/auth/token';
const APPLE_REVOKE_PATH = '/auth/revoke';
/** Expo's send path, as `EXPO_PUSH_URL` names it in supabase/config.toml. */
export const EXPO_PUSH_PATH = '/--/api/v2/push/send';

/** Expo's answer when it accepts every message: one `ok` ticket each, in order. */
const DEFAULT_EXPO_PUSH: ExpoPushReply = (messages) => ({
  status: 200,
  body: { data: messages.map((_, index) => ({ status: 'ok', id: `mock-receipt-${String(index)}` })) },
});

/** The refresh token the default Apple mock hands out for `code`, so each user's is distinct. */
export const mockAppleRefreshToken = (code: string): string => `mock-apple-refresh-${code}`;

/** The Apple user id (`sub`) the default Apple mock's id_token names for `code`. */
export const mockAppleSubject = (code: string): string => `000000.mock-${code}.0000`;

const segment = (value: unknown): string => Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');

/**
 * An id_token shaped like Apple's: issued by Apple for `clientId`, naming `sub`. Unsigned (a fixed
 * dummy signature): the functions read it from their own call to Apple and don't check it.
 */
export function mockAppleIdToken(clientId: string, sub: string): string {
  const now = Math.floor(Date.now() / 1000);
  const claims = { iss: 'https://appleid.apple.com', aud: clientId, sub, iat: now, exp: now + 600 };
  return `${segment({ alg: 'RS256', kid: 'mock' })}.${segment(claims)}.bW9jaw`;
}

const MOCK_REFRESH_PREFIX = mockAppleRefreshToken('');

/**
 * A code exchange answers a refresh token and an id_token named after the code. A refresh-token check
 * accepts only a token this mock handed out, naming the same Apple user, and, like Apple, issues no new one.
 */
const DEFAULT_APPLE_TOKEN: AppleReply = (form) => {
  const clientId = form.get('client_id') ?? '';
  const access = { access_token: 'mock-apple-access', token_type: 'Bearer', expires_in: 3600 };
  if (form.get('grant_type') === 'refresh_token') {
    const token = form.get('refresh_token') ?? '';
    if (!token.startsWith(MOCK_REFRESH_PREFIX)) return { status: 400, body: { error: 'invalid_grant' } };
    const code = token.slice(MOCK_REFRESH_PREFIX.length);
    return { status: 200, body: { ...access, id_token: mockAppleIdToken(clientId, mockAppleSubject(code)) } };
  }
  const code = form.get('code') ?? '';
  return {
    status: 200,
    body: { ...access, refresh_token: mockAppleRefreshToken(code), id_token: mockAppleIdToken(clientId, mockAppleSubject(code)) },
  };
};
const DEFAULT_APPLE_REVOKE: AppleReply = { status: 200, body: {} };

/** A mild, dry, clear day: (22 + 16) / 2 = 19 °C is `mild`, 10 % rain chance, WMO code 1. */
export const MILD_FORECAST = {
  current: { temperature_2m: 19.5, weather_code: 1 },
  daily: { temperature_2m_max: [22], temperature_2m_min: [16], precipitation_probability_max: [10] },
};

/**
 * A daily forecast like Open-Meteo's for `days` days from `from` (`YYYY-MM-DD`), every day `max`/`min`
 * with no rain under WMO code 1; `trip-plan` reads it.
 */
export function dailyForecast(from: string, days: number, max = 22, min = 16): unknown {
  const time = Array.from({ length: days }, (_, i) => new Date(Date.parse(`${from}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10));
  return {
    daily: {
      time,
      temperature_2m_max: time.map(() => max),
      temperature_2m_min: time.map(() => min),
      precipitation_probability_max: time.map(() => 0),
      weather_code: time.map(() => 1),
    },
  };
}

/** Madrid's first geocoding result. */
export const MADRID_GEOCODE = {
  results: [{ name: 'Madrid', latitude: 40.4168, longitude: -3.7038, country_code: 'ES' }],
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * A System One response answering every question in `request`: each Score at `level` of its range (so the
 * composite is `round(100 · level)`), each Noul well below hard failure, each Choice `none` (else its first key).
 */
export function jevAnswers(request: unknown, level = 1): { model: string; answers: Record<string, unknown> } {
  const questions: Record<string, unknown> = isRecord(request) && isRecord(request.questions) ? request.questions : {};
  const answers = Object.fromEntries(
    Object.entries(questions).map(([id, question]): [string, unknown] => {
      if (!isRecord(question)) return [id, null];
      if (question.type === 'score') {
        const top = Array.isArray(question.criteria) ? question.criteria.length - 1 : 0;
        return [id, { type: 'score', score: level * top, confidence: 0.8 }];
      }
      if (question.type === 'noul') return [id, { type: 'noul', noul: 0.02 }];
      if (question.type === 'choice') {
        const options = isRecord(question.criteria) ? Object.keys(question.criteria) : [];
        return [id, { type: 'choice', choice: options.includes('none') ? 'none' : (options[0] ?? null), confidence: 0.6 }];
      }
      return [id, null];
    }),
  );
  return { model: 'jev-mock', answers };
}

/**
 * `jevAnswers` for the e2e swap: an outfit holding a `weak` piece scores at `low` and names its slot the weakest,
 * so `rate-outfit` looks for a swap; any other outfit scores at the best level.
 */
export function jevAnswersWithWeakPiece(
  request: unknown,
  weak: string,
  low = 0.4,
): { model: string; answers: Record<string, unknown> } {
  const state = isRecord(request) && isRecord(request.state) ? request.state : {};
  const outfit: unknown[] = Array.isArray(state.outfit) ? state.outfit : [];
  const piece = outfit.find((entry) => isRecord(entry) && entry.category === weak);
  if (!isRecord(piece) || typeof piece.slot !== 'string') return jevAnswers(request);
  const slot = piece.slot;
  const reply = jevAnswers(request, low);
  const questions: Record<string, unknown> = isRecord(request) && isRecord(request.questions) ? request.questions : {};
  const weakest = Object.entries(questions)
    .filter(([, question]) => isRecord(question) && question.type === 'choice' && isRecord(question.criteria) && slot in question.criteria)
    .map(([id]): [string, unknown] => [id, { type: 'choice', choice: slot, confidence: 0.6 }]);
  return { ...reply, answers: { ...reply.answers, ...Object.fromEntries(weakest) } };
}

const DEFAULT_JEV: JevReply = (body) => ({ status: 200, body: jevAnswers(body) });

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Starts the mock on `port`. Until a test sets its own: Jev at the best level, `MILD_FORECAST`, Madrid, Apple
 * tokens named after the code (`mockAppleRefreshToken`, `mockAppleSubject`), a 200 revoke and an `ok` ticket per push.
 */
export function startMockServices(port = 54498): Promise<MockServices> {
  let jevReply: JevReply = DEFAULT_JEV;
  let forecastReply: MockReply = { status: 200, body: MILD_FORECAST };
  let geocodeReply: MockReply = { status: 200, body: MADRID_GEOCODE };
  let appleTokenReply: AppleReply = DEFAULT_APPLE_TOKEN;
  let appleRevokeReply: AppleReply = DEFAULT_APPLE_REVOKE;
  let expoPushReply: ExpoPushReply = DEFAULT_EXPO_PUSH;
  const pushes: unknown[] = [];
  const callCounts = new Map<string, number>();
  const appleForms = new Map<string, URLSearchParams[]>([
    [APPLE_TOKEN_PATH, []],
    [APPLE_REVOKE_PATH, []],
  ]);

  const server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      const path = new URL(request.url ?? '/', 'http://mock').pathname;
      let reply: MockReply;
      if (request.method === 'POST' && path === JEV_PATH) {
        reply = typeof jevReply === 'function' ? jevReply(parseJson(Buffer.concat(chunks).toString('utf8'))) : jevReply;
      } else if (request.method === 'GET' && path === FORECAST_PATH) {
        reply = forecastReply;
      } else if (request.method === 'GET' && path === GEOCODE_PATH) {
        reply = geocodeReply;
      } else if (request.method === 'POST' && path === EXPO_PUSH_PATH) {
        const parsed = parseJson(Buffer.concat(chunks).toString('utf8'));
        const messages: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
        pushes.push(...messages);
        reply = expoPushReply(messages);
      } else if (request.method === 'POST' && (path === APPLE_TOKEN_PATH || path === APPLE_REVOKE_PATH)) {
        const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
        appleForms.get(path)?.push(form);
        const next = path === APPLE_TOKEN_PATH ? appleTokenReply : appleRevokeReply;
        reply = typeof next === 'function' ? next(form) : next;
      } else {
        sendJson(response, 404, { error: 'not_found' });
        return;
      }
      callCounts.set(path, (callCounts.get(path) ?? 0) + 1);
      if ('hang' in reply) return;
      sendJson(response, reply.status, reply.body);
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject);
      resolve({
        jev(next) {
          jevReply = next;
        },
        forecast(next) {
          forecastReply = next;
        },
        geocode(next) {
          geocodeReply = next;
        },
        appleToken(next) {
          appleTokenReply = next;
        },
        appleRevoke(next) {
          appleRevokeReply = next;
        },
        expoPush(next) {
          expoPushReply = next ?? DEFAULT_EXPO_PUSH;
        },
        pushes: () => [...pushes],
        appleForms: (path) => [...(appleForms.get(path) ?? [])],
        calls: (path) => callCounts.get(path) ?? 0,
        close: () =>
          new Promise<void>((resolveClose, rejectClose) => {
            // Hung requests would otherwise keep `close()` waiting forever.
            server.closeAllConnections();
            server.close((error) => {
              if (error === undefined) resolveClose();
              else rejectClose(error);
            });
          }),
      });
    });
  });
}

function flagValue(argv: readonly string[], flag: string): number | undefined {
  const index = argv.indexOf(flag);
  if (index === -1) return undefined;
  const value = Number(argv[index + 1]);
  if (!Number.isFinite(value)) throw new Error(`${flag} needs a number`);
  return value;
}

export type ServeOptions = { level: number; temp?: number; weak?: string };

/** The `--serve` CLI's options from `argv`; throws on a bad or conflicting flag. */
export function serveOptionsFrom(argv: readonly string[]): ServeOptions {
  const levelFlag = flagValue(argv, '--level');
  const temp = flagValue(argv, '--temp');
  const weakIndex = argv.indexOf('--weak');
  const weak = weakIndex === -1 ? undefined : argv[weakIndex + 1];
  if (weakIndex !== -1 && (weak === undefined || !/^[a-z_]+$/.test(weak))) throw new Error('--weak needs a category');
  if (levelFlag !== undefined && weak !== undefined) {
    throw new Error('--level and --weak are exclusive: --weak sets its own answers');
  }
  const level = levelFlag ?? 1;
  if (level < 0 || level > 1) throw new Error('--level must be between 0 and 1');
  return { level, ...(temp === undefined ? {} : { temp }), ...(weak === undefined ? {} : { weak }) };
}

/**
 * `node integration/mockServices.ts --serve [--level <0..1> | --weak <category>] [--temp <°C>]`: keeps the
 * mock running for a manual check or the Maestro flows until Ctrl-C (flags: docs/local-stack.md#mocks).
 */
async function serveFromCli(argv: readonly string[]): Promise<void> {
  const { level, temp, weak } = serveOptionsFrom(argv);
  const mock = await startMockServices();
  mock.jev((body) => ({
    status: 200,
    body: weak === undefined ? jevAnswers(body, level) : jevAnswersWithWeakPiece(body, weak),
  }));
  if (temp !== undefined) {
    mock.forecast({
      status: 200,
      body: {
        current: { temperature_2m: temp, weather_code: 0 },
        daily: { temperature_2m_max: [temp + 3], temperature_2m_min: [temp - 3], precipitation_probability_max: [0] },
      },
    });
  }
  const details = [weak === undefined ? `level ${String(level)}` : `weak ${weak}`, ...(temp === undefined ? [] : [`${String(temp)} °C`])];
  console.log(`mock Jev and Open-Meteo on :54498 (${details.join(', ')})`);
  process.once('SIGINT', () => {
    void mock.close().then(() => {
      console.log(`served ${String(mock.calls(JEV_PATH))} Jev call(s)`);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--serve')) {
  serveFromCli(process.argv).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
