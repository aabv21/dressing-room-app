import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import security from 'eslint-plugin-security';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    // NOTE: database.types.ts is generated (`pnpm db:types`) and trips a lint rule on its own
    // CompositeTypes helper; ceiling: lives until Supabase's generator output changes shape,
    // upgrade path: re-check this exclusion after any `pnpm db:types` regeneration.
    ignores: [
      '.expo/**',
      'ios/**',
      'android/**',
      // A local module's Gradle output (a JVM test run writes an HTML report with scripts); gitignored too.
      'modules/*/android/build/**',
      'dist/**',
      '.perf-fixtures/**',
      'src/lib/database.types.ts',
      // Maestro's own JavaScript (`runScript`), with its globals and no Node: scripts/__tests__/e2e.test.ts runs it.
      '.maestro/**',
    ],
  },
  tseslint.configs.strictTypeChecked,
  security.configs.recommended,
  reactHooks.configs.flat['recommended-latest'],
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
      },
    },
  },
  {
    // Node tooling reads and writes repo, temp and backup paths it builds itself, never a path from
    // outside input; the one request-driven read (`perf-fixtures.ts`) maps a number to its file.
    files: ['scripts/**/*.ts', 'integration/**/*.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // `localSecret` builds its pattern from the suites' own secret names, never outside input.
    files: ['integration/helpers.ts'],
    rules: { 'security/detect-non-literal-regexp': 'off' },
  },
  {
    // Scans the repo's own `src/` files, listed by `readdirSync`.
    files: ['src/ui/__tests__/themeUsage.test.ts', 'src/closet/__tests__/ownGarmentReads.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Reads the repo's own `app.json` and the font files it names.
    files: ['src/ui/__tests__/theme.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Reads the repo's own `web/` pages, by fixed names.
    files: ['src/auth/captcha/__tests__/webPage.test.ts', 'src/polls/__tests__/pollPage.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Loads the widget's native side on first use, inside a try, so a module that fails to load can't stop the launch.
    files: ['src/widget/outfitWidgetStore.android.ts'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    // Evaluates the widget layout's compiled string, the app's own code, as the widget runtime's `eval` does, and
    // reads the repo's own `app.json`.
    files: ['src/widget/__tests__/OutfitWidget.test.ts'],
    rules: { '@typescript-eslint/no-implied-eval': 'off', 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Reads its own fixture pages from `fixtures/pages/`, by a fixed name.
    files: ['supabase/functions/_shared/__tests__/productPage.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Scans the repo's own `supabase/functions/` sources, listed by `readdirSync`.
    files: ['supabase/functions/_shared/__tests__/ownRows.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
  {
    // Writes the archive under test into its own `mkdtemp` folder for `unzip` to check.
    files: ['src/account/__tests__/zipWriter.test.ts'],
    rules: { 'security/detect-non-literal-fs-filename': 'off' },
  },
);
