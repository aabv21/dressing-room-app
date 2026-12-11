// Components take their font sizes and colors from `theme.ts`, so one change there restyles the app
// (and a dark palette can come later).
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

import { fontSizes } from '../theme';

const SRC = join(__dirname, '..', '..');
// A hex color of 3, 4, 6 or 8 digits (not a doc anchor like `#add-from-…`), or an rgb(a)/hsl(a) call.
const COLOR_LITERAL = /#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})(?![\w-])|\b(?:rgba?|hsla?)\(/i;

function appSources(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' }).filter(
    (file) =>
      /\.tsx?$/.test(file) &&
      !file.includes('__tests__') &&
      !file.startsWith('test/') &&
      file !== 'ui/theme.ts' &&
      file !== 'lib/database.types.ts',
  );
}

function offenders(pattern: RegExp): string[] {
  return appSources()
    .filter((file) => pattern.test(readFileSync(join(SRC, file), 'utf8')))
    .map((file) => relative('.', file));
}

test('no component hard-codes a font size', () => {
  expect(offenders(/fontSize: \d/)).toEqual([]);
});

/** The files where `match` holds for some node; parsing skips comments, so only code can match. */
function filesWhere(match: (node: ts.Node) => boolean): string[] {
  return appSources().filter((file) => {
    const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
    const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true, kind);
    const visit = (node: ts.Node): boolean => match(node) || (ts.forEachChild(node, visit) ?? false);
    return visit(source);
  });
}

const isText = (node: ts.Node): node is ts.LiteralLikeNode =>
  ts.isStringLiteral(node) ||
  ts.isNoSubstitutionTemplateLiteral(node) ||
  ts.isTemplateHead(node) ||
  ts.isTemplateMiddle(node) ||
  ts.isTemplateTail(node) ||
  ts.isJsxText(node);

test('no color literal outside theme.ts', () => {
  expect(filesWhere((node) => isText(node) && COLOR_LITERAL.test(node.text))).toEqual([]);
});

const isStyleSheetCreate = (node: ts.Node): boolean =>
  ts.isCallExpression(node) &&
  ts.isPropertyAccessExpression(node.expression) &&
  ts.isIdentifier(node.expression.expression) &&
  node.expression.expression.text === 'StyleSheet' &&
  node.expression.name.text === 'create';

/** A `colors.<token>` read inside `StyleSheet.create(…)`: built once at import, so it never follows the scheme. */
function readsColorsInSheet(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression) || node.expression.text !== 'colors') return false;
  for (let parent = node.parent as ts.Node | undefined; parent !== undefined; parent = parent.parent) {
    if (isStyleSheetCreate(parent)) return true;
  }
  return false;
}

test('no stylesheet freezes theme colors at import: they go through makeStyles', () => {
  expect(filesWhere(readsColorsInSheet)).toEqual([]);
});

test('the type scale never goes below 11 pt', () => {
  expect(Math.min(...Object.values(fontSizes))).toBeGreaterThanOrEqual(11);
});
