-- The 'resale_draft' quota kind for the `resale-draft` function (docs/api.md#resale-draft). Its limit is
-- seeded by the next migration: a new enum value can't be used in the transaction that adds it.
alter type public.quota_kind add value 'resale_draft';
