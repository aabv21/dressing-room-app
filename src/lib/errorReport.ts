// Crash reports to `report_client_error`, queued in kv before each send so a fatal error still
// reaches the server at the next launch (docs/app.md#crash-reports-srcliberrorreportts).
import type { SupabaseClient } from '@supabase/supabase-js';
import { Platform } from 'react-native';

import { installedVersion, runningUpdate } from './appVersion';
import type { Database } from './database.types';
import { kvGetJson, kvSet } from './kv';
import { readStoredSession, supabase } from './supabase';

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
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/\bBearer\s+[\w.~+/=-]+/gi, 'Bearer [token]'],
  [/\beyJ[\w-]+\.[\w-]+\.?[\w-]*/g, '[token]'],
  [/Expo(?:nent)?PushToken\[[^\]]*\]/g, '[token]'],
  [/\b(access_token|refresh_token|token|apikey|api_key|key|secret|password)=[^&\s"']+/gi, '$1=[token]'],
  [/\b[A-Fa-f0-9]{32,}\b/g, '[token]'],
  [/[A-Za-z0-9_-]{40,}/g, '[token]'],
];

/** `text` without email addresses or anything shaped like a credential; stack frames and ids stay. */
export function scrub(text: string): string {
  return SCRUBBERS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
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
    message: scrub(messageOf(error)).slice(0, MESSAGE_LIMIT),
    stack: stack === null ? null : scrub(stack).slice(0, STACK_LIMIT),
    route: currentRoute === null ? null : scrub(currentRoute).slice(0, ROUTE_LIMIT),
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

async function send(report: QueuedReport, client: ReportClient): Promise<boolean> {
  try {
    const { error } = await client.rpc('report_client_error', {
      p_message: report.message,
      p_stack: report.stack,
      p_route: report.route,
      p_app_version: report.appVersion,
      p_update_id: report.updateId,
      p_platform: report.platform,
      // The generated Args mark defaulted parameters optional, not nullable; PostgREST passes null through.
    } as Database['public']['Functions']['report_client_error']['Args']);
    return error === null;
  } catch {
    return false;
  }
}

async function flushOnce(client: ReportClient): Promise<void> {
  const userId = readStoredSession()?.userId ?? null;
  for (const report of readQueue()) {
    if (report.userId !== userId) {
      dequeue(report.id);
      continue;
    }
    // Offline, or a server without the RPC yet: the rest waits for the next launch.
    if (!(await send(report, client))) return;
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
    await send(report, client);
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
