// A quota status for tests, written as an object.
import type { QuotaCount, QuotaKind, QuotaStatus } from '../quota/quotaRules';

export function quotaStatus(counts: Partial<Record<QuotaKind, QuotaCount>>): QuotaStatus {
  return new Map(Object.entries(counts) as [QuotaKind, QuotaCount][]);
}
