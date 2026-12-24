import { createHash } from 'node:crypto';

// The phone's module is native. Node's WebCrypto stands in for it, so what runs here is real: the app's
// client, auth-js's PKCE code, and how the two calls are used (the algorithm's name, what comes back).
jest.mock('expo-crypto', () => {
  const node = jest.requireActual<typeof import('node:crypto')>('node:crypto').webcrypto;
  return { digest: node.subtle.digest.bind(node.subtle), getRandomValues: node.getRandomValues.bind(node) };
});
// As in supabase.test.ts: the real module installs a SQLite-backed `localStorage`, which Jest can't load.
const mockStored = new Map<string, string>();
jest.mock('expo-sqlite/localStorage/install', () => {
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (key: string): string | null => mockStored.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      mockStored.set(key, value);
    },
    removeItem: (key: string): void => {
      mockStored.delete(key);
    },
  };
  return {};
});

const engine = globalThis as { crypto?: unknown };
const nodeCrypto = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
const ORIGINAL_ENV = process.env;

beforeEach(() => {
  jest.resetModules();
  mockStored.clear();
  process.env = { ...ORIGINAL_ENV, EXPO_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:54421', EXPO_PUBLIC_SUPABASE_ANON_KEY: 'anon-key' };
  // Hermes: no `crypto` at all.
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
});

afterEach(() => {
  process.env = ORIGINAL_ENV;
  if (nodeCrypto === undefined) {
    delete engine.crypto;
  } else {
    Object.defineProperty(globalThis, 'crypto', nodeCrypto);
  }
});

test("on an engine without WebCrypto, the app's client sends Auth an S256 challenge of a random verifier", async () => {
  const { supabase } = await import('../supabase');

  const { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'apple',
    options: { redirectTo: 'dressingroom://auth/apple', skipBrowserRedirect: true },
  });
  await supabase.auth.stopAutoRefresh();

  expect(error).toBeNull();
  const query = new URL(data.url ?? '').searchParams;
  expect(query.get('code_challenge_method')).toBe('s256');
  // auth-js keeps the verifier under its flow's own key and under the older shared one, next to a list of flow ids.
  const verifiers = new Set(
    [...mockStored].flatMap(([key, value]) => {
      const stored: unknown = key.endsWith('-code-verifier') ? JSON.parse(value) : null;
      return typeof stored === 'string' ? [stored] : [];
    }),
  );
  expect(verifiers.size).toBe(1);
  const [verifier = ''] = verifiers;
  // 56 values from `getRandomValues`, two hex digits each; never Math.random's 56 letters.
  expect(verifier).toMatch(/^[0-9a-f]{112}$/);
  expect(query.get('code_challenge')).toBe(createHash('sha256').update(verifier).digest('base64url'));
});

test("an engine's own WebCrypto is left alone", async () => {
  const own = { subtle: {}, getRandomValues: (): void => undefined };
  engine.crypto = own;
  const { installWebCrypto } = await import('../webCrypto');

  installWebCrypto();

  expect(engine.crypto).toBe(own);
});
