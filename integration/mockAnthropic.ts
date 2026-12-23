// Mock Anthropic Messages API for the local functions. It listens on every interface since the Edge
// Runtime calls from a container (docs/local-stack.md#mock-claude).

import { readFile } from 'node:fs/promises';
import { createServer, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';

/** What the next `/v1/messages` calls get: a status and JSON body (after `delayMs`, if given), or no answer. */
export type MockReply = { status: number; body: unknown; delayMs?: number } | { hang: true };

export type MockAnthropic = {
  /** Sets the reply for every following call, until changed again. */
  respondWith(next: MockReply): void;
  /** Answers the next calls with these replies in order (a tool round, then the answer), then `respondWith`'s again. */
  respondWithSequence(next: readonly MockReply[]): void;
  /** Answers every call whose body passes `test` with `next`, ahead of the sequence and `respondWith`'s reply. */
  respondWhen(test: (body: unknown) => boolean, next: MockReply): void;
  /** How many `POST /v1/messages` calls have arrived so far. */
  calls(): number;
  /** Every `POST /v1/messages` body so far, parsed (null when it wasn't JSON). */
  requests(): unknown[];
  close(): Promise<void>;
};

const DEFAULT_REPLY: MockReply = { status: 500, body: { type: 'error', error: { type: 'api_error', message: 'no reply set' } } };

/** `detect-garments`' request: its output schema asks for `garments` (`_shared/detection.ts`). */
export function isDetectionRequest(body: unknown): boolean {
  const schema = (body as { output_config?: { format?: { schema?: { required?: unknown } } } } | null)?.output_config?.format?.schema;
  return Array.isArray(schema?.required) && schema.required.includes('garments');
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body));
}

export function startMockAnthropic(port = 54499): Promise<MockAnthropic> {
  let reply: MockReply = DEFAULT_REPLY;
  let queue: MockReply[] = [];
  let conditional: { test: (body: unknown) => boolean; reply: MockReply } | null = null;
  let callCount = 0;
  const bodies: unknown[] = [];

  const server = createServer((request, response) => {
    // Read the whole body (a base64 photo, or a chat) so the client never blocks on a full socket buffer.
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    request.on('end', () => {
      if (request.method !== 'POST' || request.url !== '/v1/messages') {
        sendJson(response, 404, { type: 'error', error: { type: 'not_found_error', message: 'not found' } });
        return;
      }
      callCount += 1;
      let parsed: unknown = null;
      try {
        parsed = JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown;
      } catch {
        // Recorded as null below.
      }
      bodies.push(parsed);
      const current = conditional?.test(parsed) === true ? conditional.reply : (queue.shift() ?? reply);
      if ('hang' in current) return;
      if (current.delayMs === undefined) {
        sendJson(response, current.status, current.body);
        return;
      }
      setTimeout(() => {
        sendJson(response, current.status, current.body);
      }, current.delayMs);
    });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', reject);
      resolve({
        respondWith(next) {
          reply = next;
        },
        respondWithSequence(next) {
          queue = [...next];
        },
        respondWhen(test, next) {
          conditional = { test, reply: next };
        },
        calls: () => callCount,
        requests: () => [...bodies],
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

const USAGE = 'usage: node integration/mockAnthropic.ts --serve <fixture> [--detect <fixture>]';

/** `claude-<name>.json` from the repo's fixtures folder; the name is checked first, so it never leaves it. */
async function readFixture(name: string | undefined): Promise<unknown> {
  if (name === undefined || !/^[a-z-]+$/.test(name)) throw new Error(USAGE);
  const url = new URL(`../supabase/functions/_shared/__tests__/fixtures/claude-${name}.json`, import.meta.url);
  return JSON.parse(await readFile(url, 'utf8')) as unknown;
}

/**
 * `node integration/mockAnthropic.ts --serve <fixture> [--detect <fixture>]`: answers every call with
 * `claude-<fixture>.json`, and `detect-garments`' calls with the `--detect` one, until Ctrl-C.
 */
async function serveFromCli(argv: readonly string[]): Promise<void> {
  const fixture = argv[argv.indexOf('--serve') + 1];
  const body = await readFixture(fixture);
  const detect = argv.includes('--detect') ? argv[argv.indexOf('--detect') + 1] : undefined;
  const detectBody = argv.includes('--detect') ? await readFixture(detect) : undefined;
  const mock = await startMockAnthropic();
  mock.respondWith({ status: 200, body });
  if (detectBody !== undefined) mock.respondWhen(isDetectionRequest, { status: 200, body: detectBody });
  const detecting = detect === undefined ? '' : `, and detections with claude-${detect}.json`;
  console.log(`mock Claude on :54499 answering with claude-${fixture ?? ''}.json${detecting}`);
  process.once('SIGINT', () => {
    void mock.close().then(() => {
      console.log(`served ${String(mock.calls())} call(s)`);
    });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.includes('--serve')) {
  serveFromCli(process.argv).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
