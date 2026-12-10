import { pluralKey, type MessageKey } from '../i18n';
import type { BulkResult } from './garmentRepository';
import type { BulkAction } from './useBulkActions';

type Translate = (key: MessageKey, params?: Readonly<Record<string, string | number>>) => string;

/** What a finished bulk write says: the count it reached, or how many of how many failed. */
export function bulkOutcomeText(action: BulkAction, result: BulkResult, t: Translate): { ok: boolean; text: string } {
  const failed = result.failed.length;
  const total = failed + result.done.length;
  if (failed === 0) {
    const count = result.done.length;
    const base = action === 'delete' ? 'closet.bulk.deleted' : action === 'donate' ? 'closet.bulk.donated' : 'closet.bulk.done';
    return { ok: true, text: t(pluralKey(base, count), { count }) };
  }
  // Nothing reached the server offline: the single-garment message, as a status change says it.
  if (result.done.length === 0 && result.error === 'network') {
    return { ok: false, text: t(action === 'delete' ? 'garment.deleteError.network' : 'closet.error.network') };
  }
  return { ok: false, text: t(action === 'delete' ? 'closet.bulk.deleteFailed' : 'closet.bulk.failed', { failed, total }) };
}
