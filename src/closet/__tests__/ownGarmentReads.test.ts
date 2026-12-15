// RLS also shows a household member's shared garments, so every app read of `garments` names the user in the
// query itself; only the Family view reads other members' rows (docs/red-team.md#household-mode). The functions
// have the same guard (supabase/functions/_shared/__tests__/ownRows.test.ts).
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';

const SRC = join(__dirname, '..', '..');
const WRITES = new Set(['insert', 'upsert', 'update', 'delete']);
const EXEMPT = new Map([['listFamilyGarments', "the Family view: other members' shared rows, filtered by their ids"]]);

type Read = { where: string; chain: string[]; namesUser: boolean; inside: string | undefined };

/** The name of the function declaration a node sits in, if any. */
function enclosingFunction(node: ts.Node): string | undefined {
  const found = ts.findAncestor(node, ts.isFunctionDeclaration);
  return found?.name?.text;
}

/** Every `.from('garments')` query chain in the app's sources, not Storage's bucket of the same name. */
function garmentQueries(): Read[] {
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (file) => /\.tsx?$/.test(file) && !file.includes('__tests__') && !file.startsWith('test/') && file !== 'lib/database.types.ts',
  );
  return files.flatMap((file) => {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    // The file list is this directory's own sources, never input.
    const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true, kind);
    const found: Read[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'from' &&
        node.arguments[0] !== undefined &&
        ts.isStringLiteral(node.arguments[0]) &&
        node.arguments[0].text === 'garments' &&
        !(ts.isPropertyAccessExpression(node.expression.expression) && node.expression.expression.name.text === 'storage')
      ) {
        const chain: string[] = [];
        let namesUser = false;
        let link: ts.Node = node;
        while (ts.isPropertyAccessExpression(link.parent) && ts.isCallExpression(link.parent.parent)) {
          const call = link.parent.parent;
          const method = link.parent.name.text;
          chain.push(method);
          const [column] = call.arguments;
          if (method === 'eq' && column !== undefined && ts.isStringLiteral(column) && column.text === 'user_id') namesUser = true;
          link = call;
        }
        const line = source.getLineAndCharacterOfPosition(node.getStart()).line + 1;
        found.push({ where: `${file}:${String(line)}`, chain, namesUser, inside: enclosingFunction(node) });
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
    return found;
  });
}

const reads = (): Read[] => garmentQueries().filter(({ chain }) => chain.includes('select') && !chain.some((method) => WRITES.has(method)));

test("every read of garments names the user's own id, except the Family view", () => {
  const offenders = reads()
    .filter(({ namesUser, inside }) => !namesUser && (inside === undefined || !EXEMPT.has(inside)))
    .map(({ where, chain }) => `${where} .from('garments').${chain.join('().')}()`);
  expect(offenders).toEqual([]);
});

test('the scan sees the reads it guards, the exempt one included', () => {
  const found = reads();
  expect(found.some(({ inside }) => inside === 'listGarments')).toBe(true);
  expect(found.some(({ inside }) => inside === 'listFamilyGarments')).toBe(true);
  expect(found.length).toBeGreaterThanOrEqual(3);
});
