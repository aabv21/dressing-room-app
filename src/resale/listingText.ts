// The listing the user edits: Claude's title and lines, plus what only the app knows (docs/app.md#resale-srcresale).
import { TITLE_MAX } from '../../supabase/functions/_shared/resale.ts';
import type { Garment } from '../closet/garmentRepository';
import type { useI18n } from '../i18n';

export type Listing = { title: string; description: string };

/** The condition is left to the user: nothing in the closet says it. */
export function listingText(
  draft: { title: string; lines: readonly string[] },
  { brand, size }: { brand: Garment['brand'] | undefined; size: Garment['size'] | undefined },
  t: ReturnType<typeof useI18n>['t'],
): Listing {
  const branded = `${brand ?? ''} · ${draft.title}`;
  const lines = [...draft.lines];
  // A row cached by an older build has neither.
  if (size !== null && size !== undefined) lines.push(t('sell.size', { size }));
  if (brand !== null && brand !== undefined) lines.push(t('sell.brand', { brand }));
  lines.push(t('sell.condition'));
  const fits = brand !== null && brand !== undefined && Array.from(branded).length <= TITLE_MAX;
  return { title: fits ? branded : draft.title, description: lines.join('\n') };
}
