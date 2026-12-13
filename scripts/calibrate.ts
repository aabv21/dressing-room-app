// `node scripts/calibrate.ts <export | collect | eval | detect-collect | detect-eval>`: the Jev and box
// calibration CLI. The workflow: docs/owner-runbook.md#6-calibration; the math: docs/ai.md#calibration.

import { chmod, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import {
  GARMENT_COLUMNS,
  garmentFrom,
  PROFILE_COLUMNS,
  profileFrom,
} from '../supabase/functions/_shared/closetData.ts';
import { mapLimit } from '../supabase/functions/_shared/http.ts';
import { isCompleteOutfit, seasonOf } from '../supabase/functions/_shared/outfitRules.ts';
import { type GarmentCategory, SLOTS, slotOf } from '../supabase/functions/_shared/catalog.ts';
import { readEnv } from '../supabase/functions/_shared/env.ts';
import { isRecord, UUID } from '../supabase/functions/_shared/guards.ts';
import { MAX_CONCURRENT_JEV, runJev } from '../supabase/functions/_shared/providers.ts';
import {
  buildJevRequest,
  parseJevAnswers,
  RATING_CONFIG,
  RATING_DIMENSIONS,
  RATING_LEVELS,
  type RatingAnswers,
  type RatingConfig,
  type RatingState,
  ratingState,
} from '../supabase/functions/_shared/rating.ts';
import { restRows, serviceHeaders } from '../supabase/functions/_shared/rest.ts';
import {
  type CalibrationReport,
  type Confusion,
  evaluate,
  FROZEN_DIMENSIONS,
  type Label,
  type LabeledOutfit,
  LABELS,
} from './calibration.ts';
import {
  answersToJson,
  collectDetections,
  type DetectAnswers,
  detectWithFunction,
  parseDetectAnswers,
  parseDetectLabels,
  runDetectEval,
  signInWithPassword,
} from './detectCalibration.ts';

const CALIBRATION_DIR = fileURLToPath(new URL('../calibration/', import.meta.url));
const LABELS_PATH = resolve(CALIBRATION_DIR, 'labels.local.json');
const ANSWERS_PATH = resolve(CALIBRATION_DIR, 'answers.local.json');
const DETECT_LABELS_PATH = resolve(CALIBRATION_DIR, 'detect-labels.local.json');
const DETECT_ANSWERS_PATH = resolve(CALIBRATION_DIR, 'detect-answers.local.json');
/** What the app sends `detect-garments`: the upright photo at most 1024 px a side, WebP at 0.8. */
const DETECT_SIDE = 1024;

/** One outfit in a labels file; `label` is null until someone labels it. */
export type LabelEntry = { id: string; labeler: string; label: Label | null; description: string; state: RatingState };

type Malformed<E extends string> = { error: E; detail: string };

const isLabel = (value: unknown): value is Label => LABELS.some((label) => label === value);

/** A labels file: a JSON array of entries with a unique `id`, a `labeler`, a `label` (or null) and a `state`. */
export function parseLabelsFile(text: string): { entries: LabelEntry[] } | Malformed<'malformed_labels'> {
  const fail = (detail: string): Malformed<'malformed_labels'> => ({ error: 'malformed_labels', detail });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('the labels file is not valid JSON');
  }
  if (!Array.isArray(parsed)) return fail('the labels file must be a JSON array of outfits');
  const entries: LabelEntry[] = [];
  const seen = new Set<string>();
  for (const [index, item] of (parsed as unknown[]).entries()) {
    const at = `entry ${String(index + 1)}`;
    if (!isRecord(item) || typeof item.id !== 'string' || item.id === '') return fail(`${at} has no id`);
    if (seen.has(item.id)) return fail(`${at} repeats the id ${item.id}`);
    seen.add(item.id);
    if (typeof item.labeler !== 'string' || item.labeler === '') return fail(`${item.id} has no labeler`);
    if (item.label !== null && !isLabel(item.label)) return fail(`${item.id}'s label must be bad, ok, good or null`);
    if (!isStateShaped(item.state)) return fail(`${item.id} has no valid state`);
    entries.push({
      id: item.id,
      labeler: item.labeler,
      label: item.label,
      description: typeof item.description === 'string' ? item.description : '',
      // NOTE: shape only, not enums (export writes valid ones); upgrade path: validate enums if labels get hand-written.
      state: item.state as RatingState,
    });
  }
  return { entries };
}

function isStateShaped(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.user) || !isRecord(value.context)) return false;
  const { weather, season } = value.context;
  if (typeof season !== 'string' || (weather !== null && !isRecord(weather))) return false;
  return Array.isArray(value.outfit) && (value.outfit as unknown[]).every((piece) => isRecord(piece) && typeof piece.slot === 'string');
}

export function labeledOutfits(entries: readonly LabelEntry[]): LabeledOutfit[] {
  return entries.flatMap(({ id, labeler, label, state }) => (label === null ? [] : [{ id, labeler, label, state }]));
}

/** An answers file: a JSON object from outfit id to the Jev response body `collect` saved. */
export function parseAnswersFile(
  text: string,
): { answers: Map<string, RatingAnswers>; bodies: Record<string, unknown> } | Malformed<'malformed_answers'> {
  const fail = (detail: string): Malformed<'malformed_answers'> => ({ error: 'malformed_answers', detail });
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return fail('the answers file is not valid JSON');
  }
  if (!isRecord(parsed) || Array.isArray(parsed)) return fail('the answers file must be a JSON object keyed by outfit id');
  const answers = new Map<string, RatingAnswers>();
  for (const [id, body] of Object.entries(parsed)) {
    const answer = parseJevAnswers(body, RATING_LEVELS);
    if (answer === null) return fail(`the answer for ${id} is not a complete Jev answer`);
    answers.set(id, answer);
  }
  return { answers, bodies: parsed };
}

// --- eval --------------------------------------------------------------------------------------

const formatRho = (rho: number | null): string => (rho === null ? 'n/a' : rho.toFixed(3));
const formatAccuracy = (accuracy: number, n: number): string =>
  `${String(Math.round(accuracy * 100))}% (${String(Math.round(accuracy * n))} of ${String(n)})`;

function confusionTable(confusion: Confusion): string[] {
  return [
    '| label \\ predicted | bad | ok | good |',
    '| --- | --- | --- | --- |',
    ...(
      [
        ['bad', confusion.bad],
        ['ok', confusion.ok],
        ['good', confusion.good],
      ] as const
    ).map(([label, row]) => `| ${label} | ${String(row.bad)} | ${String(row.ok)} | ${String(row.good)} |`),
  ];
}

/** Why `frozen` keep their weights, with the verb and the movable count derived; null if none is frozen. */
export function frozenWeightsNote(frozen: readonly string[], total: number): string | null {
  if (frozen.length === 0) return null;
  const names = frozen.map((dimension) => `\`${dimension}\``);
  const list = names.length === 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1) ?? ''}`;
  const one = frozen.length === 1;
  return `${list} ${one ? 'is held at its current weight' : 'are held at their current weights'}: the calibration outfits carry no weather, so ${one ? 'its answer is' : 'their answers are'} always neutral and ${one ? 'its weight' : 'their weights'} can't be learned from them. The other ${String(total - frozen.length)} weights share the rest.`;
}

/** The Markdown report `eval` prints. */
export function formatReport(report: CalibrationReport, config: RatingConfig): string {
  const { suggested } = report;
  const frozenNote = frozenWeightsNote(FROZEN_DIMENSIONS, RATING_DIMENSIONS.length);
  const labelers = Object.entries(report.labelers)
    .map(([labeler, count]) => `${labeler} ${String(count)}`)
    .join(', ');
  const currentWeights = new Map<string, number>(Object.entries(config.weights));
  const suggestedWeights = new Map<string, number>(Object.entries(suggested.weights));
  const weight = (weights: Map<string, number>, dimension: string): string => (weights.get(dimension) ?? 0).toFixed(2);
  const aggregateRow = (aggregate: 'mean' | 'min', rho: number | null): string =>
    `| ${aggregate}${aggregate === config.confidenceAggregate ? ' (current)' : ''} | ${formatRho(rho)} |`;
  return [
    '# Jev calibration',
    '',
    `${String(report.n)} labeled outfits (${labelers}). Labels: bad = 0, ok = 1, good = 2.`,
    '',
    '| | Current | Suggested |',
    '| --- | --- | --- |',
    `| Spearman's ρ (score vs label) | ${formatRho(report.spearman)} | ${formatRho(suggested.spearman)} |`,
    `| Accuracy (band vs label) | ${formatAccuracy(report.accuracy, report.n)} | ${formatAccuracy(suggested.accuracy, report.n)} |`,
    '',
    '## Weights',
    '',
    '| Dimension | Current | Suggested |',
    '| --- | --- | --- |',
    ...RATING_DIMENSIONS.map(
      (dimension) =>
        `| \`${dimension}\` | ${weight(currentWeights, dimension)} | ${weight(suggestedWeights, dimension)} |`,
    ),
    '',
    ...(frozenNote === null ? [] : [frozenNote, '']),
    '## Bands',
    '',
    '| Band | Current | Suggested |',
    '| --- | --- | --- |',
    `| good | ≥ ${String(config.bands.good)} | ≥ ${String(suggested.bands.good)} |`,
    `| fair (ok) | ≥ ${String(config.bands.fair)} | ≥ ${String(suggested.bands.fair)} |`,
    `| great (not labeled) | ≥ ${String(config.bands.great)} | ≥ ${String(suggested.bands.great)} |`,
    '',
    ...(suggested.bands.great === config.bands.great
      ? []
      : [
          `\`great\` moves from ${String(config.bands.great)} to ${String(suggested.bands.great)}: it isn't labeled, but it must stay above the suggested \`good\` band. Check that "great" still reads right before applying it.`,
          '',
        ]),
    '## Confusion matrices',
    '',
    'Rows are the hand label, columns the band the score falls in.',
    '',
    '### Current',
    '',
    ...confusionTable(report.confusion),
    '',
    '### Suggested',
    '',
    ...confusionTable(suggested.confusion),
    '',
    '## Confidence aggregate',
    '',
    "Spearman's ρ between the confidence and band correctness (1 when the suggested score falls in the labeled band):",
    '',
    '| Aggregate | ρ |',
    '| --- | --- |',
    aggregateRow('mean', report.confidence.mean),
    aggregateRow('min', report.confidence.min),
    '',
    report.confidence.mean === null && report.confidence.min === null
      ? `Both are undefined (every suggested score falls in its labeled band, or none does), so \`${suggested.confidenceAggregate}\` stays.`
      : `Suggested: \`${suggested.confidenceAggregate}\`.`,
    '',
    '## Suggested `RATING_CONFIG`',
    '',
    '```ts',
    'weights: {',
    ...RATING_DIMENSIONS.map((dimension) => `  ${dimension}: ${weight(suggestedWeights, dimension)},`),
    '},',
    `bands: { great: ${String(suggested.bands.great)}, good: ${String(suggested.bands.good)}, fair: ${String(suggested.bands.fair)} },`,
    `confidenceAggregate: '${suggested.confidenceAggregate}',`,
    '```',
    '',
  ].join('\n');
}

/** `eval` on file contents: the report on stdout and code 0; 1 on a malformed file; 2 on too little data. */
export function runEval(
  labelsText: string,
  answersText: string,
  config: RatingConfig = RATING_CONFIG,
): { code: 0 | 1 | 2; stdout: string; stderr: string } {
  const labels = parseLabelsFile(labelsText);
  if ('error' in labels) return { code: 1, stdout: '', stderr: `Malformed labels file: ${labels.detail}.\n` };
  const answers = parseAnswersFile(answersText);
  if ('error' in answers) return { code: 1, stdout: '', stderr: `Malformed answers file: ${answers.detail}.\n` };
  const report = evaluate(labeledOutfits(labels.entries), answers.answers, config);
  if ('error' in report) {
    const message =
      report.error === 'not_enough_data'
        ? `Not enough data: ${report.detail} Label more outfits.`
        : `Missing answers: ${report.detail} Run \`pnpm calibrate collect\`.`;
    return { code: 2, stdout: '', stderr: `${message}\n` };
  }
  return { code: 0, stdout: formatReport(report, config), stderr: '' };
}

// --- export ------------------------------------------------------------------------------------

export type ExportRows = { profile: unknown; garments: unknown[]; outfits: unknown[] };

/** The user's profile, garments and saved outfits (with their garment ids), read with the service role. */
export async function fetchExportRows(
  env: { supabaseUrl: string; serviceRoleKey: string },
  fetchFn: typeof fetch,
  userId: string,
): Promise<ExportRows> {
  if (!UUID.test(userId)) throw new Error('--user must be a uuid');
  const headers = serviceHeaders(env);
  const rest = `${env.supabaseUrl.replace(/\/+$/, '')}/rest/v1`;
  const [profile] = await restRows(fetchFn, `${rest}/profiles?select=${PROFILE_COLUMNS}&user_id=eq.${userId}`, headers);
  const garments = await restRows(fetchFn, `${rest}/garments?select=${GARMENT_COLUMNS}&user_id=eq.${userId}&order=id`, headers);
  const outfits = await restRows(
    fetchFn,
    `${rest}/outfits?select=id,saved_at,outfit_items(garment_id)&user_id=eq.${userId}&saved_at=not.is.null&order=saved_at`,
    headers,
  );
  return { profile: profile ?? null, garments, outfits };
}

const slotRank = (category: GarmentCategory | null): number =>
  category === null ? SLOTS.length : SLOTS.indexOf(slotOf(category));

/**
 * Each complete saved outfit as an unlabeled entry: `rate-outfit`'s own `ratingState` with no occasion
 * (saved outfits don't keep one), no weather and the season it was saved in, plus a description to label by.
 */
export function exportEntries(rows: ExportRows, labeler: string): LabelEntry[] {
  const profile = isRecord(rows.profile) ? profileFrom(rows.profile) : null;
  const garments = new Map(rows.garments.map(garmentFrom).map((garment) => [garment.id, garment]));
  return rows.outfits.flatMap((row) => {
    if (!isRecord(row) || typeof row.id !== 'string' || typeof row.saved_at !== 'string' || !Array.isArray(row.outfit_items)) {
      throw new Error('outfits: unexpected row');
    }
    const pieces = (row.outfit_items as unknown[])
      .flatMap((item) => {
        const garment = isRecord(item) && typeof item.garment_id === 'string' ? garments.get(item.garment_id.toLowerCase()) : undefined;
        return garment === undefined ? [] : [garment];
      })
      .sort((a, b) => slotRank(a.category) - slotRank(b.category));
    const date = row.saved_at.slice(0, 10);
    const state = ratingState(profile, { occasion: null, weather: null, season: seasonOf(date, profile?.city_lat ?? null) }, pieces);
    if (!isCompleteOutfit(state.outfit.map((piece) => piece.slot))) return [];
    const description = state.outfit
      .map(({ slot, category, colors }) => `${slot}: ${category}${colors.length > 0 ? ` (${colors.join(', ')})` : ''}`)
      .join('; ');
    return [{ id: row.id, labeler, label: null, description: `Saved ${date}: ${description}`, state }];
  });
}

/** `existing` unchanged (labels kept), then the exported outfits it doesn't have yet. */
export function mergeEntries(existing: readonly LabelEntry[], exported: readonly LabelEntry[]): LabelEntry[] {
  const known = new Set(existing.map(({ id }) => id));
  return [...existing, ...exported.filter(({ id }) => !known.has(id))];
}

// --- collect -----------------------------------------------------------------------------------

/** Labeled outfits with no saved answer yet. */
export function pendingAnswers(entries: readonly LabelEntry[], answered: ReadonlySet<string>): LabelEntry[] {
  return entries.filter(({ id, label }) => label !== null && !answered.has(id));
}

/** Asks `jev` once per pending outfit and adds the bodies that parse; the rest go in `failed`, asked again next run. */
export async function collectAnswers(
  entries: readonly LabelEntry[],
  bodies: Readonly<Record<string, unknown>>,
  jev: (state: RatingState) => Promise<unknown>,
): Promise<{ bodies: Record<string, unknown>; added: string[]; failed: string[] }> {
  const pending = pendingAnswers(entries, new Set(Object.keys(bodies)));
  const results = await mapLimit(pending, MAX_CONCURRENT_JEV, async ({ id, state }) => {
    try {
      return { id, body: await jev(state) };
    } catch {
      return { id, body: null };
    }
  });
  const added = new Map<string, unknown>();
  const failed: string[] = [];
  for (const { id, body } of results) {
    if (parseJevAnswers(body, RATING_LEVELS) === null) failed.push(id);
    else added.set(id, body);
  }
  return { bodies: { ...bodies, ...Object.fromEntries(added) }, added: [...added.keys()], failed };
}

/** What `collect` prints: the count saved and the failures (exit 1), hinting at the key or base URL if all failed. */
export function collectSummary(
  result: { added: readonly string[]; failed: readonly string[] },
  answersPath: string,
): { code: 0 | 1; stdout: string; stderr: string } {
  const stdout = `Saved ${String(result.added.length)} new Jev answer(s) to ${answersPath}.`;
  if (result.failed.length === 0) return { code: 0, stdout, stderr: '' };
  const failed = `Jev gave no usable answer for ${String(result.failed.length)} outfit(s): ${result.failed.join(', ')}. Run collect again.`;
  const hint =
    result.added.length === 0
      ? ' Every call failed: check TYPESAFE_API_KEY and TYPESAFE_BASE_URL (default https://api.typesafe.ai).'
      : '';
  return { code: 1, stdout, stderr: `${failed}${hint}` };
}

// --- CLI ---------------------------------------------------------------------------------------

class UsageError extends Error {}

const USAGE = `Usage:
  node scripts/calibrate.ts export --user <uid> --labeler <name>   (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY)
  node scripts/calibrate.ts collect                                (TYPESAFE_API_KEY, optional TYPESAFE_BASE_URL)
  node scripts/calibrate.ts eval [--labels <file>] [--answers <file>]
  node scripts/calibrate.ts detect-collect [--labels <file>] [--answers <file>]
                                     (SUPABASE_URL, SUPABASE_ANON_KEY, CALIBRATION_EMAIL, CALIBRATION_PASSWORD)
  node scripts/calibrate.ts detect-eval [--labels <file>] [--answers <file>]`;

/** The values of `vars` (name → value read from `process.env`), refusing any that is unset or empty. */
function requireEnv(vars: Record<string, string | undefined>, command: string): string[] {
  const entries = Object.entries(vars);
  const missing = entries.filter(([, value]) => (value ?? '') === '').map(([name]) => name);
  if (missing.length > 0) throw new UsageError(`${command} needs ${missing.join(' and ')} in the environment.`);
  return entries.map(([, value]) => value ?? '');
}

/** The file's text, or undefined when it doesn't exist. */
async function readOptional(path: string): Promise<string | undefined> {
  try {
    // The paths are this script's fixed calibration files or ones the owner passed on the command line.
    return await readFile(path, 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return undefined;
    throw error;
  }
}

async function readRequired(path: string, hint: string): Promise<string> {
  const text = await readOptional(path);
  if (text === undefined) throw new UsageError(`${path} doesn't exist. ${hint}`);
  return text;
}

/**
 * Writes a calibration file readable by the owner only (personal data). `mode` only applies when the file
 * is created, so an existing file is narrowed with `chmod` too.
 */
export async function writeLocalJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await chmod(path, 0o600);
}

async function existingLabels(): Promise<LabelEntry[]> {
  const text = await readOptional(LABELS_PATH);
  if (text === undefined) return [];
  const parsed = parseLabelsFile(text);
  if ('error' in parsed) throw new UsageError(`Malformed labels file ${LABELS_PATH}: ${parsed.detail}. Fix it first; it was not changed.`);
  return parsed.entries;
}

async function exportCommand(user: string | undefined, labeler: string | undefined): Promise<number> {
  const [supabaseUrl = '', serviceRoleKey = ''] = requireEnv(
    { SUPABASE_URL: process.env.SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY },
    'export',
  );
  if (user === undefined || labeler === undefined || labeler === '') throw new UsageError('export needs --user <uid> and --labeler <name>.');
  const existing = await existingLabels();
  const exported = exportEntries(await fetchExportRows({ supabaseUrl, serviceRoleKey }, fetch, user), labeler);
  const merged = mergeEntries(existing, exported);
  await writeLocalJson(LABELS_PATH, merged);
  console.log(
    `Added ${String(merged.length - existing.length)} outfit(s) to ${LABELS_PATH} (${String(merged.length)} in total). ` +
      'Set each new "label" to "bad", "ok" or "good", then run `pnpm calibrate collect`.',
  );
  return 0;
}

async function collectCommand(): Promise<number> {
  requireEnv({ TYPESAFE_API_KEY: process.env.TYPESAFE_API_KEY }, 'collect');
  const env = readEnv((name) => new Map(Object.entries(process.env)).get(name), ['jev']);
  const labels = parseLabelsFile(await readRequired(LABELS_PATH, 'Run `pnpm calibrate export` first.'));
  if ('error' in labels) throw new UsageError(`Malformed labels file ${LABELS_PATH}: ${labels.detail}.`);
  const answersText = await readOptional(ANSWERS_PATH);
  const saved = answersText === undefined ? { bodies: {} } : parseAnswersFile(answersText);
  if ('error' in saved) throw new UsageError(`Malformed answers file ${ANSWERS_PATH}: ${saved.detail}. Fix or delete it first.`);
  const result = await collectAnswers(labels.entries, saved.bodies, (state) =>
    runJev(env, fetch, buildJevRequest(state, Math.random)),
  );
  if (result.added.length > 0) await writeLocalJson(ANSWERS_PATH, result.bodies);
  const summary = collectSummary(result, ANSWERS_PATH);
  console.log(summary.stdout);
  if (summary.stderr !== '') console.error(summary.stderr);
  return summary.code;
}

async function evalCommand(labelsPath: string | undefined, answersPath: string | undefined): Promise<number> {
  const labels = labelsPath === undefined ? LABELS_PATH : resolve(labelsPath);
  const answers = answersPath === undefined ? ANSWERS_PATH : resolve(answersPath);
  const result = runEval(
    await readRequired(labels, 'Run `pnpm calibrate export` and label the outfits first.'),
    await readRequired(answers, 'Run `pnpm calibrate collect` first.'),
  );
  if (result.stdout !== '') process.stdout.write(result.stdout);
  if (result.stderr !== '') process.stderr.write(result.stderr);
  return result.code;
}

async function detectCollectCommand(labelsPath: string | undefined, answersPath: string | undefined): Promise<number> {
  const [supabaseUrl = '', anonKey = '', email = '', password = ''] = requireEnv(
    {
      SUPABASE_URL: process.env.SUPABASE_URL,
      SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
      CALIBRATION_EMAIL: process.env.CALIBRATION_EMAIL,
      CALIBRATION_PASSWORD: process.env.CALIBRATION_PASSWORD,
    },
    'detect-collect',
  );
  const labelsFile = labelsPath === undefined ? DETECT_LABELS_PATH : resolve(labelsPath);
  const answersFile = answersPath === undefined ? DETECT_ANSWERS_PATH : resolve(answersPath);
  const labels = parseDetectLabels(await readRequired(labelsFile, 'Label the photos first (docs/owner-runbook.md#6-calibration).'));
  if ('error' in labels) throw new UsageError(`Malformed labels file ${labelsFile}: ${labels.detail}.`);
  const savedText = await readOptional(answersFile);
  const saved = savedText === undefined ? { answers: new Map() as DetectAnswers } : parseDetectAnswers(savedText);
  if ('error' in saved) throw new UsageError(`Malformed answers file ${answersFile}: ${saved.detail}. Fix or delete it first.`);

  const env = { supabaseUrl, anonKey };
  const token = await signInWithPassword(fetch, env, email, password);
  // Imported here so the tests and the other commands never load sharp's native binding.
  const sharp = (await import('sharp')).default;
  // The quota counts the local day, as the app sends it.
  const day = new Date().toLocaleDateString('en-CA');
  const result = await collectDetections(labels.entries, saved.answers, async (entry) => {
    let image: string;
    try {
      const photo = resolve(dirname(labelsFile), entry.photo);
      const bytes = await sharp(photo).rotate().resize(DETECT_SIDE, DETECT_SIDE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      image = bytes.toString('base64');
    } catch {
      console.error(`${entry.id}: couldn't read ${entry.photo}`);
      return null;
    }
    return detectWithFunction(fetch, env, token, image, day);
  });
  if (result.added.length > 0) await writeLocalJson(answersFile, answersToJson(result.answers));
  console.log(`Added ${String(result.added.length)} answer(s) to ${answersFile}. Each spent one of the day's detection uses.`);
  if (result.failed.length > 0) console.error(`No answer for: ${result.failed.join(', ')}. Run detect-collect again to ask for them.`);
  if (result.overQuota) console.error("The day's detection quota ran out: run detect-collect again tomorrow for the rest.");
  return result.failed.length > 0 || result.overQuota ? 1 : 0;
}

async function detectEvalCommand(labelsPath: string | undefined, answersPath: string | undefined): Promise<number> {
  const labels = labelsPath === undefined ? DETECT_LABELS_PATH : resolve(labelsPath);
  const answers = answersPath === undefined ? DETECT_ANSWERS_PATH : resolve(answersPath);
  const result = runDetectEval(
    await readRequired(labels, 'Label the photos first (docs/owner-runbook.md#6-calibration).'),
    await readRequired(answers, 'Run `pnpm calibrate detect-collect` first.'),
  );
  if (result.stdout !== '') process.stdout.write(result.stdout);
  if (result.stderr !== '') process.stderr.write(result.stderr);
  return result.code;
}

async function main(argv: readonly string[]): Promise<number> {
  try {
    let parsed;
    try {
      parsed = parseArgs({
        args: [...argv],
        allowPositionals: true,
        options: {
          user: { type: 'string' },
          labeler: { type: 'string' },
          labels: { type: 'string' },
          answers: { type: 'string' },
        },
      });
    } catch (error) {
      throw new UsageError(error instanceof Error ? error.message : String(error));
    }
    const { positionals, values } = parsed;
    const [command, ...extra] = positionals;
    if (extra.length > 0) throw new UsageError(`Unexpected argument: ${extra.join(' ')}`);
    switch (command) {
      case 'export':
        return await exportCommand(values.user, values.labeler);
      case 'collect':
        return await collectCommand();
      case 'eval':
        return await evalCommand(values.labels, values.answers);
      case 'detect-collect':
        return await detectCollectCommand(values.labels, values.answers);
      case 'detect-eval':
        return await detectEvalCommand(values.labels, values.answers);
      default:
        throw new UsageError(command === undefined ? 'No command given.' : `Unknown command: ${command}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(error instanceof UsageError ? `${message}\n\n${USAGE}` : `calibrate failed: ${message}`);
    return 1;
  }
}

function isEntryPoint(moduleUrl: string, invokedPath: string | undefined): boolean {
  return invokedPath !== undefined && moduleUrl === pathToFileURL(invokedPath).href;
}

// Guard the entry point so importing this module (e.g. from tests) has no side effects.
if (isEntryPoint(import.meta.url, process.argv[1])) {
  void main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}
