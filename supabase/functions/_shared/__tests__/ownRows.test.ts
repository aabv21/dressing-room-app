// Every function read or write of a table whose rows a household member may also see under RLS (garments) or
// that the caller owns alone names the caller in the query itself (docs/red-team.md#household-mode).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const FUNCTIONS = fileURLToPath(new URL('../..', import.meta.url));
const TABLES = ['garments', 'dismissed_outfits', 'wishlist_items'];
// Reads that have no caller: the extraction webhook names a garment, and the row names its owner.
const EXEMPT = new Map([['extract-attributes/handler.ts', 'service-role read by id from the webhook; the write-back filters by the owner it names']]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === '__tests__' ? [] : sources(path);
    return entry.name.endsWith('.ts') ? [path] : [];
  });
}

test('every PostgREST URL on garments, dismissed_outfits or wishlist_items filters by user_id', () => {
  const offenders: string[] = [];
  for (const path of sources(FUNCTIONS)) {
    const file = relative(FUNCTIONS, path);
    // The file list is this directory's own sources, never input.
    const lines = readFileSync(path, 'utf8').split('\n');
    lines.forEach((line, index) => {
      const table = TABLES.find((name) => line.includes(`/rest/v1/${name}`));
      if (table === undefined || line.includes('user_id=eq.')) return;
      if (EXEMPT.has(file) && line.includes('select=${select}')) return;
      offenders.push(`${file}:${String(index + 1)} ${line.trim()}`);
    });
  }
  expect(offenders).toEqual([]);
});

test('the scan sees the call sites it guards', () => {
  const all = sources(FUNCTIONS).map((path) => readFileSync(path, 'utf8')).join('\n');
  for (const table of TABLES) expect(all).toContain(`/rest/v1/${table}`);
});
