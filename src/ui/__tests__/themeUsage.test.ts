// Font sizes and color literals live only in `theme.ts`, and colors reach every file only through `useTheme`
// or `makeStyles`, so a scheme change reaches every read.
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
import ts from 'typescript';

import { NIGHT_TOKENS } from '../../test/nightTokens';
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

/** A `colors.<token>` or `palettes.<scheme>` read inside `StyleSheet.create(…)`: built once at import, so it never follows the scheme. */
function readsColorsInSheet(node: ts.Node): boolean {
  if (!ts.isPropertyAccessExpression(node) || !ts.isIdentifier(node.expression) || !['colors', 'palettes'].includes(node.expression.text)) return false;
  for (let parent = node.parent as ts.Node | undefined; parent !== undefined; parent = parent.parent) {
    if (isStyleSheetCreate(parent)) return true;
  }
  return false;
}

test('no stylesheet freezes theme colors at import: they go through makeStyles', () => {
  expect(filesWhere(readsColorsInSheet)).toEqual([]);
});

// Android's elevation, and iOS's shadow* on a see-through card, paint the shadow under the card too, where its
// translucent background shows it; `boxShadow` (theme.ts `shadows`) paints only outside the box.
const LEGACY_SHADOW = new Set(['elevation', 'shadowColor', 'shadowOpacity', 'shadowRadius', 'shadowOffset']);

test('no style uses elevation or shadow* props: shadows are a boxShadow from theme.ts', () => {
  expect(
    filesWhere(
      (node) =>
        ts.isPropertyAssignment(node) &&
        (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
        LEGACY_SHADOW.has(node.name.text),
    ),
  ).toEqual([]);
});

/** A `fontFamily` key, written out, quoted or as a shorthand: the brand face reaches a style only through `fonts`. */
const setsFontFamily = (node: ts.Node): boolean =>
  (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) &&
  (ts.isIdentifier(node.name) || ts.isStringLiteral(node.name)) &&
  node.name.text === 'fontFamily';

function sourceSetsFontFamily(text: string): boolean {
  const source = ts.createSourceFile('Example.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const visit = (node: ts.Node): boolean => setsFontFamily(node) || (ts.forEachChild(node, visit) ?? false);
  return visit(source);
}

test('the fontFamily check sees a key written out, quoted or as a shorthand, not a token spread', () => {
  expect(sourceSetsFontFamily("const s = StyleSheet.create({ t: { fontFamily: 'Plus Jakarta Sans' } });")).toBe(true);
  expect(sourceSetsFontFamily("const s = { 'fontFamily': family };")).toBe(true);
  expect(sourceSetsFontFamily('const s = { fontFamily };')).toBe(true);
  expect(sourceSetsFontFamily('<Text style={{ fontFamily: family }} />')).toBe(true);

  expect(sourceSetsFontFamily('const s = StyleSheet.create({ t: { ...fonts.display, fontSize: 28 } });')).toBe(false);
  expect(sourceSetsFontFamily('// fontFamily: comments are not code')).toBe(false);
});

test('no fontFamily outside theme.ts: styles take the brand face from its fonts roles', () => {
  expect(filesWhere(setsFontFamily)).toEqual([]);
});

test('the type scale never goes below 11 pt', () => {
  expect(Math.min(...Object.values(fontSizes))).toBeGreaterThanOrEqual(11);
});

/** The one module that reads `palettes` to hand out the scheme's palette. */
const PALETTE_HOME = 'ui/useTheme.ts';

/** What `theme.ts` exports, or used to, that holds a scheme's colors: read anywhere but `PALETTE_HOME`, it freezes one scheme. */
const PALETTE_EXPORTS: ReadonlySet<string> = new Set(['palettes', 'colors', 'gradients', 'shadows', 'selectionRing']);

const isThemeModule = (file: string, specifier: string): boolean => {
  const path = specifier.startsWith('@/')
    ? specifier.slice(2)
    : specifier.startsWith('.')
      ? posix.join(posix.dirname(file), specifier)
      : null;
  return path?.replace(/\.tsx?$/, '') === 'ui/theme';
};

const namesColors = (elements: ts.NodeArray<ts.ImportSpecifier | ts.ExportSpecifier>): boolean =>
  elements.some((element) => !element.isTypeOnly && PALETTE_EXPORTS.has((element.propertyName ?? element.name).text));

/** Whether `text` (the file `file`, relative to `src/`) takes a palette value from the theme: by name or alias, the whole module, a re-export or a `require`. A type-only import doesn't. */
function importsStaticColors(file: string, text: string): boolean {
  const kind = file.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  const fromTheme = (specifier: ts.Node | undefined): boolean =>
    specifier !== undefined && ts.isStringLiteral(specifier) && isThemeModule(file, specifier.text);
  const visit = (node: ts.Node): boolean => {
    if (ts.isImportDeclaration(node) && fromTheme(node.moduleSpecifier)) {
      const clause = node.importClause;
      if (clause === undefined || clause.phaseModifier === ts.SyntaxKind.TypeKeyword) return false;
      const bindings = clause.namedBindings;
      return bindings !== undefined && (ts.isNamespaceImport(bindings) || namesColors(bindings.elements));
    }
    if (ts.isExportDeclaration(node) && fromTheme(node.moduleSpecifier)) {
      const clause = node.exportClause;
      return !node.isTypeOnly && (clause === undefined || ts.isNamespaceExport(clause) || namesColors(clause.elements));
    }
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      if (fromTheme(node.arguments[0])) return true;
    }
    return ts.forEachChild(node, visit) ?? false;
  };
  return visit(source);
}

function staticColorReaders(): string[] {
  return appSources().filter((file) => file !== PALETTE_HOME && importsStaticColors(file, readFileSync(join(SRC, file), 'utf8')));
}

test('the static-colors check sees an alias, the whole module, a re-export and a require, not a type-only import', () => {
  const file = 'closet/Example.tsx';
  expect(importsStaticColors(file, "import { colors } from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "import { colors as palette } from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "import * as theme from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "import { colors } from '@/ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "export { colors } from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "export * from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "const theme = require('../ui/theme');")).toBe(true);
  expect(importsStaticColors('ui/Example.tsx', "import { colors } from './theme';")).toBe(true);
  expect(importsStaticColors(file, "import { palettes } from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "import { gradients, spacing } from '../ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "import { shadows as s } from '@/ui/theme';")).toBe(true);
  expect(importsStaticColors(file, "export { selectionRing } from '../ui/theme';")).toBe(true);

  expect(importsStaticColors(file, "import type { colors } from '../ui/theme';")).toBe(false);
  expect(importsStaticColors(file, "import { type colors, spacing } from '../ui/theme';")).toBe(false);
  expect(importsStaticColors(file, "import { fontSizes, spacing } from '../ui/theme';")).toBe(false);
  expect(importsStaticColors(file, "import { colors } from './theme';")).toBe(false);
  expect(importsStaticColors(file, "import { type Palette, spacing } from '../ui/theme';")).toBe(false);
});

test('no file outside useTheme.ts takes a palette from theme.ts: colors come through useTheme or makeStyles', () => {
  expect(staticColorReaders()).toEqual([]);
});

/** The screens that are dark in either scheme: the camera, the photo editor, "Several from one photo" and the selfie. */
const ALWAYS_DARK = [
  'app/camera.tsx',
  'app/photo-edit.tsx',
  'app/find-garments.tsx',
  'app/selfie.tsx',
  'closet/ShotStrip.tsx',
  'closet/findGarments/FoundBoxes.tsx',
  'closet/photoEdit/CropCanvas.tsx',
  'closet/photoEdit/PhotoEditor.tsx',
  'closet/photoEdit/SwitchRow.tsx',
  'palette/OvalGuide.tsx',
  'perf/PerfHud.tsx',
];

// The error pill reads on dark in both palettes (theme.test.ts's error-on-errorTint pair).
const READABLE_ON_NIGHT: ReadonlySet<string> = new Set([...NIGHT_TOKENS, 'error', 'errorTint']);

/** Every `c.<token>` (the palette's conventional name) a file reads. */
function tokensRead(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(join(SRC, file), 'utf8'), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'c') found.push(node.name.text);
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

test.each(ALWAYS_DARK)('%s reads only the tokens that are the same in both palettes', (file) => {
  expect(tokensRead(file).filter((token) => !READABLE_ON_NIGHT.has(token))).toEqual([]);
});
