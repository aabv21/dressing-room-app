// Crash reports to `report_client_error`, queued in kv before each send so a fatal error still
// reaches the server at the next launch (docs/app.md#crash-reports-srcliberrorreportts).
import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { installedVersion, runningUpdate } from './appVersion';
import type { Database } from './database.types';
import { kvGetJson, kvSet } from './kv';
import { readStoredSession, SUPABASE_ANON_KEY, supabase } from './supabase';

// NOTE: JavaScript errors only (native crashes and unhandled promise rejections never get here); upgrade: Sentry's React Native SDK once a native crash needs tracing.

export type ReportClient = SupabaseClient<Database>;

/** Device-wide: each entry carries its account, so a flush never files it under another one. */
export const ERROR_QUEUE_KEY = 'errorReports.pending';
/** The newest reports kept while they can't be sent; the server takes at most 20 an hour anyway. */
export const MAX_QUEUED_REPORTS = 10;

const MESSAGE_LIMIT = 500;
const STACK_LIMIT = 4000;
const ROUTE_LIMIT = 200;

type QueuedReport = {
  id: string;
  userId: string | null;
  message: string;
  stack: string | null;
  route: string | null;
  appVersion: string | null;
  updateId: string | null;
  platform: string;
};

const SCRUBBERS: readonly (readonly [RegExp, string])[] = [
  [/"(password|token|refresh_token|access_token|secret|apikey|api_key)"\s*:\s*"(?:[^"\\]|\\.)*"/gi, '"$1":"[token]"'],
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]'],
  [/\beyJ[\w-]+\.[\w-]+\.?[\w-]*/g, '[token]'],
  [/Expo(?:nent)?PushToken\[[^\]]*\]/g, '[token]'],
  [/\b(access_token|refresh_token|token|apikey|api_key|key|secret|password)=[^&\s"']+/gi, '$1=[token]'],
  [/\b[A-Fa-f0-9]{32,}\b/g, '[token]'],
  [/[A-Za-z0-9_-]{40,}/g, '[token]'],
];

/** `text` without email addresses or the credentials these patterns know; stack frames and ids stay. */
export function scrub(text: string): string {
  return SCRUBBERS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

const isHigh = (code: number): boolean => code >= 0xd800 && code <= 0xdbff;
const isLow = (code: number): boolean => code >= 0xdc00 && code <= 0xdfff;

/**
 * `text` cut to `limit` UTF-16 units and made well-formed, since PostgREST refuses a lone surrogate or a
 * NUL with a 400: NULs go, a pair the cut split loses its first half, any other lone half becomes U+FFFD.
 */
function clip(text: string, limit: number): string {
  const cut = text.split('\u0000').join('').slice(0, limit);
  let out = '';
  for (let i = 0; i < cut.length; i += 1) {
    const code = cut.charCodeAt(i);
    if (isHigh(code) && i + 1 < cut.length && isLow(cut.charCodeAt(i + 1))) {
      out += cut.slice(i, i + 2);
      i += 1;
    } else if (isHigh(code) && i === cut.length - 1) {
      break;
    } else {
      out += isHigh(code) || isLow(code) ? '\uFFFD' : cut.charAt(i);
    }
  }
  return out;
}

let currentRoute: string | null = null;

/** The screen the next report names; the root layout keeps it in step with the router. */
export function setReportRoute(route: string | null): void {
  currentRoute = route;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return String(error);
  if (typeof error === 'string') return error;
  if (error === undefined) return 'undefined';
  try {
    // Undefined for a function or a symbol; throws for a cycle, a BigInt or a hostile `toJSON`.
    const json = JSON.stringify(error) as string | undefined;
    if (json !== undefined) return json;
  } catch {
    // Named by its type below.
  }
  return `[${typeof error}]`;
}

function platformLabel(): string {
  // Typed as always present, but React Native under Jest has none.
  const version: unknown = Platform.Version;
  return typeof version === 'string' || typeof version === 'number' ? `${Platform.OS} ${String(version)}` : Platform.OS;
}

let sequence = 0;

function reportOf(error: unknown): QueuedReport {
  const stack = error instanceof Error && typeof error.stack === 'string' ? error.stack : null;
  sequence += 1;
  return {
    id: `${String(Date.now())}-${String(sequence)}`,
    userId: readStoredSession()?.userId ?? null,
    message: clip(scrub(messageOf(error)), MESSAGE_LIMIT),
    stack: stack === null ? null : clip(scrub(stack), STACK_LIMIT),
    route: currentRoute === null ? null : clip(scrub(currentRoute), ROUTE_LIMIT),
    appVersion: installedVersion(),
    updateId: runningUpdate().updateId,
    platform: platformLabel(),
  };
}

const isQueue = (value: unknown): value is QueuedReport[] => Array.isArray(value);

function readQueue(): QueuedReport[] {
  return kvGetJson(ERROR_QUEUE_KEY, isQueue) ?? [];
}

function enqueue(report: QueuedReport): void {
  kvSet(ERROR_QUEUE_KEY, JSON.stringify([...readQueue(), report].slice(-MAX_QUEUED_REPORTS)));
}

/** Re-reads the queue, so a report added while a send was in flight stays. */
function dequeue(id: string): void {
  kvSet(ERROR_QUEUE_KEY, JSON.stringify(readQueue().filter((entry) => entry.id !== id)));
}

/** `sent`; `dropped` when the server refuses this report for good (a resend gets the same answer); else `kept`. */
type SendOutcome = 'sent' | 'dropped' | 'kept';

/** A malformed request (PGRST1xx), a data exception (22xxx) or a 400/413/422: this report, not the moment. */
function refusedForGood(code: string, status: number): boolean {
  return code.startsWith('PGRST1') || code.startsWith('22') || status === 400 || status === 413 || status === 422;
}

/** Sends with `token` pinned, so the report goes as the account it was checked against even if the session changes. */
async function send(report: QueuedReport, client: ReportClient, token: string): Promise<SendOutcome> {
  try {
    const { error, status } = await client
      .rpc('report_client_error', {
        p_message: report.message,
        p_stack: report.stack,
        p_route: report.route,
        p_app_version: report.appVersion,
        p_update_id: report.updateId,
        p_platform: report.platform,
        // The generated Args mark defaulted parameters optional, not nullable; PostgREST passes null through.
      } as Database['public']['Functions']['report_client_error']['Args'])
      .setHeader('Authorization', `Bearer ${token}`);
    if (error === null) return 'sent';
    return refusedForGood(error.code, status) ? 'dropped' : 'kept';
  } catch {
    return 'kept';
  }
}

async function flushOnce(client: ReportClient): Promise<void> {
  for (const report of readQueue()) {
    // Read before each send: the account can change between two sends of one flush.
    const { data, error } = await client.auth.getSession();
    // Offline with an expired token the session can't be read; whose it is stays unknown until later.
    if (error !== null) return;
    const session = data.session;
    if (report.userId !== (session?.user.id ?? null)) {
      dequeue(report.id);
      continue;
    }
    const outcome = await send(report, client, session?.access_token ?? SUPABASE_ANON_KEY);
    // Offline, or a server without the RPC yet: the rest waits for the next launch.
    if (outcome === 'kept') return;
    dequeue(report.id);
  }
}

let flushing: Promise<void> | null = null;
// Calls that arrived during a flush: it runs once more for them instead of starting a second one.
let flushRequests = 0;

/** Sends the queued reports of the signed-in account (or of nobody, signed out); never rejects. */
export function flushErrorReports(client: ReportClient = supabase): Promise<void> {
  if (flushing !== null) {
    flushRequests += 1;
    return flushing;
  }
  flushing = (async () => {
    try {
      let handled = -1;
      while (handled !== flushRequests) {
        handled = flushRequests;
        await flushOnce(client);
      }
    } catch {
      // A report must never become an error of its own.
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** The no-kv path: one send under the current session, if it's still the report's account. */
async function sendNow(report: QueuedReport, client: ReportClient): Promise<void> {
  try {
    const { data, error } = await client.auth.getSession();
    if (error !== null || report.userId !== (data.session?.user.id ?? null)) return;
    await send(report, client, data.session?.access_token ?? SUPABASE_ANON_KEY);
  } catch {
    // Reporting must never become an error of its own.
  }
}

/** Queues `error` and sends what's queued; never rejects. */
export async function reportError(error: unknown, client: ReportClient = supabase): Promise<void> {
  let report: QueuedReport;
  try {
    report = reportOf(error);
  } catch {
    return;
  }
  try {
    enqueue(report);
  } catch {
    // No kv: one direct try, nothing kept.
    await sendNow(report, client);
    return;
  }
  await flushErrorReports(client);
}

type GlobalHandler = (error: unknown, isFatal?: boolean) => void;
type ErrorUtilsLike = {
  getGlobalHandler: () => GlobalHandler;
  setGlobalHandler: (handler: GlobalHandler) => void;
};

const ourHandlers = new WeakSet<GlobalHandler>();

/** Reports uncaught JavaScript errors (render errors go through the root `ErrorBoundary`), then runs React Native's own handler. */
export function installGlobalErrorHandler(
  utils: ErrorUtilsLike | undefined = (globalThis as { ErrorUtils?: ErrorUtilsLike }).ErrorUtils,
): void {
  if (utils === undefined) return;
  const previous = utils.getGlobalHandler();
  if (ourHandlers.has(previous)) return;
  const handler: GlobalHandler = (error, isFatal) => {
    // Async, so it never throws here; its kv write happens before `previous` can end the process.
    void reportError(error);
    previous(error, isFatal);
  };
  ourHandlers.add(handler);
  utils.setGlobalHandler(handler);
}
