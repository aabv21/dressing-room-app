// Shared setup for the `integration` Jest project: loads `.env.local` (plain Node, so nothing inlines
// `EXPO_PUBLIC_*` as Metro does) and builds the anon/service-role clients for the local stack.

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { promisify } from 'node:util';

import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient, SupportedStorage } from '@supabase/supabase-js';

import { AUTH_FLOW_TYPE } from '../src/lib/authFlow';
import type { Database } from '../src/lib/database.types';

const ENV_LOCAL_URL = new URL('../.env.local', import.meta.url);
const REQUIRED_KEYS = ['EXPO_PUBLIC_SUPABASE_URL', 'EXPO_PUBLIC_SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY'] as const;

/** Parses simple `KEY=value` lines (same shape `scripts/env-local.ts` writes); no multi-line or `export` support needed. */
function parseEnvFile(contents: string): Map<string, string> {
  const env = new Map<string, string>();
  for (const line of contents.split('\n')) {
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) {
      continue;
    }
    const separatorIndex = trimmed.indexOf('=');
    if (separatorIndex === -1) {
      continue;
    }
    const key = trimmed.slice(0, separatorIndex);
    env.set(key, trimmed.slice(separatorIndex + 1));
  }
  return env;
}

/** A `Map`-backed view of `process.env`, so lookups by a non-literal key don't trip `security/detect-object-injection`. */
function envMap(): Map<string, string | undefined> {
  return new Map(Object.entries(process.env));
}

/**
 * Loads `.env.local` into `process.env` unless the keys are set; throws naming the missing file or key.
 * NOTE: hand-rolled, as `process.loadEnvFile` no-ops under Jest's node env; upgrade path: use it once Jest fixes it.
 */
export function loadIntegrationEnv(): void {
  if (REQUIRED_KEYS.every((key) => envMap().get(key) !== undefined)) {
    return;
  }

  let contents: string;
  try {
    // ENV_LOCAL_URL is this file's own fixed path, never user input.
    contents = readFileSync(ENV_LOCAL_URL, 'utf8');
  } catch (error) {
    throw new Error(
      'integration tests need .env.local (run `pnpm db:start && pnpm env:local` first): ' +
        String(error instanceof Error ? error.message : error),
    );
  }

  const parsed = parseEnvFile(contents);
  const currentEnv = envMap();
  const envUpdates = Object.fromEntries(
    Array.from(parsed, ([key, value]) => [key, currentEnv.get(key) ?? value] as const),
  );
  Object.assign(process.env, envUpdates);

  const stillMissing = REQUIRED_KEYS.find((key) => envMap().get(key) === undefined);
  if (stillMissing !== undefined) {
    throw new Error(`.env.local is missing ${stillMissing} — run \`pnpm db:start && pnpm env:local\` again`);
  }
}

function requiredEnv(key: string): string {
  const value = envMap().get(key);
  if (value === undefined) {
    throw new Error(`${key} is not set — call loadIntegrationEnv() before using Supabase clients`);
  }
  return value;
}

/** A plain in-memory `SupportedStorage`, so each client built in a test has an isolated session. */
function memoryStorage(): SupportedStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

/** A service-role client (bypasses RLS): only seeds and cleans up test users and reads others' rows for assertions. */
export function serviceClient(): SupabaseClient<Database> {
  return createClient<Database>(requiredEnv('EXPO_PUBLIC_SUPABASE_URL'), requiredEnv('SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { storage: memoryStorage(), autoRefreshToken: false, persistSession: false },
  });
}

/** An anon-key client with the app's key shape and flow type — every auth/RLS assertion runs through this. */
export function anonClient(): SupabaseClient<Database> {
  return createClient<Database>(requiredEnv('EXPO_PUBLIC_SUPABASE_URL'), requiredEnv('EXPO_PUBLIC_SUPABASE_ANON_KEY'), {
    auth: { storage: memoryStorage(), autoRefreshToken: false, persistSession: false, flowType: AUTH_FLOW_TYPE },
  });
}

/** Builds a unique local-part so repeated test runs never collide on an existing account. */
export function uniqueEmail(label: string): string {
  return `${label}-${randomUUID()}@example.com`;
}

/** Creates an already-confirmed user via the admin API, so tests never need the confirmation flow. */
export async function createUser(email: string, password: string): Promise<string> {
  const { data, error } = await serviceClient().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  if (error !== null) {
    throw error;
  }
  return data.user.id;
}

/** Deletes a test user by id via the admin API; swallow "not found" so cleanup is idempotent. */
export async function deleteUser(userId: string): Promise<void> {
  const { error } = await serviceClient().auth.admin.deleteUser(userId);
  if (error !== null && error.status !== 404) {
    throw error;
  }
}

interface MailpitAddress {
  Address: string;
}

interface MailpitMessageSummary {
  ID: string;
  To: MailpitAddress[];
  Subject: string;
}

interface MailpitMessagesResponse {
  messages: MailpitMessageSummary[];
}

interface MailpitMessage {
  Subject: string;
  Text: string;
  HTML: string;
}

const MAILPIT_URL = 'http://127.0.0.1:54424';
const MAILPIT_POLL_ATTEMPTS = 10;
const MAILPIT_POLL_INTERVAL_MS = 200;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function messagesTo(email: string): Promise<MailpitMessageSummary[]> {
  const listResponse = await fetch(`${MAILPIT_URL}/api/v1/messages`);
  if (!listResponse.ok) {
    throw new Error(`Mailpit /api/v1/messages returned ${String(listResponse.status)} — is \`pnpm db:start\` running?`);
  }
  const { messages } = (await listResponse.json()) as MailpitMessagesResponse;
  return messages.filter((message) => message.To.some((to) => to.Address === email));
}

/** How many messages Mailpit holds for `email` (the newest 50 it lists), with no wait. */
export async function messageCount(email: string): Promise<number> {
  return (await messagesTo(email)).length;
}

/**
 * Mailpit's newest message to `email` (`GET /api/v1/messages` lists newest first). Polls up to ~2 s, since
 * Auth's answer can come a beat before Mailpit has recorded the message; `after` waits past a count already seen.
 */
export async function latestEmail(email: string, after = 0): Promise<MailpitMessage> {
  let latest: MailpitMessageSummary | undefined;
  for (let attempt = 0; attempt < MAILPIT_POLL_ATTEMPTS && latest === undefined; attempt += 1) {
    if (attempt > 0) {
      await sleep(MAILPIT_POLL_INTERVAL_MS);
    }
    const messages = await messagesTo(email);
    latest = messages.length > after ? messages[0] : undefined;
  }
  if (latest === undefined) {
    throw new Error(`No new Mailpit message found addressed to ${email}`);
  }

  const messageResponse = await fetch(`${MAILPIT_URL}/api/v1/message/${latest.ID}`);
  if (!messageResponse.ok) {
    throw new Error(`Mailpit /api/v1/message/${latest.ID} returned ${String(messageResponse.status)}`);
  }
  return (await messageResponse.json()) as MailpitMessage;
}

/** The 6-digit code in Mailpit's newest message to `email`; `after` as for `latestEmail`. */
export async function latestEmailCode(email: string, after = 0): Promise<string> {
  const { Text } = await latestEmail(email, after);
  const match = /\b\d{6}\b/.exec(Text);
  if (match === null) {
    throw new Error(`No 6-digit code found in the Mailpit message to ${email}`);
  }
  return match[0];
}

// The repo's own config, a fixed path next to this file, never user input.
const CONFIG_TOML = readFileSync(new URL('../supabase/config.toml', import.meta.url), 'utf8');

/** A local `[edge_runtime.secrets]` value from `supabase/config.toml`. */
export function localSecret(name: string): string {
  const match = new RegExp(`^${name} = (?:"([^"]*)"|'([^']*)')`, 'm').exec(CONFIG_TOML);
  const value = match?.[1] ?? match?.[2];
  if (value === undefined) throw new Error(`supabase/config.toml has no ${name}`);
  return value;
}

const execFileAsync = promisify(execFile);

/**
 * Links an Apple identity (`sub`) to `userId`, the row GoTrue writes when someone signs in with Apple.
 * `auth.identities` isn't reachable through the API, so this goes straight to the local database
 * (the CLI's default target) through the Supabase CLI. Every value is a uuid or a
 * `mockAppleSubject`, never user input.
 */
export async function linkAppleIdentity(userId: string, sub: string): Promise<void> {
  const sql =
    'insert into auth.identities (id, provider_id, user_id, identity_data, provider, created_at, updated_at) ' +
    `values (gen_random_uuid(), '${sub}', '${userId}', jsonb_build_object('sub', '${sub}'), 'apple', now(), now())`;
  await execFileAsync('pnpm', ['exec', 'supabase', 'db', 'query', sql]);
}

/**
 * The PKCE flows Auth recorded for `userId` (`auth.flow_state.authentication_method`, e.g. `recovery`), read
 * through the CLI: a PKCE client's request leaves one, an implicit client's none. `userId` is a uuid.
 */
export async function pkceFlowsOf(userId: string): Promise<string[]> {
  const sql = `select authentication_method from auth.flow_state where user_id = '${userId}' order by created_at`;
  const { stdout } = await execFileAsync('pnpm', ['exec', 'supabase', 'db', 'query', '--output-format', 'json', sql]);
  // The CLI prints a bare array of rows, as on CI, but wraps them in `{ boundary, rows, warning }` when it
  // detects an AI agent (`CLAUDECODE`, `AI_AGENT`, …), so both shapes are read.
  const parsed = JSON.parse(stdout) as unknown;
  const rows = (Array.isArray(parsed) ? parsed : ((parsed as { rows?: unknown[] }).rows ?? [])) as { authentication_method?: unknown }[];
  return rows.flatMap((row) => (typeof row.authentication_method === 'string' ? [row.authentication_method] : []));
}

/**
 * Runs `sql` on the local database as postgres through the Supabase CLI, for what no API reaches (a pg_cron
 * job's function). Callers pass fixed SQL with uuids only, never user input.
 */
export async function runSql(sql: string): Promise<void> {
  await execFileAsync('pnpm', ['exec', 'supabase', 'db', 'query', sql]);
}

export type RawAnswer = { status: number; headers: Map<string, string>; body: string };

/**
 * One HTTP request straight to the Edge Runtime, past Kong: the local gateway's CORS plugin answers every preflight
 * and stamps `access-control-allow-origin: *` on every answer, which the hosted gateway doesn't, so a function's own
 * CORS answer is only visible here. Sent from Kong's container (busybox `nc`), on the stack's Docker network.
 */
export async function edgeRuntimeCall(fn: string, method: string, headers: Record<string, string>, body = ''): Promise<RawAnswer> {
  const lines = [`${method} /${fn} HTTP/1.1`, 'Host: edge-runtime', 'Connection: close', `Content-Length: ${String(Buffer.byteLength(body))}`];
  for (const [name, value] of Object.entries(headers)) lines.push(`${name}: ${value}`);
  const raw = Buffer.from(`${lines.join('\r\n')}\r\n\r\n${body}`).toString('base64');
  const { stdout } = await execFileAsync('docker', [
    'exec',
    'supabase_kong_dressing-room-app',
    'sh',
    '-c',
    `(echo ${raw} | base64 -d; sleep 1) | nc supabase_edge_runtime_dressing-room-app 8081`,
  ]);
  const [head = '', ...rest] = stdout.split('\r\n\r\n');
  const [statusLine = '', ...headerLines] = head.split('\r\n');
  const answered = new Map<string, string>();
  for (const line of headerLines) {
    const colon = line.indexOf(':');
    if (colon > 0) answered.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return { status: Number(statusLine.split(' ')[1]), headers: answered, body: rest.join('\r\n\r\n') };
}

export type Invoked = { status: number | undefined; body: unknown };

/** `functions.invoke` with the status and JSON body of any answer, 2xx or not. */
export async function invokeFunction(
  client: SupabaseClient<Database>,
  name: 'apple-token' | 'export-data' | 'delete-account' | 'poll-create',
  body: Record<string, unknown>,
): Promise<Invoked> {
  const result = await client.functions.invoke<unknown>(name, { body });
  const { response } = result;
  if (result.error === null) return { status: response?.status, body: result.data };
  const failed = response?.clone();
  return { status: failed?.status, body: failed === undefined ? null : ((await failed.json()) as unknown) };
}
