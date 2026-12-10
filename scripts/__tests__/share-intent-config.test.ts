/** @jest-environment node */
// Android's share sheet lists Dressing Room for a link or an image (app.json's intent filters, rendered
// by Expo's own plugin onto MainActivity), and the local module that reads the intent is Android-only.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));

function json(path: string): unknown {
  // Fixed paths inside this repo.
  return JSON.parse(readFileSync(`${root}${path}`, 'utf8')) as unknown;
}

test('app.json registers exactly the two SEND filters: a text (a link) and an image', () => {
  const app = json('app.json') as { expo: { android: { intentFilters?: unknown } } };
  expect(app.expo.android.intentFilters).toEqual([
    { action: 'SEND', category: ['DEFAULT'], data: [{ mimeType: 'text/plain' }] },
    { action: 'SEND', category: ['DEFAULT'], data: [{ mimeType: 'image/*' }] },
  ]);
});

test('the share-intent module links on Android only (iOS has no share extension yet)', () => {
  expect(json('modules/share-intent/expo-module.config.json')).toEqual({
    platforms: ['android'],
    android: { modules: ['expo.modules.shareintent.ShareIntentModule'] },
  });
});

test("the module reads only another app's content:// provider, checked before the stream is opened", () => {
  // The decision itself is `ShareRules.sourceAllowed`, covered by its JVM test (ShareRulesTest.kt).
  const kotlin = readFileSync(`${root}modules/share-intent/android/src/main/java/expo/modules/shareintent/ShareIntentModule.kt`, 'utf8');
  const check = kotlin.indexOf('ShareRules.sourceAllowed(uri.scheme, authority, provider?.packageName, context.packageName)');
  expect(kotlin).toContain('resolveContentProvider(authority');
  expect(check).toBeGreaterThan(-1);
  expect(check).toBeLessThan(kotlin.indexOf('resolver.getType(uri)'));
  expect(check).toBeLessThan(kotlin.indexOf('resolver.openInputStream(uri)'));
  expect(kotlin).toContain('MAX_IMAGE_BYTES');
  expect(kotlin).toContain('ShareRules.isFreshLaunch(');
});
