/** @jest-environment node */
// scripts/__tests__/errors.test.ts
import { DROPS_QUERY, ERRORS_QUERY, errorsConfigFrom, formatDrops, formatErrors, runErrors, type CaptureCommand } from '../errors.ts';

// Every credential in this file is a fictional example value.
const DB_PASSWORD = 'example-db-p@ss';
const DB_URL = `postgresql://postgres.abcdefgh:${encodeURIComponent(DB_PASSWORD)}@aws-0-eu-west-1.pooler.supabase.com:5432/postgres`;
const DB_URL_NO_PASSWORD = 'postgresql://postgres.abcdefgh@aws-0-eu-west-1.pooler.supabase.com:5432/postgres';

const row = (patch: Record<string, unknown> = {}): Record<string, unknown> => ({
  created_at: '2026-12-09T17:46:01.648757+00:00',
  user_id: '6f1c2b3a-1111-4222-8333-944445555666',
  app_version: '1.2.0',
  update_id: '3f2a9c1b-0000-4000-8000-000000000000',
  platform: 'android 35',
  route: '/closet',
  message: 'TypeError: x is undefined',
  stack: 'TypeError: x is undefined\n    at a (index.bundle:1:1)\n    at b (index.bundle:2:2)',
  ...patch,
});

describe('errorsConfigFrom', () => {
  test('splits the URL from its decoded password', () => {
    expect(errorsConfigFrom({ BACKUP_DB_URL: DB_URL })).toEqual({ dbUrl: DB_URL_NO_PASSWORD, dbPassword: DB_PASSWORD });
  });

  test('refuses a missing or malformed URL without echoing it', () => {
    expect(errorsConfigFrom({})).toEqual({ error: 'missing BACKUP_DB_URL in the environment' });
    const bad = errorsConfigFrom({ BACKUP_DB_URL: 'not a url with secret-value' });
    expect('error' in bad && bad.error).toMatch(/not a valid postgresql:\/\/ connection string/);
    expect(JSON.stringify(bad)).not.toContain('secret-value');
  });
});

test('the queries read the newest 50 reports and the last 24 hours of drop counts', () => {
  expect(ERRORS_QUERY).toMatch(/from public\.client_errors\s+order by created_at desc\s+limit 50$/);
  expect(DROPS_QUERY).toMatch(/from public\.client_error_drops\s+where hour > now\(\) - interval '24 hours'\s+order by hour desc, reason$/);
});

describe('formatDrops', () => {
  test('one line per hour and reason, newest first, so a full pool never looks like a quiet day', () => {
    expect(
      formatDrops([
        { hour: '2026-12-09T17:00:00+00:00', reason: 'anon_cap', count: 15 },
        { hour: '2026-12-09T17:00:00+00:00', reason: 'user_cap', count: 2 },
        { hour: '2026-12-09T16:00:00+00:00', reason: 'global_cap', count: 1 },
      ]),
    ).toBe(
      [
        'Dropped by the rate limits in the last 24 hours:',
        '  2026-12-09 17:00Z  anon cap (all signed-out callers, 30 an hour)  15',
        '  2026-12-09 17:00Z  user cap (one account, 20 an hour)  2',
        '  2026-12-09 16:00Z  global cap (all signed-in accounts, 2,000 an hour)  1',
      ].join('\n'),
    );
  });

  test('says when nothing was dropped, and prints an unknown reason safely', () => {
    expect(formatDrops([])).toBe('No reports dropped by the rate limits in the last 24 hours.');
    expect(formatDrops([{ hour: '2026-12-09T17:00:00Z', reason: 'new\u001b[2J', count: 1 }])).toContain('new?[2J  1');
  });
});

describe('formatErrors', () => {
  test('prints each report newest first with its context, message and first stack lines', () => {
    expect(formatErrors([row()])).toBe(
      [
        '2026-12-09 17:46:01Z  1.2.0  update 3f2a9c1b  android 35  /closet  user 6f1c2b3a',
        '  TypeError: x is undefined',
        '    TypeError: x is undefined',
        '        at a (index.bundle:1:1)',
        '        at b (index.bundle:2:2)',
      ].join('\n'),
    );
  });

  test('keeps only the first 5 stack lines and says how many were left out', () => {
    const stack = Array.from({ length: 9 }, (_, i) => `at f${String(i)}`).join('\n');
    const lines = formatErrors([row({ stack })]).split('\n');
    expect(lines.slice(2)).toEqual(['    at f0', '    at f1', '    at f2', '    at f3', '    at f4', '    (4 more lines)']);
  });

  test('a signed-out report with no optional fields', () => {
    expect(formatErrors([row({ user_id: null, app_version: null, update_id: null, platform: null, route: null, stack: null })])).toBe(
      ['2026-12-09 17:46:01Z  signed out', '  TypeError: x is undefined'].join('\n'),
    );
  });

  test('client-written control characters never reach the terminal', () => {
    const output = formatErrors([
      row({
        message: 'evil \u001b[2J\u0007 bell\u009b and \u202eright-to-left\nsecond line',
        route: '/x\u001b]0;title\u0007',
        stack: 'line\twith tab\u001b[31m\nnext\r',
      }),
    ]);
    expect(output).not.toMatch(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/);
    expect(output).toContain('  evil ?[2J? bell? and ?right-to-left second line');
    expect(output).toContain('    line with tab?[31m');
  });

  test('says when there is nothing to show', () => {
    expect(formatErrors([])).toBe('No crash reports in the last 30 days.');
  });
});

describe('runErrors', () => {
  type Call = { command: string; args: readonly string[]; env: Readonly<Record<string, string>> };

  function capture(result: { code: number; stdout: string; stderr?: string }): { run: CaptureCommand; calls: Call[] } {
    const calls: Call[] = [];
    return {
      calls,
      run: (command, args, env) => {
        calls.push({ command, args, env });
        return Promise.resolve({ code: result.code, stdout: result.stdout, stderr: result.stderr ?? '' });
      },
    };
  }

  test('queries through the repo CLI with the password only in PGPASSWORD, then prints the rows and the drops', async () => {
    const calls: Call[] = [];
    const run: CaptureCommand = (command, args, env) => {
      calls.push({ command, args, env });
      const drops = [{ hour: '2026-12-09T17:00:00+00:00', reason: 'anon_cap', count: 15 }];
      return Promise.resolve({ code: 0, stdout: JSON.stringify(args.includes(DROPS_QUERY) ? drops : [row()]), stderr: '' });
    };
    const lines: string[] = [];

    const code = await runErrors({ config: { dbUrl: DB_URL_NO_PASSWORD, dbPassword: DB_PASSWORD }, run, log: (line) => lines.push(line) });

    expect(code).toBe(0);
    const query = (sql: string): Call => ({
      command: 'pnpm',
      args: ['exec', 'supabase', 'db', 'query', '--agent', 'no', '--read-only', '-o', 'json', sql, `--remote=${DB_URL_NO_PASSWORD}`],
      env: { PGPASSWORD: DB_PASSWORD, PGSSLMODE: 'require' },
    });
    expect(calls).toEqual([query(ERRORS_QUERY), query(DROPS_QUERY)]);
    expect(JSON.stringify(calls.map((call) => call.args))).not.toContain(DB_PASSWORD);
    const output = lines.join('\n');
    expect(output).toContain('TypeError: x is undefined');
    expect(output.indexOf('Dropped by the rate limits')).toBeGreaterThan(output.indexOf('TypeError: x is undefined'));
  });

  test('also reads the CLI agent mode output ({ rows })', async () => {
    const { run } = capture({ code: 0, stdout: JSON.stringify({ rows: [row()], warning: 'untrusted' }) });
    const lines: string[] = [];
    expect(await runErrors({ config: { dbUrl: DB_URL_NO_PASSWORD, dbPassword: '' }, run, log: (line) => lines.push(line) })).toBe(0);
    expect(lines.join('\n')).toContain('/closet');
  });

  test('a failed query exits 1 with the URL and password redacted', async () => {
    const { run } = capture({ code: 1, stdout: '', stderr: `failed to connect to ${DB_URL}: password ${DB_PASSWORD} rejected` });
    const lines: string[] = [];

    const code = await runErrors({ config: { dbUrl: DB_URL_NO_PASSWORD, dbPassword: DB_PASSWORD }, run, log: (line) => lines.push(line) });

    expect(code).toBe(1);
    const output = lines.join('\n');
    expect(output).toMatch(/^errors: query failed \(exit 1\)/);
    expect(output).not.toContain(DB_PASSWORD);
    expect(output).not.toContain('pooler.supabase.com');
  });

  test('a failed drops query exits 1 after the reports', async () => {
    const run: CaptureCommand = (_command, args) =>
      Promise.resolve(
        args.includes(DROPS_QUERY)
          ? { code: 1, stdout: '', stderr: 'relation "public.client_error_drops" does not exist' }
          : { code: 0, stdout: JSON.stringify([row()]), stderr: '' },
      );
    const lines: string[] = [];
    expect(await runErrors({ config: { dbUrl: DB_URL_NO_PASSWORD, dbPassword: '' }, run, log: (line) => lines.push(line) })).toBe(1);
    expect(lines.at(-1)).toMatch(/^errors: query failed \(exit 1\): relation "public\.client_error_drops" does not exist$/);
  });

  test('output that is not the expected JSON exits 1', async () => {
    for (const stdout of ['Connecting to remote database...', JSON.stringify({ nope: true })]) {
      const { run } = capture({ code: 0, stdout });
      const lines: string[] = [];
      expect(await runErrors({ config: { dbUrl: DB_URL_NO_PASSWORD, dbPassword: '' }, run, log: (line) => lines.push(line) })).toBe(1);
      expect(lines).toEqual(['errors: unexpected output from supabase db query']);
    }
  });
});
