-- The 'detection' quota kind for the `detect-garments` function (docs/api.md#detect-garments). Its limit is
-- seeded by the next migration: a new enum value can't be used in the transaction that adds it.
alter type public.quota_kind add value 'detection';
