// `pnpm errors`: the newest 50 crash reports and the last day's drop counts, read with `BACKUP_DB_URL`
// like `pnpm backup` (docs/owner-runbook.md#crash-reports).

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

import { isRecord } from '../supabase/functions/_shared/guards.ts';
import { redact, splitDbUrl } from './backup.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const QUERY_TIMEOUT_MS = 60_000;
const STACK_LINES = 5;

export type ErrorsConfig = { dbUrl: string; dbPassword: string };

/** Runs `command` from the repository root with `env` added; resolves with its exit code and output. */
export type CaptureCommand = (
  command: string,
  args: readonly string[],
  env: Readonly<Record<string, string>>,
) => Promise<{ code: number; stdout: string; stderr: string }>;

export const ERRORS_QUERY =
  'select created_at, user_id, app_version, update_id, platform, route, message, stack from public.client_errors order by created_at desc limit 50';

export const DROPS_QUERY =
  "select hour, reason, count from public.client_error_drops where hour > now() - interval '24 hours' order by hour desc, reason";

/** What each drop reason means, as `report_client_error()` applies them. */
const DROP_REASONS: ReadonlyMap<string, string> = new Map([
  ['anon_cap', 'anon cap (all signed-out callers, 30 an hour)'],
  ['user_cap', 'user cap (one account, 20 an hour)'],
  ['global_cap', 'global cap (all signed-in accounts, 2,000 an hour)'],
]);

/** The settings from `env`, or why they're unusable (never echoing a value). */
export function errorsConfigFrom(env: Readonly<Record<string, string | undefined>>): ErrorsConfig | { error: string } {
  const url = env.BACKUP_DB_URL ?? '';
  if (url === '') return { error: 'missing BACKUP_DB_URL in the environment' };
  return splitDbUrl(url);
}

const isBidiControl = (code: number): boolean => (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069);

/** `text` safe for a terminal: the rows are client-written, so escape sequences and bidi overrides become `?`. */
function printable(text: string): string {
  let out = '';
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code === 0x09) out += ' ';
    else if (code < 0x20 || (code >= 0x7f && code <= 0x9f) || isBidiControl(code)) out += '?';
    else out += char;
  }
  return out;
}

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** `value` as a UTC time, to the second or to the minute. */
function timeOf(value: unknown, seconds = true): string {
  const raw = textOf(value) ?? '';
  const time = new Date(raw);
  if (Number.isNaN(time.getTime())) return printable(raw);
  const iso = time.toISOString();
  return `${iso.slice(0, 10)} ${iso.slice(11, seconds ? 19 : 16)}Z`;
}

function formatOne(row: unknown): string {
  const record = isRecord(row) ? row : {};
  const updateId = textOf(record.update_id);
  const userId = textOf(record.user_id);
  const head = [
    timeOf(record.created_at),
    textOf(record.app_version),
    updateId === null ? null : `update ${updateId.slice(0, 8)}`,
    textOf(record.platform),
    textOf(record.route),
    userId === null ? 'signed out' : `user ${userId.slice(0, 8)}`,
  ]
    .filter((part): part is string => part !== null)
    .map(printable)
    .join('  ');
  const lines = [head, `  ${printable((textOf(record.message) ?? '').replace(/\r?\n/g, ' '))}`];
  const stack = textOf(record.stack)?.split(/\r?\n/) ?? [];
  for (const line of stack.slice(0, STACK_LINES)) lines.push(`    ${printable(line)}`);
  if (stack.length > STACK_LINES) lines.push(`    (${String(stack.length - STACK_LINES)} more lines)`);
  return lines.join('\n');
}

/** The reports as text, newest first (the query's order), one block each. */
export function formatErrors(rows: readonly unknown[]): string {
  if (rows.length === 0) return 'No crash reports in the last 30 days.';
  return rows.map(formatOne).join('\n\n');
}

/** The drop counts, newest hour first, so a full pool shows up instead of looking like a quiet day. */
export function formatDrops(rows: readonly unknown[]): string {
  if (rows.length === 0) return 'No reports dropped by the rate limits in the last 24 hours.';
  const lines = rows.map((row) => {
    const record = isRecord(row) ? row : {};
    const reason = textOf(record.reason) ?? '';
    const label = DROP_REASONS.get(reason) ?? printable(reason);
    return `  ${timeOf(record.hour, false)}  ${label}  ${String(typeof record.count === 'number' ? record.count : '?')}`;
  });
  return ['Dropped by the rate limits in the last 24 hours:', ...lines].join('\n');
}

/** The rows in the CLI's JSON: a plain array, or `{ rows }` when it thinks an agent is reading. */
function rowsOf(stdout: string): unknown[] | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return null;
  }
  if (Array.isArray(parsed)) return parsed as unknown[];
  if (isRecord(parsed) && Array.isArray(parsed.rows)) return parsed.rows as unknown[];
  return null;
}

type ErrorsDeps = { config: ErrorsConfig; run: CaptureCommand; log: (line: string) => void };

/** `sql`'s rows, or null once the failure is logged. */
async function query(deps: ErrorsDeps, sql: string): Promise<unknown[] | null> {
  const { config } = deps;
  const args = ['exec', 'supabase', 'db', 'query', '--agent', 'no', '--db-url', config.dbUrl, '-o', 'json', sql];
  // The password goes in `PGPASSWORD`, never on the command line, where `ps` would show it.
  const env: Record<string, string> = config.dbPassword === '' ? {} : { PGPASSWORD: config.dbPassword };
  const result = await deps.run('pnpm', args, env);
  if (result.code !== 0) {
    const secrets = [config.dbPassword, encodeURIComponent(config.dbPassword)];
    deps.log(`errors: query failed (exit ${String(result.code)}): ${redact(result.stderr.trim(), secrets)}`);
    return null;
  }
  const rows = rowsOf(result.stdout);
  if (rows === null) deps.log('errors: unexpected output from supabase db query');
  return rows;
}

/** Prints the newest reports, then the last day's drop counts; resolves with the process exit code. */
export async function runErrors(deps: ErrorsDeps): Promise<number> {
  const reports = await query(deps, ERRORS_QUERY);
  if (reports === null) return 1;
  deps.log(formatErrors(reports));
  const drops = await query(deps, DROPS_QUERY);
  if (drops === null) return 1;
  deps.log('');
  deps.log(formatDrops(drops));
  return 0;
}

/** Spawns from the repository root so `pnpm exec supabase` is this repo's CLI; the child never gets the full URL. */
const captureCommand: CaptureCommand = (command, args, env) =>
  new Promise((resolveResult, reject) => {
    const childEnv: NodeJS.ProcessEnv = { ...process.env, ...env };
    delete childEnv.BACKUP_DB_URL;
    delete childEnv.SUPABASE_SERVICE_ROLE_KEY;
    const child = spawn(command, args, { cwd: REPO_ROOT, env: childEnv, stdio: ['ignore', 'pipe', 'pipe'], timeout: QUERY_TIMEOUT_MS });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr = (stderr + chunk).slice(-16_384);
    });
    child.on('error', reject);
    child.on('close', (code) => {
      resolveResult({ code: code ?? 1, stdout, stderr });
    });
  });

async function main(): Promise<number> {
  const config = errorsConfigFrom(process.env);
  if ('error' in config) {
    console.error(`errors: ${config.error}`);
    return 1;
  }
  return runErrors({
    config,
    run: captureCommand,
    log: (line) => {
      console.log(line);
    },
  });
}

// Guard the entry point so importing this module (e.g. from tests) has no side effects.
const invokedPath = process.argv[1];
if (invokedPath !== undefined && import.meta.url === pathToFileURL(invokedPath).href) {
  void main().then((code) => {
    process.exitCode = code;
  });
}
